/**
 * Removes user info and any query or fragment from a remote URL so the
 * result is safe to place in error messages and error context.
 *
 * @param url - Raw remote URL, possibly carrying credentials.
 * @returns The URL with everything up to the last `@` after the scheme
 *   replaced by `***@`, then the query/fragment dropped; masking first keeps
 *   a `?` or `#` inside a password from cutting it before its `@`.
 *   Over-redacting a path that holds `@` is accepted to never print a password.
 */
export function redactRemoteUrl(url: string): string {
  const scheme = /^[a-z][a-z0-9+.-]*:\/\//i.exec(url)?.[0] ?? '';
  const rest = url.slice(scheme.length);
  const at = rest.lastIndexOf('@');
  const masked = at < 0 ? url : `${scheme}***@${rest.slice(at + 1)}`;
  return masked.replace(/[?#].*$/, '');
}
