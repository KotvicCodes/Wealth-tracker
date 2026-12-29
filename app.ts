/* Wealth Tracker frontend – TypeScript, no UI framework. */
import Chart from 'chart.js/auto';
import type { ChartConfiguration } from 'chart.js';
import { closestSnapshot } from './shared/history.js';
import { normalizeName, sharedNames, worthByName } from './shared/names.js';
import type { BillionairesData, History, Person, ReferenceData } from './shared/types.js';
import { C, areaData, barData, barOpts, chartDefaults, lineOpts, moneyBarOpts, type ChartKind } from './web/charts.js';
import { ageOn, cls, esc, fmtAxisMoney, fmtDelta, fmtMoney, fmtOneIn, fmtPct, fmtTimes, fold, median } from './web/format.js';
import { COUNTRY_ADULTS_M, INDUSTRY_WORKERS_M, WORLD_ADULTS_M } from './web/odds-data.js';

type Period = 'day' | 'm1' | 'm3' | 'ytd' | 'y1' | 'y3' | 'y5';
type Scope = 'all' | 'top500';
type View = 'rankings' | 'performance' | 'analysis' | 'odds';
type GroupKey = 'country' | 'industry';
interface EnrichedPerson extends Person {
  dailyChange: number | null; dailyPct: number | null;
  ytdChange: number | null; ytdPct: number | null;
  chg1y: number | null; pct1y: number | null; age: number | null;
  chg90: number | null; pct90: number | null; est90: boolean;
  searchText: string;
}
type SortKey = 'rank' | 'name' | 'country' | 'industry' | 'worth' | 'dailyChange' | 'dailyPct' | 'chg90' | 'pct90' | 'chg1y' | 'pct1y';
interface State {
  people: EnrichedPerson[]; filtered: EnrichedPerson[]; scope: Scope;
  sortKey: SortKey; sortDir: number; rendered: number;
  charts: Record<string, Chart<ChartKind>>;
  loaded: boolean; view: View; stale: Set<View>;
  period: Period; history: History; reference: ReferenceData;
  annualYears: string[]; archivedAgeDays: number | null; sharedNames: Set<string>;
}
interface Tile { label: string; value: string; cls?: string; delta?: string }
interface OddsProfile { c: string; i: string; g: string; label?: string }
const isPeriod = (value: string | undefined | null): value is Period =>
  !!value && ['day', 'm1', 'm3', 'ytd', 'y1', 'y3', 'y5'].includes(value);

// Infer form controls and canvases from the IDs used in index.html.
type SelectId = 'countryFilter' | 'industryFilter' | 'oddsCountry' | 'oddsIndustry' | 'oddsGender';
function $<T extends string>(id: T): T extends SelectId ? HTMLSelectElement : T extends 'search' ? HTMLInputElement : T extends `ch${string}` ? HTMLCanvasElement : HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as ReturnType<typeof $<T>>;
}
const state: State = {
  people: [],        // full dataset with derived metrics
  filtered: [],      // current table slice (after search/filters/scope/sort)
  scope: "all",      // "all" | "top500"
  sortKey: "rank",
  sortDir: 1,        // 1 asc, -1 desc
  rendered: 0,       // rows currently in the DOM
  charts: {},
  loaded: false,
  view: "rankings",
  // views to re-render when next shown (charts can't size in a hidden tab)
  stale: new Set<View>(["rankings", "performance", "analysis", "odds"]),
  period: loadPeriod(),
  history: {},           // the daily snapshots nearest 1M and 3M ago {date: {asOf, people: [[name, worth]]}}
  reference: {},         // weekly-refreshed population figures for the odds view
  archivedAgeDays: null,
  annualYears: [],       // served annual-list years, e.g. ["2021", ..., "2025"]
  sharedNames: new Set(), // names of several listed people, which snapshots can't tell apart
};

const CHUNK = 80;

// last selected performance period, kept across visits; defaults to 1 year
function loadPeriod(): Period {
  try {
    const p = localStorage.getItem("wt.period");
    if (isPeriod(p)) return p;
  } catch (_) {}
  return "y1";
}

/* ---------- data ---------- */
async function loadData() {
  const [resp, histResp, refResp] = await Promise.all([
    fetch("/api/billionaires"),
    fetch("/api/history").catch(() => null),
    fetch("/api/reference").catch(() => null),
  ]);
  if (!resp.ok) {
    let msg = `Server error (${resp.status})`;
    try { msg = (await resp.json()).error || msg; } catch (_) {}
    throw new Error(msg);
  }
  const data: BillionairesData = await resp.json();
  if (histResp && histResp.ok) {
    try { state.history = await histResp.json(); } catch (_) { state.history = {}; }
  }
  // weekly-refreshed population figures; {} until the first cron refresh
  if (refResp && refResp.ok) {
    try { state.reference = await refResp.json(); } catch (_) { state.reference = {}; }
  }
  // the served annual-list years advance on their own each April; the yearly
  // periods (1Y/3Y/5Y) anchor to the newest one instead of hardcoded years
  state.annualYears = (data.annualYears || []).map(String);
  if (!state.annualYears.length) state.annualYears = ["2021", "2022", "2023", "2024", "2025"];
  const latest = +state.annualYears[state.annualYears.length - 1];
  ([["y1", latest], ["y3", latest - 2], ["y5", latest - 4]] as const).forEach(([key, y]) => {
    PERIODS[key].year = String(y);
    PERIODS[key].label = `since the ${y} list`;
  });

  const now = Date.now();
  state.sharedNames = sharedNames(data.people.map((p) => p.name));
  state.people = data.people.map((p) => {
    const dailyChange = p.prevWorth != null ? p.worth - p.prevWorth : null;
    const dailyPct = p.prevWorth ? (dailyChange! / p.prevWorth) * 100 : null;
    const ytdChange = p.archivedWorth != null && (p.archivedWorth ?? 0) > 0 ? p.worth - p.archivedWorth : null;
    const ytdPct = (p.archivedWorth ?? 0) > 0 ? (ytdChange! / p.archivedWorth!) * 100 : null;
    const w1y = (p.annual || {})[PERIODS.y1.year!];
    const chg1y = w1y > 0 ? p.worth - w1y : null;
    const pct1y = w1y > 0 ? (chg1y! / w1y) * 100 : null;
    const age = p.birthDate != null ? ageOn(p.birthDate, now) : null;
    const searchText = fold([p.name, p.country, p.industry, p.source].filter(Boolean).join("\n"));
    return { ...p, dailyChange, dailyPct, ytdChange, ytdPct, chg1y, pct1y, age, chg90: null, pct90: null, est90: false, searchText };
  });
  // days since the latest annual list, used to date archivedWorth for estimates
  state.archivedAgeDays = data.archivedAsOf
    ? (now - new Date(data.archivedAsOf).getTime()) / 86400e3
    : null;
  // 3-month returns need the history/estimate helpers above, so a second pass
  state.people.forEach((p) => {
    const { chg, pct, est } = periodChange(p, "m3");
    p.chg90 = chg;
    p.pct90 = pct;
    p.est90 = est;
  });
  $("asof").textContent = `As of ${new Date(data.asOf).toLocaleString()} · ${data.count.toLocaleString()} billionaires · source: Forbes real-time list`;
  $("asof").classList.add("live");
}

