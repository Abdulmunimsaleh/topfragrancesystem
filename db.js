/**
 * db.js — PostgreSQL (Neon) connection pool, schema initialization, seeding,
 * and transactional state read/write helpers.
 */
'use strict';

require('dotenv').config();
const { Pool } = require('pg');

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is not set in environment or .env');
}

const pool = new Pool({
  connectionString,
  ssl: { rejectUnauthorized: false }
});

const DEFAULT_CATEGORIES = [
  { id: 'c7', label: 'Category 7', sortOrder: 1 },
  { id: 'c8', label: 'Category 8', sortOrder: 2 },
  { id: 'c10', label: 'Category 10', sortOrder: 3 },
  { id: 'c36', label: 'Category 3 + 6', sortOrder: 4 }
];

const DEFAULT_SIZES = [
  { id: 's3', label: '3ml', sortOrder: 1 },
  { id: 's6', label: '6ml', sortOrder: 2 },
  { id: 's10', label: '10ml', sortOrder: 3 },
  { id: 's25', label: '25ml', sortOrder: 4 },
  { id: 's3d', label: '3ml Dozen', sortOrder: 5 },
  { id: 's36', label: '3ml + 6ml', sortOrder: 6 }
];

const OIL_PERFUME_PRESETS = {
  c7: {
    s3: { applicable: true, price: 100, profit: 65 },
    s6: { applicable: true, price: 150, profit: 95 },
    s10: { applicable: true, price: 250, profit: 150 },
    s25: { applicable: true, price: 450, profit: 230 },
    s3d: { applicable: true, price: 600, profit: 200 },
    s36: { applicable: false, price: 0, profit: 0 }
  },
  c8: {
    s3: { applicable: true, price: 100, profit: 60 },
    s6: { applicable: true, price: 200, profit: 135 },
    s10: { applicable: true, price: 300, profit: 200 },
    s25: { applicable: true, price: 500, profit: 250 },
    s3d: { applicable: false, price: 0, profit: 0 },
    s36: { applicable: false, price: 0, profit: 0 }
  },
  c10: {
    s3: { applicable: true, price: 100, profit: 55 },
    s6: { applicable: true, price: 200, profit: 125 },
    s10: { applicable: true, price: 300, profit: 180 },
    s25: { applicable: true, price: 500, profit: 210 },
    s3d: { applicable: false, price: 0, profit: 0 },
    s36: { applicable: false, price: 0, profit: 0 }
  },
  c36: {
    s3: { applicable: false, price: 0, profit: 0 },
    s6: { applicable: false, price: 0, profit: 0 },
    s10: { applicable: false, price: 0, profit: 0 },
    s25: { applicable: false, price: 0, profit: 0 },
    s3d: { applicable: false, price: 0, profit: 0 },
    s36: { applicable: true, price: 200, profit: 110 }
  }
};

