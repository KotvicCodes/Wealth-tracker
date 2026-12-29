import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApi, sendJson, type Route } from './lib/handler.js';

const root = fileURLToPath(new URL('.', import.meta.url));
const production = process.argv.includes('--production');
const vite = production ? undefined : await (await import('vite')).createServer({
  root, server: { middlewareMode: true }, appType: 'spa',
});
const staticRoot = resolve(root, 'dist');
const routes: Route[] = ['billionaires', 'history', 'reference', 'cron'];
const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json',
};

const server = createServer(async (req, res) => {
  let pathname: string;
  try {
    pathname = new URL(req.url || '/', 'http://localhost').pathname;
  } catch {
    sendJson(req, res, 400, { error: 'invalid request URL' });
    return;
  }
  if (pathname.startsWith('/api/')) {
    const route = pathname.slice(5) as Route;
    if (routes.includes(route)) await handleApi(route, req, res, true);
    else sendJson(req, res, 404, { error: 'not found' });
    return;
  }
  if (vite) { vite.middlewares(req, res); return; }
  try {
    const path = resolve(staticRoot, '.' + decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
    if (!path.startsWith(staticRoot + sep)) { res.writeHead(403); res.end(); return; }
    const body = await readFile(path);
    res.writeHead(200, { 'Content-Type': contentTypes[extname(path)] || 'application/octet-stream' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch { res.writeHead(404); res.end('Not found'); }
});

const port = Number(process.env.PORT || 8000);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error('PORT must be a whole number from 0 to 65535.');
  process.exit(1);
}
if (production && !existsSync(resolve(staticRoot, 'index.html'))) {
  console.warn('No production build found. Run "npm run build" first, or use "npm run dev".');
}
server.on('error', (error: NodeJS.ErrnoException) => {
  console.error(error.code === 'EADDRINUSE'
    ? `Port ${port} is already in use. Set PORT to use another one, for example: PORT=8001 npm run dev`
    : `The server could not start (${error.code ?? error.name}).`);
  process.exit(1);
});
server.listen(port, '127.0.0.1', () => console.log(`Wealth Tracker running at http://localhost:${(server.address() as AddressInfo).port}`));
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => { server.close(); void vite?.close(); });
}