/* ---------- period returns ----------
   Baselines per period: day and YTD come from the live feed, 1Y/3Y/5Y from
   past annual Forbes lists. 1M/3M prefer this app's own daily snapshots
   (data/history.json), and until ~90 days of those accumulate they fall back
   to an estimate interpolated from the latest annual list (see estimateBaseline). */
const PERIODS: Record<Period, { label: string; days?: number; year?: string }> = {
  day: { label: "today" },
  m1: { label: "past month", days: 30 },
  m3: { label: "past 3 months", days: 90 },
  ytd: { label: "since the latest annual list" },
  // y1/y3/y5 years and labels are re-anchored in loadData to the newest served
  // annual list, so they stay correct when a new list appears each April
  y1: { label: "since the 2025 list", year: "2025" },
  y3: { label: "since the 2023 list", year: "2023" },
  y5: { label: "since the 2021 list", year: "2021" },
};

// Net worths from the snapshot nearest `days` ago, by normalized name.
function snapshotBaseline(days: number) {
  const closest = closestSnapshot(state.history, days);
  return closest && worthByName(closest[1].people);
}

const snapshotCache: Partial<Record<Period, Map<string, number> | null>> = {};

// Temporary estimate of a past net worth for a short window (1M/3M): interpolate
// linearly between the latest annual list (archivedWorth, dated archivedAgeDays
// ago) and the live value. Replaced by real snapshots as daily history builds up.
function estimateBaseline(p: Person, days: number) {
  const D = state.archivedAgeDays;
  if (!((p.archivedWorth ?? 0) > 0) || !(p.worth > 0) || !(D != null && D > 0)) return null;
  const frac = Math.min(days / D, 1);
  return p.worth + (p.archivedWorth! - p.worth) * frac;
}

// Returns { base, est }: the baseline net worth for the period and whether it is
// an estimate (true only for 1M/3M served from the annual-list fallback).
function baselineWorth(p: Person, period: Period) {
  const def = PERIODS[period];
  if (period === "day") return { base: p.prevWorth, est: false };
  if (period === "ytd") return { base: (p.archivedWorth ?? 0) > 0 ? p.archivedWorth : null, est: false };
  if (def.year) { const w = (p.annual || {})[def.year]; return { base: w > 0 ? w : null, est: false }; }
  if (!(period in snapshotCache)) snapshotCache[period] = snapshotBaseline(def.days!);
  const name = normalizeName(p.name);
  const real = state.sharedNames.has(name) ? null : snapshotCache[period]?.get(name) ?? null;
  if (real != null) return { base: real, est: false };
  return { base: estimateBaseline(p, def.days!), est: true };
}

function periodChange(p: Person, period: Period) {
  const { base, est } = baselineWorth(p, period);
  if (base == null || !(base > 0)) return { chg: null, pct: null, est: false } as const;
  const chg = p.worth - base;
  return { chg, pct: (chg / base) * 100, est };
}

/* ---------- filtering & sorting ---------- */
function scoped() {
  return state.scope === "top500" ? state.people.filter((p) => p.rank != null && p.rank <= 500) : state.people;
}

function applyFilters() {
  if (!state.loaded) return;
  const q = fold($("search").value.trim());
  const country = $("countryFilter").value;
  const industry = $("industryFilter").value;
  let rows = scoped();
  if (country) rows = rows.filter((p) => p.country === country);
  if (industry) rows = rows.filter((p) => p.industry === industry);
  if (q) rows = rows.filter((p) => p.searchText.includes(q));
  const k = state.sortKey, d = state.sortDir;
  rows = rows.slice().sort((a, b) => {
    const av = a[k], bv = b[k];
    if (av == null && bv == null) return 0;
    if (av == null) return 1;
    if (bv == null) return -1;
    return (typeof av === "string" ? av.localeCompare(String(bv)) : Number(av) - Number(bv)) * d;
  });
  state.filtered = rows;
  resetTable();
}

/* ---------- table rendering (chunked) ---------- */
function resetTable() {
  $("tbody").innerHTML = "";
  state.rendered = 0;
  renderChunk();
  $("rowCount").textContent = state.filtered.length
    ? `${state.filtered.length.toLocaleString()} people`
    : "No one matches these filters.";
}

const chunkObserver = new IntersectionObserver((entries) => {
  if (entries.at(-1)!.isIntersecting && state.rendered < state.filtered.length) renderChunk();
}, { rootMargin: "600px" });

function renderChunk() {
  const rows = state.filtered;
  const end = Math.min(state.rendered + CHUNK, rows.length);
  const frag = document.createDocumentFragment();
  for (let i = state.rendered; i < end; i++) frag.appendChild(buildRow(rows[i]));
  $("tbody").appendChild(frag);
  state.rendered = end;
  // Observers only report changes, so start over: if the sentinel is still in
  // reach (tall or zoomed-out window), this loads the next chunk.
  chunkObserver.unobserve($("sentinel"));
  chunkObserver.observe($("sentinel"));
}

