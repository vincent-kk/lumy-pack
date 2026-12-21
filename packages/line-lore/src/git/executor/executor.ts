import { execa } from 'execa';

import { LineLoreError, LineLoreErrorCode } from '../../errors/index.js';
import type { GitExecOptions, GitExecResult } from '../../types/index.js';

interface FinishState {
  exitCode?: number;
  failed?: boolean;
  timedOut?: boolean;
  /** execa's one-line reason, such as `spawn gh ENOENT` */
  shortMessage?: string;
}

/**
 * Turns a process that did not finish into an error: with `reject: false`, execa reports a
 * timeout, a kill, or an output over `maxBuffer` as a result without an exit code.
 */
function throwIfUnfinished(
  result: FinishState,
  label: string,
  failCode: LineLoreErrorCode,
  context: Record<string, unknown>,
): void {
  if (result.timedOut) {
    throw new LineLoreError(LineLoreErrorCode.GIT_TIMEOUT, `${label} timed out`, context);
  }
  if (result.failed && result.exitCode === undefined) {
    const cause = result.shortMessage ? `: ${result.shortMessage}` : '';
    throw new LineLoreError(failCode, `${label} did not finish${cause}`, context);
  }
}

async function execCommand(
  command: string,
  args: string[],
  options?: GitExecOptions,
  errorCode?: LineLoreErrorCode,
): Promise<GitExecResult> {
  const { cwd, timeout, allowExitCodes = [] } = options ?? {};
  const failCode = errorCode ?? LineLoreErrorCode.GIT_COMMAND_FAILED;

  try {
    const result = await execa(command, args, {
      cwd,
      timeout,
      reject: false,
    });

    throwIfUnfinished(result, [command, ...args.slice(0, 1)].join(' '), failCode, {
      command,
      args,
      timeout,
      cwd,
    });
    const exitCode = result.exitCode ?? 0;

    if (exitCode !== 0 && !allowExitCodes.includes(exitCode)) {
      const isNotGitRepo =
        exitCode === 128 &&
        command === 'git' &&
        /not a git repository/i.test(result.stderr);

      throw new LineLoreError(
        isNotGitRepo ? LineLoreErrorCode.NOT_GIT_REPO : failCode,
        isNotGitRepo
          ? `Not a git repository: ${result.stderr.trim()}`
          : `${command} ${args[0]} failed with exit code ${exitCode}: ${result.stderr}`,
        { command, args, exitCode, stderr: result.stderr, cwd },
      );
    }

    return {
      stdout: result.stdout,
      stderr: result.stderr,
      exitCode,
    };
  } catch (error) {
    if (error instanceof LineLoreError) throw error;

    const isTimeout =
      error instanceof Error &&
      'isTerminated' in error &&
      (error as Record<string, unknown>).timedOut === true;

    if (isTimeout) {
      throw new LineLoreError(
        LineLoreErrorCode.GIT_TIMEOUT,
        `${command} ${args[0]} timed out after ${timeout}ms`,
        { command, args, timeout, cwd },
      );
    }

    throw new LineLoreError(
      failCode,
      `${command} ${args[0]} failed: ${error instanceof Error ? error.message : String(error)}`,
      { command, args, cwd },
    );
  }
}

export async function gitExec(
  args: string[],
  options?: GitExecOptions,
): Promise<GitExecResult> {
  return execCommand(
    'git',
    args,
    options,
    LineLoreErrorCode.GIT_COMMAND_FAILED,
  );
}

export async function gitPipe(
  producerArgs: string[],
  consumerArgs: string[],
  options?: GitExecOptions,
): Promise<GitExecResult> {
  const { cwd, timeout } = options ?? {};

  const pipeArgs = [...producerArgs, '|', ...consumerArgs];

  try {
    const result = await execa('git', producerArgs, {
      cwd,
      timeout,
      reject: false,
    }).pipe('git', consumerArgs, { cwd, timeout, reject: false });

    for (const producer of result.pipedFrom) {
      throwIfUnfinished(
        producer,
        'git pipe producer',
        LineLoreErrorCode.GIT_COMMAND_FAILED,
        {
          command: 'git',
          args: pipeArgs,
          timeout,
          cwd,
        },
      );
      const producerExitCode = producer.exitCode ?? 0;
      if (producerExitCode !== 0) {
        throw new LineLoreError(
          LineLoreErrorCode.GIT_COMMAND_FAILED,
          `git ${producerArgs[0]} failed with exit code ${producerExitCode}: ${producer.stderr}`,
          {
            command: 'git',
            args: pipeArgs,
            exitCode: producerExitCode,
            stderr: producer.stderr,
            cwd,
          },
        );
      }
    }

    throwIfUnfinished(result, 'git pipe', LineLoreErrorCode.GIT_COMMAND_FAILED, {
      command: 'git',
      args: pipeArgs,
      timeout,
      cwd,
    });
    const exitCode = result.exitCode ?? 0;

    if (exitCode !== 0) {
      throw new LineLoreError(
        LineLoreErrorCode.GIT_COMMAND_FAILED,
        `git pipe failed with exit code ${exitCode}: ${result.stderr}`,
        {
          command: 'git',
          args: pipeArgs,
          exitCode,
          stderr: result.stderr,
          cwd,
        },
      );
    }

    return {
      stdout: result.stdout,
      stderr: result.stderr,
      exitCode,
    };
  } catch (error) {
    if (error instanceof LineLoreError) throw error;

    const isTimeout =
      error instanceof Error &&
      'isTerminated' in error &&
      (error as Record<string, unknown>).timedOut === true;

    if (isTimeout) {
      throw new LineLoreError(
        LineLoreErrorCode.GIT_TIMEOUT,
        `git pipe timed out after ${timeout}ms`,
        { command: 'git', args: pipeArgs, timeout, cwd },
      );
    }

    throw new LineLoreError(
      LineLoreErrorCode.GIT_COMMAND_FAILED,
      `git pipe failed: ${error instanceof Error ? error.message : String(error)}`,
      { command: 'git', args: pipeArgs, cwd },
    );
  }
}

export async function shellExec(
  command: string,
  args: string[],
  options?: GitExecOptions,
): Promise<GitExecResult> {
  return execCommand(
    command,
    args,
    options,
    LineLoreErrorCode.API_REQUEST_FAILED,
  );
}
