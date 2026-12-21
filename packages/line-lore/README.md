# @lumy-pack/line-lore

Trace code lines to their originating Pull Requests via deterministic git blame analysis and platform APIs.

## Features

- **Line-to-PR tracing**: Reverse-trace any code line to its source PR in seconds
- **4-stage pipeline**: Blame → Cosmetic detection → Ancestry traversal → PR lookup
- **PR/Issue graph traversal**: Explore relationships between PRs and issues with edges
- **Multi-platform support**: GitHub, GitHub Enterprise, GitLab, and GitLab self-hosted
- **Operating levels**: Graceful degradation from offline (Level 0) to full API access (Level 2)
- **Dual deployment**: Use as CLI tool or import as a programmatic library
- **Smart caching**: Built-in caching for git operations and API responses

## Installation

```bash
npm install @lumy-pack/line-lore
# or
yarn add @lumy-pack/line-lore
```

## Quick Start

### CLI Usage

```bash
# Trace a single line to its originating PR
npx @lumy-pack/line-lore trace src/auth.ts -L 42

# Trace the last meaningful change to a line
npx @lumy-pack/line-lore trace src/auth.ts -L 42 --mode change

# Trace a line range
npx @lumy-pack/line-lore trace src/config.ts -L 10,50

# Deep trace with squash PR exploration
npx @lumy-pack/line-lore trace src/auth.ts -L 42 --deep

# Traverse PR-to-issues graph
npx @lumy-pack/line-lore graph pr 42 --depth 2

# Check system health
npx @lumy-pack/line-lore health

# Return cached results only (no API calls)
npx @lumy-pack/line-lore trace src/auth.ts -L 42 --cache-only

# Clear caches
npx @lumy-pack/line-lore cache clear

# Output as JSON
npx @lumy-pack/line-lore trace src/auth.ts -L 42 --output json

# Output for LLM consumption
npx @lumy-pack/line-lore trace src/auth.ts -L 42 --output llm

# Suppress formatting, return data only
npx @lumy-pack/line-lore trace src/auth.ts -L 42 --quiet
```

### Programmatic API

```typescript
import { trace, graph, health, clearCache } from '@lumy-pack/line-lore';

// Trace a line to its originating PR (default mode)
const originResult = await trace({
  file: 'src/auth.ts',
  line: 42,
});

// Trace the last meaningful change to a line
const changeResult = await trace({
  file: 'src/auth.ts',
  line: 42,
  mode: 'change',
});

// Find the PR node
const prNode = originResult.nodes.find(n => n.type === 'pull_request');
if (prNode) {
  console.log(`PR #${prNode.prNumber}: ${prNode.prTitle}`);
}

// Traverse PR → issue graph
const graphResult = await graph({ type: 'pr', number: 42, depth: 1 });
for (const node of graphResult.nodes) {
  if (node.type === 'issue') {
    console.log(`Issue #${node.issueNumber}: ${node.issueTitle}`);
  }
}

// Check system readiness
const report = await health();
console.log(`Operating Level: ${report.operatingLevel}`);
console.log(`Git version: ${report.gitVersion}`);
```

## How It Works

@lumy-pack/line-lore executes a deterministic pipeline with two trace modes:

1. **Line → Commit (Blame)**:
   - `origin`: `git blame -w -C -C -M` — follows copy/move history across renames; whitespace-only changes ignored
   - `change`: `git blame -w` — finds the last meaningful local change; ignores whitespace but does **not** track renames/copies, so a rename commit itself is attributed as the change
2. **Cosmetic Detection**: AST structural comparison to skip formatting-only changes
3. **Commit → Merge Commit**: Ancestry-path traversal + patch-id matching to resolve merge commits
4. **Merge Commit → PR**: Commit message parsing + platform API lookup (filters unmerged PRs)

No ML or heuristics — results are always reproducible.

### PR Lookup Algorithm

Once a commit is identified, line-lore resolves it to a PR using a **cost-ascending sequential fallback chain**. Each strategy is tried in order; the first success returns immediately.

```
lookupPR(commitSha)
  │
  ▼
Strategy 1 — Cache ─────────────────── cost: O(1), instant
  │ ShardedCache<PRInfo> lookup by SHA
  │ hit? → return cached PRInfo
  │ miss + --cache-only? → return null (skip all fallbacks)
  ▼
