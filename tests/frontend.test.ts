import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { ageOn, esc, fmtDelta, fmtBillionaires, fmtMoney, fmtPeople, fold, median } from '../web/format.js';
import type { BillionairesData, Person } from '../shared/types.js';

const person = (name: string, rank: number, worth: number, country: string, industry: string): Person => ({
  name, rank, worth, country, industry, prevWorth: worth - 100, archivedWorth: worth - 500,
  annual: { '2021': worth / 2, '2023': worth / 1.5, '2025': worth - 1000 },
  source: 'Example', gender: 'M', birthDate: 0, selfMade: true, image: null,
});
const data: BillionairesData = {
  asOf: Date.now(), count: 3, annualYears: [2021, 2022, 2023, 2024, 2025],
  archivedAsOf: new Date(Date.now() - 180 * 86_400_000).toISOString().slice(0, 10),
  people: [person('First Example', 1, 10_000, 'United States', 'Technology'),
    person('Second Example', 2, 5000, 'France', 'Fashion & Retail'),
    person('Third Example', 600, 2000, 'France', 'Technology')],
};

// Exercise the actual entrypoint. Chart rendering is stubbed because jsdom has
// no canvas implementation; configurations and chart creation still run.
const bundle = await build({
  entryPoints: ['app.ts'], bundle: true, write: false, format: 'iife',
  plugins: [{
    name: 'chart-test-double',
    setup(builder) {
      builder.onResolve({ filter: /^chart\.js\/auto$/ }, () => ({ path: 'chart', namespace: 'test' }));
      builder.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: `
        export default class Chart {
          static defaults = { font: {}, plugins: { legend: {} } };
          constructor(canvas, config) { window.chartConfigs[canvas.id] = config; }
          destroy() {}
        }`, loader: 'js' }));
    },
  }],
});
const html = await readFile('index.html', 'utf8');

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function setup({ failures = 0, delay = 0, feed = data } = {}) {
  const dom = new JSDOM(html, { url: 'http://localhost:8000', runScripts: 'outside-only' });
  const win = dom.window;
  win.chartConfigs = {};
  win.IntersectionObserver = class { observe() {} disconnect() {} unobserve() {} };
  win.HTMLCanvasElement.prototype.getContext = (() => null) as typeof win.HTMLCanvasElement.prototype.getContext;
  win.fetch = async (url: string) => {
    if (url === '/api/billionaires') {
      await wait(delay);
      const failed = failures-- > 0;
      return Response.json(failed ? { error: 'upstream unavailable' } : feed, { status: failed ? 502 : 200 });
    }
    if (url === '/api/history') return Response.json({
      // Far outside the window by this clock: the server's choice must be used as is.
      90: { asOf: Date.now() - 200 * 86_400_000, people: feed.people.map((p) => [p.name, p.worth - 500]) },
    });
    return Response.json({ worldAdultsM: 5700, countryAdultsM: { France: 50 } });
  };
  win.eval(bundle.outputFiles[0].text);
  await wait(20);
  return dom;
}

test('frontend loads rankings, filters, sorts, switches scope, and opens person details', async () => {
  const dom = await setup();
  const doc = dom.window.document;
  try {
    assert.equal(doc.querySelectorAll('#tbody tr').length, 3);
    assert.match(doc.getElementById('asof')!.textContent!, /3 billionaires/);
    const country = doc.getElementById('countryFilter') as HTMLSelectElement;
    country.value = 'France'; country.dispatchEvent(new dom.window.Event('change'));
    assert.equal(doc.querySelectorAll('#tbody tr').length, 2);
    doc.getElementById('scope500')!.click();
    assert.equal(doc.querySelectorAll('#tbody tr').length, 1);
    country.value = ''; country.dispatchEvent(new dom.window.Event('change'));
    doc.querySelector<HTMLElement>('th[data-sort="worth"]')!.click();
    assert.match(doc.querySelector('#tbody tr')!.textContent!, /First Example/);
    doc.querySelector<HTMLElement>('#tbody tr')!.click();
    assert.equal(doc.getElementById('personModal')!.hidden, false);
    assert.equal(doc.querySelectorAll('#modalStats .mstat').length, 7);
    assert.match(doc.getElementById('modalHead')!.textContent!, /First Example/);
    doc.getElementById('modalClose')!.click();
    assert.equal(doc.getElementById('personModal')!.hidden, true);
    const search = doc.getElementById('search') as HTMLInputElement;
    search.value = 'Second'; search.dispatchEvent(new dom.window.Event('input'));
    await wait(175);
    assert.equal(doc.querySelectorAll('#tbody tr').length, 1);
    assert.match(doc.querySelector('#tbody tr')!.textContent!, /Second Example/);
    search.value = 'nobody'; search.dispatchEvent(new dom.window.Event('input'));
    await wait(175);
    assert.match(doc.getElementById('rowCount')!.textContent!, /No one matches/);
  } finally { dom.window.close(); }
});

