/**
 * Removes user info and any query or fragment from a remote URL so the
 * result is safe to place in error messages and error context.
 *
 * @param url - Raw remote URL, possibly carrying credentials.
 * @returns The URL with everything up to the last `@` after the scheme
 *   replaced by `***@` and the query/fragment dropped; over-redacting a path
 *   that holds `@` is accepted to never print a password.
 */
export function redactRemoteUrl(url: string): string {
  const base = url.replace(/[?#].*$/, '');
  const scheme = /^[a-z][a-z0-9+.-]*:\/\//i.exec(base)?.[0] ?? '';
  const rest = base.slice(scheme.length);
  const at = rest.lastIndexOf('@');
  return at < 0 ? base : `${scheme}***@${rest.slice(at + 1)}`;
}
