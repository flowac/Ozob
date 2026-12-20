import http from 'node:http';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createSqliteD1Adapter } from './sqlite-d1-adapter.mjs';
import { onRequest as onMiddlewareRequest } from '../functions/_middleware.js';
import { onRequest as onMessagesRequest } from '../functions/api/messages.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const MIGRATION_PATH = path.join(ROOT_DIR, 'migrations', '0001_init.sql');

const PORT = Number(process.env.PORT || 8788);
const HOST = process.env.HOST || '127.0.0.1';
const DB_PATH = process.env.DB_PATH || ':memory:';
const RATE_LIMIT_SALT =
  process.env.RATE_LIMIT_SALT || 'local-dev-salt-do-not-use-in-prod';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
};

const db = createSqliteD1Adapter(DB_PATH, MIGRATION_PATH);

async function fetchStaticAsset(input) {
  const assetUrl =
    input instanceof URL
      ? input
      : new URL(typeof input === 'string' ? input : input.url);
  const pathname = assetUrl.pathname;
  const relPath = pathname === '/' ? '/index.html' : pathname;

  let decoded;
  try {
    decoded = decodeURIComponent(relPath);
  } catch {
    return new Response('Bad Request', {
      status: 400,
      headers: { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  const target = path.resolve(PUBLIC_DIR, `.${decoded}`);
  if (!target.startsWith(PUBLIC_DIR + path.sep) && target !== PUBLIC_DIR) {
    return new Response('Forbidden', {
      status: 403,
      headers: { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  try {
    const data = await readFile(target);
    const ext = path.extname(target).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const cacheControl = pathname.startsWith('/assets/')
      ? 'public, max-age=31536000, immutable'
      : 'no-cache';

    return new Response(data, {
      status: 200,
      headers: {
        ...SECURITY_HEADERS,
        'Content-Type': contentType,
        'Cache-Control': cacheControl,
      },
    });
  } catch {
    return new Response('Not Found', {
      status: 404,
      headers: { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

const env = {
  DB: db,
  DEV_MODE: '1',
  RATE_LIMIT_SALT,
  ASSETS: {
    fetch: fetchStaticAsset,
  },
};

function readBodyBuffer(req, maxBytes = 65536) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('BODY_OVER_CAP'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const hostHeader = req.headers.host || `${HOST}:${PORT}`;
    const urlObj = new URL(req.url || '/', `http://${hostHeader}`);

    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (Array.isArray(v)) {
        headers.set(k, v.join(', '));
      } else if (v !== undefined) {
        headers.set(k, v);
      }
    }
    if (!headers.has('cf-connecting-ip') && !headers.has('x-forwarded-for')) {
      headers.set('x-forwarded-for', req.socket.remoteAddress || '127.0.0.1');
    }

    let body;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      try {
        body = await readBodyBuffer(req);
      } catch {
        res.writeHead(413, {
          ...SECURITY_HEADERS,
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(JSON.stringify({ error: 'Payload too large' }));
        return;
      }
    }

    const webReq = new Request(urlObj.toString(), {
      method: req.method,
      headers,
      body,
    });

    const webRes = await onMiddlewareRequest({
      request: webReq,
      env,
      next: async () => {
        if (urlObj.pathname === '/api/messages') {
          return onMessagesRequest({ request: webReq, env });
        }
        return fetchStaticAsset(urlObj);
      },
    });

    const mergedHeaders = new Headers(SECURITY_HEADERS);
    webRes.headers.forEach((value, key) => {
      mergedHeaders.set(key, value);
    });

    res.writeHead(webRes.status, Object.fromEntries(mergedHeaders.entries()));
    if (webRes.status === 204 || webRes.status === 301 || req.method === 'HEAD') {
      res.end();
      return;
    }

    const buf = Buffer.from(await webRes.arrayBuffer());
    res.end(buf);
  } catch (err) {
    console.error('[dev-server] error:', err);
    res.writeHead(500, {
      ...SECURITY_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
    });
    res.end(JSON.stringify({ error: 'Internal server error' }));
  }
});

server.listen(PORT, HOST, () => {
  console.log(
    `Justice For Bozo dev server running at http://${HOST}:${PORT} (db: ${DB_PATH})`,
  );
});

process.on('SIGINT', () => {
  db.close();
  server.close(() => process.exit(0));
});
process.on('SIGTERM', () => {
  db.close();
  server.close(() => process.exit(0));
});