function buildRow(p: EnrichedPerson) {
  const tr = document.createElement("tr");

  const tdRank = document.createElement("td");
  tdRank.className = "num"; tdRank.textContent = String(p.rank ?? "–");

  const tdName = document.createElement("td");
  tdName.className = "name";
  const wrap = document.createElement("div"); wrap.className = "person";
  wrap.appendChild(avatar(p));
  const nameBox = document.createElement("div");
  // a real button makes the row reachable by keyboard; its click bubbles to the row
  const nm = document.createElement("button"); nm.type = "button"; nm.className = "person-link"; nm.textContent = p.name || "–";
  const src = document.createElement("div"); src.className = "src"; src.textContent = p.source || "";
  nameBox.append(nm, src);
  wrap.appendChild(nameBox);
  tdName.appendChild(wrap);

  const tdCountry = document.createElement("td"); tdCountry.textContent = p.country || "–";
  const tdInd = document.createElement("td"); tdInd.textContent = p.industry || "–";

  const tdWorth = document.createElement("td"); tdWorth.className = "num name"; tdWorth.textContent = fmtMoney(p.worth);
  const tdDay = document.createElement("td"); tdDay.className = `num ${cls(p.dailyChange)}`; tdDay.textContent = fmtDelta(p.dailyChange);
  const tdDayP = document.createElement("td"); tdDayP.className = `num ${cls(p.dailyPct)}`; tdDayP.textContent = fmtPct(p.dailyPct);
  const est = p.est90 ? "*" : "";
  const estTitle = p.est90 ? "Estimated from the latest annual Forbes list" : "";
  const td90 = document.createElement("td"); td90.className = `num ${cls(p.chg90)}`; td90.textContent = fmtDelta(p.chg90) + est; td90.title = estTitle;
  const td90P = document.createElement("td"); td90P.className = `num ${cls(p.pct90)}`; td90P.textContent = fmtPct(p.pct90) + est; td90P.title = estTitle;
  const td1y = document.createElement("td"); td1y.className = `num ${cls(p.chg1y)}`; td1y.textContent = fmtDelta(p.chg1y);
  const td1yP = document.createElement("td"); td1yP.className = `num ${cls(p.pct1y)}`; td1yP.textContent = fmtPct(p.pct1y);

  const tdSpark = document.createElement("td");
  const trend = yearlySeries(p);
  if (trend.length > 1) tdSpark.appendChild(sparkline(trend));

  tr.append(tdRank, tdName, tdCountry, tdInd, tdWorth, tdDay, tdDayP, td90, td90P, td1y, td1yP, tdSpark);
  tr.addEventListener("click", () => openPersonModal(p));
  return tr;
}

