/**
 * script.js — Application bootstrap, global event listeners, multi-tab sync,
 * and developer-only self-test routine (window.runSelfTests()).
 */
(function (global) {
  'use strict';

  const S = global.PerfumeStorage;
  const C = global.PerfumeCalc;
  const UI = global.PerfumeUI;

  function resolveInitialTab() {
    const hash = (global.location.hash || '').replace(/^#/, '').toLowerCase();
    if (UI.TABS.includes(hash)) return hash;
    const savedTab = S.getSessionTab();
    if (UI.TABS.includes(savedTab)) return savedTab;
    return 'sell';
  }

  function resolveInitialDate() {
    const sessionDate = S.getSessionDate();
    if (sessionDate && S.isValidDateStr(sessionDate)) return sessionDate;
    return S.getLocalTodayStr();
  }

  function initApp() {
    const loaded = S.loadState();
    UI.appUI.state = loaded.state;
    UI.appUI.selectedDate = resolveInitialDate();
    UI.updateStorageBanner(loaded.status);

    // Wire navigation buttons
    document.querySelectorAll('.nav-btn, .mobile-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.getAttribute('data-tab');
        UI.switchTab(tab);
      });
    });

    // Modal close handlers
    document.getElementById('modal-close-btn')?.addEventListener('click', UI.closeModal);
    document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'modal-backdrop') UI.closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const backdrop = document.getElementById('modal-backdrop');
        if (backdrop && !backdrop.classList.contains('hidden')) {
          UI.closeModal();
        }
      }
    });

    // Hash navigation
    global.addEventListener('hashchange', () => {
      const hash = (global.location.hash || '').replace(/^#/, '').toLowerCase();
      if (UI.TABS.includes(hash) && hash !== UI.appUI.activeTab) {
        UI.switchTab(hash, { skipHash: true });
      }
    });

    // Flush pending debounced saves before page unload
    global.addEventListener('beforeunload', () => {
      UI.flushPendingSave();
    });

    // Multi-tab sync: reload state when another tab modifies perfumeTracker.v1
    global.addEventListener('storage', (e) => {
      if (e.key === S.STORAGE_KEY) {
        const reloaded = S.loadState();
        UI.appUI.state = reloaded.state;
        UI.updateStorageBanner(reloaded.status);
        UI.renderActiveTab();
        UI.showToast('Data updated from another browser tab.', 'warning');
      }
    });

    const initialTab = resolveInitialTab();
    UI.switchTab(initialTab);

    // If served via Node/HTTP backend, sync latest state from PostgreSQL
    if (S.isServerMode()) {
      S.fetchServerState().then((res) => {
        if (res.ok && res.state) {
          UI.appUI.state = res.state;
          UI.renderActiveTab();
        } else if (!res.skipped && res.error) {
          UI.showToast('Using local cache (PostgreSQL unreachable).', 'warning');
        }
      });
    }
  }

  // --- Developer-Only Self-Tests (run window.runSelfTests() in console) ---

  global.runSelfTests = function () {
    const results = [];
    function assert(name, cond, detail) {
      if (!cond) {
        results.push({ name, passed: false, detail: detail || 'Assertion failed' });
        throw new Error(`SelfTest FAILED [${name}]: ${detail || ''}`);
      }
      results.push({ name, passed: true });
    }

    // 1. Local date formatting & leap year check
    assert('Leap year 2024 Feb days', S.getDaysInMonth(2024, 2) === 29);
    assert('Non-leap year 2025 Feb days', S.getDaysInMonth(2025, 2) === 28);
    assert('Add days across year boundary', S.addDays('2024-12-31', 1) === '2025-01-01');
    assert('Add days across leap day', S.addDays('2024-02-28', 1) === '2024-02-29');

    // 2. Sanitization
    assert('Qty negative sanitized to 0', S.sanitizeQty('-5') === 0);
    assert('Qty text stripped', S.sanitizeQty('12abc') === 12);
    assert('Qty capped at 9999', S.sanitizeQty('999999') === 9999);
    assert('NonNeg rejects NaN', S.sanitizeNonNegNumber('abc', 2) === 0);

    // 3. Pricing & Snapshot isolation
    const testState = S.createEmptyState();
    testState.categoryPricing.c7.s3 = { applicable: true, price: 350, profit: 150 };
    testState.perfumes.push({
      id: 'p_test1',
      name: 'Test Oud',
      categoryId: 'c7',
      active: true,
      archived: false,
      overrides: {},
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });

    const eff1 = C.getEffectivePricing(testState, testState.perfumes[0], 's3');
    assert('Derived unit cost = price - profit', eff1.cost === 200);
    assert('Not overridden initially', eff1.isOverridden === false);

    // Record sale snapshot on 2025-01-15
    testState.sales['2025-01-15'] = {
      lines: {
        'p_test1|s3': {
          perfumeId: 'p_test1',
          perfumeName: 'Test Oud',
          categoryId: 'c7',
          categoryLabel: 'Category 7',
          sizeId: 's3',
          sizeLabel: '3ml',
          qty: 2,
          unitPrice: eff1.price,
          unitCost: eff1.cost
        }
      },
      cashReceived: null,
      mobileMoneyReceived: null,
      note: '',
      updatedAt: new Date().toISOString()
    };

    // Change price via override
    testState.perfumes[0].overrides.s3 = { price: 500, profit: 250 };
    const eff2 = C.getEffectivePricing(testState, testState.perfumes[0], 's3');
    assert('Override effective price', eff2.price === 500 && eff2.cost === 250 && eff2.isOverridden === true);

    // Historical day report must still use snapshot (350 & 200)
    const dayRep = C.computeDayReport(testState, '2025-01-15');
    assert('Snapshot revenue preserved', dayRep.totals.revenue === 700, `Got ${dayRep.totals.revenue}`);
    assert('Snapshot cost preserved', dayRep.totals.cost === 400, `Got ${dayRep.totals.cost}`);
    assert('Snapshot profit preserved', dayRep.totals.profit === 300, `Got ${dayRep.totals.profit}`);

    // Monthly & Summary agreement
    const monRep = C.computeMonthReport(testState, 2025, 1);
    const sumRep = C.computeSummaryReport(testState, { mode: 'month', year: 2025, month: 1 });
    assert('Monthly equals Day', monRep.totals.revenue === 700 && monRep.totals.profit === 300);
    assert('Summary equals Monthly', sumRep.totals.revenue === monRep.totals.revenue && sumRep.totals.profit === monRep.totals.profit);

    // Margin zero-guard
    assert('Margin zero-guard', C.formatMargin(0, 0) === '—');

    // Escape HTML
    assert('XSS escape', C.escapeHtml('<script>x</script>') === '&lt;script&gt;x&lt;/script&gt;');

    console.table(results);
    console.log(`All ${results.length} self-tests passed!`);
    return { passed: results.length, results };
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
  } else {
    initApp();
  }
})(window);
