/** Matches a GitHub merge-commit subject `Merge pull request #N from `; group 1 is the number. */
export const GITHUB_MERGE_SUBJECT = /^Merge pull request #(\d+) from /;
