/**
 * calc.js — Shared single-source-of-truth calculation module.
 * All reports (Dashboard, Sell Daily Summary, Summary, Monthly) derive from
 * the exact same sales records through these pure functions.
 */
(function (global) {
  'use strict';

  // --- Formatting & Escaping ---

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toMinor(amount, decimals) {
    const d = decimals || 0;
    const factor = Math.pow(10, d);
    const n = Number(amount);
    if (!Number.isFinite(n)) return 0;
    return Math.round(n * factor);
  }

  function fromMinor(minor, decimals) {
    const d = decimals || 0;
    const factor = Math.pow(10, d);
    return minor / factor;
  }

  function formatNumber(amount, decimals) {
    const d = typeof decimals === 'number' ? decimals : 0;
    const n = Number(amount);
    const safe = Number.isFinite(n) ? n : 0;
    return safe.toLocaleString(undefined, {
      minimumFractionDigits: d,
      maximumFractionDigits: d
    });
  }

  function formatMoney(amount, settings) {
    const d = settings && typeof settings.decimals === 'number' ? settings.decimals : 0;
    const sym = settings && settings.currencySymbol ? settings.currencySymbol : 'KSh';
    const n = Number(amount);
    const safe = Number.isFinite(n) ? n : 0;
    const absFormatted = Math.abs(safe).toLocaleString(undefined, {
      minimumFractionDigits: d,
      maximumFractionDigits: d
    });
    return safe < 0 ? `-${sym} ${absFormatted}` : `${sym} ${absFormatted}`;
  }

  function formatMargin(profit, revenue) {
    if (!revenue || revenue <= 0) return '—';
    const pct = (profit / revenue) * 100;
    return `${pct.toFixed(1)}%`;
  }

  // --- Effective Pricing Resolution ---

  function getCategoryPricingCell(state, categoryId, sizeId) {
    const catMap = state.categoryPricing && state.categoryPricing[categoryId];
    const cell = catMap && catMap[sizeId];
    if (!cell) return { applicable: false, price: 0, profit: 0 };
    return cell;
  }

  function getEffectivePricing(state, perfume, sizeId) {
    const decimals = state.settings ? state.settings.decimals : 0;
    const catCell = getCategoryPricingCell(state, perfume.categoryId, sizeId);
    const applicable = Boolean(catCell.applicable);
    const override = perfume.overrides && perfume.overrides[sizeId];
    const isOverridden = Boolean(override && typeof override === 'object');

    const rawPrice = isOverridden ? override.price : catCell.price;
    const rawProfit = isOverridden ? override.profit : catCell.profit;

    const priceMinor = toMinor(rawPrice, decimals);
    const profitMinor = Math.min(toMinor(rawProfit, decimals), priceMinor);
    const costMinor = Math.max(0, priceMinor - profitMinor);

    return {
      applicable,
      isOverridden,
      price: fromMinor(priceMinor, decimals),
      profit: fromMinor(profitMinor, decimals),
      cost: fromMinor(costMinor, decimals),
      catDefaultPrice: fromMinor(toMinor(catCell.price, decimals), decimals),
      catDefaultProfit: fromMinor(toMinor(catCell.profit, decimals), decimals),
      catDefaultCost: fromMinor(Math.max(0, toMinor(catCell.price, decimals) - toMinor(catCell.profit, decimals)), decimals)
    };
  }

  // --- Line & Aggregation Primitives ---

  function computeLineMetrics(line, decimals) {
    const d = decimals || 0;
    const qty = line && line.qty > 0 ? Math.floor(line.qty) : 0;
    const unitPriceMinor = toMinor(line ? line.unitPrice : 0, d);
    const unitCostMinor = toMinor(line ? line.unitCost : 0, d);

    const revMinor = qty * unitPriceMinor;
    const costMinor = qty * unitCostMinor;
    const profitMinor = revMinor - costMinor;

    return {
      qty,
      unitPrice: fromMinor(unitPriceMinor, d),
      unitCost: fromMinor(unitCostMinor, d),
      revMinor,
      costMinor,
      profitMinor,
      revenue: fromMinor(revMinor, d),
      cost: fromMinor(costMinor, d),
      profit: fromMinor(profitMinor, d)
    };
  }

  function collectLinesForPredicate(state, datePredicate) {
    const result = [];
    const sales = state.sales || {};
    Object.keys(sales).forEach((dateKey) => {
      if (datePredicate && !datePredicate(dateKey)) return;
      const day = sales[dateKey];
      if (!day || !day.lines) return;
      Object.keys(day.lines).forEach((lineKey) => {
        const ln = day.lines[lineKey];
        if (ln && ln.qty > 0) {
          result.push({ dateKey, lineKey, line: ln });
        }
      });
    });
    return result;
  }

  function aggregateLines(entries, decimals) {
    const d = decimals || 0;
    let items = 0;
    let revMinor = 0;
    let costMinor = 0;
    let profitMinor = 0;

    entries.forEach((entry) => {
      const ln = entry.line || entry;
      const m = computeLineMetrics(ln, d);
      items += m.qty;
      revMinor += m.revMinor;
      costMinor += m.costMinor;
      profitMinor += m.profitMinor;
    });

    const revenue = fromMinor(revMinor, d);
    const cost = fromMinor(costMinor, d);
    const profit = fromMinor(profitMinor, d);
    return {
      items,
      revenue,
      cost,
      profit,
      revMinor,
      costMinor,
      profitMinor,
      marginPct: formatMargin(profit, revenue)
    };
  }

  function buildCategoryBreakdown(state, entries) {
    const d = state.settings ? state.settings.decimals : 0;
    const catMap = new Map();

    // Seed with known categories in order
    (state.categories || []).forEach((cat) => {
      catMap.set(cat.id, {
        categoryId: cat.id,
        categoryLabel: cat.label,
        sortOrder: cat.sortOrder || 99,
        items: 0,
        revMinor: 0,
        costMinor: 0,
        profitMinor: 0
      });
    });

    entries.forEach((entry) => {
      const ln = entry.line || entry;
      const m = computeLineMetrics(ln, d);
      if (m.qty <= 0) return;

      if (!catMap.has(ln.categoryId)) {
        catMap.set(ln.categoryId, {
          categoryId: ln.categoryId,
          categoryLabel: ln.categoryLabel || ln.categoryId,
          sortOrder: 999,
          items: 0,
          revMinor: 0,
          costMinor: 0,
          profitMinor: 0
        });
      }
      const bucket = catMap.get(ln.categoryId);
      bucket.items += m.qty;
      bucket.revMinor += m.revMinor;
      bucket.costMinor += m.costMinor;
      bucket.profitMinor += m.profitMinor;
    });

    const rows = Array.from(catMap.values())
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((b) => {
        const revenue = fromMinor(b.revMinor, d);
        const cost = fromMinor(b.costMinor, d);
        const profit = fromMinor(b.profitMinor, d);
        return {
          categoryId: b.categoryId,
          categoryLabel: b.categoryLabel,
          items: b.items,
          revenue,
          cost,
          profit,
          revMinor: b.revMinor,
          costMinor: b.costMinor,
          profitMinor: b.profitMinor,
          marginPct: formatMargin(profit, revenue)
        };
      });

    return rows;
  }

  function pickCategoryWinners(categoryRows) {
    const withSales = categoryRows.filter((r) => r.items > 0 || r.revMinor > 0);
    if (withSales.length === 0) {
      return { bestSelling: null, mostProfitable: null };
    }

    const bestSelling = withSales.slice().sort((a, b) => {
      if (b.items !== a.items) return b.items - a.items;
      return b.revMinor - a.revMinor;
    })[0];

    const mostProfitable = withSales.slice().sort((a, b) => {
      if (b.profitMinor !== a.profitMinor) return b.profitMinor - a.profitMinor;
      return b.revMinor - a.revMinor;
    })[0];

    return { bestSelling, mostProfitable };
  }

  function buildProductPerformance(state, entries) {
    const d = state.settings ? state.settings.decimals : 0;
    const prodMap = new Map();

    // Lookup current perfume status so we can badge archived/deleted/inactive if helpful
    const perfumeLookup = new Map((state.perfumes || []).map((p) => [p.id, p]));

    entries.forEach((entry) => {
      const ln = entry.line || entry;
      const m = computeLineMetrics(ln, d);
      if (m.qty <= 0) return;

      const key = ln.perfumeId;
      if (!prodMap.has(key)) {
        const currentP = perfumeLookup.get(key);
        prodMap.set(key, {
          perfumeId: ln.perfumeId,
          perfumeName: ln.perfumeName,
          categoryId: ln.categoryId,
          categoryLabel: ln.categoryLabel,
          statusTag: !currentP ? 'Deleted' : (currentP.archived ? 'Archived' : (!currentP.active ? 'Inactive' : 'Active')),
          items: 0,
          revMinor: 0,
          costMinor: 0,
          profitMinor: 0
        });
      }
      const b = prodMap.get(key);
      // Prefer latest snapshot name if multiple lines
      if (ln.perfumeName) b.perfumeName = ln.perfumeName;
      b.items += m.qty;
      b.revMinor += m.revMinor;
      b.costMinor += m.costMinor;
      b.profitMinor += m.profitMinor;
    });

    const rows = Array.from(prodMap.values()).map((b) => {
      const revenue = fromMinor(b.revMinor, d);
      const cost = fromMinor(b.costMinor, d);
      const profit = fromMinor(b.profitMinor, d);
      return {
        perfumeId: b.perfumeId,
        perfumeName: b.perfumeName,
        categoryId: b.categoryId,
        categoryLabel: b.categoryLabel,
        statusTag: b.statusTag,
        items: b.items,
        revenue,
        cost,
        profit,
        revMinor: b.revMinor,
        costMinor: b.costMinor,
        profitMinor: b.profitMinor,
        marginPct: formatMargin(profit, revenue)
      };
    });

    // Default sort: quantity sold desc, ties by revenue desc, then name asc
    rows.sort((a, b) => {
      if (b.items !== a.items) return b.items - a.items;
      if (b.revMinor !== a.revMinor) return b.revMinor - a.revMinor;
      return a.perfumeName.localeCompare(b.perfumeName);
    });

    return rows;
  }

  // --- Report Builders ---

  function computeDayReport(state, dateStr) {
    const d = state.settings ? state.settings.decimals : 0;
    const day = state.sales && state.sales[dateStr] ? state.sales[dateStr] : null;
    const entries = collectLinesForPredicate(state, (k) => k === dateStr);
    const totals = aggregateLines(entries, d);
    const byCategory = buildCategoryBreakdown(state, entries);

    const cash = day && day.cashReceived !== null && day.cashReceived !== undefined ? day.cashReceived : null;
    const mobile = day && day.mobileMoneyReceived !== null && day.mobileMoneyReceived !== undefined ? day.mobileMoneyReceived : null;
    const hasRecon = cash !== null || mobile !== null;
    const receivedMinor = toMinor(cash || 0, d) + toMinor(mobile || 0, d);
    const diffMinor = receivedMinor - totals.revMinor;

    return {
      dateStr,
      totals,
      byCategory,
      reconciliation: {
        hasRecon,
        cashReceived: cash,
        mobileMoneyReceived: mobile,
        totalReceived: fromMinor(receivedMinor, d),
        diff: fromMinor(diffMinor, d),
        diffMinor
      },
      note: day && day.note ? day.note : ''
    };
  }

  function computeMonthReport(state, year, month1to12) {
    const d = state.settings ? state.settings.decimals : 0;
    const monthPrefix = `${year}-${month1to12 < 10 ? '0' + month1to12 : month1to12}-`;
    const entries = collectLinesForPredicate(state, (k) => k.startsWith(monthPrefix));
    const totals = aggregateLines(entries, d);
    const byCategory = buildCategoryBreakdown(state, entries);
    const winners = pickCategoryWinners(byCategory);

    // Group entries by dateKey
    const byDateMap = new Map();
    entries.forEach((entry) => {
      if (!byDateMap.has(entry.dateKey)) byDateMap.set(entry.dateKey, []);
      byDateMap.get(entry.dateKey).push(entry);
    });

    const daysInMonth = global.PerfumeStorage.getDaysInMonth(year, month1to12);
    const days = [];
    for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
      const dateStr = `${monthPrefix}${dayNum < 10 ? '0' + dayNum : dayNum}`;
      const dayEntries = byDateMap.get(dateStr) || [];
      const dayAgg = aggregateLines(dayEntries, d);
      days.push({
        dateStr,
        dayNum,
        items: dayAgg.items,
        revenue: dayAgg.revenue,
        cost: dayAgg.cost,
        profit: dayAgg.profit,
        hasSales: dayAgg.items > 0
      });
    }

    return {
      year,
      month: month1to12,
      totals,
      byCategory,
      bestSellingCategory: winners.bestSelling,
      mostProfitableCategory: winners.mostProfitable,
      days
    };
  }

  function computeSummaryReport(state, options) {
    const d = state.settings ? state.settings.decimals : 0;
    const mode = options && options.mode ? options.mode : 'month'; // 'day' | 'month' | 'all'
    let predicate = null;

    if (mode === 'day') {
      const targetDate = options.dateStr || global.PerfumeStorage.getLocalTodayStr();
      predicate = (k) => k === targetDate;
    } else if (mode === 'month') {
      const y = options.year;
      const m = options.month;
      const prefix = `${y}-${m < 10 ? '0' + m : m}-`;
      predicate = (k) => k.startsWith(prefix);
    }

    const entries = collectLinesForPredicate(state, predicate);
    const totals = aggregateLines(entries, d);
    const byCategory = buildCategoryBreakdown(state, entries);
    const products = buildProductPerformance(state, entries);

    return {
      mode,
      totals,
      byCategory,
      products
    };
  }

  function computeDashboardData(state, todayStr) {
    const d = state.settings ? state.settings.decimals : 0;
    const today = todayStr || global.PerfumeStorage.getLocalTodayStr();
    const dt = global.PerfumeStorage.parseLocalDate(today) || new Date();
    const curYear = dt.getFullYear();
    const curMonth = dt.getMonth() + 1;

    const todayReport = computeDayReport(state, today);
    const monthPrefix = `${curYear}-${curMonth < 10 ? '0' + curMonth : curMonth}-`;
    const monthEntries = collectLinesForPredicate(state, (k) => k.startsWith(monthPrefix));
    const monthTotals = aggregateLines(monthEntries, d);
    const monthCategories = buildCategoryBreakdown(state, monthEntries);
    const monthWinners = pickCategoryWinners(monthCategories);
    const topProducts = buildProductPerformance(state, monthEntries).slice(0, 5);

    const allEntries = collectLinesForPredicate(state, null);
    const allTimeTotals = aggregateLines(allEntries, d);

    // Last 7 days series (oldest -> today)
    const last7Days = [];
    for (let offset = -6; offset <= 0; offset++) {
      const dStr = global.PerfumeStorage.addDays(today, offset);
      const dayEntries = collectLinesForPredicate(state, (k) => k === dStr);
      const agg = aggregateLines(dayEntries, d);
      const parsed = global.PerfumeStorage.parseLocalDate(dStr);
      let shortLabel = dStr.slice(5);
      if (parsed) {
        try {
          shortLabel = parsed.toLocaleDateString(undefined, { weekday: 'short' });
        } catch (_) {}
      }
      last7Days.push({
        dateStr: dStr,
        shortLabel,
        items: agg.items,
        revenue: agg.revenue,
        profit: agg.profit
      });
    }

    // Backup reminder: if lastBackupAt is empty or older than 7 days
    let needsBackupReminder = false;
    const lastBackupAt = state.settings && state.settings.lastBackupAt;
    if (!lastBackupAt) {
      // Only remind if there is actually some data (perfumes or sales)
      if ((state.perfumes && state.perfumes.length > 0) || Object.keys(state.sales || {}).length > 0) {
        needsBackupReminder = true;
      }
    } else {
      const backupMs = Date.parse(lastBackupAt);
      if (!Number.isFinite(backupMs) || (Date.now() - backupMs) > 7 * 24 * 60 * 60 * 1000) {
        needsBackupReminder = true;
      }
    }

    return {
      todayStr: today,
      todayTotals: todayReport.totals,
      monthTotals,
      allTimeTotals,
      last7Days,
      topProducts,
      bestCategoryThisMonth: monthWinners.bestSelling,
      needsBackupReminder
    };
  }

  function perfumeHasSalesHistory(state, perfumeId) {
    const sales = state.sales || {};
    for (const dateKey of Object.keys(sales)) {
      const day = sales[dateKey];
      if (!day || !day.lines) continue;
      for (const lineKey of Object.keys(day.lines)) {
        const ln = day.lines[lineKey];
        if (ln && ln.perfumeId === perfumeId && ln.qty > 0) {
          return true;
        }
      }
    }
    return false;
  }

  global.PerfumeCalc = {
    escapeHtml,
    toMinor,
    fromMinor,
    formatNumber,
    formatMoney,
    formatMargin,
    getCategoryPricingCell,
    getEffectivePricing,
    computeLineMetrics,
    aggregateLines,
    buildCategoryBreakdown,
    buildProductPerformance,
    computeDayReport,
    computeMonthReport,
    computeSummaryReport,
    computeDashboardData,
    perfumeHasSalesHistory
  };
})(window);
