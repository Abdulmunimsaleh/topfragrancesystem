/**
 * netlify/functions/api.js — Netlify Serverless Function bridging
 * /api/health and /api/state to Neon PostgreSQL via db.js.
 */
'use strict';

const { pool, initSchemaAndSeed, readFullState, writeFullState } = require('../../db');

let initPromise = null;
function ensureInit() {
  if (!initPromise) {
    initPromise = initSchemaAndSeed().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

function jsonResponse(statusCode, payload) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    },
    body: JSON.stringify(payload)
  };
}

exports.handler = async (event) => {
  const path = (event.path || '').split('?')[0];
  const method = (event.httpMethod || 'GET').toUpperCase();

  try {
    if (method === 'OPTIONS') {
      return { statusCode: 204, body: '' };
    }

    await ensureInit();

    if (path.endsWith('/health') && method === 'GET') {
      await pool.query('SELECT 1');
      return jsonResponse(200, { ok: true, db: 'connected' });
    }

    if (path.endsWith('/state') && method === 'GET') {
      const state = await readFullState();
      return jsonResponse(200, { ok: true, state });
    }

    if (path.endsWith('/state') && method === 'PUT') {
      let parsed;
      try {
        const raw = event.isBase64Encoded
          ? Buffer.from(event.body || '', 'base64').toString('utf8')
          : (event.body || '');
        parsed = JSON.parse(raw);
      } catch (_) {
        return jsonResponse(400, { ok: false, error: 'Invalid JSON body' });
      }

      if (!parsed || typeof parsed !== 'object' || !parsed.categories || !parsed.sales) {
        return jsonResponse(400, { ok: false, error: 'Invalid state payload' });
      }

      await writeFullState(parsed);
      return jsonResponse(200, { ok: true });
    }

    return jsonResponse(404, { ok: false, error: 'Not found' });
  } catch (err) {
    console.error('Netlify API error:', err);
    return jsonResponse(500, { ok: false, error: err.message || 'Internal server error' });
  }
};