function avatar(p: Person) {
  if (!p.image) return avatarFallback(p.name);
  const img = document.createElement("img");
  img.className = "avatar"; img.loading = "lazy"; img.alt = "";
  // the feed mixes https, http, and protocol-relative URLs
  img.src = p.image.replace(/^(https?:)?\/\//, "https://");
  img.onerror = () => img.replaceWith(avatarFallback(p.name));
  return img;
}

function avatarFallback(name: string) {
  const el = document.createElement("span");
  el.className = "avatar fallback";
  el.textContent = (name || "?").split(" ").map((w) => w[0]).slice(0, 2).join("");
  return el;
}

// one point per annual list, then the latest list figure and the live value
const wealthLabels = () => [...state.annualYears, "Latest list", "Now"];
const wealthPoints = (p: Person): (number | null)[] =>
  [...state.annualYears.map((y) => p.annual?.[y]), p.archivedWorth, p.worth].map((w) => (w != null && w > 0 ? w : null));

const yearlySeries = (p: Person) => wealthPoints(p).filter((v): v is number => v != null);

function sparkline(values: number[]) {
  const w = 96, h = 26, pad = 2;
  const canvas = document.createElement("canvas");
  canvas.className = "spark";
  canvas.width = w * devicePixelRatio; canvas.height = h * devicePixelRatio;
  canvas.style.width = w + "px"; canvas.style.height = h + "px";
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.scale(devicePixelRatio, devicePixelRatio);
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min || 1;
  const up = values[values.length - 1] >= values[0];
  ctx.strokeStyle = up ? "#0ca30c" : "#d03b3b";
  ctx.lineWidth = 1.5; ctx.lineJoin = "round"; ctx.lineCap = "round";
  ctx.beginPath();
  values.forEach((v, i) => {
    const x = pad + (i / (values.length - 1)) * (w - 2 * pad);
    const y = h - pad - ((v - min) / span) * (h - 2 * pad);
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  });
  ctx.stroke();
  return canvas;
}

/* ---------- analysis dashboard ---------- */
function makeChart(id: string, config: ChartConfiguration<ChartKind>) {
  if (state.charts[id]) state.charts[id].destroy();
  state.charts[id] = new Chart($(id) as HTMLCanvasElement, config);
}

function renderTiles(id: string, tiles: Tile[], deltaLabel: string) {
  $(id).innerHTML = tiles.map((t) => `
    <div class="tile">
      <div class="label">${esc(t.label)}</div>
      <div class="value ${t.cls || ""}" style="font-size:${t.value.length > 12 ? 18 : 26}px">${esc(t.value)}</div>
      ${t.delta ? `<div class="delta ${t.cls || ""}">${esc(`${t.delta} ${deltaLabel}`)}</div>` : ""}
    </div>`).join("");
}

function renderDashboard() {
  const rows = scoped();
  const worthOf = (p: Person) => p.worth || 0;
  const total = rows.reduce((s, p) => s + worthOf(p), 0);
  const sortedW = rows.map(worthOf).sort((a, b) => a - b);
  const dayMove = rows.reduce((s, p) => s + (p.dailyChange || 0), 0);
  const withDaily = rows.filter((p): p is EnrichedPerson & { dailyChange: number } => p.dailyChange != null);
  const gainers = withDaily.filter((p) => p.dailyChange > 0).sort((a, b) => b.dailyChange - a.dailyChange).slice(0, 10);
  const losers = withDaily.filter((p) => p.dailyChange < 0).sort((a, b) => a.dailyChange - b.dailyChange).slice(0, 10);

  // inequality stats
  const desc = rows.map(worthOf).sort((a, b) => b - a);
  const top10Share = total ? (desc.slice(0, 10).reduce((s, v) => s + v, 0) / total) * 100 : null;
  // Gini over the billionaire set itself (0 = equal fortunes, 1 = one person holds all)
  let weighted = 0;
  sortedW.forEach((w, i) => { weighted += (i + 1) * w; });
  const gini = sortedW.length && total ? (2 * weighted) / (sortedW.length * total) - (sortedW.length + 1) / sortedW.length : null;
  const centi = rows.filter((p) => worthOf(p) >= 100000).length;
  const ages = rows.filter((p): p is EnrichedPerson & { age: number } => p.age != null && p.age > 10 && p.age < 110);
  const medianAge = median(ages.map((p) => p.age));

  // stat tiles
  const tiles = ([
    { label: "People", value: rows.length.toLocaleString() },
    { label: "Combined wealth", value: fmtMoney(total) },
    { label: "Average", value: fmtMoney(rows.length ? total / rows.length : 0) },
    { label: "Median", value: fmtMoney(median(sortedW)) },
    { label: "Today's aggregate move", value: fmtDelta(dayMove), cls: cls(dayMove) },
    { label: "$100B+ club", value: centi.toLocaleString() },
    top10Share != null && { label: "Top 10 hold", value: top10Share.toFixed(1) + "%" },
    gini != null && { label: "Gini coefficient", value: gini.toFixed(2) },
    medianAge != null && { label: "Median age", value: String(Math.floor(medianAge)) },
    gainers[0] && { label: "Biggest gainer", value: gainers[0].name, delta: fmtDelta(gainers[0].dailyChange), cls: "pos" },
    losers[0] && { label: "Biggest loser", value: losers[0].name, delta: fmtDelta(losers[0].dailyChange), cls: "neg" },
  ] as (Tile | false | undefined)[]).filter((t): t is Tile => !!t);
  renderTiles("tiles", tiles, "today");

  // movers
  makeChart("chGainers", {
    type: "bar",
    data: barData(gainers.map((p) => p.name), gainers.map((p) => p.dailyChange / 1000), C.up),
    options: barOpts(true, " $B"),
  });
  makeChart("chLosers", {
    type: "bar",
    data: barData(losers.map((p) => p.name), losers.map((p) => p.dailyChange / 1000), C.down),
    options: barOpts(true, " $B"),
  });

  // people counts by country (top 12 + Other) and by industry
  const countBy = (key: GroupKey) => {
    const m = new Map<string, number>();
    rows.forEach((p) => { const k = p[key] || "Unknown"; m.set(k, (m.get(k) || 0) + 1); });
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const countries = countBy("country");
  const top = countries.slice(0, 12);
  const other = countries.slice(12).reduce((s, [, v]) => s + v, 0);
  if (other > 0) top.push(["Other", other]);
  makeChart("chCountry", {
    type: "bar",
    data: barData(top.map(([k]) => k), top.map(([, v]) => v), C.blue),
    options: barOpts(true, " people"),
  });

  const industries = countBy("industry");
  makeChart("chIndustry", {
    type: "bar",
    data: barData(industries.map(([k]) => k), industries.map(([, v]) => v), C.blue),
    options: barOpts(true, " people"),
  });

  // combined wealth by country (top 12 + Other) and by industry, in aqua so
  // $-magnitude charts read differently from the blue people-count charts
  const sumBy = (key: GroupKey) => {
    const m = new Map<string, number>();
    rows.forEach((p) => { const k = p[key] || "Unknown"; m.set(k, (m.get(k) || 0) + worthOf(p)); });
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const wCountries = sumBy("country");
  const wTop = wCountries.slice(0, 12);
  const wOther = wCountries.slice(12).reduce((s, [, v]) => s + v, 0);
  if (wOther > 0) wTop.push(["Other", wOther]);
  makeChart("chWealthCountry", {
    type: "bar",
    data: barData(wTop.map(([k]) => k), wTop.map(([, v]) => v), C.aqua),
    options: moneyBarOpts(true),
  });
  const wIndustries = sumBy("industry");
  makeChart("chWealthIndustry", {
    type: "bar",
    data: barData(wIndustries.map(([k]) => k), wIndustries.map(([, v]) => v), C.aqua),
    options: moneyBarOpts(true),
  });

  // net-worth distribution
  const bins: [string, number, number][] = [
    ["<$1B", 0, 1000], ["$1–2B", 1000, 2000], ["$2–5B", 2000, 5000], ["$5–10B", 5000, 10000],
    ["$10–20B", 10000, 20000], ["$20–50B", 20000, 50000],
    ["$50–100B", 50000, 100000], ["$100B+", 100000, Infinity],
  ];
  const counts = bins.map(([, lo, hi]) => rows.filter((p) => worthOf(p) >= lo && worthOf(p) < hi).length);
  makeChart("chDist", {
    type: "bar",
    data: barData(bins.map(([l]) => l), counts, C.blue),
    options: barOpts(false, " people"),
  });

  // concentration: cumulative share held by top N
  const marks = [10, 25, 50, 100, 250, 500, 1000, desc.length].filter((n, i, a) => n <= desc.length && a.indexOf(n) === i);
  let cum = 0, ci = 0;
  const cumAt: number[] = [];
  marks.forEach((n) => { while (ci < n) cum += desc[ci++]; cumAt.push(total ? (cum / total) * 100 : 0); });
  makeChart("chConc", {
    type: "line",
    data: areaData(marks.map((n) => `Top ${n.toLocaleString()}`), cumAt, C.blue, C.blueFill),
    options: lineOpts((v) => v + "%", (c) => ` ${c.parsed.y?.toFixed(1)}% of total wealth`, { min: 0, max: 100 }),
  });

  // combined wealth of the current list members across the annual lists
  const years = state.annualYears;
  const timeSums = [];
  const timeCounts: number[] = [];
  years.forEach((y) => {
    let s = 0, n = 0;
    rows.forEach((p) => { const w = (p.annual || {})[y]; if (w > 0) { s += w; n++; } });
    timeSums.push(s); timeCounts.push(n);
  });
  const archived = rows.filter((p) => (p.archivedWorth ?? 0) > 0);
  timeSums.push(archived.reduce((s, p) => s + p.archivedWorth!, 0));
  timeCounts.push(archived.length);
  timeSums.push(total);
  timeCounts.push(rows.length);
  makeChart("chWealthTime", {
    type: "line",
    data: areaData(wealthLabels(), timeSums, C.aqua, C.aquaFill),
    options: lineOpts(fmtAxisMoney, (c) => ` ${fmtMoney(c.parsed.y)} across ${timeCounts[c.dataIndex].toLocaleString()} people`),
  });

  // age distribution
  const decades = new Map<number, number>();
  ages.forEach((p) => { const d = Math.floor(p.age / 10) * 10; decades.set(d, (decades.get(d) || 0) + 1); });
  const dkeys = [...decades.keys()].sort((a, b) => a - b);
  makeChart("chAge", {
    type: "bar",
    data: barData(dkeys.map((d) => `${d}s`), dkeys.map((d) => decades.get(d)), C.blue),
    options: barOpts(false, " people"),
  });

  // average net worth per age decade
  const decadeWorth = new Map<number, number[]>();
  ages.forEach((p) => {
    const d = Math.floor(p.age / 10) * 10;
    if (!decadeWorth.has(d)) decadeWorth.set(d, []);
    decadeWorth.get(d)!.push(worthOf(p));
  });
  makeChart("chAvgAge", {
    type: "bar",
    data: barData(
      dkeys.map((d) => `${d}s`),
      dkeys.map((d) => {
        const ws = decadeWorth.get(d) || [];
        return ws.length ? ws.reduce((s, v) => s + v, 0) / ws.length : 0;
      }),
      C.aqua),
    options: moneyBarOpts(false),
  });

  // composition stacked bars (self-made, gender) – pure CSS
  const compBar = (label: string, segments: { name: string; n: number; color: string }[]) => {
    segments = segments.filter((s) => s.n > 0);
    const totalSeg = segments.reduce((s, x) => s + x.n, 0) || 1;
    return `<div class="comp">
      <div class="comp-label">${label}</div>
      <div class="bar">${segments.map((s) => `<span class="seg" style="width:${(s.n / totalSeg) * 100}%;background:${s.color}" title="${s.name}: ${s.n.toLocaleString()}"></span>`).join("")}</div>
      <div class="legend">${segments.map((s) => `<span><i class="swatch" style="background:${s.color}"></i>${s.name} · ${((s.n / totalSeg) * 100).toFixed(0)}% (${s.n.toLocaleString()})</span>`).join("")}</div>
    </div>`;
  };
  // Forbes only flags selfMade=true; the rest are inherited or unlabeled
  const selfMade = rows.filter((p) => p.selfMade === true).length;
  const men = rows.filter((p) => p.gender === "M").length;
  const women = rows.filter((p) => p.gender === "F").length;
  $("compBars").innerHTML =
    compBar("Self-made vs inherited", [
      { name: "Self-made", n: selfMade, color: C.blue },
      { name: "Inherited / not flagged", n: rows.length - selfMade, color: C.aqua },
    ]) +
    compBar("Gender", [
      { name: "Men", n: men, color: C.blue },
      { name: "Women", n: women, color: C.violet },
      { name: "Unknown", n: rows.length - men - women, color: "#52514e" },
    ]);
}

/* ---------- performance view ---------- */
function renderPerformance() {
  const period = state.period;
  const def = PERIODS[period];
  const rows = scoped()
    .map((p) => ({ p, ...periodChange(p, period) }))
    .filter((r) => r.chg != null);

  const note = $("periodNote");
  const nEst = rows.filter((r) => r.est).length;
  if (!rows.length) {
    note.textContent = `No data available ${def.label}.`;
  } else if (nEst) {
    note.textContent = `${rows.length.toLocaleString()} people · ${nEst.toLocaleString()} estimated from the latest annual list until daily history builds up`;
  } else {
    note.textContent = `${rows.length.toLocaleString()} people with data ${def.label}`;
  }

  const agg = rows.reduce((s, r) => s + r.chg, 0);
  const winners = rows.filter((r) => r.chg > 0).length;
  const losers = rows.filter((r) => r.chg < 0).length;
  const byChg = rows.slice().sort((a, b) => b.chg - a.chg);
  // % movers restricted to fortunes >= $2B so tiny bases don't dominate
  const byPct = rows.filter((r) => (baselineWorth(r.p, period).base ?? 0) >= 2000).sort((a, b) => b.pct - a.pct);

  const mean = (arr: number[]) => (arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : null);
  const avgChg = mean(rows.map((r) => r.chg));
  const medChg = median(rows.map((r) => r.chg));
  const avgPct = mean(rows.map((r) => r.pct));
  const medPct = median(rows.map((r) => r.pct));

  const tiles = ([
    { label: "Aggregate change", value: fmtDelta(agg), cls: cls(agg) },
    { label: "Average change", value: fmtDelta(avgChg), cls: cls(avgChg) },
    { label: "Median change", value: fmtDelta(medChg), cls: cls(medChg) },
    { label: "Average return", value: fmtPct(avgPct), cls: cls(avgPct) },
    { label: "Median return", value: fmtPct(medPct), cls: cls(medPct) },
    { label: "Gainers", value: winners.toLocaleString(), cls: "pos" },
    { label: "Losers", value: losers.toLocaleString(), cls: "neg" },
    byChg[0] && { label: "Best ($)", value: byChg[0].p.name, delta: fmtDelta(byChg[0].chg), cls: cls(byChg[0].chg) },
    byChg[0] && { label: "Worst ($)", value: byChg[byChg.length - 1].p.name, delta: fmtDelta(byChg[byChg.length - 1].chg), cls: cls(byChg[byChg.length - 1].chg) },
    byPct[0] && { label: "Best (%)", value: byPct[0].p.name, delta: fmtPct(byPct[0].pct), cls: cls(byPct[0].pct) },
    byPct[0] && { label: "Worst (%)", value: byPct[byPct.length - 1].p.name, delta: fmtPct(byPct[byPct.length - 1].pct), cls: cls(byPct[byPct.length - 1].pct) },
  ] as (Tile | false | undefined)[]).filter((t): t is Tile => !!t);
  renderTiles("perfTiles", tiles, def.label);

  const gainAbs = byChg.slice(0, 10).filter((r) => r.chg > 0);
  const lossAbs = byChg.slice(-10).reverse().filter((r) => r.chg < 0);
  const gainPct = byPct.slice(0, 10).filter((r) => r.pct > 0);
  const lossPct = byPct.slice(-10).reverse().filter((r) => r.pct < 0);

  makeChart("chPerfGainAbs", {
    type: "bar",
    data: barData(gainAbs.map((r) => r.p.name), gainAbs.map((r) => r.chg / 1000), C.up),
    options: barOpts(true, " $B"),
  });
  makeChart("chPerfLossAbs", {
    type: "bar",
    data: barData(lossAbs.map((r) => r.p.name), lossAbs.map((r) => r.chg / 1000), C.down),
    options: barOpts(true, " $B"),
  });
  makeChart("chPerfGainPct", {
    type: "bar",
    data: barData(gainPct.map((r) => r.p.name), gainPct.map((r) => r.pct), C.up),
    options: barOpts(true, "%"),
  });
  makeChart("chPerfLossPct", {
    type: "bar",
    data: barData(lossPct.map((r) => r.p.name), lossPct.map((r) => r.pct), C.down),
    options: barOpts(true, "%"),
  });

  // average return by industry and by country (top 12 by people), sign-colored
  const groupAvg = (key: GroupKey, limit?: number) => {
    const groups = new Map<string, number[]>();
    rows.forEach((r) => {
      const k = r.p[key];
      if (!k) return;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(r.pct);
    });
    let entries = [...groups.entries()];
    if (limit) entries = entries.sort((a, b) => b[1].length - a[1].length).slice(0, limit);
    return entries
      .map(([k, pcts]): [string, number] => [k, mean(pcts)!])
      .sort((a, b) => b[1] - a[1]);
  };
  const signBar = (id: string, entries: [string, number][]) => makeChart(id, {
    type: "bar",
    data: {
      labels: entries.map(([k]) => k),
      datasets: [{
        data: entries.map(([, v]) => v),
        backgroundColor: entries.map(([, v]) => (v < 0 ? C.down : C.up)),
        borderRadius: 4, borderSkipped: false, maxBarThickness: 18, categoryPercentage: 0.72,
      }],
    },
    options: barOpts(true, "%"),
  });
  signBar("chAvgIndustry", groupAvg("industry"));
  signBar("chAvgCountry", groupAvg("country", 12));

  // return distribution: % buckets, red below zero, green above
  const buckets: [string, number, number][] = [
    ["< -50%", -Infinity, -50], ["-50 to -25%", -50, -25], ["-25 to -10%", -25, -10],
    ["-10 to 0%", -10, 0], ["0 to +10%", 0, 10], ["+10 to +25%", 10, 25],
    ["+25 to +50%", 25, 50], ["+50 to +100%", 50, 100], ["> +100%", 100, Infinity],
  ];
  const counts = buckets.map(([, lo, hi]) => rows.filter((r) => r.pct >= lo && r.pct < hi).length);
  makeChart("chPerfDist", {
    type: "bar",
    data: {
      labels: buckets.map(([l]) => l),
      datasets: [{
        data: counts,
        backgroundColor: buckets.map(([, , hi]) => (hi <= 0 ? C.down : C.up)),
        borderRadius: 4, borderSkipped: false, maxBarThickness: 24, categoryPercentage: 0.72,
      }],
    },
    options: barOpts(false, " people"),
  });

  renderTrajectories();
}

const TRAJ_COLORS = ["#3987e5", "#199e70", "#c98500", "#008300", "#9085e9", "#e66767", "#d55181", "#d95926"];

function renderTrajectories() {
  const top = scoped().slice().sort((a, b) => (b.worth || 0) - (a.worth || 0)).slice(0, 8);
  const datasets = top.map((p, i) => ({
    label: p.name,
    data: wealthPoints(p),
    borderColor: TRAJ_COLORS[i], backgroundColor: TRAJ_COLORS[i],
    borderWidth: 2, pointRadius: 3.5, pointBorderColor: C.surface, pointBorderWidth: 2,
    spanGaps: true, fill: false,
  }));
  const options = lineOpts(fmtAxisMoney, (c) => ` ${c.dataset.label}: ${fmtMoney(c.parsed.y)}`);
  options.plugins!.legend = { display: true, position: "bottom", labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, color: C.ink2 } };
  makeChart("chTraject", { type: "line", data: { labels: wealthLabels(), datasets }, options });
}

/* ---------- "your odds" view ----------
   Chance that a person with the selected profile is on today's Forbes list.
   Each factor becomes a multiplier vs its own reference group:
     country:  billionaires-per-adult in that country vs the average adult
     industry: billionaires-per-worker in that industry vs the average worker
     gender:   share of billionaires of that gender vs a 50/50 split
   Industry compares against workers, not adults: there are far fewer workers
   than adults, so measuring an industry against the per-adult baseline made
   almost every sector look favorable. Multipliers are combined as if
   independent, which they are not; the page says so. All reference figures are
   rough public estimates, in millions.

   Population figures self-update: /api/reference serves World Bank working-age
   populations refreshed weekly by the cron, and they override the fallback
   tables below. Workforce figures stay static because only their ratios enter
   the math (a uniform growth factor cancels out) and no public API reports
   workforce by Forbes' industry categories. */

function renderOdds() {
  const people = state.people;
  const total = people.length;
  // live figures from the weekly World Bank refresh win over the bundled estimates
  const ref = state.reference || {};
  const worldAdultsM = (ref.worldAdultsM ?? 0) > 0 ? ref.worldAdultsM! : WORLD_ADULTS_M;
  const adultsOf = (c: string) => (ref.countryAdultsM || {})[c] || COUNTRY_ADULTS_M[c];
  const baseline = total / (worldAdultsM * 1e6); // P(billionaire) for the average adult

  // Per-worker reference for the industry factor: billionaires per worker across
  // all workforce-backed industries. The workforce-weighted average industry
  // multiplier is 1 by construction, so labor-heavy sectors land below x1 and
  // capital-light ones above, instead of nearly everything reading favorable.
  const industryBaseline = (() => {
    let bills = 0, workers = 0;
    for (const [ind, w] of Object.entries(INDUSTRY_WORKERS_M)) {
      if (!w) continue;
      workers += w * 1e6;
      bills += people.filter((p) => p.industry === ind).length;
    }
    return workers ? bills / workers : baseline;
  })();

  const country = $("oddsCountry").value;
  const industry = $("oddsIndustry").value;
  const gender = $("oddsGender").value;

  const factors: {label: string; detail: string; mult: number}[] = [];
  let noData = false;

  if (country) {
    const n = people.filter((p) => p.country === country).length;
    const adults = adultsOf(country);
    if (adults) {
      const mult = (n / (adults * 1e6)) / baseline;
      factors.push({ label: country, detail: `${n.toLocaleString()} billionaires`, mult });
    } else {
      factors.push({ label: country, detail: `${n.toLocaleString()} billionaires · no population data`, mult: 1 });
      noData = true;
    }
  }
  if (industry) {
    const n = people.filter((p) => p.industry === industry).length;
    const workers = INDUSTRY_WORKERS_M[industry];
    if (workers) {
      const mult = (n / (workers * 1e6)) / industryBaseline;
      factors.push({ label: industry, detail: `${n.toLocaleString()} billionaires`, mult });
    } else {
      factors.push({ label: industry, detail: `${n.toLocaleString()} billionaires · no workforce data`, mult: 1 });
      noData = true;
    }
  }
  if (gender) {
    const n = people.filter((p) => p.gender === gender).length;
    const mult = (n / total) / 0.5;
    factors.push({ label: gender === "M" ? "Man" : "Woman", detail: `${n.toLocaleString()} billionaires`, mult });
  }

  const rel = factors.reduce((s, f) => s * f.mult, 1);
  const odds = baseline * rel;
  const oneIn = 1 / odds;
  const avgOneIn = 1 / baseline;

  const factorRows = factors.map((f) => {
    // diverging log-scaled bar: ×1 sits at the center tick, ×100 fills right,
    // ×0.01 fills left, so help and hurt read at a glance
    const w = Math.max(3, Math.min(100, 50 + 25 * Math.log10(f.mult || 1e-4)));
    const seg = f.mult >= 1
      ? `left:50%;width:${(w - 50).toFixed(1)}%`
      : `left:${w.toFixed(1)}%;width:${(50 - w).toFixed(1)}%`;
    const dir = f.mult >= 1 ? "pos" : "neg";
    return `<div class="ofactor">
      <div class="ofactor-head">
        <span class="ofactor-label">${esc(f.label)}</span>
        <span class="ofactor-mult ${dir}">×${fmtTimes(f.mult)}</span>
      </div>
      <div class="ofactor-bar"><span class="${dir}" style="${seg}"></span></div>
      <div class="ofactor-detail">${f.detail}</div>
    </div>`;
  }).join("");

  const compareBox = factors.length
    ? `<div class="odds-compare-box">
        <div class="ocb-mult ${rel >= 1 ? "pos" : "neg"}">×${fmtTimes(rel)}</div>
        <div class="ocb-label">${rel >= 1 ? "more likely than" : "as likely as"} the average person<br>(${fmtOneIn(avgOneIn)})</div>
      </div>`
    : `<div class="odds-compare-box">
        <div class="ocb-mult">×1.0</div>
        <div class="ocb-label">the world-average adult's odds</div>
      </div>`;

  const presetChips = ODDS_PRESETS.map((p, i) =>
    `<button class="chip" data-preset="${i}">${p.label}</button>`).join("");

  $("oddsResult").innerHTML = `
    <div class="odds-hero">
      <div>
        <div class="odds-big">${fmtOneIn(oneIn)}</div>
        <div class="odds-sub">chance that a person with this profile is on today's list</div>
      </div>
      ${compareBox}
    </div>
    <div class="odds-stats">
      <div class="odds-stat"><div class="label">Billionaires today</div><div class="value">${total.toLocaleString()}</div></div>
      <div class="odds-stat"><div class="label">Adults worldwide</div><div class="value">~${(worldAdultsM / 1000).toFixed(1)}B</div></div>
      <div class="odds-stat"><div class="label">World average</div><div class="value">${fmtOneIn(avgOneIn)}</div></div>
    </div>
    ${factorRows
      ? `<div class="odds-factors"><div class="odds-factors-title">Factor breakdown</div>${factorRows}</div>`
      : `<div class="odds-empty">Pick a country, industry or gender on the left to see how each factor shifts the odds.</div>`}
    ${noData ? `<div class="odds-warn">Factors without reference data count as ×1.</div>` : ""}
    <div class="odds-presets"><span class="plabel">Try a profile:</span>${presetChips}</div>`;
}

const ODDS_PRESETS = [
  { label: "Man in US tech", c: "United States", i: "Technology", g: "M" },
  { label: "Hong Kong finance", c: "Hong Kong", i: "Finance & Investments", g: "" },
  { label: "Woman in French fashion", c: "France", i: "Fashion & Retail", g: "F" },
  { label: "Clear", c: "", i: "", g: "" },
];

function applyOddsPreset(p: OddsProfile) {
  $("oddsCountry").value = p.c;
  $("oddsIndustry").value = p.i;
  $("oddsGender").value = p.g;
  saveOddsProfile();
  renderOdds();
}

/* profile selections survive reloads, like the performance period */
function saveOddsProfile() {
  try {
    localStorage.setItem("wt.odds", JSON.stringify({
      c: $("oddsCountry").value, i: $("oddsIndustry").value, g: $("oddsGender").value,
    }));
  } catch (_) {}
}

function restoreOddsProfile() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem("wt.odds") || "null") as OddsProfile | null; } catch (_) {}
  if (!saved) return;
  // only apply values that still exist as options (countries can drop off the list)
  const restore = (id: SelectId, v: string) => {
    const sel = $(id);
    if (v && [...sel.options].some((o) => o.value === v)) sel.value = v;
  };
  restore("oddsCountry", saved.c);
  restore("oddsIndustry", saved.i);
  restore("oddsGender", saved.g);
}

