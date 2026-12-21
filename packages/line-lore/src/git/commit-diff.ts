/**
 * Builds the `git` arguments that print the diff one commit introduced,
 * measured against its first parent.
 *
 * A root commit yields its creation diff and a merge commit yields the diff
 * against its first parent, which `<sha>^..<sha>` cannot express for roots.
 *
 * @param sha - Commit to show.
 * @param paths - Optional pathspecs that limit the diff; empty means all files.
 * @returns Argument list for `gitExec` or `gitPipe`.
 */
export function commitDiffArgs(sha: string, paths: string[] = []): string[] {
  return ['show', '--format=', '-m', '--first-parent', sha, '--', ...paths];
}