test('performance periods, analysis charts, and odds presets run with typed API fixtures', async () => {
  const dom = await setup();
  const win = dom.window;
  const doc = win.document;
  try {
    doc.querySelector<HTMLElement>('[data-view="performance"]')!.click();
    assert.equal(doc.querySelectorAll('#perfTiles .tile').length, 11);
    for (const period of ['day', 'm1', 'm3', 'ytd', 'y1', 'y3', 'y5']) {
      doc.querySelector<HTMLElement>(`[data-period="${period}"]`)!.click();
      assert.equal(win.localStorage.getItem('wt.period'), period);
      assert.ok(win.chartConfigs.chTraject);
    }
    doc.querySelector<HTMLElement>('[data-view="analysis"]')!.click();
    assert.ok(doc.querySelectorAll('#tiles .tile').length >= 8);
    assert.ok(win.chartConfigs.chWealthTime);
    doc.querySelector<HTMLElement>('[data-view="odds"]')!.click();
    doc.querySelector<HTMLElement>('[data-preset="0"]')!.click();
    assert.equal((doc.getElementById('oddsCountry') as HTMLSelectElement).value, 'United States');
    assert.match(doc.getElementById('oddsResult')!.textContent!, /Factor breakdown/);
    assert.equal(JSON.parse(win.localStorage.getItem('wt.odds')!).i, 'Technology');
  } finally { win.close(); }
});

test('a failed load shows the error, and trying again recovers', async () => {
  const dom = await setup({ failures: 1 });
  const doc = dom.window.document;
  try {
    assert.equal(doc.getElementById('error')!.hidden, false);
    assert.match(doc.getElementById('error')!.textContent!, /upstream unavailable/);
    assert.equal(doc.querySelectorAll('#tbody tr').length, 0);
    doc.getElementById('retry')!.click();
    await wait(20);
    assert.equal(doc.getElementById('error')!.hidden, true);
    assert.equal(doc.querySelectorAll('#tbody tr').length, 3);
    assert.equal(doc.querySelectorAll('#countryFilter option').length, 3); // Not filled twice.
  } finally { dom.window.close(); }
});

test('a tab opened while data is loading renders once the data arrives', async () => {
  const dom = await setup({ delay: 60 });
  const doc = dom.window.document;
  try {
    doc.querySelector<HTMLElement>('[data-view="analysis"]')!.click();
    assert.equal(doc.querySelectorAll('#tiles .tile').length, 0);
    await wait(100);
    assert.equal(doc.querySelector('#tiles .value')!.textContent, '3');
    doc.querySelector<HTMLElement>('[data-view="rankings"]')!.click();
    assert.equal(doc.querySelectorAll('#tbody tr').length, 3);
  } finally { dom.window.close(); }
});

test('feed text is never parsed as HTML', async () => {
  const name = '<img src=x onerror=alert(1)>';
  const dom = await setup({ feed: { ...data, people: [person(name, 1, 10_000, '<b>X</b>', 'Technology')] } });
  const doc = dom.window.document;
  try {
    for (const view of ['performance', 'analysis', 'odds']) doc.querySelector<HTMLElement>(`[data-view="${view}"]`)!.click();
    const country = doc.getElementById('oddsCountry') as HTMLSelectElement;
    country.value = '<b>X</b>'; country.dispatchEvent(new dom.window.Event('change'));
    assert.equal(doc.querySelectorAll('.tile img, #oddsResult b').length, 0);
    assert.match(doc.getElementById('tiles')!.textContent!, /<img src=x/);
    assert.match(doc.getElementById('oddsResult')!.textContent!, /<b>X<\/b>/);
  } finally { dom.window.close(); }
});

