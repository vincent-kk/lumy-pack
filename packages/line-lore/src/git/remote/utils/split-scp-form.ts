import type { SplitRemoteUrl } from './split-remote-url-result.js';
import { stripUserInfo } from './strip-user-info.js';

/**
 * Splits the scp form `[user@]host:path` into host and path.
 *
 * @param url - Remote URL without a `<scheme>://` prefix.
 * @returns The host and path, or `null` when the text before the first colon
 *   is empty or contains a `/` (a local path).
 */
export function splitScpForm(url: string): SplitRemoteUrl | null {
  const colon = url.indexOf(':');
  if (colon < 1 || url.slice(0, colon).includes('/')) return null;
  const host = stripUserInfo(url.slice(0, colon));
  return { host: host.toLowerCase(), path: url.slice(colon + 1) };
}
