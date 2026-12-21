/**
 * Removes the user info from an authority.
 *
 * @param authority - Text of the form `[userinfo@]host[:port]`.
 * @returns The authority after the last `@`, or the input when it has none.
 */
export function stripUserInfo(authority: string): string {
  return authority.slice(authority.lastIndexOf('@') + 1);
}