test('movers list only real gains, bars keep their labels, and namesakes use estimates', async () => {
  const falling = { ...person('Jim Davis', 3, 4000, 'France', 'Technology'), prevWorth: 4100 };
  const feed = { ...data, people: [data.people[0], person('Jim Davis', 2, 6000, 'France', 'Technology'), falling] };
  const dom = await setup({ feed });
  const doc = dom.window.document;
  try {
    const rows = [...doc.querySelectorAll('#tbody tr')].map((row) => row.children[7].textContent!);
    assert.deepEqual(rows.map((text) => text.endsWith('*')), [false, true, true]);
    doc.querySelector<HTMLElement>('[data-view="analysis"]')!.click();
    const charts = dom.window.chartConfigs;
    assert.deepEqual(charts.chGainers.data.labels, ['First Example', 'Jim Davis']);
    assert.deepEqual(charts.chLosers.data.labels, ['Jim Davis']);
    const label = charts.chAge.options.scales.x.ticks.callback;
    assert.equal(label.call({ getLabelForValue: () => '50s' }, 0), '50s');
    assert.equal(label.call({ getLabelForValue: () => 'A'.repeat(40) }, 0).length, 26);
  } finally { dom.window.close(); }
});

test('the person dialog holds keyboard focus and returns it when closed', async () => {
  const dom = await setup();
  const doc = dom.window.document;
  try {
    const opener = doc.querySelector<HTMLElement>('#tbody .person-link')!;
    opener.focus(); opener.click();
    assert.equal(doc.activeElement!.id, 'modalClose');
    assert.ok(doc.querySelector('main')!.hasAttribute('inert'));
    doc.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape' }));
    assert.equal(doc.activeElement, opener);
    assert.ok(!doc.querySelector('main')!.hasAttribute('inert'));
  } finally { dom.window.close(); }
});

test('counts of one read as singular in the odds, the table, and chart tooltips', async () => {
  const dom = await setup();
  const doc = dom.window.document;
  const select = (id: string, value: string) => {
    const element = doc.getElementById(id) as HTMLSelectElement;
    element.value = value; element.dispatchEvent(new dom.window.Event('change'));
  };
  try {
    select('countryFilter', 'United States');
    assert.equal(doc.getElementById('rowCount')!.textContent, '1 person');
    doc.querySelector<HTMLElement>('[data-view="odds"]')!.click();
    select('oddsCountry', 'United States');
    assert.equal(doc.querySelector('.ofactor-detail')!.textContent, '1 billionaire');
    select('oddsCountry', 'France');
    assert.equal(doc.querySelector('.ofactor-detail')!.textContent, '2 billionaires');
    doc.querySelector<HTMLElement>('[data-view="analysis"]')!.click();
    const { label } = dom.window.chartConfigs.chCountry.options.plugins.tooltip.callbacks;
    assert.deepEqual([1, 2].map((x) => label({ parsed: { x } })), [' 1 person', ' 2 people']);
  } finally { dom.window.close(); }
  assert.deepEqual([fmtPeople(0), fmtPeople(1234), fmtBillionaires(1)], ['0 people', '1,234 people', '1 billionaire']);
});

test('formatting handles rounding boundaries, accents, medians, and birthdays', () => {
  assert.deepEqual([999.4, 999.6, 99_960, 999_600, -0.4].map(fmtMoney), ['$999M', '$1.0B', '$100B', '$1.00T', '$0M']);
  assert.equal(fmtDelta(-6500), '-$6.5B');
  assert.equal(fold('François Högberg'), 'francois hogberg');
  assert.equal(esc(`<a href="x">'&'`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;');
  assert.deepEqual([median([]), median([3, 1, 2]), median([4, 1, 2, 3])], [null, 2, 2.5]);
  const birth = Date.parse('1964-12-29');
  assert.equal(ageOn(birth, Date.parse('2026-12-28T23:59:59Z')), 61);
  assert.equal(ageOn(birth, Date.parse('2026-12-29T00:00:00Z')), 62);
  assert.equal(ageOn(0, Date.parse('2026-01-01')), 56); // Born on the Unix epoch.
});
