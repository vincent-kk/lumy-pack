/**
 * Extract a PR number from a commit subject.
 *
 * @param subject - commit subject
 * @param platform - restricts the GitLab pattern to GitLab platforms when given
 * @returns the PR number, or null when no known pattern matches
 */
export function extractPRFromMergeMessage(
  subject: string,
  platform?: string,
): number | null {
  // "Merge pull request #123 from ..." (GitHub merge commit)
  const ghMatch = /Merge pull request #(\d+)/.exec(subject);
  if (ghMatch) return parseInt(ghMatch[1], 10);

  // "feat: something (#123)" (squash merge convention — universal across platforms)
  const squashMatch = /\(#(\d+)\)\s*$/.exec(subject);
  if (squashMatch) return parseInt(squashMatch[1], 10);

  // "See merge request group/project!123" (GitLab merge commit)
  // Requires full "See merge request" prefix to prevent false positives
  // on commit messages ending with "!N" (e.g., "breaking change!5")
  if (!platform || platform === 'gitlab' || platform === 'gitlab-self-hosted') {
    const glMatch = /See merge request\s+\S*!(\d+)\s*$/.exec(subject);
    if (glMatch) return parseInt(glMatch[1], 10);
  }

  // "Merged PR 99: Add feature" (Azure DevOps merge commit)
  const adoMatch = /Merged PR (\d+):/.exec(subject);
  if (adoMatch) return parseInt(adoMatch[1], 10);

  return null;
}
