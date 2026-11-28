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

function mountCloseButton() {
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
