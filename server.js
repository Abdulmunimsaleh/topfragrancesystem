/**
 * server.js — Lightweight Node.js HTTP server serving the frontend and
 * providing PostgreSQL (Neon) persistence endpoints (/api/health, /api/state).
 */
'use strict';

require('dotenv').config();
const http = require('http');
const fs = require('fs');
const path = require('path');
const { pool, initSchemaAndSeed, readFullState, writeFullState } = require('./db');

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = __dirname;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readRequestBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function serveStaticFile(req, res, urlPath) {
  const cleanPath = urlPath === '/' ? '/index.html' : urlPath.split('?')[0];
  const safePath = path.normalize(cleanPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(ROOT_DIR, safePath);

  if (!fullPath.startsWith(ROOT_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  // Block sensitive server/config files from static serving
  const base = path.basename(fullPath);
  if (base === '.env' || base === 'server.js' || base === 'db.js' || base === 'db-init.js' || base === 'package.json' || base === 'package-lock.json') {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  fs.readFile(fullPath, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  try {
    if (urlPath === '/api/health' && req.method === 'GET') {
      await pool.query('SELECT 1');
      return sendJson(res, 200, { ok: true, db: 'connected' });
    }

    if (urlPath === '/api/state' && req.method === 'GET') {
      const state = await readFullState();
      return sendJson(res, 200, { ok: true, state });
    }

    if (urlPath === '/api/state' && req.method === 'PUT') {
      const raw = await readRequestBody(req, 5 * 1024 * 1024);
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch (_) {
        return sendJson(res, 400, { ok: false, error: 'Invalid JSON body' });
      }
      if (!parsed || typeof parsed !== 'object' || !parsed.categories || !parsed.sales) {
        return sendJson(res, 400, { ok: false, error: 'Invalid state payload' });
      }
      await writeFullState(parsed);
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      return serveStaticFile(req, res, urlPath);
    }

    res.writeHead(405);
    res.end('Method Not Allowed');
  } catch (err) {
    console.error('Server error:', err);
    sendJson(res, 500, { ok: false, error: err.message || 'Internal server error' });
  }
});

(async () => {
  try {
    await initSchemaAndSeed();
    server.listen(PORT, () => {
      console.log(`Perfume Sales & Profit Tracker running at http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
})();
