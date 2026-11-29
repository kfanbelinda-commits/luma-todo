'use strict';

const { contextBridge, ipcRenderer, webFrame } = require('electron');

function applyLuckyDaySelection(payload) {
  const dateKey = typeof payload?.dateKey === 'string' ? payload.dateKey : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return;
  const hour = Number.isInteger(payload?.hour) && payload.hour >= 0 && payload.hour <= 11
    ? payload.hour
    : null;
  const script = `(() => {
    const nextDate = ${JSON.stringify(dateKey)};
    const nextHour = ${JSON.stringify(hour)};
    const parts = nextDate.split('-').map(Number);
    if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return;
    const [y, m, d] = parts;
    if (typeof datePickerOpen !== 'undefined') datePickerOpen = false;
    if (typeof closeQuickTongshu === 'function') closeQuickTongshu();
    if (typeof setTab === 'function' && document.getElementById('homeApp')?.classList.contains('hide')) {
      setTab('home', true);
    }
    if (typeof goodDayRangeYear !== 'undefined') {
      goodDayRangeYear = y;
      goodDayStartMonth = m;
      goodDayEndMonth = Math.min(12, m + 2);
    }
    if (typeof viewDate !== 'undefined') {
      viewDate = new Date(y, m - 1, d);
    }
    if (typeof pickerMonthDate !== 'undefined') {
      pickerMonthDate = new Date(y, m - 1, 1);
    }
    const today = typeof beijingViewDate === 'function' ? beijingViewDate() : new Date();
    const isToday = today.getFullYear() === y && today.getMonth() + 1 === m && today.getDate() === d;
    if (nextHour !== null) {
      if (typeof followCurrentTime !== 'undefined') followCurrentTime = false;
      if (typeof selectedHour !== 'undefined') selectedHour = nextHour;
    } else {
      if (typeof followCurrentTime !== 'undefined') followCurrentTime = isToday;
      if (typeof selectedHour !== 'undefined' && typeof hourBranchNow === 'function') {
        selectedHour = hourBranchNow();
      }
    }
    if (typeof renderHome === 'function') renderHome();
  })()`;
  void webFrame.executeJavaScript(script).catch(() => {});
}