async function initSchemaAndSeed() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(`
      CREATE TABLE IF NOT EXISTS app_settings (
        id INT PRIMARY KEY DEFAULT 1,
        version INT NOT NULL DEFAULT 1,
        currency_symbol VARCHAR(16) NOT NULL DEFAULT 'KSh',
        business_name VARCHAR(80) NOT NULL DEFAULT '',
        decimals INT NOT NULL DEFAULT 0,
        last_backup_at TIMESTAMPTZ
      );

      CREATE TABLE IF NOT EXISTS categories (
        id VARCHAR(16) PRIMARY KEY,
        label VARCHAR(40) NOT NULL,
        sort_order INT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sizes (
        id VARCHAR(16) PRIMARY KEY,
        label VARCHAR(40) NOT NULL,
        sort_order INT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS category_pricing (
        category_id VARCHAR(16) NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
        size_id VARCHAR(16) NOT NULL REFERENCES sizes(id) ON DELETE CASCADE,
        applicable BOOLEAN NOT NULL DEFAULT TRUE,
        price NUMERIC(14,2) NOT NULL DEFAULT 0,
        profit NUMERIC(14,2) NOT NULL DEFAULT 0,
        PRIMARY KEY (category_id, size_id)
      );

      CREATE TABLE IF NOT EXISTS perfumes (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(60) NOT NULL,
        category_id VARCHAR(16) NOT NULL REFERENCES categories(id),
        active BOOLEAN NOT NULL DEFAULT TRUE,
        archived BOOLEAN NOT NULL DEFAULT FALSE,
        overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS sales_days (
        sale_date VARCHAR(10) PRIMARY KEY,
        cash_received NUMERIC(14,2),
        mobile_money_received NUMERIC(14,2),
        note TEXT NOT NULL DEFAULT '',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS sale_lines (
        sale_date VARCHAR(10) NOT NULL REFERENCES sales_days(sale_date) ON DELETE CASCADE,
        line_key VARCHAR(128) NOT NULL,
        perfume_id VARCHAR(64) NOT NULL,
        perfume_name VARCHAR(60) NOT NULL,
        category_id VARCHAR(16) NOT NULL,
        category_label VARCHAR(40) NOT NULL,
        size_id VARCHAR(16) NOT NULL,
        size_label VARCHAR(40) NOT NULL,
        qty INT NOT NULL CHECK (qty > 0),
        unit_price NUMERIC(14,2) NOT NULL,
        unit_cost NUMERIC(14,2) NOT NULL,
        PRIMARY KEY (sale_date, line_key)
      );
    `);

    // Seed settings if empty
    await client.query(`
      INSERT INTO app_settings (id, version, currency_symbol, business_name, decimals)
      VALUES (1, 1, 'KSh', '', 0)
      ON CONFLICT (id) DO NOTHING;
    `);

    // Seed categories
    for (const c of DEFAULT_CATEGORIES) {
      await client.query(
        `INSERT INTO categories (id, label, sort_order) VALUES ($1, $2, $3)
         ON CONFLICT (id) DO NOTHING;`,
        [c.id, c.label, c.sortOrder]
      );
    }

    // Seed sizes
    for (const s of DEFAULT_SIZES) {
      await client.query(
        `INSERT INTO sizes (id, label, sort_order) VALUES ($1, $2, $3)
         ON CONFLICT (id) DO NOTHING;`,
        [s.id, s.label, s.sortOrder]
      );
    }

    // Seed oil perfume category pricing if not present
    for (const c of DEFAULT_CATEGORIES) {
      for (const s of DEFAULT_SIZES) {
        const preset = (OIL_PERFUME_PRESETS[c.id] && OIL_PERFUME_PRESETS[c.id][s.id]) || {
          applicable: true, price: 0, profit: 0
        };
        await client.query(
          `INSERT INTO category_pricing (category_id, size_id, applicable, price, profit)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (category_id, size_id) DO NOTHING;`,
          [c.id, s.id, preset.applicable, preset.price, preset.profit]
        );
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function readFullState() {
  const settingsRes = await pool.query('SELECT * FROM app_settings WHERE id = 1');
  const catsRes = await pool.query('SELECT id, label, sort_order FROM categories ORDER BY sort_order ASC');
  const sizesRes = await pool.query('SELECT id, label, sort_order FROM sizes ORDER BY sort_order ASC');
  const pricingRes = await pool.query('SELECT category_id, size_id, applicable, price, profit FROM category_pricing');
  const perfumesRes = await pool.query('SELECT * FROM perfumes ORDER BY name ASC');
  const daysRes = await pool.query('SELECT * FROM sales_days ORDER BY sale_date ASC');
  const linesRes = await pool.query('SELECT * FROM sale_lines');

  const sRow = settingsRes.rows[0] || { version: 1, currency_symbol: 'KSh', business_name: '', decimals: 0, last_backup_at: null };
  const categoryPricing = {};
  for (const c of catsRes.rows) {
    categoryPricing[c.id] = {};
  }
  for (const p of pricingRes.rows) {
    if (!categoryPricing[p.category_id]) categoryPricing[p.category_id] = {};
    categoryPricing[p.category_id][p.size_id] = {
      applicable: Boolean(p.applicable),
      price: Number(p.price),
      profit: Number(p.profit)
    };
  }

  const perfumes = perfumesRes.rows.map((r) => ({
    id: r.id,
    name: r.name,
    categoryId: r.category_id,
    active: Boolean(r.active),
    archived: Boolean(r.archived),
    overrides: r.overrides || {},
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString()
  }));

  const sales = {};
  for (const d of daysRes.rows) {
    sales[d.sale_date] = {
      lines: {},
      cashReceived: d.cash_received !== null ? Number(d.cash_received) : null,
      mobileMoneyReceived: d.mobile_money_received !== null ? Number(d.mobile_money_received) : null,
      note: d.note || '',
      updatedAt: d.updated_at ? new Date(d.updated_at).toISOString() : new Date().toISOString()
    };
  }
  for (const ln of linesRes.rows) {
    if (!sales[ln.sale_date]) continue;
    sales[ln.sale_date].lines[ln.line_key] = {
      perfumeId: ln.perfume_id,
      perfumeName: ln.perfume_name,
      categoryId: ln.category_id,
      categoryLabel: ln.category_label,
      sizeId: ln.size_id,
      sizeLabel: ln.size_label,
      qty: Number(ln.qty),
      unitPrice: Number(ln.unit_price),
      unitCost: Number(ln.unit_cost)
    };
  }

  return {
    version: Number(sRow.version || 1),
    settings: {
      currencySymbol: sRow.currency_symbol || 'KSh',
      businessName: sRow.business_name || '',
      decimals: Number(sRow.decimals || 0),
      lastBackupAt: sRow.last_backup_at ? new Date(sRow.last_backup_at).toISOString() : null
    },
    categories: catsRes.rows.map((c) => ({ id: c.id, label: c.label, sortOrder: Number(c.sort_order) })),
    sizes: sizesRes.rows.map((s) => ({ id: s.id, label: s.label, sortOrder: Number(s.sort_order) })),
    categoryPricing,
    perfumes,
    sales
  };
}

async function writeFullState(state) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Settings
    const st = state.settings || {};
    await client.query(
      `INSERT INTO app_settings (id, version, currency_symbol, business_name, decimals, last_backup_at)
       VALUES (1, $1, $2, $3, $4, $5)
       ON CONFLICT (id) DO UPDATE SET
         version = EXCLUDED.version,
         currency_symbol = EXCLUDED.currency_symbol,
         business_name = EXCLUDED.business_name,
         decimals = EXCLUDED.decimals,
         last_backup_at = EXCLUDED.last_backup_at;`,
      [
        state.version || 1,
        st.currencySymbol || 'KSh',
        st.businessName || '',
        Number(st.decimals || 0),
        st.lastBackupAt || null
      ]
    );

    // Category pricing
    const cp = state.categoryPricing || {};
    for (const catId of Object.keys(cp)) {
      for (const sizeId of Object.keys(cp[catId])) {
        const cell = cp[catId][sizeId];
        await client.query(
          `INSERT INTO category_pricing (category_id, size_id, applicable, price, profit)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (category_id, size_id) DO UPDATE SET
             applicable = EXCLUDED.applicable,
             price = EXCLUDED.price,
             profit = EXCLUDED.profit;`,
          [catId, sizeId, Boolean(cell.applicable), Number(cell.price || 0), Number(cell.profit || 0)]
        );
      }
    }

    // Perfumes (replace set cleanly)
    await client.query('DELETE FROM perfumes');
    for (const p of (state.perfumes || [])) {
      await client.query(
        `INSERT INTO perfumes (id, name, category_id, active, archived, overrides, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)`,
        [
          p.id,
          p.name,
          p.categoryId,
          Boolean(p.active),
          Boolean(p.archived),
          JSON.stringify(p.overrides || {}),
          p.createdAt || new Date().toISOString(),
          p.updatedAt || new Date().toISOString()
        ]
      );
    }

    // Sales days & lines (replace set cleanly)
    await client.query('DELETE FROM sales_days');
    const sales = state.sales || {};
    for (const dateKey of Object.keys(sales)) {
      const day = sales[dateKey];
      await client.query(
        `INSERT INTO sales_days (sale_date, cash_received, mobile_money_received, note, updated_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          dateKey,
          day.cashReceived !== null && day.cashReceived !== undefined ? Number(day.cashReceived) : null,
          day.mobileMoneyReceived !== null && day.mobileMoneyReceived !== undefined ? Number(day.mobileMoneyReceived) : null,
          day.note || '',
          day.updatedAt || new Date().toISOString()
        ]
      );

      const lines = day.lines || {};
      for (const lineKey of Object.keys(lines)) {
        const ln = lines[lineKey];
        if (!ln || ln.qty <= 0) continue;
        await client.query(
          `INSERT INTO sale_lines (sale_date, line_key, perfume_id, perfume_name, category_id, category_label, size_id, size_label, qty, unit_price, unit_cost)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [
            dateKey,
            lineKey,
            ln.perfumeId,
            ln.perfumeName,
            ln.categoryId,
            ln.categoryLabel,
            ln.sizeId,
            ln.sizeLabel,
            Math.floor(ln.qty),
            Number(ln.unitPrice),
            Number(ln.unitCost)
          ]
        );
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  pool,
  initSchemaAndSeed,
  readFullState,
  writeFullState
};
