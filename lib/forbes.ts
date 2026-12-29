import annualBundle from '../api/annual.json' with { type: 'json' };
import { normalizeName, sharedNames, worthByName } from '../shared/names.js';
import { describeError, HttpError } from './errors.js';
import { storage } from './storage.js';
import type { AnnualLists, BillionairesData, Person, Snapshot } from '../shared/types.js';

const FIELDS = 'rank,personName,finalWorth,estWorthPrev,archivedWorth,countryOfCitizenship,industries,source,gender,birthDate,selfMade,squareImage';
export const FORBES_URL = `https://www.forbes.com/forbesapi/person/rtb/0/position/true.json?fields=${FIELDS}`;
const ANNUAL_URL = (year: number) => `https://www.forbes.com/forbesapi/person/billionaires/${year}/position/true.json?fields=personName,finalWorth`;
const USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const CACHE_TTL = 10 * 60_000;
// Vercel stops a function after 60 seconds, so retries share one smaller budget.
const FETCH_BUDGET = 30_000;
const ATTEMPT_TIMEOUT = 12_000;
const RETRY_DELAY = 2000;

export function latestListYear(today = new Date()): number {
  const year = today.getUTCFullYear();
  return today.getUTCMonth() > 3 || (today.getUTCMonth() === 3 && today.getUTCDate() >= 10) ? year : year - 1;
}

export async function httpGet<T>(url: string, timeout = ATTEMPT_TIMEOUT): Promise<T> {
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new HttpError(response.status);
  return await response.json() as T;
}

interface ForbesPerson {
  rank?: number | null;
  personName: string;
  finalWorth?: number | null;
  estWorthPrev?: number | null;
  archivedWorth?: number | null;
  countryOfCitizenship?: string | null;
  industries?: string[] | null;
  source?: string | null;
  gender?: string | null;
  birthDate?: number | null;
  selfMade?: boolean | null;
  squareImage?: string | null;
}
interface ForbesResponse { personList: { personsLists: ForbesPerson[] } }

let annualCache: { latest: number; lists: AnnualLists } | undefined;
async function loadAnnual(latest: number): Promise<AnnualLists> {
  if (annualCache?.latest === latest) return annualCache.lists;
  const lists: AnnualLists = { ...annualBundle };
  const missing = Array.from({ length: Math.max(0, latest - 2021) }, (_, i) => 2021 + i)
    .filter((year) => !lists[year]);
  if (missing.length) {
    const extra = await storage.readBestEffort<AnnualLists>('annual_extra.json');
    let fetched = false;
    for (const year of missing) {
      if (extra[year]) { lists[year] = extra[year]; continue; }
      try {
        const payload = await httpGet<ForbesResponse>(ANNUAL_URL(year));
        lists[year] = extra[year] = Object.fromEntries(worthByName(payload.personList.personsLists
          .filter((p) => p.finalWorth).map((p) => [p.personName, p.finalWorth!])));
        fetched = true;
      } catch (error) { console.warn(`warning: annual ${year} fetch failed: ${describeError(error)}`); }
    }
    if (fetched) {
      try { await storage.write('annual_extra.json', extra); }
      catch (error) { console.warn(`warning: could not cache annual lists: ${describeError(error)}`); }
    }
  }
  // Leave an incomplete result uncached so the next refresh retries the missing year.
  if (missing.every((year) => lists[year])) annualCache = { latest, lists };
  return lists;
}

/** Retry server and network errors, but not a refused request (4xx) or a reply that is not JSON. */
async function fetchLiveList(): Promise<ForbesResponse> {
  const deadline = performance.now() + FETCH_BUDGET;
  for (let attempt = 1; ; attempt++) {
    try {
      return await httpGet<ForbesResponse>(FORBES_URL, Math.min(ATTEMPT_TIMEOUT, Math.ceil(deadline - performance.now())));
    } catch (error) {
      const permanent = error instanceof SyntaxError || (error instanceof HttpError && error.status < 500);
      if (permanent || attempt === 4 || performance.now() + RETRY_DELAY >= deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY));
    }
  }
}

async function fetchBillionaires(): Promise<BillionairesData> {
  const payload = await fetchLiveList();
  const latest = latestListYear();
  const annual = await loadAnnual(latest);
  const listed = payload.personList.personsLists.filter((p) => p.finalWorth);
  const shared = sharedNames(listed.map((p) => p.personName));
  // Annual lists identify people by name only, so namesakes get no annual values
  // rather than each other's.
  const annualWorths = (personName: string): Person['annual'] => {
    const name = normalizeName(personName);
    if (shared.has(name)) return {};
    return Object.fromEntries(Object.entries(annual)
      .filter(([, worths]) => Object.hasOwn(worths, name)).map(([year, worths]) => [year, worths[name]]));
  };
  const people: Person[] = listed.map((p) => ({
    rank: p.rank ?? null, name: p.personName, worth: p.finalWorth!,
    prevWorth: p.estWorthPrev ?? null, archivedWorth: p.archivedWorth ?? null,
    country: p.countryOfCitizenship ?? null, industry: p.industries?.[0] ?? null,
    source: p.source ?? null, gender: p.gender ?? null, birthDate: p.birthDate ?? null,
    selfMade: p.selfMade ?? null, image: p.squareImage ?? null,
    annual: annualWorths(p.personName),
  })).sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9));
  return {
    asOf: Date.now(), count: people.length,
    // A list that could not be fetched is left out, so 1Y/3Y/5Y stay on lists that have data.
    annualYears: Object.keys(annual).map(Number).filter((year) => year < latest).sort((a, b) => a - b),
    archivedAsOf: latest === 2026 ? '2026-03-07' : `${latest}-04-01`, people,
  };
}

let cached: BillionairesData | undefined;
let fetchedAt = 0;
let pending: Promise<BillionairesData> | undefined;
export async function getBillionaires(): Promise<BillionairesData> {
  if (cached && Date.now() - fetchedAt < CACHE_TTL) return cached;
  pending ??= fetchBillionaires().then((data) => {
    cached = data; fetchedAt = Date.now(); return data;
  }).finally(() => { pending = undefined; });
  return pending;
}

export function snapshotEntry(data: BillionairesData): Snapshot {
  return { asOf: data.asOf, people: data.people.map((p) => [p.name, p.worth]) };
}