function installSubframeCalendarBridge() {
  const script = `(() => {
    if (window.__lumaLuckyDaySubframeBridge) return;
    window.__lumaLuckyDaySubframeBridge = true;

    const sendDraftToLuma = (options) => {
      if (!options || !window.luckyDayLuma?.openCalendarDraft) return;
      const rawStart = options.beijingStart ?? options.start;
      const rawEnd = options.beijingEnd ?? options.end;
      const startDate = new Date(rawStart);
      if (!Number.isFinite(startDate.getTime())) return;
      const startMs = Math.trunc(startDate.getTime());
      const parsedEnd = new Date(rawEnd);
      const endMs = Number.isFinite(parsedEnd.getTime()) && parsedEnd.getTime() > startMs
        ? Math.trunc(parsedEnd.getTime())
        : startMs + 7200000;
      if (typeof closeQuickTongshu === 'function') closeQuickTongshu();
      void window.luckyDayLuma.openCalendarDraft({
        title: String(options.title || '吉课日程').trim().slice(0, 120),
        description: String(options.description || '').trim().slice(0, 4000),
        start: startMs,
        end: endMs,
      }).catch((err) => console.warn('无法打开 Luma 日程草稿', err));
    };

    const wrapFrameCalendar = (win) => {
      if (!win || !win.JikeCalendar || win.JikeCalendar.__lumaWrapped) return;
      const base = win.JikeCalendar;
      const wrapped = Object.assign({}, base, {
        downloadEvent: (opts) => sendDraftToLuma(opts),
        openGoogleEvent: (opts) => sendDraftToLuma(opts),
        openIcloudEvent: (opts) => sendDraftToLuma(opts),
      });
      Object.defineProperty(wrapped, '__lumaWrapped', { value: true });
      try { win.JikeCalendar = Object.freeze(wrapped); } catch (_) {}
    };

    const patchFrame = (frame) => {
      if (!frame || frame.tagName !== 'IFRAME') return;
      try {
        const win = frame.contentWindow;
        const doc = frame.contentDocument;
        if (!win || !doc || !doc.documentElement) return;
        try { win.luckyDayLuma = window.luckyDayLuma; } catch (_) {}
        wrapFrameCalendar(win);
        if (!doc.getElementById('lumaCalMenuOverride')) {
          const style = doc.createElement('style');
          style.id = 'lumaCalMenuOverride';
          style.textContent = [
            'html, body { font-variant-numeric: tabular-nums; }',
            '.cal-menu .cal-options { display: none !important; }',
            '.cal-menu summary { width: 28px !important; height: 28px !important; border-radius: 8px !important; transition: background-color 150ms ease, color 150ms ease, border-color 150ms ease !important; }',
            '.cal-menu[open] summary { background: #F1E9D8 !important; color: #7A561D !important; }',
            '.card, .sg, .detail, body.embed .sec, body.embed .mo-sec, body.embed .note, body.embed .empty, .embed .card { border-radius: 12px !important; }',
            '.card-label .dot, .card-title::before, .embed h2::before { display: none !important; content: none !important; }',
            '.sw { border-radius: 8px !important; padding: 3px !important; }',
            '.sw button { border-radius: 6px !important; font-weight: 600 !important; transition: background-color 150ms ease, color 150ms ease !important; }',
            '.tbtn, .collapse-btn, .tongshu-btn, .panel-toggle, .embed .tab, .inp, .sel, .isel, input, select, button { border-radius: 8px !important; }',
            '.badge, .eight-type, .profile-chip, .rank-meta .star-mark, .tag { border-radius: 5px !important; }',
            'h1, h2, .card-title, .card-label span, .panel-title, .date-title, .rank-title, .mc-name, .sg-nm, .det-hd, .det-lv, .det-val, .ht-title, .ht-time, .ht-what, .mo-hd, .ent .date, .pillar-col .stem, .pillar-col .branch, .query-btn, button, label, th, td:first-child, th:first-child, .pcard-jianri span { font-weight: 600 !important; }',
            '#searchResult button { border-radius: 8px !important; font-weight: 600 !important; }',
            '#searchResult [style*="border-radius:999px"] { border-radius: 6px !important; font-weight: 600 !important; }',
          ].join('\n');
          (doc.head || doc.documentElement).appendChild(style);
        }
        doc.querySelectorAll('details.cal-menu > summary').forEach((s) => {
          s.title = '加入 Luma 日程';
          s.setAttribute('aria-label', '加入 Luma 日程');
        });
        if (!doc.__lumaCalClickBound) {
          doc.__lumaCalClickBound = true;
          doc.addEventListener('click', (event) => {
            const summary = event.target?.closest?.('details.cal-menu > summary');
            if (!summary) return;
            const menu = summary.parentElement;
            const actionBtn = menu?.querySelector('.cal-options .cal-option:last-child, .cal-options .cal-option');
            if (!actionBtn) return;
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            menu.open = false;
            wrapFrameCalendar(win);
            actionBtn.click();
          }, true);
        }
      } catch (_) {}
    };

    const bindFrame = (frame) => {
      if (!frame || frame.tagName !== 'IFRAME') return;
      if (!frame.__lumaLoadBound) {
        frame.__lumaLoadBound = true;
        frame.addEventListener('load', () => patchFrame(frame));
      }
      patchFrame(frame);
    };

    document.querySelectorAll('iframe').forEach(bindFrame);
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node?.nodeType !== 1) continue;
          if (node.tagName === 'IFRAME') bindFrame(node);
          else node.querySelectorAll?.('iframe').forEach(bindFrame);
        }
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  })()`;
  void webFrame.executeJavaScript(script).catch(() => {});
}

function mountCloseButton() {
  installSubframeCalendarBridge();
  const header = document.querySelector('.hd');
  if (!header || header.querySelector('.luma-luckyday-close')) return;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'luma-luckyday-close';
  closeBtn.setAttribute('aria-label', '关闭吉课通书');
  closeBtn.title = '关闭';
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    void ipcRenderer.invoke('luckyday:close-window');
  });
  header.appendChild(closeBtn);

  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (document.querySelector('.modal.show') || document.querySelector('.date-pickers.open')) return;
    event.preventDefault();
    void ipcRenderer.invoke('luckyday:close-window');
  });
}

if (process.isMainFrame) {
  contextBridge.exposeInMainWorld('luckyDayLuma', {
    openCalendarDraft: (draft) => ipcRenderer.invoke('luckyday:open-calendar-draft', draft),
    closeWindow: () => ipcRenderer.invoke('luckyday:close-window'),
  });

  ipcRenderer.on('luckyday:select-date', (_event, payload) => {
    applyLuckyDaySelection(payload);
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountCloseButton, { once: true });
  } else {
    mountCloseButton();
  }
}
