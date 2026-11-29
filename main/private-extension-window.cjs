'use strict';

const { BrowserWindow, ipcMain, protocol, screen, session, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');

const scheme = 'luma-extension';
protocol?.registerSchemesAsPrivileged?.([{ scheme, privileges: { standard: true, secure: true } }]);

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};
const contentSecurityPolicy = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "frame-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const luckydayChromeCss = [
  'html, body { overscroll-behavior: none; font-variant-numeric: tabular-nums; }',
  '.hd { display: flex !important; align-items: center !important; gap: 8px !important; padding: 8px 10px 8px 12px !important; -webkit-app-region: drag; user-select: none; -webkit-user-select: none; }',
  '.hd > h1, .hd > p { display: none !important; }',
  '.hd .tabs { flex: 1 1 auto !important; min-width: 0 !important; margin-top: 0 !important; gap: 4px !important; padding: 3px !important; border-radius: 10px !important; -webkit-app-region: no-drag; }',
  '.hd .tabs button { border-radius: 7px !important; padding: 7px 8px !important; font-weight: 600 !important; letter-spacing: 1px !important; }',
  '.cal-top, .hour-board, .tabs { user-select: none; -webkit-user-select: none; }',
  '.luma-luckyday-close { -webkit-app-region: no-drag; flex: 0 0 28px; width: 28px; height: 28px; padding: 0; border: 1px solid rgba(212, 175, 55, 0.24); border-radius: 8px; background: rgba(255, 255, 255, 0.06); color: rgba(212, 175, 55, 0.88); font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif; font-size: 17px; font-weight: 400; line-height: 1; display: inline-grid; place-items: center; cursor: pointer; transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease; }',
  '.luma-luckyday-close:hover, .luma-luckyday-close:focus-visible { background: rgba(212, 175, 55, 0.20); border-color: rgba(212, 175, 55, 0.48); color: #f8dfa1; outline: none; }',
  '.card, .calendar { border-radius: 12px !important; }',
  '.card-title .dot { display: none !important; }',
  '.method-card, .good-filter, .good-range-row select, .good-result-toggle, .good-day-view { border-radius: 8px !important; font-weight: 600 !important; transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease !important; }',
  '.summary-calendar-btn { width: 28px !important; height: 28px !important; border-radius: 8px !important; transition: background-color 150ms ease, color 150ms ease, border-color 150ms ease !important; }',
  '.today-return, .badge, .chip, .good-day-tag, .jishen, .xiongshan, .leiting-jump, .wubuyu-inline { border-radius: 5px !important; font-weight: 600 !important; }',
  '.cal-greg, .cal-day, .good-finder-title, .good-day-date, .card-title, .detail-title, .hour-result-head .detail-title, .hour-result-head .wangqi, .result-title, .module-name, .sub-label, .hour-title, .section-label, .method-card b, .modal-header h2, .modal-body b, .quick-tongshu-date { font-weight: 600 !important; }',
  '.lunar-day-tag, .lunar-special-bar .good-day-inline { font-weight: 500 !important; }',
].join('\n');

const DEFAULT_MAX_WIDTH = 460;
const MIN_WINDOW_WIDTH = 340;
const DEFAULT_MAX_HEIGHT = 650;
const MIN_WINDOW_HEIGHT = 280;
const PANEL_GAP = 8;
const WORKAREA_GAP = 8;

