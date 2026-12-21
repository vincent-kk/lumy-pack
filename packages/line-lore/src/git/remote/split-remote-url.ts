import type { SplitRemoteUrl } from './split-remote-url-result.js';
import { splitScpForm } from './split-scp-form.js';
import { stripUserInfo } from './strip-user-info.js';

const URL_SCHEMES = new Set([
  'ssh',
  'git',
  'http',
  'https',
  'git+ssh',
  'ssh+git',
]);

function splitUrlForm(scheme: string, rest: string): SplitRemoteUrl | null {
  const slash = rest.indexOf('/');
  if (!URL_SCHEMES.has(scheme.toLowerCase()) || slash < 0) return null;
  const host = stripUserInfo(rest.slice(0, slash)).replace(/:\d*$/, '');
  return { host: host.toLowerCase(), path: rest.slice(slash + 1) };
}

/**
 * Splits a remote URL into host and path for the URL form
 * `<scheme>://[userinfo@]host[:port]/path` and the scp form `[user@]host:path`.
 *
 * @param url - Remote URL as printed by `git remote get-url`.
 * @returns The host and path, or `null` for query/fragment URLs, local paths,
 *   `file://`, unsupported schemes, an empty host, and a path holding `@`
 *   (an unencoded `/` in a password would otherwise move it into the path).
 */
export function splitRemoteUrl(url: string): SplitRemoteUrl | null {
  if (/[?#]/.test(url)) return null;
  const urlForm = /^([a-z][a-z0-9+.-]*):\/\/(.*)$/i.exec(url);
  const parts = urlForm
    ? splitUrlForm(urlForm[1], urlForm[2])
    : splitScpForm(url);
  return parts && parts.host !== '' && !parts.path.includes('@')
    ? parts
    : null;
}
