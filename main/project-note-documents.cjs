'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { atomicJson } = require('./local-data.cjs');

const digest = html => createHash('sha256').update(html).digest('hex');
const empty = { html: '', appleId: '', base: null, conflict: null };
const maxBytes = 500_000;

function createNoteDocuments({ root, getAppleId, apple }) {
  const inFlight = new Set();
  const file = () => path.join(root(), 'project-notes.json');
  const readAll = () => {
    try { return JSON.parse(fs.readFileSync(file(), 'utf8')); }
    catch (error) {
      if (error.code === 'ENOENT') return {};
      throw new Error('无法读取本地项目笔记，原文件已保留。');
    }
  };
  const read = id => {
    const all = readAll();
    return Object.hasOwn(all, id) ? all[id] : empty;
  };
  function write(id, patch) {
    const all = readAll();
    const doc = { ...(Object.hasOwn(all, id) ? all[id] : empty), ...patch };
    atomicJson(file(), { ...all, [id]: doc });
    return doc;
  }
  function view(id, status = '') {
    const doc = read(id);
    const appleId = getAppleId(id);
    const enabled = Boolean(appleId && appleId === doc.appleId);
    return { html: doc.html, linked: Boolean(appleId), enabled, conflict: enabled ? doc.conflict : null, status };
  }
  function save(id, html) {
    if (typeof html !== 'string' || Buffer.byteLength(html, 'utf8') > maxBytes) throw new Error('这篇笔记超出 500 KB，当前修改还未保存。');
    if (read(id).html !== html) write(id, { html });
    return view(id);
  }
  async function sync(id, action = 'sync') {
    if (inFlight.has(id)) return view(id);
    const appleId = getAppleId(id);
    if (!appleId) return view(id);
    if (action === 'pause') {
      write(id, { appleId: '' });
      return view(id, '已暂停同步');
    }
    if (action === 'enable') {
      const doc = read(id);
      write(id, doc.base?.appleId === appleId ? { appleId } : { appleId, base: null, conflict: null });
    }
    if (read(id).appleId !== appleId) return view(id);
    inFlight.add(id);
    try {
      const remote = await apple('read', appleId);
      if (getAppleId(id) !== appleId) return view(id, '同步关联已更换');
      if (remote.blocked || Buffer.byteLength(remote.html, 'utf8') > maxBytes) {
        return view(id, '这篇 Apple 备忘录包含暂不支持同步的内容，请在 Apple 备忘录中查看。');
      }
      const current = read(id);
      const appleHash = digest(remote.html);
      const localHash = digest(current.html);
      const accept = (html, remoteHash, keepCurrent, extra) => {
        write(id, {
          ...extra,
          ...(keepCurrent ? {} : { html }),
          conflict: null,
          base: { apple: remoteHash, local: digest(html), appleId },
        });
        return view(id, '已同步');
      };
      const conflict = (html) => {
        write(id, { conflict: { appleHtml: html, appleHash: digest(html) } });
        return view(id, '两边都有修改，请选用一个版本。');
      };
      const push = async () => {
        const result = await apple('write', appleId, { expected: remote.html, html: current.html });
        if (getAppleId(id) !== appleId) return view(id, '同步关联已更换');
        if (result.blocked || Buffer.byteLength(result.html, 'utf8') > maxBytes) {
          return view(id, 'Apple 备忘录已变化，请在 Apple 备忘录中核对。');
        }
        if (result.changed) return conflict(result.html);
        return accept(current.html, digest(result.html), true, { previous: { source: 'apple', html: remote.html } });
      };
      if (localHash === appleHash) return accept(current.html, appleHash, true);
      if (action === 'keep-local' || action === 'keep-apple') {
        if (current.conflict?.appleHash !== appleHash) return conflict(remote.html);
        if (action === 'keep-local') return await push();
        return accept(remote.html, appleHash, false, { previous: { source: 'luma', html: current.html } });
      }
      if (!current.base) {
        if (!current.html) return accept(remote.html, appleHash, false);
        return conflict(remote.html);
      }
      const localChanged = localHash !== current.base.local;
      const remoteChanged = appleHash !== current.base.apple;
      if (localChanged && remoteChanged) return conflict(remote.html);
      if (remoteChanged) return accept(remote.html, appleHash, false, { previous: { source: 'luma', html: current.html } });
      if (localChanged) return await push();
      if (current.conflict) write(id, { conflict: null });
      return view(id, '已同步');
    } finally { inFlight.delete(id); }
  }
  return { view, save, sync };
}

module.exports = { createNoteDocuments };
