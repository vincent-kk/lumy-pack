/**
 * Removes user info and any query or fragment from a remote URL so the
 * result is safe to place in error messages and error context.
 *
 * @param url - Raw remote URL, possibly carrying credentials.
 * @returns The URL with everything up to the last `@` of the authority
 *   replaced by `***@` and the query/fragment dropped.
 */
export function redactRemoteUrl(url: string): string {
  const base = url.replace(/[?#].*$/, '');
  const scheme = /^[a-z][a-z0-9+.-]*:\/\//i.exec(base)?.[0] ?? '';
  const rest = base.slice(scheme.length);
  const slash = rest.indexOf('/');
  const at = (slash < 0 ? rest : rest.slice(0, slash)).lastIndexOf('@');
  return at < 0 ? base : `${scheme}***@${rest.slice(at + 1)}`;
}