function populateOdds() {
  fillOptions($("oddsCountry"), "country");
  fillOptions($("oddsIndustry"), "industry");
  restoreOddsProfile();
  (["oddsCountry", "oddsIndustry", "oddsGender"] as const).forEach((id) =>
    $(id).addEventListener("change", () => { saveOddsProfile(); renderOdds(); }));
  // preset chips are re-rendered with every result, so delegate from the container
  $("oddsResult").addEventListener("click", (e) => {
    const btn = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-preset]") : null;
    if (btn) applyOddsPreset(ODDS_PRESETS[Number(btn.dataset.preset)]);
  });
}

/* ---------- person detail modal ---------- */
let modalOpener: Element | null = null; // gets keyboard focus back when the modal closes

// Keep focus and scrolling inside the open modal.
function setPageInert(inert: boolean) {
  document.querySelectorAll("header, nav, .filterbar, main").forEach((el) => el.toggleAttribute("inert", inert));
  document.body.classList.toggle("modal-open", inert);
}

function openPersonModal(p: EnrichedPerson) {
  modalOpener = document.activeElement;
  $("personModal").hidden = false;
  setPageInert(true);
  $("modalClose").focus();

  const head = $("modalHead");
  head.innerHTML = "";
  head.appendChild(avatar(p));
  const info = document.createElement("div");
  info.innerHTML = `<h3 id="modalName"></h3><div class="meta"></div>`;
  info.querySelector("h3")!.textContent = `#${p.rank ?? "?"} ${p.name}`;
  info.querySelector(".meta")!.textContent =
    [p.source, p.country, p.industry, p.age != null ? `age ${p.age}` : null].filter(Boolean).join(" · ");
  head.appendChild(info);
  const now = document.createElement("div");
  now.className = "worth-now";
  now.innerHTML = `<div class="big">${fmtMoney(p.worth)}</div><div class="sub2">net worth now</div>`;
  head.appendChild(now);

  const statDefs: [Period, string][] = [["day", "Today"], ["m1", "1M"], ["m3", "3M"], ["ytd", "YTD"], ["y1", "1Y"], ["y3", "3Y"], ["y5", "5Y"]];
  $("modalStats").innerHTML = statDefs.map(([key, label]) => {
    const { chg, pct, est } = periodChange(p, key);
    const mark = est ? "*" : "";
    return `<div class="mstat">
      <div class="label">${label}</div>
      <div class="val ${cls(chg)}">${fmtDelta(chg)}${mark}</div>
      <div class="pct ${cls(pct)}">${fmtPct(pct)}${mark}</div>
    </div>`;
  }).join("");

  makeChart("chPerson", {
    type: "line",
    data: areaData(wealthLabels(), wealthPoints(p), C.blue, C.blueFill),
    options: lineOpts(fmtAxisMoney, (c) => ` ${fmtMoney(c.parsed.y)}`),
  });
}

