import { concurrencyLimit } from './concurrency.js';

/**
 * Run tasks under a concurrency limit so that no started task outlives the returned promise.
 * @param tasks - Task factories. Each receives a signal that aborts when the caller's signal
 *   aborts or another task fails, and should stop its tools on that signal.
 * @param limit - Maximum number of tasks running at once, raised to at least one.
 * @param signal - Optional caller signal; once it or a failure aborts, queued tasks never start.
 * @returns Every task's result in input order, after all tasks resolve.
 * @throws After every started task settles: the caller's `signal.reason` when it aborted,
 *   otherwise the first task failure in time.
 */
export async function runCancellableTasks<T>(
  tasks: Array<(signal: AbortSignal) => Promise<T>>,
  limit: number,
  signal?: AbortSignal,
): Promise<T[]> {
  const stop = new AbortController();
  const taskSignal = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
  const run = concurrencyLimit(limit);
  const results = new Array<T>(tasks.length);
  let firstFailure: { error: unknown } | undefined;

  await Promise.allSettled(
    tasks.map((task, index) =>
      run(async () => {
        taskSignal.throwIfAborted();
        try {
          results[index] = await task(taskSignal);
        } catch (error) {
          firstFailure ??= { error };
          stop.abort(error);
          throw error;
        }
      }),
    ),
  );

  signal?.throwIfAborted();
  if (firstFailure) throw firstFailure.error;
  return results;
}
