'use strict';

const path = require('node:path');
const { pathToFileURL } = require('node:url');

const page = path.join(__dirname, '../src/project-note-window.html');
const pageUrl = pathToFileURL(page).href;
const separation = 10;

const minWidth = 240;
const maxWidth = 880;

function availableWidths(anchor, area) {
  return {
    left: anchor.x - separation - area.x,
    right: area.x + area.width - (anchor.x + anchor.width + separation),
  };
}

function anchoredBounds(anchor, area, preferredWidth, preferredSide) {
  const scale = Math.min(1, area.width / anchor.width, area.height / anchor.height);
  let width = preferredWidth ? Math.round(Math.min(preferredWidth, area.width)) : Math.round(anchor.width * scale);
  const height = Math.round(anchor.height * scale);
  const space = availableWidths(anchor, area);
  let side = preferredSide && space[preferredSide] >= width ? preferredSide : '';
  if (!side) side = space.left >= width ? 'left' : space.right >= width ? 'right' : '';
  if (!side && preferredWidth && Math.max(space.left, space.right) >= minWidth) {
    side = space.left >= minWidth ? 'left' : 'right';
    width = Math.min(width, space[side]);
  }
  const x = side === 'left' ? anchor.x - separation - width
    : side === 'right' ? anchor.x + anchor.width + separation : area.x;
  const y = Math.max(area.y, Math.min(anchor.y, area.y + area.height - height));
  return { x, y, width, height };
}

function resizeWidth(startWidth, startX, cursorX, side, available) {
  const limit = Math.max(1, Math.min(maxWidth, available));
  const delta = side === 'right' ? cursorX - startX : startX - cursorX;
  return Math.round(Math.max(Math.min(minWidth, limit), Math.min(limit, startWidth + delta)));
}