function closePersonModal() {
  $("personModal").hidden = true;
  setPageInert(false);
  if (modalOpener instanceof HTMLElement) modalOpener.focus({ preventScroll: true });
  if (state.charts.chPerson) { state.charts.chPerson.destroy(); delete state.charts.chPerson; }
}

/* ---------- filters UI ---------- */
function fillOptions(select: HTMLSelectElement, key: GroupKey) {
  const values = new Set(state.people.map((p) => p[key]).filter((v): v is string => !!v));
  select.append(...[...values].sort().map((v) => new Option(v, v)));
}

function populateFilters() {
  fillOptions($("countryFilter"), "country");
  fillOptions($("industryFilter"), "industry");
}

/* ---------- events ---------- */
function bindEvents() {
  document.querySelectorAll<HTMLElement>(".tab").forEach((tab) => {
    tab.addEventListener("click", () => showView(tab.dataset.view as View));
  });

  let debounce: ReturnType<typeof setTimeout> | undefined;
  $("search").addEventListener("input", () => {
    clearTimeout(debounce);
    debounce = setTimeout(applyFilters, 150);
  });
  $("countryFilter").addEventListener("change", applyFilters);
  $("industryFilter").addEventListener("change", applyFilters);

  $("scopeAll").addEventListener("click", () => setScope("all"));
  $("scope500").addEventListener("click", () => setScope("top500"));

  document.querySelectorAll<HTMLElement>("thead th[data-sort]").forEach((th) => {
    th.addEventListener("click", () => {
      const key = th.dataset.sort as SortKey;
      if (state.sortKey === key) state.sortDir *= -1;
      else {
        state.sortKey = key;
        state.sortDir = ["name", "country", "industry", "rank"].includes(key) ? 1 : -1;
      }
      document.querySelectorAll("thead th").forEach((h) => { h.classList.remove("sorted-asc", "sorted-desc"); h.removeAttribute("aria-sort"); });
      th.classList.add(state.sortDir === 1 ? "sorted-asc" : "sorted-desc");
      th.setAttribute("aria-sort", state.sortDir === 1 ? "ascending" : "descending");
      applyFilters();
    });
  });

  const chips = document.querySelectorAll<HTMLElement>("#periodbar .chip");
  const markPeriod = () => selectButton(chips, (chip) => chip.dataset.period === state.period);
  markPeriod();
  chips.forEach((chip) => chip.addEventListener("click", () => {
    if (!isPeriod(chip.dataset.period)) return;
    state.period = chip.dataset.period;
    try { localStorage.setItem("wt.period", state.period); } catch (_) {}
    markPeriod();
    state.stale.add("performance");
    renderView();
  }));

  $("retry").addEventListener("click", load);
  $("modalClose").addEventListener("click", closePersonModal);
  $("personModal").addEventListener("click", (e) => { if (e.target === $("personModal")) closePersonModal(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("personModal").hidden) closePersonModal(); });
}

