import type { IncomingMessage, ServerResponse } from 'node:http';
import { gzipSync } from 'node:zlib';
import { windowSnapshots } from '../shared/history.js';
import { describeError } from './errors.js';
import { getBillionaires, snapshotEntry } from './forbes.js';
import { refreshIfStale } from './reference.js';
import { storage } from './storage.js';
import type { BillionairesData, History, ReferenceData } from '../shared/types.js';

export type Route = 'billionaires' | 'history' | 'reference' | 'cron';
export function sendJson(req: IncomingMessage, res: ServerResponse, status: number, value: unknown): void {
  const json = Buffer.from(JSON.stringify(value));
  const gzip = /\bgzip\b(?!\s*;\s*q=0(?:[\s,]|$))/.test(req.headers['accept-encoding'] || '');
  const body = gzip ? gzipSync(json) : json;
  res.writeHead(status, {
    'Content-Type': 'application/json', 'Cache-Control': 'no-store',
    'Content-Length': body.length, Vary: 'Accept-Encoding',
    ...(gzip ? { 'Content-Encoding': 'gzip' } : {}),
  });
  res.end(body);
}

/** The local server has no cron, so loading the live list also updates its stored data. */
async function updateLocalData(data: BillionairesData): Promise<void> {
  try { await storage.appendToday(snapshotEntry(data)); }
  catch (error) { console.warn(`warning: could not save snapshot: ${describeError(error)}`); }
  await refreshIfStale();
}

/** Shared by Vercel functions and the local development server. */
export async function handleApi(route: Route, req: IncomingMessage, res: ServerResponse, local = false): Promise<void> {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    sendJson(req, res, 405, { error: 'method not allowed' });
    return;
  }
  if (route === 'cron' && process.env.CRON_SECRET && req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    sendJson(req, res, 401, { error: 'unauthorized' });
    return;
  }
  try {
    switch (route) {
      case 'billionaires': {
        const data = await getBillionaires();
        sendJson(req, res, 200, data);
        // Runs after the response: the World Bank API can take 30 seconds to answer.
        if (local) void updateLocalData(data);
        break;
      }
      case 'history': sendJson(req, res, 200, windowSnapshots(await storage.readBestEffort<History>('history.json'))); break;
      case 'reference': sendJson(req, res, 200, await storage.readBestEffort<ReferenceData>('reference.json')); break;
      case 'cron': {
        // Independent jobs: run together to fit the function limit, and let either finish if the other fails.
        const [snapshot, reference] = await Promise.all([
          getBillionaires()
            .then(async (data) => ({ saved: await storage.appendToday(snapshotEntry(data)), count: data.count }))
            .catch((error: unknown) => ({ error: describeError(error) })),
          refreshIfStale(),
        ]);
        if ('error' in snapshot) {
          console.warn(`warning: cron snapshot failed: ${snapshot.error}`);
          sendJson(req, res, 500, { ok: false, error: snapshot.error, reference });
        } else sendJson(req, res, 200, { ok: true, ...snapshot, reference });
        break;
      }
    }
  } catch (error) {
    sendJson(req, res, 502, { error: describeError(error) });
  }
}
