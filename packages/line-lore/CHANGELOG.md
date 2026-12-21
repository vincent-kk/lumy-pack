# @lumy-pack/line-lore

## 0.2.0

### Minor Changes

- [#30](https://github.com/vincent-kk/lumy-pack/pull/30) [`4a0586e`](https://github.com/vincent-kk/lumy-pack/commit/4a0586ec84394de11c91fce483c811b832b93884) Thanks [@vincent-kk](https://github.com/vincent-kk)! - Fix blame parsing, remote URL parsing, platform detection, and local PR resolution
  - Blame results keep the author, email, date, and original path on every line of a commit, not only its first line. `BlameResult.isBoundary` marks boundary commits.
  - `BlameResult.originalFile` is now the line's path in the blamed commit whenever it differs from the requested path, so lines changed before a rename get cosmetic detection on the right path. Quoted non-ASCII paths are unquoted.
  - Remote URLs drop user names, passwords, tokens, and ports; accept any scp-style user (`deploy@host:owner/repo`), `ssh://host:port/…`, trailing `/` and `.git/`, and mixed-case hosts. URLs containing `?` or `#` are rejected.
  - Hosts are detected in this order: `github.com` and `gitlab.com`, git config `line-lore.<host>.platform`, a host label starting with `gitlab` (GitLab self-hosted), then GitHub Enterprise. No `gh` call is made for a GitLab host.
  - At Level 2, when several merged PRs contain a commit, the earliest-merged PR is returned regardless of the checked-out branch. `PlatformAdapter.getPRForCommit(sha)` no longer takes a `preferredBase` option.
  - Local PR resolution confirms a `(#N)` subject only when GitHub committed it, checks the `from <owner>/` of merges off the base's first-parent chain, and takes the innermost merge that brought the commit in. When a platform adapter is available, a merge the owner check would refuse (for example one from a fork) is confirmed through `getPRForCommit` and accepted as `exact` when it is a merged PR. The base is `refs/remotes/<remote>/HEAD` when it contains the commit, otherwise `HEAD`.
  - PR nodes found through the merge chain report `structural` confidence; outer merges and unconfirmed numbers report `heuristic`. The PR cache moves to a new namespace, so earlier cached answers are not reused.
  - PR nodes found without the API carry a `prUrl` built from the remote, except numbers refused by the owner check.
  - Ancestry reads pass `--no-show-signature`, so `log.showSignature=true` no longer adds signature lines to the commit graph.
  - `GraphOptions.cwd` runs platform detection and every git and gh call in the given directory.
  - `trace()` finds the repository from the file's location, so a parent folder of the repository works as `cwd`.
  - Root commits produce a diff and a patch-id instead of failing silently.
  - A git command that times out, is killed, or exceeds the output buffer now fails instead of returning partial output as a success.
