/** Display formatting. Money values are in US$ millions, as in the Forbes feed. */
export const fmtMoney = (m: number | null | undefined) => {
  // m is $ millions
  if (m == null || isNaN(m)) return "–";
  const abs = Math.abs(m);
  const sign = m < 0 ? "-" : "";
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}T`;
  if (abs >= 1000) return `${sign}$${(abs / 1000).toFixed(abs >= 100000 ? 0 : 1)}B`;
  return `${sign}$${abs.toFixed(0)}M`;
};
export const fmtDelta = (m: number | null | undefined) => (m == null || isNaN(m) ? "–" : (m >= 0 ? "+" : "") + fmtMoney(m));
export const fmtPct = (p: number | null | undefined) => (p == null || isNaN(p) ? "–" : `${p >= 0 ? "+" : ""}${p.toFixed(2)}%`);
export const cls = (v: number | null | undefined) => (v != null && v > 0 ? "pos" : v != null && v < 0 ? "neg" : "");

export const fmtOneIn = (n: number) => {
  if (!isFinite(n) || n <= 0) return "–";
  if (n >= 1e9) return `1 in ${(n / 1e9).toFixed(1)} billion`;
  if (n >= 1e6) return `1 in ${(n / 1e6).toFixed(1)} million`;
  return `1 in ${Math.round(n).toLocaleString()}`;
};

export const fmtTimes = (x: number) => (x >= 10 ? Math.round(x).toLocaleString() : x >= 1 ? x.toFixed(1) : x.toFixed(2));
