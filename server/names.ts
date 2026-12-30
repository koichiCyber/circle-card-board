import { INVESTIGATORS } from '../src/types';
import { NAME_MAX } from '../src/net/protocol';

/** Matched anywhere in a name. Shorter words are matched whole, so "Cassandra" is fine. */
const ANYWHERE = ['fuck', 'nigg', 'faggot', 'hitler', 'cunt', 'rapist', 'whore', 'bitch', 'nazi', 'pussy'];
const WHOLE = ['ass', 'fag', 'cum', 'cock', 'dick', 'shit', 'slut', 'rape', 'kkk', 'tit', 'tits', 'coon', 'spic', 'kike'];
const LOOKALIKES: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't' };

/** A safe name nobody else at the table has, the bots' own names included. */
export function cleanName(raw: unknown, taken: readonly string[]): string {
  let name = String(raw ?? '')
    .normalize('NFKC')
    .replace(/[^\p{L}\p{M}\p{N} .'-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  name = [...name].slice(0, NAME_MAX).join('').trim();
  const plain = name.toLowerCase().replace(/[013457]/g, (d) => LOOKALIKES[d]);
  const squeezed = plain.replace(/[^\p{L}]/gu, '');
  const words = plain.split(/[^\p{L}]+/u);
  if (
    !/[\p{L}\p{N}]/u.test(name) ||
    ANYWHERE.some((w) => squeezed.includes(w)) ||
    WHOLE.some((w) => words.includes(w) || squeezed === w)
  ) {
    name = 'Guest';
  }
  const used = new Set([...taken, ...INVESTIGATORS.map((p) => p.name)].map((x) => x.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  for (let i = 2; ; i++) {
    const suffix = ` ${i}`;
    const next = [...name].slice(0, NAME_MAX - suffix.length).join('').trim() + suffix;
    if (!used.has(next.toLowerCase())) return next;
  }
}
