/**
 * storage.js — Data persistence, schema validation, migrations, local date helpers,
 * and backup/restore for the Perfume Sales & Profit Tracking System.
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'perfumeTracker.v1';
  const SESSION_TAB_KEY = 'perfumeTracker.activeTab';
  const SESSION_DATE_KEY = 'perfumeTracker.selectedDate';
  const CURRENT_VERSION = 1;
  const MAX_PERFUMES = 100;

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

  // --- Local Date Helpers (NEVER use toISOString for date keys) ---

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function formatLocalDate(dateObj) {
    const y = dateObj.getFullYear();
    const m = pad2(dateObj.getMonth() + 1);
    const d = pad2(dateObj.getDate());
    return `${y}-${m}-${d}`;
  }

  function getLocalTodayStr() {
    return formatLocalDate(new Date());
  }

  function parseLocalDate(dateStr) {
    if (typeof dateStr !== 'string') return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
    if (!match) return null;
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) {
      return null;
    }
    return dt;
  }

  function isValidDateStr(dateStr) {
    return parseLocalDate(dateStr) !== null;
  }

  function clampDateStr(dateStr) {
    const dt = parseLocalDate(dateStr);
    if (!dt) return getLocalTodayStr();
    return formatLocalDate(dt);
  }

  function addDays(dateStr, deltaDays) {
    const dt = parseLocalDate(dateStr) || new Date();
    const next = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + deltaDays);
    // Clamp to 2000-01-01 .. 2100-12-31
    if (next.getFullYear() < 2000) return '2000-01-01';
    if (next.getFullYear() > 2100) return '2100-12-31';
    return formatLocalDate(next);
  }

  function getDaysInMonth(year, month1to12) {
    return new Date(year, month1to12, 0).getDate();
  }

  function formatDateReadable(dateStr) {
    const dt = parseLocalDate(dateStr);
    if (!dt) return dateStr || '';
    try {
      return dt.toLocaleDateString(undefined, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      });
    } catch (_) {
      const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return `${days[dt.getDay()]}, ${dt.getDate()} ${months[dt.getMonth()]} ${dt.getFullYear()}`;
    }
  }

  function formatMonthReadable(year, month1to12) {
    const dt = new Date(year, month1to12 - 1, 1);
    try {
      return dt.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    } catch (_) {
      const months = ['January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'];
      return `${months[month1to12 - 1]} ${year}`;
    }
  }

  // --- Numeric & String Sanitizers ---

  function sanitizeNonNegNumber(val, decimals, maxVal) {
    const cap = typeof maxVal === 'number' ? maxVal : 100000000;
    if (val === null || val === undefined || val === '') return 0;
    const n = typeof val === 'number' ? val : Number(String(val).replace(/,/g, '').trim());
    if (!Number.isFinite(n) || n < 0) return 0;
    const clamped = Math.min(n, cap);
    const factor = Math.pow(10, decimals || 0);
    return Math.round(clamped * factor) / factor;
  }

  function sanitizeNullableMoney(val, decimals) {
    if (val === null || val === undefined || val === '') return null;
    const str = String(val).replace(/,/g, '').trim();
    if (str === '') return null;
    const n = Number(str);
    if (!Number.isFinite(n) || n < 0) return null;
    const clamped = Math.min(n, 100000000);
    const factor = Math.pow(10, decimals || 0);
    return Math.round(clamped * factor) / factor;
  }

  function sanitizeQty(val) {
    if (val === null || val === undefined || val === '') return 0;
    if (typeof val === 'number') {
      if (!Number.isFinite(val) || val < 0) return 0;
      return Math.min(Math.floor(val), 9999);
    }
    const trimmed = String(val).trim();
    if (!trimmed || trimmed.startsWith('-')) return 0;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const num = Math.floor(Number(trimmed));
      return Number.isFinite(num) && num >= 0 ? Math.min(num, 9999) : 0;
    }
    const cleaned = trimmed.replace(/[^\d]/g, '');
    if (!cleaned) return 0;
    const n = parseInt(cleaned, 10);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(n, 9999);
  }

  function generateId(prefix) {
    const rand = Math.random().toString(36).slice(2, 8);
    const ts = Date.now().toString(36);
    return `${prefix || 'id'}_${ts}${rand}`;
  }

  // --- Default State Factory ---

  function createDefaultCategoryPricing(categories, sizes) {
    const pricing = {};
    (categories || DEFAULT_CATEGORIES).forEach((cat) => {
      pricing[cat.id] = {};
      const catPreset = OIL_PERFUME_PRESETS[cat.id] || {};
      (sizes || DEFAULT_SIZES).forEach((sz) => {
        const preset = catPreset[sz.id];
        pricing[cat.id][sz.id] = preset
          ? { applicable: preset.applicable, price: preset.price, profit: preset.profit }
          : { applicable: true, price: 0, profit: 0 };
      });
    });
    return pricing;
  }

  function createEmptyState() {
    const categories = DEFAULT_CATEGORIES.map((c) => Object.assign({}, c));
    const sizes = DEFAULT_SIZES.map((s) => Object.assign({}, s));
    return {
      version: CURRENT_VERSION,
      settings: {
        currencySymbol: 'KSh',
        businessName: '',
        decimals: 0,
        lastBackupAt: null
      },
      categories,
      sizes,
      categoryPricing: createDefaultCategoryPricing(categories, sizes),
      perfumes: [],
      sales: {}
    };
  }

  // --- Migration & Validation ---

  function migrateData(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('Data is not a valid JSON object.');
    }
    const data = JSON.parse(JSON.stringify(raw));
    const ver = typeof data.version === 'number' ? data.version : 1;
    // Future migrations would run sequentially here:
    // if (ver < 2) { ... ver = 2; }
    data.version = CURRENT_VERSION;
    if (ver > CURRENT_VERSION) {
      throw new Error(`Unsupported future schema version (${ver}).`);
    }
    return data;
  }

  function validateAndSanitizeState(raw) {
    const migrated = migrateData(raw);
    const base = createEmptyState();

    // Settings
    const rawSettings = migrated.settings && typeof migrated.settings === 'object' ? migrated.settings : {};
    const decimals = [0, 1, 2].includes(Number(rawSettings.decimals)) ? Number(rawSettings.decimals) : 0;
    base.settings = {
      currencySymbol: typeof rawSettings.currencySymbol === 'string' && rawSettings.currencySymbol.trim()
        ? rawSettings.currencySymbol.trim().slice(0, 10)
        : 'KSh',
      businessName: typeof rawSettings.businessName === 'string'
        ? rawSettings.businessName.trim().slice(0, 80)
        : '',
      decimals,
      lastBackupAt: typeof rawSettings.lastBackupAt === 'string' ? rawSettings.lastBackupAt : null
    };

    // Categories & Sizes: keep fixed canonical IDs if missing, or preserve valid labels
    if (Array.isArray(migrated.categories) && migrated.categories.length > 0) {
      const catMap = new Map(DEFAULT_CATEGORIES.map((c) => [c.id, Object.assign({}, c)]));
      migrated.categories.forEach((c) => {
        if (c && typeof c.id === 'string' && catMap.has(c.id) && typeof c.label === 'string' && c.label.trim()) {
          catMap.get(c.id).label = c.label.trim().slice(0, 40);
        }
      });
      base.categories = Array.from(catMap.values()).sort((a, b) => a.sortOrder - b.sortOrder);
    }

    if (Array.isArray(migrated.sizes) && migrated.sizes.length > 0) {
      const sizeMap = new Map(DEFAULT_SIZES.map((s) => [s.id, Object.assign({}, s)]));
      migrated.sizes.forEach((s) => {
        if (s && typeof s.id === 'string' && sizeMap.has(s.id) && typeof s.label === 'string' && s.label.trim()) {
          sizeMap.get(s.id).label = s.label.trim().slice(0, 40);
        }
      });
      base.sizes = Array.from(sizeMap.values()).sort((a, b) => a.sortOrder - b.sortOrder);
    }

    const validCatIds = new Set(base.categories.map((c) => c.id));
    const validSizeIds = new Set(base.sizes.map((s) => s.id));

    // Category Pricing
    const rawPricing = migrated.categoryPricing && typeof migrated.categoryPricing === 'object' ? migrated.categoryPricing : {};
    base.categories.forEach((cat) => {
      const catSrc = rawPricing[cat.id] && typeof rawPricing[cat.id] === 'object' ? rawPricing[cat.id] : {};
      base.sizes.forEach((sz) => {
        const cell = catSrc[sz.id] && typeof catSrc[sz.id] === 'object' ? catSrc[sz.id] : {};
        const price = sanitizeNonNegNumber(cell.price, decimals);
        let profit = sanitizeNonNegNumber(cell.profit, decimals);
        if (profit > price) profit = price;
        base.categoryPricing[cat.id][sz.id] = {
          applicable: typeof cell.applicable === 'boolean' ? cell.applicable : true,
          price,
          profit
        };
      });
    });

    // Perfumes
    if (Array.isArray(migrated.perfumes)) {
      const seenIds = new Set();
      const seenNames = new Set();
      let nonArchivedCount = 0;

      migrated.perfumes.forEach((p) => {
        if (!p || typeof p !== 'object') return;
        const name = typeof p.name === 'string' ? p.name.trim().slice(0, 60) : '';
        if (!name) return;
        const nameKey = name.toLowerCase();
        if (seenNames.has(nameKey)) return;

        const archived = Boolean(p.archived);
        if (!archived && nonArchivedCount >= MAX_PERFUMES) return;

        let id = typeof p.id === 'string' && p.id.trim() ? p.id.trim() : generateId('p');
        if (seenIds.has(id)) id = generateId('p');

        const categoryId = validCatIds.has(p.categoryId) ? p.categoryId : base.categories[0].id;
        const overrides = {};
        if (p.overrides && typeof p.overrides === 'object') {
          Object.keys(p.overrides).forEach((sizeId) => {
            if (!validSizeIds.has(sizeId)) return;
            const ov = p.overrides[sizeId];
            if (!ov || typeof ov !== 'object') return;
            const price = sanitizeNonNegNumber(ov.price, decimals);
            let profit = sanitizeNonNegNumber(ov.profit, decimals);
            if (profit > price) profit = price;
            overrides[sizeId] = { price, profit };
          });
        }

        seenIds.add(id);
        seenNames.add(nameKey);
        if (!archived) nonArchivedCount++;

        base.perfumes.push({
          id,
          name,
          categoryId,
          active: typeof p.active === 'boolean' ? p.active : true,
          archived,
          overrides,
          createdAt: typeof p.createdAt === 'string' ? p.createdAt : new Date().toISOString(),
          updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : new Date().toISOString()
        });
      });
    }

    // Sales
    if (migrated.sales && typeof migrated.sales === 'object' && !Array.isArray(migrated.sales)) {
      Object.keys(migrated.sales).forEach((dateKey) => {
        if (!isValidDateStr(dateKey)) return;
        const dayRaw = migrated.sales[dateKey];
        if (!dayRaw || typeof dayRaw !== 'object') return;

        const lines = {};
        if (dayRaw.lines && typeof dayRaw.lines === 'object') {
          Object.keys(dayRaw.lines).forEach((lineKey) => {
            const ln = dayRaw.lines[lineKey];
            if (!ln || typeof ln !== 'object') return;
            const qty = sanitizeQty(ln.qty);
            if (qty <= 0) return;

            const perfumeId = typeof ln.perfumeId === 'string' ? ln.perfumeId : '';
            const sizeId = typeof ln.sizeId === 'string' ? ln.sizeId : '';
            if (!perfumeId || !sizeId) return;

            const unitPrice = sanitizeNonNegNumber(ln.unitPrice, decimals);
            let unitCost = sanitizeNonNegNumber(ln.unitCost, decimals);
            if (unitCost > unitPrice) unitCost = unitPrice;

            const normalizedKey = `${perfumeId}|${sizeId}`;
            lines[normalizedKey] = {
              perfumeId,
              perfumeName: typeof ln.perfumeName === 'string' && ln.perfumeName.trim()
                ? ln.perfumeName.trim().slice(0, 60)
                : 'Unknown Perfume',
              categoryId: typeof ln.categoryId === 'string' ? ln.categoryId : base.categories[0].id,
              categoryLabel: typeof ln.categoryLabel === 'string' && ln.categoryLabel.trim()
                ? ln.categoryLabel.trim().slice(0, 40)
                : 'Category',
              sizeId,
              sizeLabel: typeof ln.sizeLabel === 'string' && ln.sizeLabel.trim()
                ? ln.sizeLabel.trim().slice(0, 40)
                : sizeId,
              qty,
              unitPrice,
              unitCost
            };
          });
        }

        const cashReceived = sanitizeNullableMoney(dayRaw.cashReceived, decimals);
        const mobileMoneyReceived = sanitizeNullableMoney(dayRaw.mobileMoneyReceived, decimals);
        const note = typeof dayRaw.note === 'string' ? dayRaw.note.slice(0, 500) : '';

        // Keep day if it has lines, reconciliation amounts, or a non-empty note
        if (Object.keys(lines).length > 0 || cashReceived !== null || mobileMoneyReceived !== null || note.trim() !== '') {
          base.sales[dateKey] = {
            lines,
            cashReceived,
            mobileMoneyReceived,
            note,
            updatedAt: typeof dayRaw.updatedAt === 'string' ? dayRaw.updatedAt : new Date().toISOString()
          };
        }
      });
    }

    return base;
  }

  // --- Storage Access ---

  const storageStatus = {
    available: true,
    corruptRaw: null,
    lastError: null
  };

  function loadState() {
    storageStatus.corruptRaw = null;
    storageStatus.lastError = null;
    let rawStr = null;
    try {
      rawStr = global.localStorage.getItem(STORAGE_KEY);
      storageStatus.available = true;
    } catch (err) {
      storageStatus.available = false;
      storageStatus.lastError = 'LocalStorage is unavailable (private browsing or restricted storage). Changes will not be saved.';
      return { state: createEmptyState(), status: Object.assign({}, storageStatus) };
    }

    if (rawStr === null || rawStr === '') {
      return { state: createEmptyState(), status: Object.assign({}, storageStatus) };
    }

    try {
      const parsed = JSON.parse(rawStr);
      const state = validateAndSanitizeState(parsed);
      return { state, status: Object.assign({}, storageStatus) };
    } catch (err) {
      // Do NOT overwrite corrupt data
      storageStatus.corruptRaw = rawStr;
      storageStatus.lastError = 'Saved data appears corrupted and could not be loaded. Your raw data has been preserved so you can export it or restore a backup.';
      return { state: createEmptyState(), status: Object.assign({}, storageStatus) };
    }
  }

  function isServerMode() {
    try {
      return global.location && (global.location.protocol === 'http:' || global.location.protocol === 'https:') && typeof global.fetch === 'function';
    } catch (_) {
      return false;
    }
  }

  async function fetchServerState() {
    if (!isServerMode()) return { ok: false, skipped: true };
    try {
      const resp = await global.fetch('/api/state', { cache: 'no-store' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = await resp.json();
      if (!json || !json.ok || !json.state) throw new Error('Invalid server response');
      const state = validateAndSanitizeState(json.state);
      // Update local cache without overwriting corrupt local data if any
      if (storageStatus.corruptRaw === null) {
        try { global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
      }
      return { ok: true, state };
    } catch (err) {
      return { ok: false, error: err.message || 'Could not reach database server' };
    }
  }

  async function pushServerState(state, useKeepalive) {
    if (!isServerMode()) return { ok: false, skipped: true };
    try {
      const resp = await global.fetch('/api/state', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state),
        keepalive: Boolean(useKeepalive)
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = await resp.json();
      return { ok: Boolean(json && json.ok), error: json && json.error ? json.error : null };
    } catch (err) {
      return { ok: false, error: err.message || 'Database sync failed' };
    }
  }

  function saveState(state) {
    if (storageStatus.corruptRaw !== null) {
      // Never overwrite corrupted data silently
      return { ok: false, error: 'Corrupted stored data is protected. Export raw data or import/reset in Settings before saving.' };
    }
    try {
      const json = JSON.stringify(state);
      global.localStorage.setItem(STORAGE_KEY, json);
      storageStatus.available = true;
      storageStatus.lastError = null;
    } catch (err) {
      storageStatus.available = false;
      storageStatus.lastError = 'Failed to save to LocalStorage (storage may be full or disabled). Please export a backup.';
      return { ok: false, error: storageStatus.lastError };
    }

    // Fire-and-forget sync to PostgreSQL backend when served over HTTP/HTTPS
    if (isServerMode()) {
      pushServerState(state, false).then((res) => {
        if (!res.ok && !res.skipped && global.PerfumeUI && global.PerfumeUI.showToast) {
          global.PerfumeUI.showToast('Saved locally; PostgreSQL sync failed.', 'warning');
        }
      });
    }

    return { ok: true, error: null };
  }

  function clearStorageKey() {
    try {
      global.localStorage.removeItem(STORAGE_KEY);
      storageStatus.corruptRaw = null;
      storageStatus.lastError = null;
      return true;
    } catch (_) {
      return false;
    }
  }

  // --- Session Helpers ---

  function getSessionTab() {
    try {
      return global.sessionStorage.getItem(SESSION_TAB_KEY) || '';
    } catch (_) {
      return '';
    }
  }

  function setSessionTab(tab) {
    try {
      global.sessionStorage.setItem(SESSION_TAB_KEY, tab);
    } catch (_) {}
  }

  function getSessionDate() {
    try {
      const d = global.sessionStorage.getItem(SESSION_DATE_KEY);
      return isValidDateStr(d) ? d : '';
    } catch (_) {
      return '';
    }
  }

  function setSessionDate(dateStr) {
    try {
      if (isValidDateStr(dateStr)) {
        global.sessionStorage.setItem(SESSION_DATE_KEY, dateStr);
      }
    } catch (_) {}
  }

  // --- Export / Import / Sample Data ---

  function buildExportPayload(state) {
    return {
      app: 'Perfume Sales & Profit Tracker',
      exportedAt: new Date().toISOString(),
      version: state.version,
      data: state
    };
  }

  function parseImportFileText(text) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (_) {
      throw new Error('The selected file is not valid JSON.');
    }

    // Support both wrapped export payload { app, exportedAt, version, data } and raw state object
    const candidate = parsed && typeof parsed === 'object' && parsed.data && parsed.data.version
      ? parsed.data
      : parsed;

    if (!candidate || typeof candidate !== 'object' || !candidate.categories || !candidate.sales) {
      throw new Error('JSON structure does not match Perfume Tracker backup format.');
    }

    const sanitized = validateAndSanitizeState(candidate);
    const saleDates = Object.keys(sanitized.sales).sort();
    return {
      state: sanitized,
      preview: {
        perfumeCount: sanitized.perfumes.filter((p) => !p.archived).length,
        archivedCount: sanitized.perfumes.filter((p) => p.archived).length,
        saleDaysCount: saleDates.length,
        dateRange: saleDates.length > 0
          ? `${saleDates[0]} to ${saleDates[saleDates.length - 1]}`
          : 'No sales records'
      }
    };
  }

  function mergeStates(currentState, importedState) {
    const merged = validateAndSanitizeState(currentState);
    const existingNames = new Set(merged.perfumes.map((p) => p.name.toLowerCase()));
    const existingIds = new Set(merged.perfumes.map((p) => p.id));
    let activeTotal = merged.perfumes.filter((p) => !p.archived).length;

    // Merge perfumes (skip duplicates by id or case-insensitive name, respect 100 limit)
    importedState.perfumes.forEach((p) => {
      if (existingIds.has(p.id) || existingNames.has(p.name.toLowerCase())) return;
      if (!p.archived && activeTotal >= MAX_PERFUMES) return;
      merged.perfumes.push(JSON.parse(JSON.stringify(p)));
      existingIds.add(p.id);
      existingNames.add(p.name.toLowerCase());
      if (!p.archived) activeTotal++;
    });

    // Merge sales: only add dates not already present in currentState (never overwrite existing dates)
    Object.keys(importedState.sales).forEach((dateKey) => {
      if (!merged.sales[dateKey]) {
        merged.sales[dateKey] = JSON.parse(JSON.stringify(importedState.sales[dateKey]));
      }
    });

    return merged;
  }

  function createSampleState() {
    const sample = createEmptyState();
    sample.settings.businessName = 'Oil Perfume Sales';
    sample.settings.currencySymbol = 'KSh';
    sample.settings.decimals = 0;

    const nowIso = new Date().toISOString();
    sample.perfumes = [
      { id: 'p_sample1', name: 'Sauvage Oil', categoryId: 'c10', active: true, archived: false, overrides: {}, createdAt: nowIso, updatedAt: nowIso },
      { id: 'p_sample2', name: 'Baccarat Rouge 540 Oil', categoryId: 'c10', active: true, archived: false, overrides: { s10: { price: 350, profit: 210 } }, createdAt: nowIso, updatedAt: nowIso },
      { id: 'p_sample3', name: 'Yara Oil', categoryId: 'c7', active: true, archived: false, overrides: {}, createdAt: nowIso, updatedAt: nowIso },
      { id: 'p_sample4', name: 'Khamrah Oil', categoryId: 'c8', active: true, archived: false, overrides: {}, createdAt: nowIso, updatedAt: nowIso },
      { id: 'p_sample5', name: 'Oud Wood 3+6 Combo', categoryId: 'c36', active: true, archived: false, overrides: {}, createdAt: nowIso, updatedAt: nowIso }
    ];

    const today = getLocalTodayStr();
    const yest = addDays(today, -1);
    const twoDaysAgo = addDays(today, -2);

    sample.sales[today] = {
      lines: {
        'p_sample1|s10': { perfumeId: 'p_sample1', perfumeName: 'Sauvage Oil', categoryId: 'c10', categoryLabel: 'Category 10', sizeId: 's10', sizeLabel: '10ml', qty: 2, unitPrice: 300, unitCost: 120 },
        'p_sample3|s3': { perfumeId: 'p_sample3', perfumeName: 'Yara Oil', categoryId: 'c7', categoryLabel: 'Category 7', sizeId: 's3', sizeLabel: '3ml', qty: 4, unitPrice: 100, unitCost: 35 }
      },
      cashReceived: 500,
      mobileMoneyReceived: 500,
      note: 'Busy morning walk-ins',
      updatedAt: nowIso
    };
    sample.sales[yest] = {
      lines: {
        'p_sample2|s10': { perfumeId: 'p_sample2', perfumeName: 'Baccarat Rouge 540 Oil', categoryId: 'c10', categoryLabel: 'Category 10', sizeId: 's10', sizeLabel: '10ml', qty: 1, unitPrice: 350, unitCost: 140 },
        'p_sample4|s6': { perfumeId: 'p_sample4', perfumeName: 'Khamrah Oil', categoryId: 'c8', categoryLabel: 'Category 8', sizeId: 's6', sizeLabel: '6ml', qty: 3, unitPrice: 200, unitCost: 65 },
        'p_sample5|s36': { perfumeId: 'p_sample5', perfumeName: 'Oud Wood 3+6 Combo', categoryId: 'c36', categoryLabel: 'Category 3 + 6', sizeId: 's36', sizeLabel: '3ml + 6ml', qty: 2, unitPrice: 200, unitCost: 90 }
      },
      cashReceived: 550,
      mobileMoneyReceived: 800,
      note: '',
      updatedAt: nowIso
    };
    sample.sales[twoDaysAgo] = {
      lines: {
        'p_sample3|s3d': { perfumeId: 'p_sample3', perfumeName: 'Yara Oil', categoryId: 'c7', categoryLabel: 'Category 7', sizeId: 's3d', sizeLabel: '3ml Dozen', qty: 1, unitPrice: 600, unitCost: 400 }
      },
      cashReceived: 600,
      mobileMoneyReceived: 0,
      note: 'Wholesale dozen order',
      updatedAt: nowIso
    };

    return sample;
  }

  global.PerfumeStorage = {
    STORAGE_KEY,
    CURRENT_VERSION,
    MAX_PERFUMES,
    DEFAULT_CATEGORIES,
    DEFAULT_SIZES,
    formatLocalDate,
    getLocalTodayStr,
    parseLocalDate,
    isValidDateStr,
    clampDateStr,
    addDays,
    getDaysInMonth,
    formatDateReadable,
    formatMonthReadable,
    sanitizeNonNegNumber,
    sanitizeNullableMoney,
    sanitizeQty,
    generateId,
    createEmptyState,
    validateAndSanitizeState,
    loadState,
    saveState,
    isServerMode,
    fetchServerState,
    pushServerState,
    clearStorageKey,
    storageStatus,
    getSessionTab,
    setSessionTab,
    getSessionDate,
    setSessionDate,
    buildExportPayload,
    parseImportFileText,
    mergeStates,
    createSampleState
  };
})(window);
