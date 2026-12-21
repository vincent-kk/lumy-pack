/** Host and repository path extracted from a remote URL. */
export interface SplitRemoteUrl {
  /** Lowercased host without user info or port. */
  host: string;
  /** Path after the host, not yet trimmed or split. */
  path: string;
}