// Mark one button of a group as the selected one, visually and for screen readers.
function selectButton(buttons: Iterable<HTMLElement>, selected: (button: HTMLElement) => boolean) {
  for (const button of buttons) {
    button.classList.toggle("active", selected(button));
    button.setAttribute("aria-pressed", String(selected(button)));
  }
}

function showView(view: View) {
  state.view = view;
  selectButton(document.querySelectorAll<HTMLElement>(".tab"), (tab) => tab.dataset.view === view);
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + view));
  // search/dropdown filters only affect the table; hide them elsewhere.
  // the odds view ignores scope too, so it hides the whole filter bar.
  for (const id of ["search", "countryFilter", "industryFilter"]) $(id).style.display = view === "rankings" ? "" : "none";
  $("filterbar").style.display = view === "odds" ? "none" : "";
  renderView();
}

const RENDERERS: Record<View, () => void> = {
  rankings: applyFilters, performance: renderPerformance, analysis: renderDashboard, odds: renderOdds,
};

// Render the visible view if it is out of date. Before the data arrives this does
// nothing, so a tab opened early stays stale and renders once loading finishes.
function renderView() {
  if (!state.loaded || !state.stale.has(state.view)) return;
  state.stale.delete(state.view);
  RENDERERS[state.view]();
}

function setScope(scope: Scope) {
  state.scope = scope;
  selectButton([$("scopeAll"), $("scope500")], (button) => button.id === (scope === "all" ? "scopeAll" : "scope500"));
  for (const view of ["rankings", "performance", "analysis"] as const) state.stale.add(view);
  renderView();
}

/* ---------- init ---------- */
async function load() {
  $("error").hidden = true;
  $("asof").textContent = "Loading…";
  $("rowCount").textContent = "Loading the latest list…";
  try {
    await loadData();
  } catch (e) {
    $("errorText").textContent = `Failed to load data: ${e instanceof Error ? e.message : String(e)}`;
    $("error").hidden = false;
    $("asof").textContent = "Data unavailable";
    $("rowCount").textContent = "";
    return;
  }
  state.loaded = true;
  populateFilters();
  populateOdds();
  if (state.people.some((p) => p.est90)) {
    $("tableNote").textContent =
      "* 3M change is estimated from the latest annual Forbes list; it is replaced by measured values as ~90 days of daily history accumulate.";
  }
  renderView();
}

chartDefaults();
bindEvents();
void load();
