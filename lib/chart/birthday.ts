/** The birthday as [year, month 1–12, day], however the chart stored it: 1994-05-20, 5/20/1994, May 20, 1994… Null if it can't be read. */
export function readBirthDate(text: string): [number, number, number] | null {
  const s = text.trim(), good = (y: number, m: number, d: number): [number, number, number] | null => (y > 1800 && y < 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? [y, m, d] : null);
  let p = /^(\d{4})[-/. ](\d{1,2})[-/. ](\d{1,2})(?!\d)/.exec(s) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (p && good(+p[1], +p[2], +p[3])) return good(+p[1], +p[2], +p[3]);
  p = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4})/.exec(s) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(s);
  if (p) return +p[1] > 12 ? good(+p[3], +p[2], +p[1]) : good(+p[3], +p[1], +p[2]); // month first, as in the US, unless it can't be
  const t = s ? new Date(s) : null; // words: "May 20, 1994", "20 May 1994"
  return t && !Number.isNaN(t.getTime()) ? good(t.getFullYear(), t.getMonth() + 1, t.getDate()) : null;
}
