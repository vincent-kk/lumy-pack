import { gitExec } from '../../../git/index.js';
import type { GitExecOptions } from '../../../types/index.js';

/**
 * Ask git whether `sha` is an ancestor of, or equal to, `ref`.
 *
 * @param sha - candidate ancestor
 * @param ref - ref to test against; may not exist
 * @param options - git working directory and timeout
 * @returns true on exit code 0; false on exit code 1, 128 (missing ref) or any git failure
 */
export async function isAncestorOrEqual(
  sha: string,
  ref: string,
  options?: GitExecOptions,
): Promise<boolean> {
  try {
    const result = await gitExec(['merge-base', '--is-ancestor', sha, ref], {
      cwd: options?.cwd,
      timeout: options?.timeout ?? 5_000,
      allowExitCodes: [1, 128],
    });
    return result.exitCode === 0;
  } catch {
    return false;
  }
}
