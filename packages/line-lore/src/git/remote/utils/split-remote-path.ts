/**
 * Splits a repository path into owner (first segment) and repo (the rest).
 *
 * @param path - Path after the host, e.g. `o/r.git/` or `group/sub/r`.
 * @returns Owner and repo with repeated `/` collapsed, surrounding `/` and a
 *   trailing `.git` removed,
 *   or `null` when fewer than two non-empty segments remain.
 */
export function splitRemotePath(
  path: string,
): { owner: string; repo: string } | null {
  const trimmed = path
    .replace(/\/{2,}/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.git$/, '');
  const slash = trimmed.indexOf('/');
  if (slash < 1) return null;
  const repo = trimmed.slice(slash + 1).replace(/\/+$/, '');
  return repo === '' ? null : { owner: trimmed.slice(0, slash), repo };
}
