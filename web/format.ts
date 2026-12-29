/** Display formatting. Money values are in US$ millions, as in the Forbes feed. */
export const fmtMoney = (m: number | null | undefined) => {
  // m is $ millions
  if (m == null || isNaN(m)) return "–";
  const abs = Math.abs(m);
  const sign = m < 0 && abs >= 0.5 ? "-" : "";
  // thresholds sit where rounding would otherwise print "$1000M" or "$1000B"
  if (abs >= 999_500) return `${sign}$${(abs / 1e6).toFixed(2)}T`;
  if (abs >= 999.5) return `${sign}$${(abs / 1000).toFixed(abs >= 99_950 ? 0 : 1)}B`;
  return `${sign}$${abs.toFixed(0)}M`;
};
export const fmtAxisMoney = (m: number) => (m === 0 ? "$0" : fmtMoney(m));
export const fmtDelta = (m: number | null | undefined) => (m == null || isNaN(m) ? "–" : (m >= 0 ? "+" : "") + fmtMoney(m));
export const fmtPct = (p: number | null | undefined) => (p == null || isNaN(p) ? "–" : `${p >= 0 ? "+" : ""}${p.toFixed(2)}%`);
export const cls = (v: number | null | undefined) => (v != null && v > 0 ? "pos" : v != null && v < 0 ? "neg" : "");

const fmtCount = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
export const fmtPeople = (n: number) => fmtCount(n, "person", "people");
export const fmtBillionaires = (n: number) => fmtCount(n, "billionaire", "billionaires");

export const fmtOneIn = (n: number) => {
  if (!isFinite(n) || n <= 0) return "–";
  if (n >= 1e9) return `1 in ${(n / 1e9).toFixed(1)} billion`;
  if (n >= 1e6) return `1 in ${(n / 1e6).toFixed(1)} million`;
  return `1 in ${Math.round(n).toLocaleString()}`;
};

export const fmtTimes = (x: number) => (x >= 10 ? Math.round(x).toLocaleString() : x >= 1 ? x.toFixed(1) : x.toFixed(2));

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
/** Escape feed text (names, countries, industries) before it goes into an HTML template. */
export const esc = (text: string) => text.replace(/[&<>"']/g, (c) => ENTITIES[c]);

/** Lowercase without accents, so searching "francois" finds "François". */
export const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Completed years between a birth date and now, both read as UTC calendar dates. */
export function ageOn(birthDate: number, now = Date.now()): number {
  const birth = new Date(birthDate), today = new Date(now);
  const beforeBirthday = today.getUTCMonth() < birth.getUTCMonth()
    || (today.getUTCMonth() === birth.getUTCMonth() && today.getUTCDate() < birth.getUTCDate());
  return today.getUTCFullYear() - birth.getUTCFullYear() - (beforeBirthday ? 1 : 0);
}
