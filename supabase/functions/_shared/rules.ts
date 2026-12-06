// The rulebook in code. Keep in step with points_for() in the database migration.

// a contribution counts only if it is opened and merged between these times (IST)
export const WINDOW = {
  opens: Date.parse("2027-02-01T00:00:00+05:30"),
  closes: Date.parse("2027-02-28T23:59:59+05:30"),
  freeze: Date.parse("2027-03-01T00:00:00+05:30"),
};
export const inWindow = (iso?: string | null) =>
  !!iso && Date.parse(iso) >= WINDOW.opens && Date.parse(iso) <= WINDOW.closes;
// the same window in UTC, for search queries
export const WINDOW_UTC = "2027-01-31T18:30:00Z..2027-02-28T18:29:59Z";

// Track A: from the issue label
export const LABEL_LEVEL: Record<string, number> = { easy: 1, hard: 2 };
export const pointsA = (level: number) => (level === 2 ? 8 : 4);

// Track B: org size from repo stars x PR level
const B = [[5, 10, 18], [8, 15, 25], [12, 22, 35]];
export const orgLevel = (stars: number) => (stars >= 15000 ? 3 : stars >= 2000 ? 2 : 1);
export const pointsB = (org: number, level: number) => B[org - 1][level - 1];

const DOCS = /(^|\/)(docs?|documentation)\/|\.(md|mdx|rst|txt|adoc)$|(^|\/)(license|readme|changelog|authors)[^/]*$/i;

// a suggestion only: the mentor picks the level
export function suggestLevel(lines: number | null, files: string[]) {
  if (lines == null) return 2;
  const docsOnly = files.length > 0 && files.every((f) => DOCS.test(f));
  if (docsOnly || lines < 10) return 1;
  if (lines < 100 || files.length <= 1) return 2;
  return 3;
}

export const TINY_DIFF = 5;
