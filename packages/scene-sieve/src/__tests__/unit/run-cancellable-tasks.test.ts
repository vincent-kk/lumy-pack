import { describe, expect, it, vi } from 'vitest';

import { runCancellableTasks } from '../../core/segmenter/scheduling/run-cancellable-tasks.js';

/** A task body that runs until its signal aborts, then rejects with the signal's reason. */
function untilAborted(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    if (signal.aborted) reject(signal.reason);
    signal.addEventListener('abort', () => reject(signal.reason));
  });
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('runCancellableTasks', () => {
  it('resolves results in input order without exceeding the limit', async () => {
    let active = 0;
    let peak = 0;
    const tasks = [30, 5, 15, 1].map((delay, index) => async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, delay));
      active--;
      return index;
    });

    await expect(runCancellableTasks(tasks, 2)).resolves.toEqual([0, 1, 2, 3]);
    expect(peak).toBe(2);
  });

  it('rejects an already aborted signal without starting any task', async () => {
    const controller = new AbortController();
    controller.abort();
    const task = vi.fn(async () => 1);

    await expect(
      runCancellableTasks([task, task], 2, controller.signal),
    ).rejects.toBe(controller.signal.reason);
    expect(task).not.toHaveBeenCalled();
  });

  it('never starts a queued task after the caller aborts', async () => {
    const controller = new AbortController();
    const queued = vi.fn(async () => 1);
    const first = (signal: AbortSignal) => {
      controller.abort();
      return untilAborted(signal);
    };

    await expect(
      runCancellableTasks([first, queued, queued], 1, controller.signal),
    ).rejects.toBe(controller.signal.reason);
    expect(queued).not.toHaveBeenCalled();
  });

  it('stops running siblings on a failure and rejects with it after every task settles', async () => {
    const failure = new Error('segment failed');
    let siblingSignal: AbortSignal | undefined;
    let siblingSettled = false;
    const sibling = async (signal: AbortSignal) => {
      siblingSignal = signal;
      await untilAborted(signal).finally(() => {
        siblingSettled = true;
      });
    };
    const failing = async () => {
      await tick();
      throw failure;
    };
    const queued = vi.fn(async () => undefined);

    const run = runCancellableTasks([sibling, failing, queued], 2);
    await expect(run).rejects.toBe(failure);
    expect(siblingSettled).toBe(true);
    expect(siblingSignal?.reason).toBe(failure);
    expect(queued).not.toHaveBeenCalled();
  });

  it('rejects with undefined when a task throws undefined, not with an AbortError', async () => {
    const throwsUndefined = async () => {
      await tick();
      return Promise.reject<never>(undefined);
    };

    const rejection = await runCancellableTasks([throwsUndefined], 1).then(
      () => 'resolved',
      (error: unknown) => ({ error }),
    );

    expect(rejection).toEqual({ error: undefined });
  });

  it('rejects with the caller reason even when a task fails with its own error', async () => {
    const controller = new AbortController();
    const reason = { code: 'CALLER_STOP' };
    const crashesOnAbort = async (signal: AbortSignal) => {
      await untilAborted(signal).catch(() => {
        throw new Error('tool crashed while stopping');
      });
    };

    const run = runCancellableTasks([crashesOnAbort], 1, controller.signal);
    await tick();
    controller.abort(reason);

    await expect(run).rejects.toBe(reason);
  });
});
