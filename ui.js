/**
 * ui.js — UI rendering, targeted DOM updates, modal/toast system, and event handlers.
 */
(function (global) {
  'use strict';

  const S = global.PerfumeStorage;
  const C = global.PerfumeCalc;
  const esc = C.escapeHtml;

  const TABS = ['dashboard', 'sell', 'perfumes', 'summary', 'monthly', 'settings'];

  const appUI = {
    state: null,
    activeTab: 'dashboard',
    selectedDate: S.getLocalTodayStr(),
    sellSearch: '',
    sellCategoryFilter: 'all',
    sellOnlySold: false,
    collapsedCategories: {},
    perfumeSearch: '',
    perfumeCatFilter: 'all',
    perfumeStatusFilter: 'non-archived',
    expandedOverrides: {},
    summaryMode: 'month',
    summaryDate: S.getLocalTodayStr(),
    summaryYear: new Date().getFullYear(),
    summaryMonth: new Date().getMonth() + 1,
    summarySearch: '',
    summarySortKey: 'items',
    summarySortDir: 'desc',
    monthlyYear: new Date().getFullYear(),
    monthlyMonth: new Date().getMonth() + 1,
    saveDebounceTimer: null
  };

  // --- Toast & Modal ---

  function showToast(message, type) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast ${type || ''}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 3200);
  }

  let modalConfirmHandler = null;

  function closeModal() {
    const backdrop = document.getElementById('modal-backdrop');
    if (backdrop) backdrop.classList.add('hidden');
    modalConfirmHandler = null;
  }

  function openModal(options) {
    const backdrop = document.getElementById('modal-backdrop');
    const titleEl = document.getElementById('modal-title');
    const bodyEl = document.getElementById('modal-body');
    const footerEl = document.getElementById('modal-footer');
    if (!backdrop || !titleEl || !bodyEl || !footerEl) return;

    titleEl.textContent = options.title || 'Confirm';
    if (typeof options.bodyHtml === 'string') {
      bodyEl.innerHTML = options.bodyHtml;
    } else {
      bodyEl.textContent = options.bodyText || '';
    }

    footerEl.innerHTML = '';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn';
    cancelBtn.textContent = options.cancelLabel || 'Cancel';
    cancelBtn.addEventListener('click', closeModal);
    footerEl.appendChild(cancelBtn);

    if (Array.isArray(options.buttons)) {
      options.buttons.forEach((btnCfg) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `btn ${btnCfg.className || 'btn-primary'}`;
        b.textContent = btnCfg.label;
        b.addEventListener('click', () => {
          const shouldClose = btnCfg.onClick ? btnCfg.onClick() : true;
          if (shouldClose !== false) closeModal();
        });
        footerEl.appendChild(b);
      });
    } else {
      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = `btn ${options.danger ? 'btn-danger' : 'btn-primary'}`;
      confirmBtn.textContent = options.confirmLabel || 'Confirm';
      modalConfirmHandler = options.onConfirm || null;
      confirmBtn.addEventListener('click', () => {
        if (modalConfirmHandler) {
          const res = modalConfirmHandler();
          if (res === false) return;
        }
        closeModal();
      });
      footerEl.appendChild(confirmBtn);
    }

    backdrop.classList.remove('hidden');
    cancelBtn.focus();
  }

  // --- Persistence Helpers ---

  function updateStorageBanner(status) {
    const banner = document.getElementById('storage-banner');
    const msgEl = document.getElementById('storage-banner-msg');
    const actionsEl = document.getElementById('storage-banner-actions');
    if (!banner || !msgEl || !actionsEl) return;

    const st = status || S.storageStatus;
    if (!st.lastError && st.corruptRaw === null) {
      banner.classList.add('hidden');
      return;
    }

    msgEl.textContent = st.lastError || 'Storage warning.';
    actionsEl.innerHTML = '';

    if (st.corruptRaw !== null) {
      const expRawBtn = document.createElement('button');
      expRawBtn.type = 'button';
      expRawBtn.className = 'btn btn-sm';
      expRawBtn.textContent = 'Export Raw Data';
      expRawBtn.addEventListener('click', () => {
        downloadTextFile(st.corruptRaw, `perfume-tracker-corrupt-${S.getLocalTodayStr()}.txt`, 'text/plain');
      });
      actionsEl.appendChild(expRawBtn);

      const goSettingsBtn = document.createElement('button');
      goSettingsBtn.type = 'button';
      goSettingsBtn.className = 'btn btn-sm';
      goSettingsBtn.textContent = 'Go to Settings';
      goSettingsBtn.addEventListener('click', () => switchTab('settings'));
      actionsEl.appendChild(goSettingsBtn);
    } else {
      const expBtn = document.createElement('button');
      expBtn.type = 'button';
      expBtn.className = 'btn btn-sm';
      expBtn.textContent = 'Export Backup';
      expBtn.addEventListener('click', exportBackupJson);
      actionsEl.appendChild(expBtn);
    }

    banner.classList.remove('hidden');
  }

  function persistNow() {
    const res = S.saveState(appUI.state);
    if (!res.ok) {
      updateStorageBanner(S.storageStatus);
      showToast(res.error || 'Could not save changes.', 'error');
    } else {
      updateStorageBanner(S.storageStatus);
    }
    return res.ok;
  }

  function persistDebounced() {
    if (appUI.saveDebounceTimer) clearTimeout(appUI.saveDebounceTimer);
    appUI.saveDebounceTimer = setTimeout(() => {
      appUI.saveDebounceTimer = null;
      persistNow();
    }, 200);
  }

  function flushPendingSave() {
    if (appUI.saveDebounceTimer) {
      clearTimeout(appUI.saveDebounceTimer);
      appUI.saveDebounceTimer = null;
      persistNow();
    }
  }

  function updateHeaderBrand() {
    const titleEl = document.getElementById('header-business-name');
    if (titleEl) {
      titleEl.textContent = appUI.state.settings.businessName || 'Oil Perfume Sales';
    }
  }

  // --- Navigation ---

  function switchTab(tabName, options) {
    const target = TABS.includes(tabName) ? tabName : 'dashboard';
    flushPendingSave();
    appUI.activeTab = target;
    S.setSessionTab(target);

    if (!options || !options.skipHash) {
      if (global.location.hash !== `#${target}`) {
        global.location.hash = `#${target}`;
      }
    }

    document.querySelectorAll('.nav-btn, .mobile-nav-btn').forEach((btn) => {
      const isAct = btn.getAttribute('data-tab') === target;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
    });

    TABS.forEach((t) => {
      const panel = document.getElementById(`tab-${t}`);
      if (panel) panel.classList.toggle('active', t === target);
    });

    renderActiveTab();
  }

  function renderActiveTab() {
    updateHeaderBrand();
    switch (appUI.activeTab) {
      case 'dashboard': renderDashboard(); break;
      case 'sell': renderSellTab(); break;
      case 'perfumes': renderPerfumesTab(); break;
      case 'summary': renderSummaryTab(); break;
      case 'monthly': renderMonthlyTab(); break;
      case 'settings': renderSettingsTab(); break;
    }
  }

  // --- 6.1 DASHBOARD ---

  function renderDashboard() {
    const panel = document.getElementById('tab-dashboard');
    if (!panel) return;
    const state = appUI.state;
    const settings = state.settings;
    const todayStr = S.getLocalTodayStr();
    const data = C.computeDashboardData(state, todayStr);
    const nonArchivedPerfumes = state.perfumes.filter((p) => !p.archived);

    let html = `
      <div class="section-header">
        <div>
          <h1 class="section-title">${esc(settings.businessName || 'Perfume Business Dashboard')}</h1>
          <p class="section-sub">Today: ${esc(S.formatDateReadable(todayStr))}</p>
        </div>
        <button type="button" id="dash-go-sell" class="btn btn-primary">Go to Sell (today)</button>
      </div>
    `;

    if (data.needsBackupReminder) {
      html += `
        <div class="alert alert-warning">
          <span><strong>Backup reminder:</strong> ${settings.lastBackupAt ? 'Your last backup was over 7 days ago.' : 'You have not exported a backup yet.'} Keep your sales safe.</span>
          <button type="button" id="dash-backup-now" class="btn btn-sm btn-navy">Export Backup</button>
        </div>
      `;
    }

    if (nonArchivedPerfumes.length === 0) {
      html += `
        <div class="card">
          <h2 class="card-title">Welcome! Let's set up your perfumes</h2>
          <p class="section-sub" style="margin-bottom:12px;">Add your categories' default prices and your first perfumes so you can start recording daily sales in seconds.</p>
          <button type="button" id="dash-go-perfumes" class="btn btn-primary">Configure Perfumes</button>
        </div>
      `;
    }

    // Today KPIs
    html += `
      <h2 class="field-label" style="margin: 8px 0;">Today (${esc(S.formatDateReadable(todayStr))})</h2>
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Today Sales</div>
          <div class="kpi-value">${esc(C.formatMoney(data.todayTotals.revenue, settings))}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Today Cost</div>
          <div class="kpi-value">${esc(C.formatMoney(data.todayTotals.cost, settings))}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Today Profit</div>
          <div class="kpi-value profit">${esc(C.formatMoney(data.todayTotals.profit, settings))}</div>
          <div class="kpi-meta">Margin: ${esc(data.todayTotals.marginPct)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Today Items</div>
          <div class="kpi-value">${esc(C.formatNumber(data.todayTotals.items, 0))}</div>
        </div>
      </div>

      <h2 class="field-label" style="margin: 8px 0;">This Month &amp; All-Time</h2>
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Month Sales</div>
          <div class="kpi-value">${esc(C.formatMoney(data.monthTotals.revenue, settings))}</div>
          <div class="kpi-meta">Items: ${esc(C.formatNumber(data.monthTotals.items, 0))}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Month Cost</div>
          <div class="kpi-value">${esc(C.formatMoney(data.monthTotals.cost, settings))}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Month Profit</div>
          <div class="kpi-value profit">${esc(C.formatMoney(data.monthTotals.profit, settings))}</div>
          <div class="kpi-meta">Margin: ${esc(data.monthTotals.marginPct)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">All-Time Profit</div>
          <div class="kpi-value profit">${esc(C.formatMoney(data.allTimeTotals.profit, settings))}</div>
          <div class="kpi-meta">Sales: ${esc(C.formatMoney(data.allTimeTotals.revenue, settings))}</div>
        </div>
      </div>
    `;

    // Last 7 days SVG chart + Top 5 products
    const maxVal = Math.max(1, ...data.last7Days.map((d) => d.revenue));
    const svgW = 560;
    const svgH = 170;
    const padL = 16;
    const padB = 28;
    const chartH = svgH - padB - 14;
    const slotW = (svgW - padL * 2) / 7;

    let barsSvg = '';
    data.last7Days.forEach((d, idx) => {
      const xBase = padL + idx * slotW + 8;
      const barW = Math.max(10, (slotW - 22) / 2);
      const revH = Math.round((d.revenue / maxVal) * chartH);
      const profH = Math.round((Math.max(0, d.profit) / maxVal) * chartH);
      const revY = 14 + (chartH - revH);
      const profY = 14 + (chartH - profH);
      barsSvg += `
        <rect x="${xBase}" y="${revY}" width="${barW}" height="${revH}" rx="3" fill="#b8860b">
          <title>${esc(d.dateStr)} Sales: ${esc(C.formatMoney(d.revenue, settings))}</title>
        </rect>
        <rect x="${xBase + barW + 3}" y="${profY}" width="${barW}" height="${profH}" rx="3" fill="#157347">
          <title>${esc(d.dateStr)} Profit: ${esc(C.formatMoney(d.profit, settings))}</title>
        </rect>
        <text x="${xBase + barW + 1}" y="${svgH - 8}" text-anchor="middle" font-size="11" fill="#5b6270">${esc(d.shortLabel)}</text>
      `;
    });

    html += `<div class="grid-2">`;

    html += `
      <div class="card">
        <h2 class="card-title">Last 7 Days (Sales vs Profit)</h2>
        <div class="svg-chart-wrap">
          <svg viewBox="0 0 ${svgW} ${svgH}" width="100%" height="170" role="img" aria-label="Last 7 days sales and profit bar chart">
            <line x1="${padL}" y1="${14 + chartH}" x2="${svgW - padL}" y2="${14 + chartH}" stroke="#e2dfd7" stroke-width="1"/>
            ${barsSvg}
          </svg>
        </div>
        <div class="field-hint" style="display:flex;gap:14px;margin-top:4px;">
          <span><strong style="color:#b8860b;">■</strong> Sales</span>
          <span><strong style="color:#157347;">■</strong> Profit</span>
        </div>
        <details style="margin-top:8px;">
          <summary class="field-hint" style="cursor:pointer;">View 7-day text summary</summary>
          <div class="table-wrap" style="margin-top:6px;">
            <table>
              <thead><tr><th>Date</th><th class="num">Items</th><th class="num">Sales</th><th class="num">Profit</th></tr></thead>
              <tbody>
                ${data.last7Days.map((d) => `
                  <tr>
                    <td>${esc(d.dateStr)}</td>
                    <td class="num">${d.items}</td>
                    <td class="num">${esc(C.formatMoney(d.revenue, settings))}</td>
                    <td class="num">${esc(C.formatMoney(d.profit, settings))}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    `;

    html += `
      <div class="card">
        <h2 class="card-title">This Month Highlights</h2>
        <div style="margin-bottom:12px;">
          <div class="field-label">Best-Selling Category</div>
          ${data.bestCategoryThisMonth
            ? `<div style="margin-top:4px;"><span class="badge badge-gold">${esc(data.bestCategoryThisMonth.categoryLabel)}</span> &mdash; ${data.bestCategoryThisMonth.items} items (${esc(C.formatMoney(data.bestCategoryThisMonth.revenue, settings))})</div>`
            : `<div class="field-hint">No sales yet this month.</div>`
          }
        </div>
        <div class="field-label" style="margin-bottom:6px;">Top 5 Products This Month</div>
        ${data.topProducts.length === 0
          ? `<p class="field-hint">No product sales recorded this month.</p>`
          : `<div class="table-wrap">
              <table>
                <thead><tr><th>Product</th><th class="num">Qty</th><th class="num">Sales</th><th class="num">Profit</th></tr></thead>
                <tbody>
                  ${data.topProducts.map((p) => `
                    <tr>
                      <td>${esc(p.perfumeName)}</td>
                      <td class="num">${p.items}</td>
                      <td class="num">${esc(C.formatMoney(p.revenue, settings))}</td>
                      <td class="num">${esc(C.formatMoney(p.profit, settings))}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>`
        }
      </div>
    `;

    html += `</div>`;
    panel.innerHTML = html;

    const goSellBtn = document.getElementById('dash-go-sell');
    if (goSellBtn) {
      goSellBtn.addEventListener('click', () => {
        appUI.selectedDate = S.getLocalTodayStr();
        S.setSessionDate(appUI.selectedDate);
        switchTab('sell');
      });
    }
    const goPerfBtn = document.getElementById('dash-go-perfumes');
    if (goPerfBtn) goPerfBtn.addEventListener('click', () => switchTab('perfumes'));
    const bkBtn = document.getElementById('dash-backup-now');
    if (bkBtn) bkBtn.addEventListener('click', exportBackupJson);
  }

  // --- 6.2 SELL TAB ---

  function ensureDayRecord(dateStr) {
    if (!appUI.state.sales[dateStr]) {
      appUI.state.sales[dateStr] = {
        lines: {},
        cashReceived: null,
        mobileMoneyReceived: null,
        note: '',
        updatedAt: new Date().toISOString()
      };
    }
    return appUI.state.sales[dateStr];
  }

  function cleanupDayIfEmpty(dateStr) {
    const day = appUI.state.sales[dateStr];
    if (!day) return;
    const hasLines = day.lines && Object.keys(day.lines).length > 0;
    const hasRecon = day.cashReceived !== null || day.mobileMoneyReceived !== null;
    const hasNote = day.note && day.note.trim() !== '';
    if (!hasLines && !hasRecon && !hasNote) {
      delete appUI.state.sales[dateStr];
    }
  }

  function setSaleLineQty(dateStr, perfume, sizeObj, newQtyRaw) {
    const qty = S.sanitizeQty(newQtyRaw);
    const lineKey = `${perfume.id}|${sizeObj.id}`;
    const day = ensureDayRecord(dateStr);

    if (qty <= 0) {
      if (day.lines[lineKey]) {
        delete day.lines[lineKey];
      }
      day.updatedAt = new Date().toISOString();
      cleanupDayIfEmpty(dateStr);
      return null;
    }

    const existing = day.lines[lineKey];
    if (existing) {
      // Keep stored snapshot!
      existing.qty = qty;
    } else {
      // Capture snapshot when qty goes 0 -> >0
      const cat = appUI.state.categories.find((c) => c.id === perfume.categoryId);
      const eff = C.getEffectivePricing(appUI.state, perfume, sizeObj.id);
      day.lines[lineKey] = {
        perfumeId: perfume.id,
        perfumeName: perfume.name,
        categoryId: perfume.categoryId,
        categoryLabel: cat ? cat.label : perfume.categoryId,
        sizeId: sizeObj.id,
        sizeLabel: sizeObj.label,
        qty,
        unitPrice: eff.price,
        unitCost: eff.cost
      };
    }
    day.updatedAt = new Date().toISOString();
    return day.lines[lineKey];
  }

  function renderSellTab() {
    const panel = document.getElementById('tab-sell');
    if (!panel) return;
    const state = appUI.state;
    const dateStr = appUI.selectedDate;
    const todayStr = S.getLocalTodayStr();
    const isToday = dateStr === todayStr;
    const dayReport = C.computeDayReport(state, dateStr);
    const settings = state.settings;

    let html = `
      <div class="segmented-bar" role="navigation" aria-label="Quick view switch">
        <button type="button" class="segmented-btn active" data-quick-tab="sell">Daily</button>
        <button type="button" class="segmented-btn" data-quick-tab="monthly">Monthly</button>
      </div>

      <div class="sell-sticky-top">
        <div class="date-bar">
          <div>
            <div class="date-display" id="sell-date-readable">${esc(S.formatDateReadable(dateStr))}</div>
            ${!isToday ? `<span class="badge badge-warning">Editing past/other date</span>` : `<span class="badge badge-profit">Today</span>`}
          </div>
          <div class="date-bar-controls">
            <button type="button" id="sell-prev-day" class="btn btn-sm" aria-label="Previous day">&lsaquo;</button>
            <input type="date" id="sell-date-picker" class="input date-picker-input" value="${esc(dateStr)}" min="2000-01-01" max="2100-12-31" aria-label="Select date">
            <button type="button" id="sell-next-day" class="btn btn-sm" aria-label="Next day">&rsaquo;</button>
            <button type="button" id="sell-today-btn" class="btn btn-sm" ${isToday ? 'disabled' : ''}>Today</button>
          </div>
        </div>

        <div class="mini-summary" aria-live="polite">
          <div class="mini-summary-item">
            <span class="mini-summary-label">Total Sales</span>
            <span class="mini-summary-val" id="sell-mini-sales">${esc(C.formatMoney(dayReport.totals.revenue, settings))}</span>
          </div>
          <div class="mini-summary-item">
            <span class="mini-summary-label">Total Profit</span>
            <span class="mini-summary-val profit" id="sell-mini-profit">${esc(C.formatMoney(dayReport.totals.profit, settings))}</span>
          </div>
          <div class="mini-summary-item">
            <span class="mini-summary-label">Items Sold</span>
            <span class="mini-summary-val" id="sell-mini-items">${C.formatNumber(dayReport.totals.items, 0)}</span>
          </div>
        </div>
      </div>

      <div class="kpi-grid" id="sell-top-kpis">
        <div class="kpi-card">
          <div class="kpi-label">Total sales</div>
          <div class="kpi-value" id="sell-kpi-sales">${esc(C.formatMoney(dayReport.totals.revenue, settings))}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Total cost</div>
          <div class="kpi-value" id="sell-kpi-cost">${esc(C.formatMoney(dayReport.totals.cost, settings))}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Total profit</div>
          <div class="kpi-value profit" id="sell-kpi-profit">${esc(C.formatMoney(dayReport.totals.profit, settings))}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Items sold</div>
          <div class="kpi-value" id="sell-kpi-items">${C.formatNumber(dayReport.totals.items, 0)}</div>
        </div>
      </div>

      <div class="sell-filters">
        <div class="sell-filter-row">
          <input type="search" id="sell-search" class="input" placeholder="Search perfumes by name..." value="${esc(appUI.sellSearch)}" aria-label="Search perfumes" style="flex:1;min-width:180px;">
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.86rem;font-weight:600;cursor:pointer;">
            <input type="checkbox" id="sell-only-sold" ${appUI.sellOnlySold ? 'checked' : ''}>
            Only items sold
          </label>
        </div>
        <div class="chip-row" id="sell-cat-chips">
          <button type="button" class="chip ${appUI.sellCategoryFilter === 'all' ? 'active' : ''}" data-cat="all">All Categories</button>
          ${state.categories.map((cat) => `
            <button type="button" class="chip ${appUI.sellCategoryFilter === cat.id ? 'active' : ''}" data-cat="${esc(cat.id)}">${esc(cat.label)}</button>
          `).join('')}
        </div>
      </div>

      <div id="sell-product-list"></div>

      <div class="card" id="sell-daily-summary-card">
        <div class="card-title">
          <span>Daily summary (all categories)</span>
          <button type="button" id="sell-clear-day" class="btn btn-sm btn-outline-danger">Clear this day</button>
        </div>
        <div id="sell-daily-summary-content"></div>
      </div>

      <div class="card">
        <h2 class="card-title">Reconciliation &amp; Day Note</h2>
        <div class="grid-2">
          <div class="field">
            <label class="field-label" for="sell-cash-input">Cash received (${esc(settings.currencySymbol)})</label>
            <input type="number" id="sell-cash-input" class="input" min="0" step="any" inputmode="decimal" placeholder="Optional" value="${dayReport.reconciliation.cashReceived !== null ? esc(dayReport.reconciliation.cashReceived) : ''}">
          </div>
          <div class="field">
            <label class="field-label" for="sell-momo-input">Mobile money received (${esc(settings.currencySymbol)})</label>
            <input type="number" id="sell-momo-input" class="input" min="0" step="any" inputmode="decimal" placeholder="Optional" value="${dayReport.reconciliation.mobileMoneyReceived !== null ? esc(dayReport.reconciliation.mobileMoneyReceived) : ''}">
          </div>
        </div>
        <div id="sell-recon-status" style="margin-bottom:12px;"></div>
        <div class="field" style="margin-bottom:0;">
          <label class="field-label" for="sell-day-note">Day Note</label>
          <textarea id="sell-day-note" class="textarea" placeholder="Optional note for this date...">${esc(dayReport.note)}</textarea>
        </div>
      </div>

      <p class="field-hint" style="text-align:center;margin:10px 0 4px;">Saved automatically on this device and browser.</p>
    `;

    panel.innerHTML = html;
    renderSellProductList();
    updateSellSummaryUI();
    wireSellEvents();
  }

  function renderSellProductList() {
    const container = document.getElementById('sell-product-list');
    if (!container) return;

    const state = appUI.state;
    const dateStr = appUI.selectedDate;
    const dayObj = state.sales[dateStr];
    const dayLines = dayObj && dayObj.lines ? dayObj.lines : {};
    const searchQ = appUI.sellSearch.trim().toLowerCase();
    const settings = state.settings;

    // Build lookup of perfumes by id
    const perfumeMap = new Map(state.perfumes.map((p) => [p.id, p]));

    // Group active perfumes + any inactive/archived/deleted lines present on this date
    let renderedAny = false;
    let html = '';

    state.categories.forEach((cat) => {
      if (appUI.sellCategoryFilter !== 'all' && appUI.sellCategoryFilter !== cat.id) return;

      // Active non-archived perfumes in this category
      const catPerfumes = state.perfumes
        .filter((p) => !p.archived && p.active && p.categoryId === cat.id)
        .sort((a, b) => a.name.localeCompare(b.name));

      // Also find any existing sale lines on this date belonging to this category whose perfume is inactive/archived/deleted
      const extraLinesByPerfume = new Map();
      Object.keys(dayLines).forEach((lineKey) => {
        const ln = dayLines[lineKey];
        if (!ln || ln.qty <= 0 || ln.categoryId !== cat.id) return;
        const p = perfumeMap.get(ln.perfumeId);
        if (!p || p.archived || !p.active || p.categoryId !== cat.id) {
          if (!extraLinesByPerfume.has(ln.perfumeId)) {
            extraLinesByPerfume.set(ln.perfumeId, {
              perfume: p || { id: ln.perfumeId, name: ln.perfumeName, categoryId: ln.categoryId, active: false, archived: true, overrides: {} },
              isReadOnlyMeta: true,
              lines: []
            });
          }
          extraLinesByPerfume.get(ln.perfumeId).lines.push(ln);
        }
      });

      const cardsHtmlParts = [];

      // Category Quick-Sell (direct oil perfume category+size selling, like the screenshots)
      const quickPerfume = {
        id: `cat_${cat.id}`,
        name: cat.label,
        categoryId: cat.id,
        active: true,
        archived: false,
        overrides: {}
      };
      const quickMatchesSearch = !searchQ || cat.label.toLowerCase().includes(searchQ);
      if (quickMatchesSearch) {
        const quickApplicable = state.sizes.filter((sz) => {
          const eff = C.getEffectivePricing(state, quickPerfume, sz.id);
          const hasLine = Boolean(dayLines[`${quickPerfume.id}|${sz.id}`]?.qty > 0);
          return eff.applicable || hasLine;
        });
        const quickSold = quickApplicable.filter((sz) => dayLines[`${quickPerfume.id}|${sz.id}`]?.qty > 0);
        const quickToShow = appUI.sellOnlySold ? quickSold : quickApplicable;

        if (quickToShow.length > 0) {
          let quickRowsHtml = '';
          quickToShow.forEach((sz) => {
            const lineKey = `${quickPerfume.id}|${sz.id}`;
            const existingLine = dayLines[lineKey];
            const qty = existingLine ? existingLine.qty : 0;
            const eff = C.getEffectivePricing(state, quickPerfume, sz.id);
            const unitPrice = existingLine ? existingLine.unitPrice : eff.price;
            const unitCost = existingLine ? existingLine.unitCost : eff.cost;
            const unitProfit = Math.max(0, unitPrice - unitCost);
            const lineRev = existingLine ? C.computeLineMetrics(existingLine, settings.decimals).revenue : 0;

            quickRowsHtml += `
              <div class="sell-size-row" data-line-key="${esc(lineKey)}" data-perfume-id="${esc(quickPerfume.id)}" data-size-id="${esc(sz.id)}" data-cat-id="${esc(cat.id)}">
                <div class="sell-size-info">
                  <div class="sell-size-name">${esc(sz.label)}</div>
                  <div class="sell-size-price" data-role="unit-price">Price ${esc(C.formatNumber(unitPrice, settings.decimals))} &middot; Cost ${esc(C.formatNumber(unitCost, settings.decimals))} &middot; Profit ${esc(C.formatNumber(unitProfit, settings.decimals))}${existingLine ? ' (snapshot)' : ''}</div>
                </div>
                <div class="stepper">
                  <button type="button" class="stepper-btn" data-action="dec" aria-label="Decrease ${esc(cat.label)} ${esc(sz.label)}" ${qty <= 0 ? 'disabled' : ''}>&minus;</button>
                  <input type="text" inputmode="numeric" pattern="[0-9]*" class="stepper-input" data-role="qty-input" value="${qty}" aria-label="Quantity for ${esc(cat.label)} ${esc(sz.label)}">
                  <button type="button" class="stepper-btn" data-action="inc" aria-label="Increase ${esc(cat.label)} ${esc(sz.label)}">+</button>
                </div>
                <div class="sell-line-total" data-role="line-total">${esc(C.formatNumber(lineRev, settings.decimals))}</div>
              </div>
            `;
          });
          cardsHtmlParts.push(`<div class="sell-perfume-card" style="border-top:none;">${quickRowsHtml}</div>`);
        }
      }

      catPerfumes.forEach((perfume) => {
        if (searchQ && !perfume.name.toLowerCase().includes(searchQ)) return;

        const applicableSizes = state.sizes.filter((sz) => {
          const eff = C.getEffectivePricing(state, perfume, sz.id);
          const lineKey = `${perfume.id}|${sz.id}`;
          const hasLine = Boolean(dayLines[lineKey] && dayLines[lineKey].qty > 0);
          return eff.applicable || hasLine;
        });

        if (applicableSizes.length === 0) return;

        const soldSizes = applicableSizes.filter((sz) => {
          const ln = dayLines[`${perfume.id}|${sz.id}`];
          return ln && ln.qty > 0;
        });
        if (appUI.sellOnlySold && soldSizes.length === 0) return;

        const sizesToShow = appUI.sellOnlySold ? soldSizes : applicableSizes;
        let rowsHtml = '';
        sizesToShow.forEach((sz) => {
          const lineKey = `${perfume.id}|${sz.id}`;
          const existingLine = dayLines[lineKey];
          const qty = existingLine ? existingLine.qty : 0;
          const eff = C.getEffectivePricing(state, perfume, sz.id);
          const unitPrice = existingLine ? existingLine.unitPrice : eff.price;
          const lineRev = existingLine ? C.computeLineMetrics(existingLine, settings.decimals).revenue : 0;
          const priceDiffers = existingLine && (existingLine.unitPrice !== eff.price || existingLine.unitCost !== eff.cost) && eff.applicable;

          rowsHtml += `
            <div class="sell-size-row" data-line-key="${esc(lineKey)}" data-perfume-id="${esc(perfume.id)}" data-size-id="${esc(sz.id)}" data-cat-id="${esc(cat.id)}">
              <div class="sell-size-info">
                <div class="sell-size-name">${esc(sz.label)}</div>
                <div class="sell-size-price" data-role="unit-price">${esc(C.formatMoney(unitPrice, settings))} each${existingLine ? ' (snapshot)' : ''}</div>
              </div>
              <div class="stepper">
                <button type="button" class="stepper-btn" data-action="dec" aria-label="Decrease ${esc(perfume.name)} ${esc(sz.label)}" ${qty <= 0 ? 'disabled' : ''}>&minus;</button>
                <input type="text" inputmode="numeric" pattern="[0-9]*" class="stepper-input" data-role="qty-input" value="${qty}" aria-label="Quantity for ${esc(perfume.name)} ${esc(sz.label)}">
                <button type="button" class="stepper-btn" data-action="inc" aria-label="Increase ${esc(perfume.name)} ${esc(sz.label)}">+</button>
              </div>
              <div class="sell-line-total" data-role="line-total">${esc(C.formatMoney(lineRev, settings))}</div>
              ${priceDiffers ? `
                <div class="sell-line-actions">
                  <span>Current price is ${esc(C.formatMoney(eff.price, settings))}</span>
                  <button type="button" class="btn btn-sm" data-action="update-price">Update to current price</button>
                </div>
              ` : ''}
            </div>
          `;
        });

        cardsHtmlParts.push(`
          <div class="sell-perfume-card">
            <div class="sell-perfume-title">
              <span>${esc(perfume.name)}</span>
              <span class="badge">${esc(cat.label)}</span>
            </div>
            ${rowsHtml}
          </div>
        `);
      });

      // Inactive/Archived perfumes with existing sales on this date
      extraLinesByPerfume.forEach((entry) => {
        if (searchQ && !entry.perfume.name.toLowerCase().includes(searchQ)) return;
        let rowsHtml = '';
        entry.lines.forEach((ln) => {
          const lineKey = `${ln.perfumeId}|${ln.sizeId}`;
          const lineRev = C.computeLineMetrics(ln, settings.decimals).revenue;
          rowsHtml += `
            <div class="sell-size-row" data-line-key="${esc(lineKey)}" data-perfume-id="${esc(ln.perfumeId)}" data-size-id="${esc(ln.sizeId)}" data-cat-id="${esc(cat.id)}">
              <div class="sell-size-info">
                <div class="sell-size-name">${esc(ln.sizeLabel)}</div>
                <div class="sell-size-price" data-role="unit-price">${esc(C.formatMoney(ln.unitPrice, settings))} each (snapshot)</div>
              </div>
              <div class="stepper">
                <button type="button" class="stepper-btn" data-action="dec" aria-label="Decrease ${esc(ln.perfumeName)} ${esc(ln.sizeLabel)}" ${ln.qty <= 0 ? 'disabled' : ''}>&minus;</button>
                <input type="text" inputmode="numeric" pattern="[0-9]*" class="stepper-input" data-role="qty-input" value="${ln.qty}" aria-label="Quantity for ${esc(ln.perfumeName)} ${esc(ln.sizeLabel)}">
                <button type="button" class="stepper-btn" data-action="inc" aria-label="Increase ${esc(ln.perfumeName)} ${esc(ln.sizeLabel)}">+</button>
              </div>
              <div class="sell-line-total" data-role="line-total">${esc(C.formatMoney(lineRev, settings))}</div>
            </div>
          `;
        });
        cardsHtmlParts.push(`
          <div class="sell-perfume-card">
            <div class="sell-perfume-title">
              <span>${esc(entry.perfume.name)}</span>
              <span class="badge badge-warning">Inactive/Archived (Past Sale)</span>
            </div>
            ${rowsHtml}
          </div>
        `);
      });

      if (cardsHtmlParts.length > 0) {
        renderedAny = true;
        const isCollapsed = Boolean(appUI.collapsedCategories[cat.id]);
        html += `
          <div class="category-group" data-cat-group="${esc(cat.id)}">
            <button type="button" class="category-group-header" data-toggle-cat="${esc(cat.id)}" aria-expanded="${!isCollapsed}">
              <span class="category-group-title">${esc(cat.label)}</span>
              <span class="category-group-sub" data-cat-subtotal="${esc(cat.id)}">0</span>
            </button>
            <div class="category-group-body ${isCollapsed ? 'hidden' : ''}" data-cat-body="${esc(cat.id)}">
              ${cardsHtmlParts.join('')}
            </div>
            <div class="category-group-footer">
              <span data-cat-footer-qty="${esc(cat.id)}">0 sold</span>
              <span data-cat-footer-cp="${esc(cat.id)}">Cost 0 &middot; Profit 0</span>
            </div>
          </div>
        `;
      }
    });

    if (!renderedAny) {
      html = `
        <div class="card">
          <p class="section-sub" style="margin:0;">
            ${state.perfumes.filter((p) => !p.archived && p.active).length === 0
              ? 'No active perfumes configured yet. Go to the Perfumes tab to add perfumes and prices.'
              : 'No matching perfumes found for the current filters.'}
          </p>
        </div>
      `;
    }

    container.innerHTML = html;
  }

  function updateSellSummaryUI() {
    const state = appUI.state;
    const settings = state.settings;
    const dayReport = C.computeDayReport(state, appUI.selectedDate);

    // Sticky mini-summary & Top 2x2 KPIs
    const miniItems = document.getElementById('sell-mini-items');
    const miniSales = document.getElementById('sell-mini-sales');
    const miniProfit = document.getElementById('sell-mini-profit');
    if (miniItems) miniItems.textContent = C.formatNumber(dayReport.totals.items, 0);
    if (miniSales) miniSales.textContent = C.formatMoney(dayReport.totals.revenue, settings);
    if (miniProfit) miniProfit.textContent = C.formatMoney(dayReport.totals.profit, settings);

    const kpiSales = document.getElementById('sell-kpi-sales');
    const kpiCost = document.getElementById('sell-kpi-cost');
    const kpiProfit = document.getElementById('sell-kpi-profit');
    const kpiItems = document.getElementById('sell-kpi-items');
    if (kpiSales) kpiSales.textContent = C.formatMoney(dayReport.totals.revenue, settings);
    if (kpiCost) kpiCost.textContent = C.formatMoney(dayReport.totals.cost, settings);
    if (kpiProfit) kpiProfit.textContent = C.formatMoney(dayReport.totals.profit, settings);
    if (kpiItems) kpiItems.textContent = C.formatNumber(dayReport.totals.items, 0);

    // Category subtotals in headers and footers
    dayReport.byCategory.forEach((catRow) => {
      const subEl = document.querySelector(`[data-cat-subtotal="${catRow.categoryId}"]`);
      if (subEl) {
        subEl.textContent = C.formatNumber(catRow.revenue, settings.decimals);
      }
      const fQty = document.querySelector(`[data-cat-footer-qty="${catRow.categoryId}"]`);
      if (fQty) {
        fQty.textContent = `${catRow.items} sold`;
      }
      const fCp = document.querySelector(`[data-cat-footer-cp="${catRow.categoryId}"]`);
      if (fCp) {
        fCp.textContent = `Cost ${C.formatNumber(catRow.cost, settings.decimals)} · Profit ${C.formatNumber(catRow.profit, settings.decimals)}`;
      }
    });

    // Daily summary KPIs + table
    const sumContent = document.getElementById('sell-daily-summary-content');
    if (sumContent) {
      sumContent.innerHTML = `
        <div class="kpi-grid" style="margin-bottom:12px;">
          <div class="kpi-card">
            <div class="kpi-label">Total Sales</div>
            <div class="kpi-value">${esc(C.formatMoney(dayReport.totals.revenue, settings))}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Total Cost</div>
            <div class="kpi-value">${esc(C.formatMoney(dayReport.totals.cost, settings))}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Total Profit</div>
            <div class="kpi-value profit">${esc(C.formatMoney(dayReport.totals.profit, settings))}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Items Sold</div>
            <div class="kpi-value">${C.formatNumber(dayReport.totals.items, 0)}</div>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Category</th>
                <th class="num">Qty Sold</th>
                <th class="num">Total Sales</th>
                <th class="num">Total Cost</th>
                <th class="num">Total Profit</th>
              </tr>
            </thead>
            <tbody>
              ${dayReport.byCategory.map((r) => `
                <tr>
                  <td>${esc(r.categoryLabel)}</td>
                  <td class="num">${r.items}</td>
                  <td class="num">${esc(C.formatMoney(r.revenue, settings))}</td>
                  <td class="num">${esc(C.formatMoney(r.cost, settings))}</td>
                  <td class="num">${esc(C.formatMoney(r.profit, settings))}</td>
                </tr>
              `).join('')}
              <tr class="totals-row">
                <td>Total</td>
                <td class="num">${dayReport.totals.items}</td>
                <td class="num">${esc(C.formatMoney(dayReport.totals.revenue, settings))}</td>
                <td class="num">${esc(C.formatMoney(dayReport.totals.cost, settings))}</td>
                <td class="num">${esc(C.formatMoney(dayReport.totals.profit, settings))}</td>
              </tr>
            </tbody>
          </table>
        </div>
      `;
    }

    // Reconciliation status
    const reconEl = document.getElementById('sell-recon-status');
    if (reconEl) {
      const rec = dayReport.reconciliation;
      if (!rec.hasRecon) {
        reconEl.innerHTML = `<span class="field-hint">Enter Cash and/or Mobile money received to check against Total Sales.</span>`;
      } else {
        let badgeCls = 'badge-profit';
        let label = 'Matched';
        if (rec.diffMinor > 0) {
          badgeCls = 'badge-gold';
          label = `Over by ${C.formatMoney(rec.diff, settings)}`;
        } else if (rec.diffMinor < 0) {
          badgeCls = 'badge-danger';
          label = `Short by ${C.formatMoney(Math.abs(rec.diff), settings)}`;
        }
        reconEl.innerHTML = `
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;">
            <span>Received total: <strong>${esc(C.formatMoney(rec.totalReceived, settings))}</strong></span>
            <span class="badge ${badgeCls}">${esc(label)}</span>
          </div>
        `;
      }
    }
  }

  function updateTargetedRowUI(rowEl, perfume, sizeObj) {
    const state = appUI.state;
    const settings = state.settings;
    const dayObj = state.sales[appUI.selectedDate];
    const lineKey = `${perfume.id}|${sizeObj.id}`;
    const line = dayObj && dayObj.lines ? dayObj.lines[lineKey] : null;
    const qty = line ? line.qty : 0;

    const decBtn = rowEl.querySelector('[data-action="dec"]');
    const inputEl = rowEl.querySelector('[data-role="qty-input"]');
    const totalEl = rowEl.querySelector('[data-role="line-total"]');
    const unitPriceEl = rowEl.querySelector('[data-role="unit-price"]');

    if (decBtn) decBtn.disabled = qty <= 0;
    if (inputEl && document.activeElement !== inputEl) inputEl.value = String(qty);

    const eff = C.getEffectivePricing(state, perfume, sizeObj.id);
    const displayPrice = line ? line.unitPrice : eff.price;
    const displayCost = line ? line.unitCost : eff.cost;
    const displayProfit = Math.max(0, displayPrice - displayCost);
    const lineRev = line ? C.computeLineMetrics(line, settings.decimals).revenue : 0;

    if (unitPriceEl) {
      unitPriceEl.textContent = `Price ${C.formatNumber(displayPrice, settings.decimals)} · Cost ${C.formatNumber(displayCost, settings.decimals)} · Profit ${C.formatNumber(displayProfit, settings.decimals)}${line ? ' (snapshot)' : ''}`;
    }
    if (totalEl) {
      totalEl.textContent = C.formatNumber(lineRev, settings.decimals);
      totalEl.classList.remove('flash-update');
      void totalEl.offsetWidth;
      totalEl.classList.add('flash-update');
    }

    updateSellSummaryUI();
  }

  function wireSellEvents() {
    document.querySelectorAll('#tab-sell [data-quick-tab]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.getAttribute('data-quick-tab')));
    });

    const prevBtn = document.getElementById('sell-prev-day');
    const nextBtn = document.getElementById('sell-next-day');
    const todayBtn = document.getElementById('sell-today-btn');
    const picker = document.getElementById('sell-date-picker');

    const changeDate = (newDate) => {
      flushPendingSave();
      appUI.selectedDate = S.clampDateStr(newDate);
      S.setSessionDate(appUI.selectedDate);
      renderSellTab();
    };

    if (prevBtn) prevBtn.addEventListener('click', () => changeDate(S.addDays(appUI.selectedDate, -1)));
    if (nextBtn) nextBtn.addEventListener('click', () => changeDate(S.addDays(appUI.selectedDate, 1)));
    if (todayBtn) todayBtn.addEventListener('click', () => changeDate(S.getLocalTodayStr()));
    if (picker) picker.addEventListener('change', (e) => changeDate(e.target.value));

    const searchEl = document.getElementById('sell-search');
    if (searchEl) {
      searchEl.addEventListener('input', (e) => {
        appUI.sellSearch = e.target.value;
        renderSellProductList();
        updateSellSummaryUI();
      });
    }

    const onlySoldEl = document.getElementById('sell-only-sold');
    if (onlySoldEl) {
      onlySoldEl.addEventListener('change', (e) => {
        appUI.sellOnlySold = e.target.checked;
        renderSellProductList();
        updateSellSummaryUI();
      });
    }

    const chipsEl = document.getElementById('sell-cat-chips');
    if (chipsEl) {
      chipsEl.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-cat]');
        if (!btn) return;
        appUI.sellCategoryFilter = btn.getAttribute('data-cat');
        chipsEl.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c === btn));
        renderSellProductList();
        updateSellSummaryUI();
      });
    }

    const listEl = document.getElementById('sell-product-list');
    if (listEl) {
      // Event delegation for fast 100-perfume list
      listEl.addEventListener('click', (e) => {
        const toggleHeader = e.target.closest('[data-toggle-cat]');
        if (toggleHeader) {
          const catId = toggleHeader.getAttribute('data-toggle-cat');
          appUI.collapsedCategories[catId] = !appUI.collapsedCategories[catId];
          const body = listEl.querySelector(`[data-cat-body="${catId}"]`);
          if (body) body.classList.toggle('hidden', appUI.collapsedCategories[catId]);
          toggleHeader.setAttribute('aria-expanded', String(!appUI.collapsedCategories[catId]));
          return;
        }

        const actionBtn = e.target.closest('[data-action]');
        if (!actionBtn) return;
        const rowEl = actionBtn.closest('.sell-size-row');
        if (!rowEl) return;

        const perfumeId = rowEl.getAttribute('data-perfume-id');
        const sizeId = rowEl.getAttribute('data-size-id');
        const action = actionBtn.getAttribute('data-action');
        const catIdAttr = rowEl.getAttribute('data-cat-id');
        const catObj = appUI.state.categories.find((c) => c.id === catIdAttr);
        const perfume = appUI.state.perfumes.find((p) => p.id === perfumeId) || {
          id: perfumeId, name: catObj ? `${catObj.label} (Quick Sale)` : 'Perfume', categoryId: catIdAttr, overrides: {}
        };
        const sizeObj = appUI.state.sizes.find((s) => s.id === sizeId) || { id: sizeId, label: sizeId };
        const dayObj = appUI.state.sales[appUI.selectedDate];
        const currentQty = dayObj && dayObj.lines && dayObj.lines[`${perfumeId}|${sizeId}`]
          ? dayObj.lines[`${perfumeId}|${sizeId}`].qty
          : 0;

        if (action === 'inc') {
          setSaleLineQty(appUI.selectedDate, perfume, sizeObj, currentQty + 1);
          const inputEl = rowEl.querySelector('[data-role="qty-input"]');
          if (inputEl) inputEl.value = String(Math.min(9999, currentQty + 1));
          persistNow();
          updateTargetedRowUI(rowEl, perfume, sizeObj);
        } else if (action === 'dec') {
          const nextQ = Math.max(0, currentQty - 1);
          setSaleLineQty(appUI.selectedDate, perfume, sizeObj, nextQ);
          const inputEl = rowEl.querySelector('[data-role="qty-input"]');
          if (inputEl) inputEl.value = String(nextQ);
          persistNow();
          updateTargetedRowUI(rowEl, perfume, sizeObj);
        } else if (action === 'update-price') {
          const eff = C.getEffectivePricing(appUI.state, perfume, sizeId);
          openModal({
            title: 'Update Line to Current Price?',
            bodyText: `Replace the saved snapshot price for "${perfume.name} (${sizeObj.label})" on ${S.formatDateReadable(appUI.selectedDate)} with the current price (${C.formatMoney(eff.price, appUI.state.settings)})?`,
            confirmLabel: 'Update Price',
            onConfirm: () => {
              const ln = appUI.state.sales[appUI.selectedDate]?.lines?.[`${perfumeId}|${sizeId}`];
              if (ln) {
                ln.unitPrice = eff.price;
                ln.unitCost = eff.cost;
                appUI.state.sales[appUI.selectedDate].updatedAt = new Date().toISOString();
                persistNow();
                renderSellProductList();
                updateSellSummaryUI();
                showToast('Line price updated to current price.', 'success');
              }
            }
          });
        }
      });

      listEl.addEventListener('focusin', (e) => {
        if (e.target.matches('[data-role="qty-input"]')) {
          e.target.select();
        }
      });

      listEl.addEventListener('input', (e) => {
        if (!e.target.matches('[data-role="qty-input"]')) return;
        const rowEl = e.target.closest('.sell-size-row');
        if (!rowEl) return;
        const sanitized = S.sanitizeQty(e.target.value);
        if (String(sanitized) !== e.target.value && e.target.value !== '') {
          e.target.value = String(sanitized);
        }
        const perfumeId = rowEl.getAttribute('data-perfume-id');
        const sizeId = rowEl.getAttribute('data-size-id');
        const catIdAttr = rowEl.getAttribute('data-cat-id');
        const catObj = appUI.state.categories.find((c) => c.id === catIdAttr);
        const perfume = appUI.state.perfumes.find((p) => p.id === perfumeId) || {
          id: perfumeId, name: catObj ? `${catObj.label} (Quick Sale)` : 'Perfume', categoryId: catIdAttr, overrides: {}
        };
        const sizeObj = appUI.state.sizes.find((s) => s.id === sizeId) || { id: sizeId, label: sizeId };
        setSaleLineQty(appUI.selectedDate, perfume, sizeObj, sanitized);
        persistDebounced();
        updateTargetedRowUI(rowEl, perfume, sizeObj);
      });

      listEl.addEventListener('focusout', (e) => {
        if (!e.target.matches('[data-role="qty-input"]')) return;
        const sanitized = S.sanitizeQty(e.target.value);
        e.target.value = String(sanitized);
        flushPendingSave();
      });
    }

    // Reconciliation & Note
    const cashEl = document.getElementById('sell-cash-input');
    const momoEl = document.getElementById('sell-momo-input');
    const noteEl = document.getElementById('sell-day-note');

    const saveRecon = () => {
      const d = appUI.state.settings.decimals;
      const day = ensureDayRecord(appUI.selectedDate);
      day.cashReceived = S.sanitizeNullableMoney(cashEl ? cashEl.value : '', d);
      day.mobileMoneyReceived = S.sanitizeNullableMoney(momoEl ? momoEl.value : '', d);
      day.note = noteEl ? noteEl.value.slice(0, 500) : '';
      day.updatedAt = new Date().toISOString();
      cleanupDayIfEmpty(appUI.selectedDate);
      persistDebounced();
      updateSellSummaryUI();
    };

    if (cashEl) { cashEl.addEventListener('input', saveRecon); cashEl.addEventListener('blur', flushPendingSave); }
    if (momoEl) { momoEl.addEventListener('input', saveRecon); momoEl.addEventListener('blur', flushPendingSave); }
    if (noteEl) { noteEl.addEventListener('input', saveRecon); noteEl.addEventListener('blur', flushPendingSave); }

    const clearDayBtn = document.getElementById('sell-clear-day');
    if (clearDayBtn) {
      clearDayBtn.addEventListener('click', () => {
        openModal({
          title: 'Clear Sales for This Day?',
          bodyText: `Remove all recorded quantities for ${S.formatDateReadable(appUI.selectedDate)}? Other dates and perfume settings will not be affected.`,
          danger: true,
          confirmLabel: 'Clear Day',
          onConfirm: () => {
            const day = appUI.state.sales[appUI.selectedDate];
            if (day) {
              day.lines = {};
              day.updatedAt = new Date().toISOString();
              cleanupDayIfEmpty(appUI.selectedDate);
              persistNow();
            }
            renderSellTab();
            showToast('Cleared sales for this date.', 'success');
          }
        });
      });
    }
  }

  // --- 6.3 PERFUMES TAB ---

  function showSavedPill() {
    const pill = document.getElementById('perfumes-saved-pill');
    if (!pill) return;
    pill.textContent = 'Saved';
    pill.classList.remove('hidden');
    clearTimeout(pill._timer);
    pill._timer = setTimeout(() => pill.classList.add('hidden'), 1800);
  }

  function renderPerfumesTab() {
    const panel = document.getElementById('tab-perfumes');
    if (!panel) return;
    const state = appUI.state;
    const settings = state.settings;
    const nonArchivedCount = state.perfumes.filter((p) => !p.archived).length;

    let html = `
      <div class="section-header">
        <div>
          <h1 class="section-title">Perfumes &amp; Pricing</h1>
          <p class="section-sub">Active &amp; Inactive perfumes: <strong>${nonArchivedCount} / ${S.MAX_PERFUMES}</strong></p>
        </div>
        <span id="perfumes-saved-pill" class="badge badge-profit hidden">Saved</span>
      </div>

      <div class="alert alert-info">
        <span><strong>Price Snapshot Rule:</strong> Changing a category or perfume price affects only <strong>future new sale lines</strong>, never existing recorded sales.</span>
      </div>

      <div class="card">
        <h2 class="card-title">Section A: Category Price List</h2>
        <p class="field-hint" style="margin-bottom:10px;">Set default Selling Price &amp; Profit per size. Unit Cost = Selling Price &minus; Profit (auto-calculated).</p>
        <div id="cat-pricing-container">
          ${state.categories.map((cat) => `
            <div class="cat-pricing-card">
              <div class="field-label" style="font-size:0.98rem;">${esc(cat.label)}</div>
              <div class="cat-pricing-grid">
                ${state.sizes.map((sz) => {
                  const cell = C.getCategoryPricingCell(state, cat.id, sz.id);
                  const cost = Math.max(0, cell.price - cell.profit);
                  return `
                    <div class="cat-size-box" data-cat-cell="${esc(cat.id)}|${esc(sz.id)}">
                      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
                        <strong>${esc(sz.label)}</strong>
                        <label style="font-size:0.8rem;display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
                          <input type="checkbox" data-cat-applicable ${cell.applicable ? 'checked' : ''}>
                          Applicable
                        </label>
                      </div>
                      <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                        <div>
                          <label class="field-hint">Price (${esc(settings.currencySymbol)})</label>
                          <input type="number" class="input input-sm" data-cat-price min="0" step="any" value="${esc(cell.price)}" ${!cell.applicable ? 'disabled' : ''}>
                        </div>
                        <div>
                          <label class="field-hint">Profit (${esc(settings.currencySymbol)})</label>
                          <input type="number" class="input input-sm" data-cat-profit min="0" step="any" value="${esc(cell.profit)}" ${!cell.applicable ? 'disabled' : ''}>
                        </div>
                      </div>
                      <div class="field-hint" style="margin-top:4px;">Cost: <strong data-cat-cost>${esc(C.formatMoney(cost, settings))}</strong></div>
                      <div class="inline-error hidden" data-cat-err></div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="card">
        <h2 class="card-title">Section B: Add New Perfume (${nonArchivedCount} / ${S.MAX_PERFUMES})</h2>
        <form id="add-perfume-form" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;align-items:end;">
          <div class="field" style="margin:0;">
            <label class="field-label" for="new-perfume-name">Perfume Name</label>
            <input type="text" id="new-perfume-name" class="input" maxlength="60" placeholder="e.g. Sauvage Elixir" required>
          </div>
          <div class="field" style="margin:0;">
            <label class="field-label" for="new-perfume-cat">Category</label>
            <select id="new-perfume-cat" class="select">
              ${state.categories.map((c) => `<option value="${esc(c.id)}">${esc(c.label)}</option>`).join('')}
            </select>
          </div>
          <div class="field" style="margin:0;">
            <label style="display:inline-flex;align-items:center;gap:6px;min-height:40px;font-weight:600;font-size:0.88rem;">
              <input type="checkbox" id="new-perfume-active" checked>
              Active (visible in Sell)
            </label>
          </div>
          <div>
            <button type="submit" class="btn btn-primary" style="width:100%;" ${nonArchivedCount >= S.MAX_PERFUMES ? 'disabled' : ''}>Add Perfume</button>
          </div>
        </form>
        <div id="add-perfume-err" class="inline-error hidden"></div>
        ${nonArchivedCount >= S.MAX_PERFUMES ? `<div class="inline-error" style="margin-top:6px;">Maximum limit of ${S.MAX_PERFUMES} perfumes reached. Archive or delete unused perfumes first.</div>` : ''}
      </div>

      <div class="card">
        <div class="card-title">
          <span>Perfume List</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" id="bulk-activate-btn" class="btn btn-sm">Activate all in category</button>
            <button type="button" id="bulk-deactivate-btn" class="btn btn-sm">Deactivate all in category</button>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;margin-bottom:12px;">
          <input type="search" id="perfume-search" class="input input-sm" placeholder="Search perfume..." value="${esc(appUI.perfumeSearch)}">
          <select id="perfume-cat-filter" class="select input-sm">
            <option value="all">All Categories</option>
            ${state.categories.map((c) => `<option value="${esc(c.id)}" ${appUI.perfumeCatFilter === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}
          </select>
          <select id="perfume-status-filter" class="select input-sm">
            <option value="non-archived" ${appUI.perfumeStatusFilter === 'non-archived' ? 'selected' : ''}>Active &amp; Inactive</option>
            <option value="active" ${appUI.perfumeStatusFilter === 'active' ? 'selected' : ''}>Active only</option>
            <option value="inactive" ${appUI.perfumeStatusFilter === 'inactive' ? 'selected' : ''}>Inactive only</option>
            <option value="archived" ${appUI.perfumeStatusFilter === 'archived' ? 'selected' : ''}>Archived</option>
          </select>
        </div>
        <div id="perfume-list-container"></div>
      </div>
    `;

    panel.innerHTML = html;
    renderPerfumeListItems();
    wirePerfumesEvents();
  }

  function renderPerfumeListItems() {
    const container = document.getElementById('perfume-list-container');
    if (!container) return;
    const state = appUI.state;
    const settings = state.settings;
    const q = appUI.perfumeSearch.trim().toLowerCase();

    const filtered = state.perfumes.filter((p) => {
      if (appUI.perfumeStatusFilter === 'non-archived' && p.archived) return false;
      if (appUI.perfumeStatusFilter === 'active' && (p.archived || !p.active)) return false;
      if (appUI.perfumeStatusFilter === 'inactive' && (p.archived || p.active)) return false;
      if (appUI.perfumeStatusFilter === 'archived' && !p.archived) return false;
      if (appUI.perfumeCatFilter !== 'all' && p.categoryId !== appUI.perfumeCatFilter) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    }).sort((a, b) => a.name.localeCompare(b.name));

    if (filtered.length === 0) {
      container.innerHTML = `<p class="field-hint">No perfumes match the selected filters.</p>`;
      return;
    }

    container.innerHTML = filtered.map((p) => {
      const isExpanded = Boolean(appUI.expandedOverrides[p.id]);
      const overrideCount = p.overrides ? Object.keys(p.overrides).length : 0;
      return `
        <div class="perfume-card" data-perfume-card="${esc(p.id)}">
          <div class="perfume-card-top">
            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;flex:1;min-width:220px;">
              <input type="text" class="input input-sm" data-p-name value="${esc(p.name)}" maxlength="60" style="max-width:220px;font-weight:700;" aria-label="Perfume name">
              <select class="select input-sm" data-p-cat style="width:auto;" aria-label="Perfume category">
                ${state.categories.map((c) => `<option value="${esc(c.id)}" ${p.categoryId === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}
              </select>
              ${p.archived
                ? `<span class="badge badge-warning">Archived</span>`
                : `<label style="display:inline-flex;align-items:center;gap:4px;font-size:0.84rem;font-weight:600;cursor:pointer;">
                    <input type="checkbox" data-p-active ${p.active ? 'checked' : ''}> Active
                   </label>`
              }
            </div>
            <div class="perfume-card-actions">
              <button type="button" class="btn btn-sm" data-p-toggle-ov>
                Custom prices ${overrideCount > 0 ? `(${overrideCount})` : ''} ${isExpanded ? '▲' : '▼'}
              </button>
              ${p.archived
                ? `<button type="button" class="btn btn-sm" data-p-unarchive>Restore</button>`
                : `<button type="button" class="btn btn-sm btn-outline-danger" data-p-delete>Delete / Archive</button>`
              }
            </div>
          </div>
          <div class="inline-error hidden" data-p-err></div>
          ${isExpanded ? `
            <div class="override-grid">
              ${state.sizes.map((sz) => {
                const eff = C.getEffectivePricing(state, p, sz.id);
                if (!eff.applicable) {
                  return `<div class="override-cell"><div class="field-label">${esc(sz.label)}</div><div class="field-hint">Not applicable in this category</div></div>`;
                }
                const ov = p.overrides && p.overrides[sz.id];
                return `
                  <div class="override-cell" data-ov-size="${esc(sz.id)}">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;">
                      <strong>${esc(sz.label)}</strong>
                      <span class="badge ${eff.isOverridden ? 'badge-gold' : ''}">${eff.isOverridden ? 'Overridden' : 'Inherited'}</span>
                    </div>
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                      <div>
                        <label class="field-hint">Price</label>
                        <input type="number" class="input input-sm" data-ov-price min="0" step="any" placeholder="${esc(eff.catDefaultPrice)}" value="${ov ? esc(ov.price) : ''}">
                      </div>
                      <div>
                        <label class="field-hint">Profit</label>
                        <input type="number" class="input input-sm" data-ov-profit min="0" step="any" placeholder="${esc(eff.catDefaultProfit)}" value="${ov ? esc(ov.profit) : ''}">
                      </div>
                    </div>
                    <div style="display:flex;align-items:center;justify-content:space-between;margin-top:6px;">
                      <span class="field-hint">Cost: <strong data-ov-cost>${esc(C.formatMoney(eff.cost, settings))}</strong></span>
                      ${eff.isOverridden ? `<button type="button" class="btn btn-sm" data-ov-reset>Reset</button>` : ''}
                    </div>
                    <div class="inline-error hidden" data-ov-err></div>
                  </div>
                `;
              }).join('')}
            </div>
          ` : ''}
        </div>
      `;
    }).join('');
  }

  function wirePerfumesEvents() {
    // Section A: Category Pricing
    const catContainer = document.getElementById('cat-pricing-container');
    if (catContainer) {
      catContainer.addEventListener('change', (e) => {
        if (!e.target.matches('[data-cat-applicable]')) return;
        const box = e.target.closest('[data-cat-cell]');
        const [catId, sizeId] = box.getAttribute('data-cat-cell').split('|');
        const cell = appUI.state.categoryPricing[catId][sizeId];
        cell.applicable = e.target.checked;
        box.querySelector('[data-cat-price]').disabled = !cell.applicable;
        box.querySelector('[data-cat-profit]').disabled = !cell.applicable;
        persistNow();
        showSavedPill();
      });

      catContainer.addEventListener('focusout', (e) => {
        if (!e.target.matches('[data-cat-price], [data-cat-profit]')) return;
        const box = e.target.closest('[data-cat-cell]');
        const [catId, sizeId] = box.getAttribute('data-cat-cell').split('|');
        const priceEl = box.querySelector('[data-cat-price]');
        const profitEl = box.querySelector('[data-cat-profit]');
        const costEl = box.querySelector('[data-cat-cost]');
        const errEl = box.querySelector('[data-cat-err]');
        const d = appUI.state.settings.decimals;

        const price = S.sanitizeNonNegNumber(priceEl.value, d);
        const profit = S.sanitizeNonNegNumber(profitEl.value, d);

        if (profit > price) {
          errEl.textContent = 'Profit cannot be greater than selling price.';
          errEl.classList.remove('hidden');
          return;
        }
        errEl.classList.add('hidden');
        priceEl.value = String(price);
        profitEl.value = String(profit);
        appUI.state.categoryPricing[catId][sizeId].price = price;
        appUI.state.categoryPricing[catId][sizeId].profit = profit;
        costEl.textContent = C.formatMoney(Math.max(0, price - profit), appUI.state.settings);
        persistNow();
        showSavedPill();
      });
    }

    // Add Perfume Form
    const addForm = document.getElementById('add-perfume-form');
    if (addForm) {
      addForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const nameInput = document.getElementById('new-perfume-name');
        const catSelect = document.getElementById('new-perfume-cat');
        const activeCheck = document.getElementById('new-perfume-active');
        const errEl = document.getElementById('add-perfume-err');

        const nonArchived = appUI.state.perfumes.filter((p) => !p.archived).length;
        if (nonArchived >= S.MAX_PERFUMES) {
          errEl.textContent = `Maximum limit of ${S.MAX_PERFUMES} perfumes reached.`;
          errEl.classList.remove('hidden');
          return;
        }

        const name = nameInput.value.trim().slice(0, 60);
        if (!name) {
          errEl.textContent = 'Perfume name is required.';
          errEl.classList.remove('hidden');
          return;
        }
        const dup = appUI.state.perfumes.some((p) => p.name.toLowerCase() === name.toLowerCase());
        if (dup) {
          errEl.textContent = 'A perfume with this name already exists.';
          errEl.classList.remove('hidden');
          return;
        }

        errEl.classList.add('hidden');
        const now = new Date().toISOString();
        appUI.state.perfumes.push({
          id: S.generateId('p'),
          name,
          categoryId: catSelect.value,
          active: activeCheck.checked,
          archived: false,
          overrides: {},
          createdAt: now,
          updatedAt: now
        });
        persistNow();
        showToast(`Added "${name}".`, 'success');
        renderPerfumesTab();
      });
    }

    // Filters
    const searchEl = document.getElementById('perfume-search');
    const catFilterEl = document.getElementById('perfume-cat-filter');
    const statusFilterEl = document.getElementById('perfume-status-filter');
    if (searchEl) searchEl.addEventListener('input', (e) => { appUI.perfumeSearch = e.target.value; renderPerfumeListItems(); });
    if (catFilterEl) catFilterEl.addEventListener('change', (e) => { appUI.perfumeCatFilter = e.target.value; renderPerfumeListItems(); });
    if (statusFilterEl) statusFilterEl.addEventListener('change', (e) => { appUI.perfumeStatusFilter = e.target.value; renderPerfumeListItems(); });

    // Bulk Activate / Deactivate
    const bulkAct = document.getElementById('bulk-activate-btn');
    const bulkDeact = document.getElementById('bulk-deactivate-btn');
    const handleBulk = (activate) => {
      const targetCat = appUI.perfumeCatFilter;
      const catLabel = targetCat === 'all'
        ? 'all categories'
        : (appUI.state.categories.find((c) => c.id === targetCat)?.label || targetCat);
      openModal({
        title: `${activate ? 'Activate' : 'Deactivate'} All in ${catLabel}?`,
        bodyText: `This will set all non-archived perfumes in ${catLabel} to ${activate ? 'Active' : 'Inactive'}.`,
        confirmLabel: activate ? 'Activate All' : 'Deactivate All',
        onConfirm: () => {
          const now = new Date().toISOString();
          appUI.state.perfumes.forEach((p) => {
            if (!p.archived && (targetCat === 'all' || p.categoryId === targetCat)) {
              p.active = activate;
              p.updatedAt = now;
            }
          });
          persistNow();
          renderPerfumeListItems();
          showSavedPill();
        }
      });
    };
    if (bulkAct) bulkAct.addEventListener('click', () => handleBulk(true));
    if (bulkDeact) bulkDeact.addEventListener('click', () => handleBulk(false));

    // Perfume List Delegation
    const listContainer = document.getElementById('perfume-list-container');
    if (listContainer) {
      listContainer.addEventListener('click', (e) => {
        const card = e.target.closest('[data-perfume-card]');
        if (!card) return;
        const pid = card.getAttribute('data-perfume-card');
        const perfume = appUI.state.perfumes.find((p) => p.id === pid);
        if (!perfume) return;

        if (e.target.matches('[data-p-toggle-ov]')) {
          appUI.expandedOverrides[pid] = !appUI.expandedOverrides[pid];
          renderPerfumeListItems();
          return;
        }

        if (e.target.matches('[data-ov-reset]')) {
          const cell = e.target.closest('[data-ov-size]');
          const sizeId = cell.getAttribute('data-ov-size');
          if (perfume.overrides) delete perfume.overrides[sizeId];
          perfume.updatedAt = new Date().toISOString();
          persistNow();
          renderPerfumeListItems();
          showSavedPill();
          return;
        }

        if (e.target.matches('[data-p-unarchive]')) {
          const nonArch = appUI.state.perfumes.filter((x) => !x.archived).length;
          if (nonArch >= S.MAX_PERFUMES) {
            showToast(`Cannot restore: ${S.MAX_PERFUMES} perfume limit reached.`, 'error');
            return;
          }
          perfume.archived = false;
          perfume.active = true;
          perfume.updatedAt = new Date().toISOString();
          persistNow();
          renderPerfumesTab();
          showToast(`Restored "${perfume.name}".`, 'success');
          return;
        }

        if (e.target.matches('[data-p-delete]')) {
          const hasHistory = C.perfumeHasSalesHistory(appUI.state, pid);
          if (hasHistory) {
            openModal({
              title: 'Archive Perfume?',
              bodyText: `"${perfume.name}" has recorded sales history, so it cannot be permanently deleted. Archiving hides it from the Sell tab while preserving all historical reports.`,
              danger: true,
              confirmLabel: 'Archive Perfume',
              onConfirm: () => {
                perfume.archived = true;
                perfume.active = false;
                perfume.updatedAt = new Date().toISOString();
                persistNow();
                renderPerfumesTab();
                showToast(`Archived "${perfume.name}".`, 'success');
              }
            });
          } else {
            openModal({
              title: 'Delete Perfume?',
              bodyText: `"${perfume.name}" has no sales history. Permanently delete it?`,
              danger: true,
              confirmLabel: 'Delete Permanently',
              onConfirm: () => {
                appUI.state.perfumes = appUI.state.perfumes.filter((x) => x.id !== pid);
                persistNow();
                renderPerfumesTab();
                showToast(`Deleted "${perfume.name}".`, 'success');
              }
            });
          }
        }
      });

      listContainer.addEventListener('change', (e) => {
        const card = e.target.closest('[data-perfume-card]');
        if (!card) return;
        const pid = card.getAttribute('data-perfume-card');
        const perfume = appUI.state.perfumes.find((p) => p.id === pid);
        if (!perfume) return;

        if (e.target.matches('[data-p-cat]')) {
          perfume.categoryId = e.target.value;
          perfume.updatedAt = new Date().toISOString();
          persistNow();
          renderPerfumeListItems();
          showSavedPill();
        } else if (e.target.matches('[data-p-active]')) {
          perfume.active = e.target.checked;
          perfume.updatedAt = new Date().toISOString();
          persistNow();
          showSavedPill();
        }
      });

      listContainer.addEventListener('focusout', (e) => {
        const card = e.target.closest('[data-perfume-card]');
        if (!card) return;
        const pid = card.getAttribute('data-perfume-card');
        const perfume = appUI.state.perfumes.find((p) => p.id === pid);
        if (!perfume) return;

        if (e.target.matches('[data-p-name]')) {
          const errEl = card.querySelector('[data-p-err]');
          const nextName = e.target.value.trim().slice(0, 60);
          if (!nextName) {
            errEl.textContent = 'Name cannot be empty.';
            errEl.classList.remove('hidden');
            e.target.value = perfume.name;
            return;
          }
          const dup = appUI.state.perfumes.some((x) => x.id !== pid && x.name.toLowerCase() === nextName.toLowerCase());
          if (dup) {
            errEl.textContent = 'Another perfume already has this name.';
            errEl.classList.remove('hidden');
            e.target.value = perfume.name;
            return;
          }
          errEl.classList.add('hidden');
          if (nextName !== perfume.name) {
            perfume.name = nextName;
            perfume.updatedAt = new Date().toISOString();
            persistNow();
            showSavedPill();
          }
        }

        if (e.target.matches('[data-ov-price], [data-ov-profit]')) {
          const cell = e.target.closest('[data-ov-size]');
          const sizeId = cell.getAttribute('data-ov-size');
          const priceInput = cell.querySelector('[data-ov-price]');
          const profitInput = cell.querySelector('[data-ov-profit]');
          const errEl = cell.querySelector('[data-ov-err]');
          const d = appUI.state.settings.decimals;

          if (priceInput.value.trim() === '' && profitInput.value.trim() === '') {
            if (perfume.overrides && perfume.overrides[sizeId]) {
              delete perfume.overrides[sizeId];
              perfume.updatedAt = new Date().toISOString();
              persistNow();
              renderPerfumeListItems();
              showSavedPill();
            }
            return;
          }

          const effDefault = C.getCategoryPricingCell(appUI.state, perfume.categoryId, sizeId);
          const price = priceInput.value.trim() !== ''
            ? S.sanitizeNonNegNumber(priceInput.value, d)
            : effDefault.price;
          const profit = profitInput.value.trim() !== ''
            ? S.sanitizeNonNegNumber(profitInput.value, d)
            : effDefault.profit;

          if (profit > price) {
            errEl.textContent = 'Profit cannot exceed selling price.';
            errEl.classList.remove('hidden');
            return;
          }
          errEl.classList.add('hidden');
          if (!perfume.overrides) perfume.overrides = {};
          perfume.overrides[sizeId] = { price, profit };
          perfume.updatedAt = new Date().toISOString();
          persistNow();
          renderPerfumeListItems();
          showSavedPill();
        }
      });
    }
  }

  // --- 6.4 SUMMARY TAB ---

  function renderSummaryTab() {
    const panel = document.getElementById('tab-summary');
    if (!panel) return;
    const state = appUI.state;
    const settings = state.settings;

    const report = C.computeSummaryReport(state, {
      mode: appUI.summaryMode,
      dateStr: appUI.summaryDate,
      year: appUI.summaryYear,
      month: appUI.summaryMonth
    });

    const q = appUI.summarySearch.trim().toLowerCase();
    let products = report.products.filter((p) => !q || p.perfumeName.toLowerCase().includes(q));

    const sortKey = appUI.summarySortKey;
    const dir = appUI.summarySortDir === 'asc' ? 1 : -1;
    products = products.slice().sort((a, b) => {
      if (sortKey === 'perfumeName' || sortKey === 'categoryLabel') {
        return a[sortKey].localeCompare(b[sortKey]) * dir;
      }
      return (a[sortKey] - b[sortKey]) * dir;
    });

    const monthValue = `${appUI.summaryYear}-${appUI.summaryMonth < 10 ? '0' + appUI.summaryMonth : appUI.summaryMonth}`;

    panel.innerHTML = `
      <div class="section-header">
        <div>
          <h1 class="section-title">Performance Summary</h1>
          <p class="section-sub">Filter by day, month, or all-time</p>
        </div>
      </div>

      <div class="card">
        <div class="chip-row" id="summary-mode-chips">
          <button type="button" class="chip ${appUI.summaryMode === 'day' ? 'active' : ''}" data-s-mode="day">This Day</button>
          <button type="button" class="chip ${appUI.summaryMode === 'month' ? 'active' : ''}" data-s-mode="month">This Month</button>
          <button type="button" class="chip ${appUI.summaryMode === 'all' ? 'active' : ''}" data-s-mode="all">All Time</button>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
          ${appUI.summaryMode === 'day' ? `
            <input type="date" id="summary-date-picker" class="input date-picker-input" value="${esc(appUI.summaryDate)}">
          ` : ''}
          ${appUI.summaryMode === 'month' ? `
            <input type="month" id="summary-month-picker" class="input date-picker-input" value="${esc(monthValue)}">
          ` : ''}
          <input type="search" id="summary-search" class="input" placeholder="Search product..." value="${esc(appUI.summarySearch)}" style="flex:1;min-width:180px;">
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Items Sold</div>
          <div class="kpi-value">${C.formatNumber(report.totals.items, 0)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Total Revenue</div>
          <div class="kpi-value">${esc(C.formatMoney(report.totals.revenue, settings))}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Total Cost</div>
          <div class="kpi-value">${esc(C.formatMoney(report.totals.cost, settings))}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Total Profit</div>
          <div class="kpi-value profit">${esc(C.formatMoney(report.totals.profit, settings))}</div>
          <div class="kpi-meta">Margin: ${esc(report.totals.marginPct)}</div>
        </div>
      </div>

      <div class="card">
        <h2 class="card-title">Category Breakdown</h2>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>Category</th><th class="num">Qty</th><th class="num">Revenue</th><th class="num">Cost</th><th class="num">Profit</th><th class="num">Margin</th></tr>
            </thead>
            <tbody>
              ${report.byCategory.map((c) => `
                <tr>
                  <td>${esc(c.categoryLabel)}</td>
                  <td class="num">${c.items}</td>
                  <td class="num">${esc(C.formatMoney(c.revenue, settings))}</td>
                  <td class="num">${esc(C.formatMoney(c.cost, settings))}</td>
                  <td class="num">${esc(C.formatMoney(c.profit, settings))}</td>
                  <td class="num">${esc(c.marginPct)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <h2 class="card-title">Product Performance</h2>
        ${products.length === 0
          ? `<p class="field-hint">No sales recorded for this period.</p>`
          : `<div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th class="sortable" data-sort="perfumeName">Product</th>
                    <th class="sortable" data-sort="categoryLabel">Category</th>
                    <th class="num sortable" data-sort="items">Qty Sold</th>
                    <th class="num sortable" data-sort="revenue">Revenue</th>
                    <th class="num sortable" data-sort="profit">Profit</th>
                  </tr>
                </thead>
                <tbody>
                  ${products.map((p) => `
                    <tr>
                      <td>
                        ${esc(p.perfumeName)}
                        ${p.statusTag !== 'Active' ? `<span class="badge">${esc(p.statusTag)}</span>` : ''}
                      </td>
                      <td>${esc(p.categoryLabel)}</td>
                      <td class="num">${p.items}</td>
                      <td class="num">${esc(C.formatMoney(p.revenue, settings))}</td>
                      <td class="num">${esc(C.formatMoney(p.profit, settings))}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>`
        }
      </div>
    `;

    // Wire events
    panel.querySelectorAll('[data-s-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        appUI.summaryMode = btn.getAttribute('data-s-mode');
        renderSummaryTab();
      });
    });
    const dPick = document.getElementById('summary-date-picker');
    if (dPick) dPick.addEventListener('change', (e) => { appUI.summaryDate = S.clampDateStr(e.target.value); renderSummaryTab(); });
    const mPick = document.getElementById('summary-month-picker');
    if (mPick) mPick.addEventListener('change', (e) => {
      const parts = e.target.value.split('-');
      if (parts.length === 2) {
        appUI.summaryYear = Number(parts[0]);
        appUI.summaryMonth = Number(parts[1]);
        renderSummaryTab();
      }
    });
    const sSearch = document.getElementById('summary-search');
    if (sSearch) sSearch.addEventListener('input', (e) => { appUI.summarySearch = e.target.value; renderSummaryTab(); });
    panel.querySelectorAll('[data-sort]').forEach((th) => {
      th.addEventListener('click', () => {
        const key = th.getAttribute('data-sort');
        if (appUI.summarySortKey === key) {
          appUI.summarySortDir = appUI.summarySortDir === 'desc' ? 'asc' : 'desc';
        } else {
          appUI.summarySortKey = key;
          appUI.summarySortDir = 'desc';
        }
        renderSummaryTab();
      });
    });
  }

  // --- 6.5 MONTHLY REPORTS ---

  function renderMonthlyTab() {
    const panel = document.getElementById('tab-monthly');
    if (!panel) return;
    const state = appUI.state;
    const settings = state.settings;
    const report = C.computeMonthReport(state, appUI.monthlyYear, appUI.monthlyMonth);

    const maxCatRev = Math.max(1, ...report.byCategory.map((c) => c.revenue));
    const maxCatProf = Math.max(1, ...report.byCategory.map((c) => Math.max(0, c.profit)));

    const years = [];
    const curY = new Date().getFullYear();
    for (let y = curY - 5; y <= curY + 2; y++) years.push(y);

    panel.innerHTML = `
      <div class="segmented-bar" role="navigation" aria-label="Quick view switch">
        <button type="button" class="segmented-btn" data-quick-tab="sell">Daily</button>
        <button type="button" class="segmented-btn active" data-quick-tab="monthly">Monthly</button>
      </div>

      <div class="section-header">
        <div>
          <h1 class="section-title">Monthly Report</h1>
          <p class="section-sub">${esc(S.formatMonthReadable(appUI.monthlyYear, appUI.monthlyMonth))}</p>
        </div>
        <div class="date-bar-controls">
          <button type="button" id="mon-prev" class="btn btn-sm">&larr; Prev</button>
          <select id="mon-month-sel" class="select input-sm" style="width:auto;" aria-label="Month">
            ${Array.from({ length: 12 }, (_, i) => i + 1).map((m) => `
              <option value="${m}" ${m === appUI.monthlyMonth ? 'selected' : ''}>${esc(S.formatMonthReadable(2025, m).split(' ')[0])}</option>
            `).join('')}
          </select>
          <select id="mon-year-sel" class="select input-sm" style="width:auto;" aria-label="Year">
            ${years.map((y) => `<option value="${y}" ${y === appUI.monthlyYear ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
          <button type="button" id="mon-next" class="btn btn-sm">Next &rarr;</button>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Monthly Sales</div>
          <div class="kpi-value">${esc(C.formatMoney(report.totals.revenue, settings))}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Monthly Cost</div>
          <div class="kpi-value">${esc(C.formatMoney(report.totals.cost, settings))}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Monthly Profit</div>
          <div class="kpi-value profit">${esc(C.formatMoney(report.totals.profit, settings))}</div>
          <div class="kpi-meta">Margin: ${esc(report.totals.marginPct)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Items Sold</div>
          <div class="kpi-value">${C.formatNumber(report.totals.items, 0)}</div>
        </div>
      </div>

      <div class="grid-2" style="margin-bottom:14px;">
        <div class="kpi-card">
          <div class="kpi-label">Best-Selling Category</div>
          <div class="kpi-value" style="font-size:1.05rem;">${report.bestSellingCategory ? esc(report.bestSellingCategory.categoryLabel) : 'No sales yet'}</div>
          ${report.bestSellingCategory ? `<div class="kpi-meta">${report.bestSellingCategory.items} items &bull; ${esc(C.formatMoney(report.bestSellingCategory.revenue, settings))}</div>` : ''}
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Most Profitable Category</div>
          <div class="kpi-value profit" style="font-size:1.05rem;">${report.mostProfitableCategory ? esc(report.mostProfitableCategory.categoryLabel) : 'No sales yet'}</div>
          ${report.mostProfitableCategory ? `<div class="kpi-meta">${esc(C.formatMoney(report.mostProfitableCategory.profit, settings))} profit</div>` : ''}
        </div>
      </div>

      <div class="card">
        <h2 class="card-title">Sales &amp; Profit by Category</h2>
        <div class="bar-chart" style="margin-bottom:14px;">
          ${report.byCategory.map((c) => {
            const pct = report.totals.revenue > 0 ? ((c.revenue / report.totals.revenue) * 100).toFixed(0) : 0;
            const w = Math.round((c.revenue / maxCatRev) * 100);
            return `
              <div class="bar-row">
                <span>${esc(c.categoryLabel)}</span>
                <div class="bar-track"><div class="bar-fill" style="width:${w}%"></div></div>
                <span>${pct}% (${esc(C.formatMoney(c.revenue, settings))})</span>
              </div>
            `;
          }).join('')}
        </div>
        <div class="bar-chart">
          ${report.byCategory.map((c) => {
            const pct = report.totals.profit > 0 ? ((c.profit / report.totals.profit) * 100).toFixed(0) : 0;
            const w = Math.round((Math.max(0, c.profit) / maxCatProf) * 100);
            return `
              <div class="bar-row">
                <span>${esc(c.categoryLabel)} (Profit)</span>
                <div class="bar-track"><div class="bar-fill profit" style="width:${w}%"></div></div>
                <span>${pct}% (${esc(C.formatMoney(c.profit, settings))})</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="card">
        <h2 class="card-title">Day-by-Day Breakdown (Click any day to edit in Sell)</h2>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>Date</th><th class="num">Items Sold</th><th class="num">Sales</th><th class="num">Cost</th><th class="num">Profit</th></tr>
            </thead>
            <tbody>
              ${report.days.map((d) => `
                <tr class="clickable-row ${d.hasSales ? '' : 'muted-row'}" data-open-sell-date="${esc(d.dateStr)}">
                  <td>${esc(S.formatDateReadable(d.dateStr))}</td>
                  <td class="num">${d.items}</td>
                  <td class="num">${esc(C.formatMoney(d.revenue, settings))}</td>
                  <td class="num">${esc(C.formatMoney(d.cost, settings))}</td>
                  <td class="num">${esc(C.formatMoney(d.profit, settings))}</td>
                </tr>
              `).join('')}
              <tr class="totals-row">
                <td>Monthly Total</td>
                <td class="num">${report.totals.items}</td>
                <td class="num">${esc(C.formatMoney(report.totals.revenue, settings))}</td>
                <td class="num">${esc(C.formatMoney(report.totals.cost, settings))}</td>
                <td class="num">${esc(C.formatMoney(report.totals.profit, settings))}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <p class="field-hint" style="text-align:center;margin:10px 0 4px;">Saved automatically on this device and browser.</p>
    `;

    panel.querySelectorAll('[data-quick-tab]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.getAttribute('data-quick-tab')));
    });

    document.getElementById('mon-prev')?.addEventListener('click', () => {
      if (appUI.monthlyMonth === 1) { appUI.monthlyMonth = 12; appUI.monthlyYear -= 1; }
      else { appUI.monthlyMonth -= 1; }
      renderMonthlyTab();
    });
    document.getElementById('mon-next')?.addEventListener('click', () => {
      if (appUI.monthlyMonth === 12) { appUI.monthlyMonth = 1; appUI.monthlyYear += 1; }
      else { appUI.monthlyMonth += 1; }
      renderMonthlyTab();
    });
    document.getElementById('mon-month-sel')?.addEventListener('change', (e) => {
      appUI.monthlyMonth = Number(e.target.value);
      renderMonthlyTab();
    });
    document.getElementById('mon-year-sel')?.addEventListener('change', (e) => {
      appUI.monthlyYear = Number(e.target.value);
      renderMonthlyTab();
    });
    panel.querySelectorAll('[data-open-sell-date]').forEach((row) => {
      row.addEventListener('click', () => {
        appUI.selectedDate = row.getAttribute('data-open-sell-date');
        S.setSessionDate(appUI.selectedDate);
        switchTab('sell');
      });
    });
  }

  // --- 6.6 SETTINGS TAB ---

  function downloadTextFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType || 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 100);
  }

  function exportBackupJson() {
    appUI.state.settings.lastBackupAt = new Date().toISOString();
    persistNow();
    const payload = S.buildExportPayload(appUI.state);
    const filename = `perfume-tracker-backup-${S.getLocalTodayStr()}.json`;
    downloadTextFile(JSON.stringify(payload, null, 2), filename, 'application/json');
    showToast(`Exported ${filename}`, 'success');
    if (appUI.activeTab === 'settings') renderSettingsTab();
    if (appUI.activeTab === 'dashboard') renderDashboard();
  }

  function renderSettingsTab() {
    const panel = document.getElementById('tab-settings');
    if (!panel) return;
    const s = appUI.state.settings;

    panel.innerHTML = `
      <div class="section-header">
        <div>
          <h1 class="section-title">Settings &amp; Backup</h1>
          <p class="section-sub">Business preferences, data backup, and help</p>
        </div>
      </div>

      <div class="card">
        <h2 class="card-title">Business Preferences</h2>
        <div class="grid-2">
          <div class="field">
            <label class="field-label" for="set-biz-name">Business Name</label>
            <input type="text" id="set-biz-name" class="input" maxlength="80" value="${esc(s.businessName)}" placeholder="e.g. Aroma Atelier">
          </div>
          <div class="field">
            <label class="field-label" for="set-currency">Currency Symbol</label>
            <input type="text" id="set-currency" class="input" maxlength="10" value="${esc(s.currencySymbol)}" placeholder="KSh">
          </div>
        </div>
        <div class="field" style="max-width:220px;">
          <label class="field-label" for="set-decimals">Decimal Places</label>
          <select id="set-decimals" class="select">
            <option value="0" ${s.decimals === 0 ? 'selected' : ''}>0 (e.g. 1,500)</option>
            <option value="1" ${s.decimals === 1 ? 'selected' : ''}>1 (e.g. 1,500.0)</option>
            <option value="2" ${s.decimals === 2 ? 'selected' : ''}>2 (e.g. 1,500.00)</option>
          </select>
        </div>
      </div>

      <div class="card">
        <h2 class="card-title">Backup &amp; Restore</h2>
        <p class="field-hint" style="margin-bottom:12px;">
          Last backup: <strong>${s.lastBackupAt ? esc(new Date(s.lastBackupAt).toLocaleString()) : 'Never'}</strong>
        </p>
        <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
          <button type="button" id="set-export-btn" class="btn btn-primary">Export Data (JSON)</button>
          <label class="btn" style="cursor:pointer;">
            Import Data (JSON)
            <input type="file" id="set-import-file" accept=".json,application/json" style="display:none;">
          </label>
          <button type="button" id="set-sample-btn" class="btn">Load Sample Data</button>
        </div>
        <div id="import-error-box" class="inline-error hidden" style="margin-top:10px;"></div>
      </div>

      <div class="card" style="border-color:#f2c6c2;">
        <h2 class="card-title" style="color:var(--danger);">Danger Zone</h2>
        <p class="field-hint" style="margin-bottom:10px;">Resetting clears all perfumes, pricing, and sales history from this browser. Export a backup first.</p>
        <button type="button" id="set-reset-btn" class="btn btn-danger">Reset All Data</button>
      </div>

      <div class="card">
        <h2 class="card-title">Help &amp; Business Rules</h2>
        <ul style="margin:0;padding-left:18px;font-size:0.9rem;display:flex;flex-direction:column;gap:6px;">
          <li><strong>Cost &amp; Profit Formula:</strong> <code>Unit Cost = Selling Price &minus; Unit Profit</code>. Profit cannot exceed selling price.</li>
          <li><strong>Item Counting:</strong> One sale unit = one sellable item at a given size. A <em>3ml dozen</em> sold once counts as <strong>1 item sold</strong>; a <em>3ml + 6ml combo</em> sold once counts as <strong>1 item sold</strong>.</li>
          <li><strong>Historical Price Snapshots:</strong> When a sale line is first given a quantity &gt; 0, its selling price, cost, and labels are saved as a snapshot on that date. Future price changes never alter past sales.</li>
          <li><strong>Archiving:</strong> Perfumes with sales history cannot be permanently deleted; they are archived so past reports remain accurate.</li>
        </ul>
      </div>
    `;

    const bizEl = document.getElementById('set-biz-name');
    const curEl = document.getElementById('set-currency');
    const decEl = document.getElementById('set-decimals');

    bizEl?.addEventListener('change', (e) => {
      appUI.state.settings.businessName = e.target.value.trim().slice(0, 80);
      persistNow();
      updateHeaderBrand();
      showToast('Business name saved.', 'success');
    });
    curEl?.addEventListener('change', (e) => {
      const val = e.target.value.trim().slice(0, 10);
      appUI.state.settings.currencySymbol = val || 'KSh';
      e.target.value = appUI.state.settings.currencySymbol;
      persistNow();
      showToast('Currency updated.', 'success');
    });
    decEl?.addEventListener('change', (e) => {
      appUI.state.settings.decimals = [0, 1, 2].includes(Number(e.target.value)) ? Number(e.target.value) : 0;
      persistNow();
      showToast('Decimal places updated.', 'success');
    });

    document.getElementById('set-export-btn')?.addEventListener('click', exportBackupJson);

    document.getElementById('set-import-file')?.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      const errBox = document.getElementById('import-error-box');
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = S.parseImportFileText(String(reader.result || ''));
          if (errBox) errBox.classList.add('hidden');
          const pv = parsed.preview;
          openModal({
            title: 'Import Backup Preview',
            bodyHtml: `
              <p>Found <strong>${pv.perfumeCount}</strong> active/inactive perfumes (${pv.archivedCount} archived) and <strong>${pv.saleDaysCount}</strong> days with sales.</p>
              <p>Date range: <strong>${esc(pv.dateRange)}</strong></p>
              <p class="field-hint">Recommended: download a backup of your current data before importing.</p>
              <button type="button" id="modal-pre-backup" class="btn btn-sm" style="margin-top:4px;">Download Current Backup First</button>
            `,
            buttons: [
              {
                label: 'Merge (Keep Existing Dates)',
                className: 'btn',
                onClick: () => {
                  S.storageStatus.corruptRaw = null;
                  appUI.state = S.mergeStates(appUI.state, parsed.state);
                  persistNow();
                  renderActiveTab();
                  showToast('Backup merged successfully.', 'success');
                }
              },
              {
                label: 'Replace All Current Data',
                className: 'btn-danger',
                onClick: () => {
                  S.storageStatus.corruptRaw = null;
                  appUI.state = parsed.state;
                  persistNow();
                  renderActiveTab();
                  showToast('Data replaced from backup.', 'success');
                }
              }
            ]
          });
          setTimeout(() => {
            document.getElementById('modal-pre-backup')?.addEventListener('click', exportBackupJson);
          }, 0);
        } catch (err) {
          if (errBox) {
            errBox.textContent = err.message || 'Invalid backup file.';
            errBox.classList.remove('hidden');
          }
          showToast('Import failed: invalid file.', 'error');
        }
      };
      reader.readAsText(file);
    });

    document.getElementById('set-sample-btn')?.addEventListener('click', () => {
      openModal({
        title: 'Load Sample Data?',
        bodyText: 'This will replace your current data with sample perfumes, category prices, and 3 days of sample sales.',
        confirmLabel: 'Load Sample Data',
        onConfirm: () => {
          S.storageStatus.corruptRaw = null;
          appUI.state = S.createSampleState();
          persistNow();
          renderActiveTab();
          showToast('Sample data loaded.', 'success');
        }
      });
    });

    document.getElementById('set-reset-btn')?.addEventListener('click', () => {
      openModal({
        title: 'Reset All Data?',
        bodyHtml: `
          <p>This will permanently erase all perfumes, prices, and sales history. We recommend exporting a backup first.</p>
          <div class="field" style="margin-top:10px;">
            <label class="field-label" for="reset-confirm-input">Type <strong>RESET</strong> to confirm:</label>
            <input type="text" id="reset-confirm-input" class="input" placeholder="RESET" autocomplete="off">
            <div id="reset-confirm-err" class="inline-error hidden">Please type RESET exactly.</div>
          </div>
        `,
        danger: true,
        confirmLabel: 'Reset Everything',
        onConfirm: () => {
          const inp = document.getElementById('reset-confirm-input');
          const err = document.getElementById('reset-confirm-err');
          if (!inp || inp.value.trim() !== 'RESET') {
            if (err) err.classList.remove('hidden');
            return false;
          }
          S.clearStorageKey();
          appUI.state = S.createEmptyState();
          persistNow();
          renderActiveTab();
          showToast('All data has been reset.', 'success');
          return true;
        }
      });
    });
  }

  global.PerfumeUI = {
    TABS,
    appUI,
    showToast,
    openModal,
    closeModal,
    updateStorageBanner,
    persistNow,
    flushPendingSave,
    switchTab,
    renderActiveTab,
    setSaleLineQty
  };
})(window);