function localCalendarTime(timestamp) {
  const date = new Date(timestamp);
  const pad = (value) => String(value).padStart(2, '0');
  return {
    day: [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-'),
    time: [pad(date.getHours()), pad(date.getMinutes())].join(':'),
  };
}

function hourBranchFromFirstTime(firstTime) {
  const match = typeof firstTime === 'string' && /^(?:([01]\d|2[0-3])):[0-5]\d$/.exec(firstTime);
  return match ? Math.floor((Number(match[1]) + 1) / 2) % 12 : null;
}

function normalizeAnchorRect(rect) {
  if (!rect || typeof rect !== 'object') return null;
  const x = Number(rect.x);
  const y = Number(rect.y);
  const width = Number(rect.width);
  const height = Number(rect.height);
  if (!Number.isFinite(x) || !Number.isFinite(y)
    || !Number.isFinite(width) || !Number.isFinite(height)
    || width <= 0 || height <= 0) {
    return null;
  }
  return { x, y, width, height };
}

function extensionWindowBounds(parentBounds, options = {}) {
  const validAnchor = normalizeAnchorRect(options.anchorRect);
  if (!validAnchor) {
    const area = options.workArea || screen.getDisplayMatching(parentBounds).workArea;
    const gap = 12;
    const width = Math.min(DEFAULT_MAX_WIDTH, Math.max(1, area.width - gap * 2));
    const height = Math.min(DEFAULT_MAX_HEIGHT, Math.max(1, area.height - gap * 2));
    const right = parentBounds.x + parentBounds.width + gap;
    const left = parentBounds.x - width - gap;
    const rightEdge = area.x + area.width - width - gap;
    const x = right <= rightEdge ? right : left >= area.x + gap ? left : rightEdge;
    const y = Math.max(area.y + gap, Math.min(parentBounds.y + 32, area.y + area.height - height - gap));
    return {
      x: Math.round(x),
      y: Math.round(y),
      width: Math.round(width),
      height: Math.round(height),
    };
  }

  const origin = options.contentBounds
    && Number.isFinite(options.contentBounds.x)
    && Number.isFinite(options.contentBounds.y)
    ? options.contentBounds
    : parentBounds;
  const zoom = Number.isFinite(options.zoomFactor) && options.zoomFactor > 0 ? options.zoomFactor : 1;
  const anchor = {
    x: Math.round(origin.x + validAnchor.x * zoom),
    y: Math.round(origin.y + validAnchor.y * zoom),
    width: Math.max(1, Math.round(validAnchor.width * zoom)),
    height: Math.max(1, Math.round(validAnchor.height * zoom)),
  };
  const area = options.workArea || screen.getDisplayMatching(anchor).workArea;

  const maxAreaWidth = Math.max(1, area.width - WORKAREA_GAP * 2);
  const maxAreaHeight = Math.max(1, area.height - WORKAREA_GAP * 2);
  const preferredWidth = Math.min(DEFAULT_MAX_WIDTH, maxAreaWidth);
  const minWidth = Math.min(MIN_WINDOW_WIDTH, preferredWidth);
  const minHeight = Math.min(MIN_WINDOW_HEIGHT, maxAreaHeight);
  const maxHeight = Math.min(DEFAULT_MAX_HEIGHT, maxAreaHeight);

  const height = Math.max(minHeight, Math.min(anchor.height, maxHeight));
  const y = Math.max(area.y + WORKAREA_GAP, Math.min(anchor.y, area.y + area.height - height - WORKAREA_GAP));

  const rightStart = anchor.x + anchor.width + PANEL_GAP;
  const availableRight = area.x + area.width - WORKAREA_GAP - rightStart;
  const availableLeft = anchor.x - PANEL_GAP - (area.x + WORKAREA_GAP);

  let width;
  let x;
  if (availableRight >= preferredWidth) {
    width = preferredWidth;
    x = rightStart;
  } else if (availableRight >= minWidth) {
    width = availableRight;
    x = rightStart;
  } else if (availableLeft >= minWidth || availableLeft > availableRight) {
    width = Math.max(minWidth, Math.min(preferredWidth, availableLeft));
    x = Math.max(area.x + WORKAREA_GAP, anchor.x - PANEL_GAP - width);
  } else {
    width = preferredWidth;
    x = Math.max(area.x + WORKAREA_GAP, Math.min(rightStart, area.x + area.width - width - WORKAREA_GAP));
  }

  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
}

function boundsForParent(parent, anchorRect) {
  const parentBounds = parent.getBounds();
  const contentBounds = typeof parent.getContentBounds === 'function' ? parent.getContentBounds() : parentBounds;
  const zoomFactor = typeof parent.webContents?.getZoomFactor === 'function'
    ? parent.webContents.getZoomFactor()
    : 1;
  return extensionWindowBounds(parentBounds, { anchorRect, contentBounds, zoomFactor });
}

function applyWindowBounds(window, next) {
  if (!window || window.isDestroyed()) return;
  const current = window.getBounds();
  if (current.x === next.x && current.y === next.y
    && current.width === next.width && current.height === next.height) {
    return;
  }
  window.setBounds(next, false);
}

function createPrivateExtensionWindows(windowRoot, openCalendarDraft) {
  const windows = new Map();
  let browserSession;

  ipcMain.handle('luckyday:close-window', (event) => {
    const window = windows.get('luckyday')?.window;
    if (window && !window.isDestroyed() && event.sender === window.webContents) {
      window.hide();
    }
    return true;
  });

  ipcMain.handle('luckyday:open-calendar-draft', async (event, payload) => {
    const window = windows.get('luckyday')?.window;
    const frame = event.senderFrame;
    const topFrame = frame?.top || frame;
    if (!window || event.sender !== window.webContents
      || !frame?.url.startsWith(`${scheme}://luckyday/`)
      || !topFrame?.url.startsWith(`${scheme}://luckyday/index.html`)) {
      throw new Error('只能从吉课通书窗口添加日程');
    }
    const title = typeof payload?.title === 'string' ? payload.title.trim() : '';
    const notes = typeof payload?.description === 'string' ? payload.description.trim() : '';
    const { start, end } = payload || {};
    if (!title || title.length > 120 || notes.length > 4000 || !Number.isSafeInteger(start)
      || !Number.isSafeInteger(end) || end <= start || end - start > 86400000) {
      throw new Error('吉课日程内容无效');
    }
    const startTime = localCalendarTime(start);
    const endTime = localCalendarTime(end);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startTime.day) || !/^\d{4}-\d{2}-\d{2}$/.test(endTime.day)) {
      throw new Error('吉课日程日期无效');
    }
    window.hide();
    try {
      await openCalendarDraft({
        title, notes,
        dateKey: startTime.day, time: startTime.time,
        endDate: endTime.day, endTime: endTime.time,
      });
    } catch (error) {
      if (!window.isDestroyed()) window.show();
      throw error;
    }
  });

  function getSession() {
    if (browserSession) return browserSession;
    browserSession = session.fromPartition('luma-private-extension-pages', { cache: false });
    browserSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    browserSession.setPermissionCheckHandler(() => false);
    browserSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'file:///*'] },
      (_details, callback) => callback({ cancel: true }));
    browserSession.protocol.handle(scheme, async (request) => {
      const url = new URL(request.url);
      const extension = windows.get(url.hostname);
      if (!extension || url.port || url.username || url.password || request.method !== 'GET') {
        return new Response(null, { status: 404 });
      }
      try {
        const segments = decodeURIComponent(url.pathname.slice(1)).split('/');
        const fileName = segments.at(-1);
        const contentType = contentTypes[path.extname(fileName)];
        if (!contentType || segments.some(segment => !segment || /^[.]|[\\:\x00]/.test(segment))) {
          return new Response(null, { status: 404 });
        }
        const content = await fs.readFile(path.join(extension.root, ...segments));
        return new Response(content, {
          headers: { 'Content-Type': contentType, 'Content-Security-Policy': contentSecurityPolicy },
        });
      } catch {
        return new Response(null, { status: 404 });
      }
    });
    return browserSession;
  }

  async function open(parent, id, { dateKey, firstTime, anchorRect }) {
    const root = windowRoot(id);
    if (!root) throw new Error('扩展窗口尚未安装');
    const page = new URL(`${scheme}://${id}/index.html`);
    page.searchParams.set('date', dateKey);
    const hour = hourBranchFromFirstTime(firstTime);
    if (hour !== null) page.searchParams.set('hour', String(hour));

    const validAnchor = normalizeAnchorRect(anchorRect);
    let entry = windows.get(id);
    if (!entry) {
      const bounds = boundsForParent(parent, validAnchor);
      const window = new BrowserWindow({
        parent,
        ...bounds,
        frame: false,
        roundedCorners: true,
        hasShadow: true,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        minWidth: Math.min(MIN_WINDOW_WIDTH, bounds.width),
        minHeight: Math.min(MIN_WINDOW_HEIGHT, bounds.height),
        backgroundColor: '#1a1400',
        show: false,
        webPreferences: {
          session: getSession(),
          ...(id === 'luckyday' ? { preload: path.join(__dirname, 'luckyday-window-preload.cjs') } : {}),
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      entry = { root, window, anchorRect: validAnchor, dateKey, hour };
      windows.set(id, entry);
      const contents = window.webContents;
      if (id === 'luckyday') {
        contents.on('dom-ready', () => {
          void contents.insertCSS(luckydayChromeCss).catch(() => {});
        });
      }
      const allowLocalNavigation = (event) => {
        const target = new URL(event.url);
        if (target.protocol !== page.protocol || target.hostname !== page.hostname || target.port) event.preventDefault();
      };
      contents.on('will-frame-navigate', allowLocalNavigation);
      contents.on('will-redirect', allowLocalNavigation);
      contents.setWindowOpenHandler(({ url }) => {
        const target = new URL(url);
        if (target.origin === 'https://calendar.google.com' && target.pathname === '/calendar/render'
          && target.searchParams.get('action') === 'TEMPLATE') {
          void shell.openExternal(target.href).catch(() => {});
        }
        return { action: 'deny' };
      });
      window.on('closed', () => windows.delete(id));
    } else {
      if (validAnchor) entry.anchorRect = validAnchor;
      applyWindowBounds(entry.window, boundsForParent(parent, entry.anchorRect));
    }

    const { window } = entry;
    try {
      const currentUrl = window.webContents.getURL();
      const alreadyLoaded = id === 'luckyday' && currentUrl.startsWith(`${scheme}://${id}/index.html?`);
      if (!alreadyLoaded) {
        await window.loadURL(page.href);
      } else {
        entry.dateKey = dateKey;
        entry.hour = hour;
        window.webContents.send('luckyday:select-date', { dateKey, hour });
      }
      entry.dateKey = dateKey;
      entry.hour = hour;
      if (!window.isDestroyed()) {
        applyWindowBounds(window, boundsForParent(parent, entry.anchorRect));
        window.show();
        window.focus();
      }
    } catch (error) {
      if (window.isDestroyed() || error.code === 'ERR_ABORTED') return;
      window.close();
      throw error;
    }
  }

  function syncState(parent, payload) {
    if (!parent || parent.isDestroyed()) return;
    const rawAnchor = payload && typeof payload === 'object' && 'anchorRect' in payload
      ? payload.anchorRect
      : payload;
    const validAnchor = normalizeAnchorRect(rawAnchor);
    const dateKey = typeof payload?.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(payload.dateKey)
      ? payload.dateKey
      : '';
    const hour = hourBranchFromFirstTime(payload?.firstTime);
    const syncDate = Boolean(payload?.syncDate);

    windows.forEach((entry, id) => {
      if (validAnchor) entry.anchorRect = validAnchor;
      if (entry.window.isDestroyed() || !entry.window.isVisible()) return;
      if (entry.anchorRect) {
        applyWindowBounds(entry.window, boundsForParent(parent, entry.anchorRect));
      }
      if (id === 'luckyday' && dateKey && (syncDate || entry.dateKey !== dateKey)) {
        entry.dateKey = dateKey;
        entry.hour = hour;
        entry.window.webContents.send('luckyday:select-date', { dateKey, hour });
      }
    });
  }

  function reposition(parent) {
    if (!parent || parent.isDestroyed()) return;
    windows.forEach((entry) => {
      if (!entry.window.isDestroyed() && entry.window.isVisible()) {
        applyWindowBounds(entry.window, boundsForParent(parent, entry.anchorRect));
      }
    });
  }

  function hide(id) {
    const window = windows.get(id)?.window;
    if (window && !window.isDestroyed() && window.isVisible()) window.hide();
  }

  function hideAll() {
    windows.forEach(({ window }) => {
      if (!window.isDestroyed() && window.isVisible()) window.hide();
    });
  }

  return {
    open,
    syncAnchor: syncState,
    syncState,
    reposition,
    hide,
    hideAll,
    close: id => windows.get(id)?.window.close(),
    closeAll: () => windows.forEach(({ window }) => window.close()),
  };
}

module.exports = { createPrivateExtensionWindows, extensionWindowBounds, normalizeAnchorRect };
