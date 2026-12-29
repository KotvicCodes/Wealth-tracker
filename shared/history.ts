import type { History, Snapshot, WindowSnapshots } from './types.js';

const DAY = 86_400_000;
/** Return windows, in days, measured from daily snapshots (1M and 3M). */
export const SNAPSHOT_WINDOWS = [30, 90] as const;

/** The snapshot closest to `days` ago, if one lies within a third of that span. */
export function closestSnapshot(history: History, days: number, now = Date.now()): Snapshot | null {
  const target = now - days * DAY;
  let best: Snapshot | null = null;
  let bestDistance = (days * DAY) / 3;
  for (const [date, snapshot] of Object.entries(history)) {
    const distance = Math.abs((snapshot.asOf || Date.parse(date)) - target);
    if (distance <= bestDistance) { bestDistance = distance; best = snapshot; }
  }
  return best;
}

/**
 * Only the snapshots the return windows need. The full history grows to about
 * 12 MB, so sending all of it would delay every page load by several seconds.
 * Keyed by window so the browser, whose clock may differ, never selects again.
 */
export function windowSnapshots(history: History, now = Date.now()): WindowSnapshots {
  const selected: WindowSnapshots = {};
  for (const days of SNAPSHOT_WINDOWS) {
    const snapshot = closestSnapshot(history, days, now);
    if (snapshot) selected[days] = snapshot;
  }
  return selected;
}