function createProjectNoteWindow({ BrowserWindow, screen, canClose, getSettings, saveSettings }) {
  let entry = null;
  let request;

  function geometry() {
    const frame = entry.owner.getContentBounds();
    const zoom = entry.owner.webContents.getZoomFactor();
    const { x, y, width, height } = entry.rect;
    const anchor = {
      x: frame.x + Math.round(x * zoom),
      y: frame.y + Math.round(y * zoom),
      width: Math.max(1, Math.round(width * zoom)),
      height: Math.max(1, Math.round(height * zoom)),
    };
    return { anchor, area: screen.getDisplayMatching(anchor).workArea };
  }

  function reposition() {
    if (!entry || entry.owner.isDestroyed() || entry.window.isDestroyed()) return;
    const { anchor, area } = geometry();
    const bounds = anchoredBounds(anchor, area, entry.width, entry.preferredSide);
    const before = entry.window.getBounds();
    if (Object.keys(bounds).some(key => before[key] !== bounds[key])) entry.window.setBounds(bounds, false);
    const side = bounds.x >= anchor.x + anchor.width ? 'right' : 'left';
    if (entry.side !== side) {
      entry.side = side;
      if (entry.loaded) entry.window.webContents.send('project-note:edge', side);
    }
  }

  function refreshLayer() {
    if (!entry || entry.owner.isDestroyed() || entry.window.isDestroyed()) return;
    const { owner, window } = entry;
    const allWorkspaces = owner.isVisibleOnAllWorkspaces();
    if (window.isVisibleOnAllWorkspaces() !== allWorkspaces) {
      window.setVisibleOnAllWorkspaces(allWorkspaces, { visibleOnFullScreen: false, skipTransformProcessType: true });
    }
    if (window.isAlwaysOnTop() !== owner.isAlwaysOnTop()) window.setAlwaysOnTop(owner.isAlwaysOnTop());
  }

  function resize(phase, x) {
    if (!entry || !entry.loaded) return;
    if (phase === 'cancel') {
      if (entry.drag) {
        entry.width = entry.drag.prior;
        entry.preferredSide = entry.drag.priorSide;
        entry.drag = null;
        reposition();
      }
      return;
    }
    if (!Number.isFinite(x) || Math.abs(x) > 100000) return;
    if (phase === 'start') {
      const { anchor, area } = geometry();
      const side = entry.side;
      const width = entry.window.getBounds().width;
      entry.drag = { x, side, width, prior: entry.width, priorSide: entry.preferredSide,
        available: Math.max(width, availableWidths(anchor, area)[side]) };
      return;
    }
    const drag = entry.drag;
    if (!drag || !['move', 'end'].includes(phase)) return;
    if (x !== drag.x || entry.width !== drag.prior) {
      entry.width = resizeWidth(drag.width, drag.x, x, drag.side, drag.available);
      entry.preferredSide = drag.side;
      reposition();
    }
    if (phase === 'end') {
      entry.drag = null;
      if (entry.width !== drag.prior) saveSettings({ width: entry.width });
    }
  }

  function nudgeWidth(delta) {
    if (!entry || !entry.loaded || ![-16, 16].includes(delta)) return;
    const { anchor, area } = geometry();
    const width = entry.window.getBounds().width;
    const side = entry.side;
    entry.width = resizeWidth(width, 0, side === 'left' ? -delta : delta, side,
      Math.max(width, availableWidths(anchor, area)[side]));
    entry.preferredSide = side;
    reposition();
    saveSettings({ width: entry.width });
  }

  function validRect(rect) {
    return rect && ['x', 'y', 'width', 'height'].every(key => Number.isFinite(rect[key]))
      && rect.x >= 0 && rect.y >= 0 && rect.width >= 200 && rect.height >= 240;
  }

  function track(owner, rect, appearance) {
    if (entry?.owner !== owner || !validRect(rect)) return;
    entry.rect = rect;
    reposition();
    if (appearance && JSON.stringify(appearance) !== JSON.stringify(request.appearance)) {
      request = { ...request, appearance };
      if (entry.loaded) entry.window.webContents.send('project-note:appearance', appearance);
    }
  }

  async function open(owner, project, rect, appearance, manage, projects) {
    if (!validRect(rect)) throw new Error('待办窗口布局暂不可用。');
    request = { project, appearance, manage, projects };
    if (entry && !entry.window.isDestroyed()) {
      track(owner, rect);
      if (!entry.loaded) return;
      entry.window.webContents.send('project-note:selection', current());
      entry.window.show();
      return;
    }

    const window = new BrowserWindow({
      parent: owner, show: false, frame: false, transparent: true, backgroundColor: '#00000000',
      title: 'Luma Todo 项目笔记', resizable: false, movable: false, fullscreenable: false,
      minimizable: false, maximizable: false, hasShadow: false, skipTaskbar: true,
      webPreferences: {
        preload: path.join(__dirname, 'project-note-preload.cjs'),
        contextIsolation: true, nodeIntegration: false, sandbox: true,
      },
    });
    const settings = getSettings();
    const width = Number.isFinite(settings.width) && settings.width >= minWidth ? Math.min(settings.width, maxWidth) : undefined;
    const created = { window, owner, rect, width, loaded: false, closing: false };
    entry = created;
    refreshLayer();
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    function askToClose() {
      if (window.isDestroyed() || !created.loaded) return;
      window.webContents.send('project-note:request-close');
    }
    window.on('close', event => {
      if (created.closing || canClose()) return;
      event.preventDefault();
      askToClose();
    });
    owner.on('move', reposition);
    owner.on('resize', reposition);
    owner.on('hide', askToClose);
    owner.on('always-on-top-changed', refreshLayer);
    window.once('closed', () => {
      owner.removeListener('move', reposition);
      owner.removeListener('resize', reposition);
      owner.removeListener('hide', askToClose);
      owner.removeListener('always-on-top-changed', refreshLayer);
      if (entry === created) entry = null;
    });
    reposition();
    try {
      await window.loadFile(page);
    } catch (error) {
      if (!window.isDestroyed()) window.destroy();
      throw error;
    }
    if (window.isDestroyed()) return;
    created.loaded = true;
    reposition();
    if (owner.isVisible()) window.show();
    else window.destroy();
  }

  function accepts(event) {
    const contents = entry?.window.webContents;
    const frame = event.senderFrame;
    return Boolean(contents && event.sender === contents && frame && !frame.parent && frame.url === pageUrl);
  }

  function select(project, projects) {
    if (!entry || !entry.loaded) return;
    request = { ...request, project, projects, manage: false };
    entry.window.webContents.send('project-note:selection', current());
  }

  function close() {
    if (!entry || entry.window.isDestroyed()) return;
    entry.closing = true;
    entry.window.close();
  }

  const current = () => request && { ...request, side: entry?.side, fontSize: getSettings().fontSize };
  return { open, track, accepts, close, select, refreshLayer, resize, nudgeWidth, current };
}

module.exports = { createProjectNoteWindow, anchoredBounds, resizeWidth };
