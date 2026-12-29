/** Shared Chart.js colors, defaults, and option builders. */
import Chart from 'chart.js/auto';
import type { ChartData, ChartOptions, TooltipItem } from 'chart.js';
import { fmtAxisMoney, fmtMoney, fmtPeople } from './format.js';

export type ChartKind = 'bar' | 'line';

export const C = {
  blue: "#3987e5", up: "#0ca30c", down: "#d03b3b",
  ink2: "#c3c2b7", muted: "#898781", grid: "#2c2c2a", surface: "#1a1a19",
  aqua: "#199e70", violet: "#9085e9",
  blueFill: "rgba(57,135,229,.10)", aquaFill: "rgba(25,158,112,.10)",
};

export function chartDefaults() {
  Chart.defaults.color = C.muted;
  Chart.defaults.borderColor = C.grid;
  Chart.defaults.font.family = 'system-ui, -apple-system, "Segoe UI", sans-serif';
  Chart.defaults.font.size = 12;
  Chart.defaults.plugins.legend.display = false; // single-series charts: title names it
  Chart.defaults.animation = false;
  Chart.defaults.maintainAspectRatio = false;
}

const tooltip = <T extends ChartKind>(label: (item: TooltipItem<T>) => string) => ({
  backgroundColor: "#222221", borderColor: "rgba(255,255,255,.1)", borderWidth: 1,
  titleColor: "#fff", bodyColor: C.ink2, padding: 10, callbacks: { label },
});

const valueTicks = { callback: (v: number | string) => compact(v) };
// category labels must never be skipped: a bar without a name is unreadable
const categoryTicks = {
  autoSkip: false,
  callback(this: { getLabelForValue(value: number): string }, v: number | string) {
    const label = this.getLabelForValue(Number(v));
    return label.length > 26 ? label.slice(0, 25).trimEnd() + "…" : label;
  },
};

export const barOpts = (horizontal: boolean, unit: string): ChartOptions<"bar"> => ({
  indexAxis: horizontal ? "y" : "x",
  scales: {
    x: { grid: { display: horizontal, color: C.grid }, border: { display: false }, ticks: horizontal ? valueTicks : categoryTicks },
    y: { grid: { display: !horizontal, color: C.grid }, border: { display: false }, ticks: horizontal ? categoryTicks : valueTicks },
  },
  plugins: {
    tooltip: tooltip((c) => ` ${(horizontal ? c.parsed.x : c.parsed.y)?.toLocaleString(undefined, { maximumFractionDigits: 1 })}${unit}`),
  },
});

// bar options for $-valued charts: axis ticks and tooltips through fmtMoney
// (values stay in $ millions so "$820B" / "$1.53T" render naturally)
export function moneyBarOpts(horizontal: boolean) {
  const o = barOpts(horizontal, "");
  const axis = horizontal ? o.scales!.x! : o.scales!.y!;
  axis.ticks = { callback: (v) => fmtAxisMoney(Number(v)) };
  o.plugins!.tooltip = tooltip((c) => ` ${fmtMoney(horizontal ? c.parsed.x : c.parsed.y)}`);
  return o;
}

// bar options for charts that count people
export function peopleBarOpts(horizontal: boolean) {
  const o = barOpts(horizontal, "");
  o.plugins!.tooltip = tooltip((c) => ` ${fmtPeople((horizontal ? c.parsed.x : c.parsed.y) ?? 0)}`);
  return o;
}

function compact(value: number | string) {
  const v = Number(value);
  if (Math.abs(v) >= 1000) return (v / 1000).toLocaleString() + "k";
  return v.toLocaleString();
}

export const barData = (labels: string[], values: (number | null | undefined)[], color: string): ChartData<"bar"> => ({
  labels,
  datasets: [{
    data: values.map((v) => v ?? null),
    backgroundColor: color,
    borderRadius: 4, borderSkipped: false,
    maxBarThickness: 18, categoryPercentage: 0.72,
  }],
});

export const lineOpts = (
  yTick: (value: number) => string, label: (item: TooltipItem<"line">) => string, yRange: { min?: number; max?: number } = {},
): ChartOptions<"line"> => ({
  scales: {
    x: { grid: { display: false }, border: { display: false } },
    y: { ...yRange, grid: { color: C.grid }, border: { display: false }, ticks: { callback: (v) => yTick(Number(v)) } },
  },
  plugins: { tooltip: tooltip(label) },
});

/** A single filled line; `fill` is the translucent version of `color`. */
export const areaData = (labels: string[], data: (number | null)[], color: string, fill: string): ChartData<"line"> => ({
  labels,
  datasets: [{
    data, borderColor: color, backgroundColor: fill,
    fill: true, borderWidth: 2, pointRadius: 4, pointBackgroundColor: color,
    pointBorderColor: C.surface, pointBorderWidth: 2, spanGaps: true,
  }],
});
