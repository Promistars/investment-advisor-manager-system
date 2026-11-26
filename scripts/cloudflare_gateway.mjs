import http from 'node:http';
import { isIP } from 'node:net';
import { posix } from 'node:path';

const port = Number(process.env.IAMS_GATEWAY_PORT ?? '44293');
const originPort = Number(process.env.IAMS_PORT ?? '29996');
const authPaths = new Set(['/IAMS/api/auth/login', '/IAMS/api/auth/demo', '/IAMS/api/auth/password']);
const attempts = new Map();
const attemptWindow = 60_000;
let activeAuth = 0;

setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of attempts) if (entry.expires <= now) attempts.delete(ip);
}, attemptWindow).unref();

function admitAuth(request, response) {
  const visitor = request.headers['cf-connecting-ip'];
  const ip = typeof visitor === 'string' && isIP(visitor) ? visitor : request.socket.remoteAddress;
  const now = Date.now();
  const entry = attempts.get(ip);
  const count = entry && entry.expires > now ? entry.count : 0;
  if (activeAuth >= 6 || count >= 15 || (!entry && attempts.size >= 4096)) {
    response.writeHead(429, {
      'Retry-After': '60', 'Cache-Control': 'no-store', 'Content-Type': 'application/json',
    }).end(JSON.stringify({ detail: 'Too many requests. Please try again later.' }));
    return false;
  }
  attempts.set(ip, { count: count + 1, expires: count ? entry.expires : now + attemptWindow });
  activeAuth += 1;
  response.once('close', () => { activeAuth -= 1; });
  return true;
}
const hopHeaders = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'upgrade',
]);

function endToEndHeaders(headers) {
  const excluded = new Set(hopHeaders);
  for (const name of String(headers.connection ?? '').split(',')) {
    excluded.add(name.trim().toLowerCase());
  }
  return Object.fromEntries(Object.entries(headers).filter(([name]) => !excluded.has(name.toLowerCase())));
}

const server = http.createServer((request, response) => {
  let pathname;
  try {
    if (!request.url.startsWith('/') || request.url.startsWith('//')) throw new Error('Invalid URL');
    pathname = posix.normalize(decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
  } catch {
    response.writeHead(400).end('Bad request');
    return;
  }
  // Resolve former document URLs here, before the IAMS-only upstream allowlist.
  if (request.method === 'GET' || request.method === 'HEAD') {
    const url = new URL(request.url, 'http://localhost');
    const path = url.pathname;
    let target = path;
    if (path === '/r' || path === '/r/') {
      target = '/IAMS/shared-report';
    } else if (path === '/IAMS/' || path === '/IAMS/index.html') {
      target = '/IAMS';
    } else if (/^\/login\/?$/.test(path) || /^\/account\/[^/]+\/?$/.test(path) || /^\/client\/[^/]+\/[^/]+\/?$/.test(path)) {
      target = '/IAMS' + path.replace(/\/$/, '');
    }
    const documentPath = /^\/IAMS(?:\/(?:login|reports|settings|shared-report|account\/[^/]+|client\/[^/]+\/[^/]+)\/?)?$/.test(target);
    if (documentPath) {
      target = target.replace(/\/$/, '');
      const obsolete = url.searchParams.getAll('v').includes('layout-20261126');
      if (obsolete) url.searchParams.delete('v', 'layout-20261126');
      if (target !== path || obsolete) {
        response.writeHead(302, { Location: target + url.search, 'Cache-Control': 'no-store' }).end();
        return;
      }
    }
  }

  if (pathname !== '/' && pathname !== '/IAMS' && !pathname.startsWith('/IAMS/')) {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
    return;
  }

  if (authPaths.has(pathname.replace(/\/$/, '')) &&
      (request.method === 'POST' || request.method === 'PUT') && !admitAuth(request, response)) return;

  const headers = endToEndHeaders(request.headers);
  headers['x-forwarded-host'] = request.headers.host ?? 'localhost';
  headers['x-forwarded-proto'] = request.headers['x-forwarded-proto'] ?? 'https';
  const upstream = http.request({
    hostname: '127.0.0.1', port: originPort, method: request.method,
    path: request.url, headers, timeout: 60000,
  }, (incoming) => {
    response.writeHead(incoming.statusCode, endToEndHeaders(incoming.headers));
    incoming.on('error', () => response.destroy());
    incoming.pipe(response);
  });
  upstream.on('timeout', () => upstream.destroy(new Error('Origin timeout')));
  upstream.on('error', (error) => {
    console.error(JSON.stringify({ event: 'origin-error', code: error.code ?? error.message }));
    if (!response.headersSent) {
      response.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end('IAMS is temporarily unavailable');
    } else {
      response.destroy();
    }
  });
  request.on('error', () => upstream.destroy());
  response.on('close', () => { if (!response.writableFinished) upstream.destroy(); });
  request.pipe(upstream);
});

server.listen(port, '127.0.0.1', () => {
  console.log(JSON.stringify({ event: 'listening', port: server.address().port, originPort }));
});
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
