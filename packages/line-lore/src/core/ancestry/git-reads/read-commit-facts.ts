import { gitExec } from '../../../git/index.js';
import type { GitExecOptions } from '../../../types/index.js';

import { FIELD_SEPARATOR } from './field-separator.js';

/** What `git log -1` reports about one commit. */
export interface CommitFacts {
  parents: string[];
  subject: string;
  committerName: string;
  committerEmail: string;
}

/**
 * Read parents, subject and committer of one commit with a single git process.
 *
 * @param sha - commit to read
 * @param options - git working directory and timeout
 * @returns the facts, or null when git fails or prints nothing
 */
export async function readCommitFacts(
  sha: string,
  options?: GitExecOptions,
): Promise<CommitFacts | null> {
  try {
    const result = await gitExec(
      ['log', '-1', '--no-show-signature', '--format=%P%x1f%s%x1f%cn%x1f%ce', sha],
      { cwd: options?.cwd, timeout: options?.timeout ?? 5_000 },
    );
    if (!result.stdout) return null;
    const [parents = '', subject = '', name = '', email = ''] =
      result.stdout.split(FIELD_SEPARATOR);
    return {
      parents: parents ? parents.split(' ') : [],
      subject,
      committerName: name,
      committerEmail: email,
    };
  } catch {
    return null;
  }
}
