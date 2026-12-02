'use strict';

const path = require('node:path');
const { pathToFileURL } = require('node:url');

const page = path.join(__dirname, '../src/project-note-window.html');
const pageUrl = pathToFileURL(page).href;
const separation = 10;

function anchoredBounds(anchor, area) {
  const scale = Math.min(1, area.width / anchor.width, area.height / anchor.height);
  const width = Math.round(anchor.width * scale);
  const height = Math.round(anchor.height * scale);
  const rightEdge = area.x + area.width;
  const left = anchor.x - separation - width;
  const right = anchor.x + anchor.width + separation;
  const x = left >= area.x ? left : right + width <= rightEdge ? right : area.x;
  const y = Math.max(area.y, Math.min(anchor.y, area.y + area.height - height));
  return { x, y, width, height };
}

function createProjectNoteWindow({ BrowserWindow, screen, canClose }) {
  let entry = null;
  let request;

  function reposition() {
    if (!entry || entry.owner.isDestroyed() || entry.window.isDestroyed()) return;
    const frame = entry.owner.getContentBounds();
    const zoom = entry.owner.webContents.getZoomFactor();
    const rect = entry.rect;
    const anchor = {
      x: frame.x + Math.round(rect.x * zoom),
      y: frame.y + Math.round(rect.y * zoom),
      width: Math.max(1, Math.round(rect.width * zoom)),
      height: Math.max(1, Math.round(rect.height * zoom)),
    };
    const bounds = anchoredBounds(anchor, screen.getDisplayMatching(anchor).workArea);
    const before = entry.window.getBounds();
    if (Object.keys(bounds).some(key => before[key] !== bounds[key])) entry.window.setBounds(bounds, false);
  }

  function validRect(rect) {
    return rect && ['x', 'y', 'width', 'height'].every(key => Number.isFinite(rect[key]))
      && rect.x >= 0 && rect.y >= 0 && rect.width >= 200 && rect.height >= 240;
  }

  function track(owner, rect) {
    if (entry?.owner !== owner || !validRect(rect)) return;
    entry.rect = rect;
    reposition();
  }

  async function open(owner, project, rect, appearance, manage, projects) {
    if (!validRect(rect)) throw new Error('待办窗口布局暂不可用。');
    request = { project, appearance, manage, projects };
    if (entry && !entry.window.isDestroyed()) {
      track(owner, rect);
      if (!entry.loaded) return;
      entry.window.webContents.send('project-note:selection', request);
      entry.window.show();
      return;
    }

    const window = new BrowserWindow({
      parent: owner, show: false, frame: false, transparent: true, backgroundColor: '#00000000',
      title: 'Luma Todo 项目笔记', resizable: false, movable: false, fullscreenable: false,
      minimizable: false, maximizable: false, hasShadow: true, skipTaskbar: true,
      webPreferences: {
        preload: path.join(__dirname, 'project-note-preload.cjs'),
        contextIsolation: true, nodeIntegration: false, sandbox: true,
      },
    });
    const created = { window, owner, rect, loaded: false, closing: false };
    entry = created;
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
    window.once('closed', () => {
      owner.removeListener('move', reposition);
      owner.removeListener('resize', reposition);
      owner.removeListener('hide', askToClose);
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
    entry.window.webContents.send('project-note:selection', request);
  }

  function close() {
    if (!entry || entry.window.isDestroyed()) return;
    entry.closing = true;
    entry.window.close();
  }

  return { open, track, accepts, close, select, current: () => request };
}

module.exports = { createProjectNoteWindow, anchoredBounds };
