import type { BlameResult } from '../../../../types/index.js';

import { unquoteCPath } from '../unquote-c-path/index.js';

interface CommitInfo {
  author: string;
  authorEmail: string;
  date: string;
  isBoundary: boolean;
}

/**
 * Parses `git blame --porcelain` output into one result per blamed line.
 *
 * Porcelain prints commit info and `filename` only on a commit's first
 * appearance, so both are remembered per commit and reused for later groups.
 *
 * @param output - Raw porcelain stdout.
 * @param requestedFile - Path given to `git blame`; a line whose blamed path
 * differs from it (ignoring a leading `./`) gets `originalFile`.
 */
export function parsePorcelainOutput(
  output: string,
  requestedFile: string,
): BlameResult[] {
  const requested = requestedFile.replace(/^\.\//, '');
  const commits = new Map<string, CommitInfo>();
  const filenames = new Map<string, string>();
  const results: BlameResult[] = [];
  const lines = output.split('\n');
  let i = 0;

  while (i < lines.length) {
    const headerLine = lines[i];
    if (!headerLine || headerLine.trim() === '') {
      i++;
      continue;
    }

    const headerMatch =
      /^([0-9a-f]{40}|[\^][0-9a-f]{39})\s+(\d+)\s+(\d+)(?:\s+(\d+))?$/.exec(
        headerLine,
      );
    if (!headerMatch) {
      i++;
      continue;
    }

    let commitHash = headerMatch[1];
    const headerIsBoundary = commitHash.startsWith('^');
    const originalLine = parseInt(headerMatch[2], 10);
    const finalLine = parseInt(headerMatch[3], 10) || 0;
    if (headerIsBoundary) {
      commitHash = commitHash.slice(1).padStart(40, '0');
    }

    const headers: Record<string, string> = {};
    i++;

    while (i < lines.length && !lines[i].startsWith('\t')) {
      const line = lines[i];
      const spaceIdx = line.indexOf(' ');
      if (spaceIdx > 0) {
        const key = line.slice(0, spaceIdx);
        const value = line.slice(spaceIdx + 1);
        headers[key] = value;
      } else if (spaceIdx < 0 && line === 'boundary') {
        headers['boundary'] = '';
      }
      i++;
    }

    let lineContent = '';
    if (i < lines.length && lines[i].startsWith('\t')) {
      lineContent = lines[i].slice(1);
      i++;
    }

    let info = commits.get(commitHash);
    if (!info || 'author' in headers) {
      const authorTime = headers['author-time'];
      info = {
        author: headers['author'] ?? '',
        authorEmail: (headers['author-mail'] ?? '').replace(/^<|>$/g, ''),
        date: authorTime
          ? new Date(parseInt(authorTime, 10) * 1000).toISOString()
          : '',
        isBoundary: headerIsBoundary || 'boundary' in headers,
      };
      commits.set(commitHash, info);
    }
    if (headers['filename'] !== undefined) {
      filenames.set(commitHash, unquoteCPath(headers['filename']));
    }
    const blamedFile = filenames.get(commitHash);
    const originalFile =
      blamedFile !== undefined && blamedFile !== requested
        ? blamedFile
        : undefined;

    results.push({
      commitHash,
      author: info.author,
      authorEmail: info.authorEmail,
      date: info.date,
      lineContent,
      finalLine,
      isBoundary: info.isBoundary || headerIsBoundary,
      originalFile,
      originalLine: originalFile ? originalLine : undefined,
    });
  }

  return results;
}
