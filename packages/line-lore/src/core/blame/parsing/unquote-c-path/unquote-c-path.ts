const SIMPLE_ESCAPES: Record<string, number> = {
  '\\': 0x5c,
  '"': 0x22,
  t: 0x09,
  n: 0x0a,
  r: 0x0d,
  a: 0x07,
  b: 0x08,
  f: 0x0c,
  v: 0x0b,
};

/**
 * Decodes a path that git quoted in C style (as in `git blame --porcelain`
 * `filename` lines for paths with non-ASCII or special characters).
 *
 * @param value - A path, optionally wrapped in double quotes. An unquoted
 * value is returned unchanged.
 * @returns The path with `\\`, `\"`, `\t`, `\n`, `\r`, `\a`, `\b`, `\f`, `\v`
 * and three-digit octal byte escapes decoded; the bytes are read as UTF-8.
 */
export function unquoteCPath(value: string): string {
  if (value.length < 2 || !value.startsWith('"') || !value.endsWith('"')) {
    return value;
  }
  const body = value.slice(1, -1);
  const bytes: number[] = [];
  for (let i = 0; i < body.length; i++) {
    const ch = String.fromCodePoint(body.codePointAt(i) ?? 0);
    if (ch !== '\\') {
      bytes.push(...Buffer.from(ch, 'utf-8'));
      i += ch.length - 1;
      continue;
    }
    const octal = /^[0-7]{3}/.exec(body.slice(i + 1, i + 4));
    if (octal) {
      bytes.push(parseInt(octal[0], 8));
      i += 3;
    } else if (body[i + 1] in SIMPLE_ESCAPES) {
      bytes.push(SIMPLE_ESCAPES[body[i + 1]]);
      i += 1;
    } else {
      bytes.push(0x5c);
    }
  }
  return Buffer.from(bytes).toString('utf-8');
}