Strategy 2 — Platform API ──────────── cost: 1 HTTP request
  │ gh api repos/{owner}/{repo}/commits/{sha}/pulls
  │ Filter: merged PRs only (mergedAt != null)
  │ found? → return PRInfo
  ▼
Strategy 3 — Local rules (L3g) ─────── cost: 1-4 git processes
  │ Read the commit's parents, subject, committer (1 git log)
  │ L1   subject ends with (#N) and committer is GitHub <noreply@github.com>
  │      → N (exact); stop here
  │ Base: refs/remotes/<remote>/HEAD if it contains the commit, else HEAD
  │ One `git log --ancestry-path <sha>..<base>` → in-memory graph:
  │ L1m  subject is "Merge pull request #N from <owner>/…"
  │      → N (owner must match the remote owner when the commit is off
  │        the base's first-parent chain)
  │ L2r-o commit off the chain → walk from the merge that brought it in
  │      down to the innermost merge; inner "from <owner>/" merges of
  │      another owner are refused; numbered via
  │        /Merge pull request #(\d+)/, /\(#(\d+)\)\s*$/,
  │        /See merge request ...!(\d+)$/, /Merged PR (\d+):/
  │      unnumbered merges: ask the API for the merge commit (max 10)
  │ Fallback: unconfirmed (#N) → refused own number → innermost
  │      refused number (heuristic)
  │ found? → return PRInfo
  ▼
Strategy 4 — Patch-ID matching ─────── cost: streaming 500+ commits
  │ Compute target: git show --root --format= -m --first-parent sha | git patch-id --stable
  │ Batch scan:     git log -500 -p HEAD | git patch-id --stable
  │                 (--deep mode: 2000 commits)
  │ Find candidate with same patch-id but different SHA
  │ match? → lookupPR(matchedSha) recursively
  ▼
All failed → null
```

**Why this order?** Direct API lookup is the strongest Level 2 signal, so it runs before local ancestry heuristics. Local rules are still cheaper than patch-id scanning and resolve most merge-based workflows without diff streaming. At Level 2, when several merged PRs contain a commit, the earliest-merged PR is returned, whatever branch is checked out; without the API, the local rules return the PR on the `refs/remotes/<remote>/HEAD` chain, which can differ.

**Patch-ID explained**: `git patch-id --stable` generates a content-based hash from a commit's diff, ignoring all metadata (author, date, message). When a commit is rebased, its SHA changes but the patch-id stays the same — enabling deterministic matching of rebased commits.

## Understanding the Output

### TraceNode — the core unit of output

Every `trace()` call returns a `nodes` array. Each node represents one step in the ancestry chain from the code line back to its PR. Nodes are ordered from most recent (the line's direct commit) to most distant (the PR or issue).

```typescript
interface TraceNode {
  type: TraceNodeType;         // What this node represents
  sha?: string;                // Git commit hash (40 chars)
  trackingMethod: TrackingMethod;  // How this node was discovered
  confidence: Confidence;      // How reliable this result is
  prNumber?: number;           // PR/MR number (only on pull_request nodes)
  prUrl?: string;              // Full URL to PR (only with Level 2 API access)
  prTitle?: string;            // PR title (only with Level 2 API access)
  mergedAt?: string;           // When the PR was merged (ISO 8601)
  patchId?: string;            // Git patch-id (only on rebased_commit nodes)
  note?: string;               // Additional context (e.g., "Cosmetic change: whitespace")
  issueNumber?: number;        // Issue number (only on issue nodes)
  issueUrl?: string;           // Issue URL
  issueTitle?: string;         // Issue title
  issueState?: 'open' | 'closed';
  issueLabels?: string[];
}
```

### Node types

| Type | Symbol | Meaning | When it appears |
|------|--------|---------|-----------------|
| `original_commit` | `●` | The commit selected by the active trace mode | Always (at least one) |
| `cosmetic_commit` | `○` | A formatting-only change (whitespace, imports) | When AST detects no logic change |
| `merge_commit` | `◆` | The merge commit on the base branch | Merge-based workflows |
| `rebased_commit` | `◇` | A rebased version of the original commit | Rebase workflows with patch-id match |
| `pull_request` | `▸` | The PR/MR that introduced this change | When PR is found (Level 1 or 2) |
| `issue` | `▹` | A linked issue from the PR | When `--graph-depth >= 1` with Level 2 |

### Tracking methods

| Method | Stage | Meaning |
|--------|-------|---------|
| `blame-CMw` | 1 | Found via `git blame -C -C -M -w` |
| `ast-signature` | 1-B | Found via AST structural comparison |
| `message-parse` | 3 | PR number extracted from merge commit message (e.g., `Merge pull request #42`) |
| `ancestry-path` | 3 | Found via the merge chain of `git log --ancestry-path` |
| `patch-id` | 3 | Matched via `git patch-id` (rebase detection) |
| `api` | 4 | Found via GitHub/GitLab REST API |
| `issue-link` | 4+ | Found via PR-to-issue link in API |

### Confidence levels

| Level | Meaning |
|-------|---------|
| `exact` | Deterministic match (blame, API lookup, GitHub-committed `(#N)` squash commit, `Merge pull request` subject on the base's first-parent chain) |
| `structural` | Structural inference: AST structure match, or the innermost merge that brought the commit in |
| `heuristic` | Best-effort match (outer merge, unconfirmed `(#N)`, owner-refused number, patch-id) |

### Output examples

**Typical merge workflow (Level 2):**
```
● Commit a1b2c3d [exact] via blame-CMw
▸ PR #42 feat: add authentication
  └─ https://github.com/org/repo/pull/42
```

**Last meaningful change mode (`--mode change`):**
```
● Commit e4f5a6b [exact] via blame
▸ PR #55 refactor: update validation logic
  └─ https://github.com/org/repo/pull/55
```

**Squash merge (Level 2):**
```
● Commit e4f5a6b [exact] via blame-CMw
▸ PR #55 refactor: user service
  └─ https://github.com/org/repo/pull/55
```

**Cosmetic change detected (AST enabled):**
```
○ Cosmetic d7e8f9a [exact] Cosmetic change: whitespace-only
● Commit b2c3d4e [structural] via ast-signature
▸ PR #31 feat: original logic
  └─ https://github.com/org/repo/pull/31
```

**Level 0 (offline — no platform CLI):**
```
● Commit a1b2c3d [exact] via blame-CMw

⚠ Could not detect platform. Running in Level 0 (git only).
```

**Level 1 (CLI found, not authenticated):**
```
● Commit a1b2c3d [exact] via blame-CMw
▸ PR #42 [heuristic] via message-parse

⚠ Platform CLI not authenticated. Running in Level 1 (local only).
```

**JSON output (`--output json`):**
```json
{
  "nodes": [
    {
      "type": "original_commit",
      "sha": "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0",
      "trackingMethod": "blame-CMw",
      "confidence": "exact"
    },
    {
      "type": "pull_request",
      "sha": "f0e1d2c3b4a5f6e7d8c9b0a1f2e3d4c5b6a7f8e9",
      "trackingMethod": "api",
      "confidence": "exact",
      "prNumber": 42,
      "prUrl": "https://github.com/org/repo/pull/42",
      "prTitle": "feat: add authentication",
      "mergedAt": "2025-03-15T10:30:00Z"
    }
  ],
  "operatingLevel": 2,
  "featureFlags": {
    "astDiff": true,
    "deepTrace": false,
    "commitGraph": false,
    "graphql": true
  },
  "warnings": []
}
```

**Quiet mode (`--quiet`):**
```
42
```
Returns just the PR number. If no PR is found, returns the short commit SHA (e.g., `a1b2c3d`).

### How to interpret results

| What you see | What it means |
|--------------|---------------|
| Only `original_commit` | The commit was found but no PR could be linked (direct push, or Level 0) |
| `original_commit` + `pull_request` | Successfully traced line → commit → PR |
| `cosmetic_commit` + `original_commit` + `pull_request` | Line was reformatted; AST traced back to the real logic change |
| `prUrl` is empty | PR was found via message parsing (Level 1) but no API details available |
| `warnings` array has entries | Some features are degraded — check `operatingLevel` |
| `operatingLevel: 0` | No platform CLI — only git blame results available |
| `operatingLevel: 1` | CLI found but not authenticated — PR lookup via merge message only |
| `operatingLevel: 2` | Full API access — most accurate results |

## Operating Levels

| Level | Requirements | What works | What doesn't |
|-------|-------------|------------|--------------|
| **0** | Git only | Blame, AST diff | PR lookup, issue graph |
| **1** | `gh`/`glab` CLI installed | Blame, AST diff, PR via merge message | API-based PR lookup, issue graph, deep trace |
| **2** | `gh`/`glab` CLI authenticated | Everything | — |

Run `line-lore health` to check your current level:
```bash
npx @lumy-pack/line-lore health
```

### Upgrading your level

```bash
# Level 0 → 1: Install the CLI
brew install gh        # GitHub
brew install glab      # GitLab

# Level 1 → 2: Authenticate
gh auth login          # GitHub
glab auth login        # GitLab

# GitHub Enterprise: authenticate with your hostname
gh auth login --hostname git.corp.com
```

## Platform Support

- GitHub.com
- GitHub Enterprise Server
- GitLab.com
- GitLab Self-Hosted

Platform is auto-detected from your git remote URL (`https://`, `ssh://`, and scp-style `user@host:owner/repo`). User names, passwords, tokens, and ports in the URL are never kept; URLs containing `?` or `#` are rejected. Detection order:

1. `github.com` → GitHub, `gitlab.com` → GitLab (case-insensitive).
2. Git config `line-lore.<host>.platform`, one of `github`, `github-enterprise`, `gitlab`, `gitlab-self-hosted`. Write the host in lowercase; git matches this part case-sensitively.
3. A host label starting with `gitlab` (for example `gitlab.example.com`) → GitLab self-hosted.
4. Any other host → GitHub Enterprise.

```bash
# A self-hosted GitLab whose host name does not contain "gitlab"
git config --global line-lore.code.example.com.platform gitlab-self-hosted
```

No `gh` or `glab` process runs before the platform is decided. When the API gives no PR URL (for example at Level 1), line-lore builds it from the remote: `https://<host>/<owner>/<repo>/pull/<n>`, or `/-/merge_requests/<n>` for GitLab.

## Programmatic API Reference

All functions are exported from the package root:

```typescript
import { trace, graph, health, clearCache, LineLoreError } from '@lumy-pack/line-lore';
```

### `trace(options): Promise<TraceFullResult>`

Trace a code line to its originating or last-change PR, depending on the selected mode.

**Options (`TraceOptions`):**

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `file` | `string` | yes | — | Path to the file |
| `line` | `number` | yes | — | Starting line number (1-indexed) |
| `endLine` | `number` | no | — | Ending line for range queries |
| `remote` | `string` | no | `'origin'` | Git remote name |
| `mode` | `'origin' \| 'change'` | no | `'origin'` | `origin` uses `git blame -w -C -C -M` (follows copy/move history across renames), `change` uses `git blame -w` (finds the last meaningful local change, ignoring whitespace but not copy/move) |
| `deep` | `boolean` | no | `false` | Expand patch-id scan range (500→2000), continue search after merge commit match |
| `noAst` | `boolean` | no | `false` | Disable AST analysis |
| `noCache` | `boolean` | no | `false` | Disable cache reads and writes |
| `cacheOnly` | `boolean` | no | `false` | Return cached results only — skip API calls, ancestry traversal, and patch-id scan. If both `cacheOnly` and `noCache` are set, `cacheOnly` takes precedence (cache reads remain enabled) and a warning is emitted. |

**Returns (`TraceFullResult`):**

```typescript
{
  nodes: TraceNode[];           // Ancestry chain (commits → PRs → issues)
  operatingLevel: 0 | 1 | 2;   // Current capability level
  featureFlags: FeatureFlags;   // Which features are active
  warnings: string[];           // Degradation notices
}
```

**Example — extracting PR info:**

```typescript
const result = await trace({ file: 'src/auth.ts', line: 42 });

// Find the PR
const prNode = result.nodes.find(n => n.type === 'pull_request');
if (prNode) {
  console.log(`PR #${prNode.prNumber}: ${prNode.prTitle}`);
  console.log(`URL: ${prNode.prUrl}`);       // only at Level 2
  console.log(`Merged: ${prNode.mergedAt}`);  // only at Level 2
} else {
  const commit = result.nodes.find(n => n.type === 'original_commit');
  console.log(`Direct commit: ${commit?.sha}`);
}

// Check degradation
if (result.operatingLevel < 2) {
  console.warn('Limited results:', result.warnings);
}
```

**Example — trace a line range:**

```typescript
const result = await trace({
  file: 'src/config.ts',
  line: 10,
  endLine: 50,
  mode: 'origin',
  deep: true,    // search harder for squash merges
  noCache: true, // skip cache for fresh results
});
```

### `graph(options): Promise<GraphResult>`

Traverse the PR/issue relationship graph. Requires Level 2 (authenticated CLI).

**Options (`GraphOptions`):**

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `type` | `'pr' \| 'issue'` | yes | — | Starting node type |
| `number` | `number` | yes | — | PR or issue number |
| `depth` | `number` | no | `2` | Traversal depth |
| `remote` | `string` | no | `'origin'` | Git remote name |
| `cwd` | `string` | no | process working directory | Repository directory used for platform detection and every git/gh call |

**Returns (`GraphResult`):**

```typescript
{
  nodes: TraceNode[];  // All discovered nodes (PRs + issues)
  edges: Array<{       // Relationships between nodes
    from: string;      // Source node identifier
    to: string;        // Target node identifier
    relation: string;  // Relationship type (e.g., "closes", "references")
  }>;
}
```

**Example — find issues linked to a PR:**

```typescript
const result = await graph({ type: 'pr', number: 42, depth: 1 });

const issues = result.nodes.filter(n => n.type === 'issue');
for (const issue of issues) {
  console.log(`#${issue.issueNumber} [${issue.issueState}]: ${issue.issueTitle}`);
  console.log(`  Labels: ${issue.issueLabels?.join(', ')}`);
}

// Inspect edges for relationship details
for (const edge of result.edges) {
  console.log(`${edge.from} -[${edge.relation}]-> ${edge.to}`);
}
```

**Example — build a dependency map from an issue:**

```typescript
const result = await graph({ type: 'issue', number: 100, depth: 2 });

const prs = result.nodes.filter(n => n.type === 'pull_request');
console.log(`${prs.length} PRs linked to issue #100`);
```

### `health(options?): Promise<HealthReport & { operatingLevel }>`

Check system readiness: git version, platform CLI status, authentication.

**Options:**

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `cwd` | `string` | no | process cwd | Working directory |

**Returns:**

```typescript
{
  gitVersion: string;          // e.g., "2.43.0"
  commitGraph: boolean;        // commit-graph file detected
  bloomFilter: boolean;        // bloom filter support available
  hints: string[];             // optimization suggestions
  operatingLevel: 0 | 1 | 2;  // current capability level
}
```

**Example — pre-flight check before batch processing:**

```typescript
const report = await health();

if (report.operatingLevel < 2) {
  console.error('Full API access required. Run: gh auth login');
  process.exit(1);
}

if (!report.bloomFilter) {
  console.warn('Consider running: git commit-graph write --reachable');
}
```

### `clearCache(): Promise<void>`

Clear PR lookup and patch-id caches.

```typescript
await clearCache();
```

### `traverseIssueGraph(adapter, startType, startNumber, options?)`

Low-level graph traversal that requires a `PlatformAdapter` instance. Prefer `graph()` unless you need to control adapter creation.

## Programmatic Usage Patterns

### VSCode Extension Integration

```typescript
import { trace } from '@lumy-pack/line-lore';

async function getPRForActiveLine(filePath: string, lineNumber: number) {
  const result = await trace({ file: filePath, line: lineNumber });

  const pr = result.nodes.find(n => n.type === 'pull_request');
  if (pr?.prUrl) {
    return { number: pr.prNumber, title: pr.prTitle, url: pr.prUrl };
  }

  return null;
}
```

### CI Pipeline — PR Impact Analysis

```typescript
import { trace, graph } from '@lumy-pack/line-lore';

async function analyzeChangedLines(file: string, lines: number[]) {
  const prs = new Map<number, { title: string; issues: string[] }>();

  for (const line of lines) {
    const result = await trace({ file, line });
    const pr = result.nodes.find(n => n.type === 'pull_request');

    if (pr?.prNumber && !prs.has(pr.prNumber)) {
      const graphResult = await graph({
        type: 'pr',
        number: pr.prNumber,
        depth: 1,
      });

      const issues = graphResult.nodes
        .filter(n => n.type === 'issue')
        .map(n => `#${n.issueNumber}`);

      prs.set(pr.prNumber, { title: pr.prTitle ?? '', issues });
    }
  }

  return prs;
}
```

### Cache-Only Lookups

Use `cacheOnly` to instantly return previously cached PR data without any API calls or git operations beyond blame. Ideal for IDE integrations and repeated lookups where speed matters more than freshness.

```typescript
import { trace } from '@lumy-pack/line-lore';

async function getCachedPR(filePath: string, lineNumber: number) {
  const result = await trace({
    file: filePath,
    line: lineNumber,
    cacheOnly: true, // return cached data only, never fetch
  });

  const pr = result.nodes.find(n => n.type === 'pull_request');
  if (pr) {
    return { number: pr.prNumber, url: pr.prUrl };
  }

  // Cache miss — no PR data available without fetching
  return null;
}
```

### Batch Processing with Cache Control

```typescript
import { trace, clearCache } from '@lumy-pack/line-lore';

async function batchTrace(entries: Array<{ file: string; line: number }>) {
  // Clear stale cache before batch run
  await clearCache();

  const results = [];
  for (const entry of entries) {
    const result = await trace({
      file: entry.file,
      line: entry.line,
      // Cache is enabled by default — subsequent lookups for the same
      // PR will be fast
    });
    results.push({ ...entry, result });
  }

  return results;
}
```

## Exported Types

All types are re-exported from the package root for TypeScript consumers:

```typescript
import type {
  // Core result types
  TraceNode,
  TraceFullResult,
  GraphResult,
  GraphOptions,
  TraceOptions,
  HealthReport,
  FeatureFlags,

  // Node classification
  TraceNodeType,     // 'original_commit' | 'cosmetic_commit' | ...
  TrackingMethod,    // 'blame-CMw' | 'ast-signature' | ...
  Confidence,        // 'exact' | 'structural' | 'heuristic'
  OperatingLevel,    // 0 | 1 | 2

  // Platform types
  PlatformType,      // 'github' | 'github-enterprise' | ...
  PlatformAdapter,
  AuthStatus,
  PRInfo,
  IssueInfo,
  RateLimitInfo,

  // Graph traversal
  GraphTraversalOptions,
} from '@lumy-pack/line-lore';
```

## CLI Reference

| Command | Purpose |
|---------|---------|
| `npx @lumy-pack/line-lore trace <file>` | Trace a line to its origin or last-change PR |
| `-L, --line <num>` | Starting line (required) |
| `--mode <origin\|change>` | Choose between content origin and last meaningful change |
| `--end-line <num>` | Ending line for range |
| `--deep` | Deep trace (squash merges) |
| `--output <format>` | Output as json, llm, or human |
| `--cache-only` | Return cached results only (no API calls) |
| `--quiet` | Suppress formatting |
| `npx @lumy-pack/line-lore health` | Check system health |
| `npx @lumy-pack/line-lore graph pr <num>` | Show issues linked to a PR |
| `npx @lumy-pack/line-lore graph issue <num>` | Show PRs linked to an issue |
| `--depth <num>` | Graph traversal depth |
| `npx @lumy-pack/line-lore cache clear` | Clear caches |

## Error Handling

Errors are typed via `LineLoreError` with specific error codes:

```typescript
import { trace, LineLoreError } from '@lumy-pack/line-lore';

try {
  await trace({ file: 'src/auth.ts', line: 42 });
} catch (error) {
  if (error instanceof LineLoreError) {
    console.error(error.code);     // e.g., 'FILE_NOT_FOUND'
    console.error(error.message);
    console.error(error.context);  // additional metadata
  }
}
```

Common error codes:

| Code | Meaning |
|------|---------|
| `NOT_GIT_REPO` | Not in a git repository |
| `FILE_NOT_FOUND` | File does not exist |
| `INVALID_LINE` | Line number out of range |
| `GIT_BLAME_FAILED` | Git blame execution failed |
| `PR_NOT_FOUND` | PR not found for commit |
| `CLI_NOT_AUTHENTICATED` | Platform CLI not authenticated |
| `API_RATE_LIMITED` | Platform API rate limit exceeded |
| `API_REQUEST_FAILED` | Platform API request failed |
| `GIT_COMMAND_FAILED` | Git command execution failed |
| `GIT_TIMEOUT` | Git command timed out |

## Requirements

- Node.js >= 20
- Git >= 2.27
- Optional: `gh` CLI >= 2.0 (for GitHub API)
- Optional: `glab` CLI >= 1.30 (for GitLab API)

## License

MIT
