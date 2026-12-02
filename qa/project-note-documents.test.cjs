'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createNoteDocuments } = require('../main/project-note-documents.cjs');

function fixture(t, start = '<div>Apple 起稿</div>') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'luma-documents-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let remote = start;
  let link = 'apple-id';
  let intervening;
  let blocked = false;
  const requests = [];
  const config = {
    root: () => root,
    getAppleId: () => link,
    apple: async (action, id, change) => {
      requests.push({ action, id, change });
      if (blocked) return { blocked };
      if (action === 'read') return { html: remote };
      if (intervening) remote = intervening;
      if (remote !== change.expected) return { changed: true, html: remote };
      remote = change.html;
      return { html: remote };
    },
  };
  return {
    store: createNoteDocuments(config), reopen: () => createNoteDocuments(config), requests,
    editApple: html => { remote = html; }, changeLink: id => { link = id; },
    addAttachment: () => { blocked = true; }, race: html => { intervening = html; },
  };
}

test('local projects save without Apple access and pull and push only after enabling', async t => {
  const { store, reopen, requests, editApple } = fixture(t);
  assert.equal((await store.sync('project')).enabled, false);
  assert.deepEqual(requests, []);
  assert.equal((await store.sync('project', 'enable')).html, '<div>Apple 起稿</div>');
  store.save('project', '<p><b>Luma 编辑</b> ☑</p>');
  assert.equal(reopen().view('project').html, '<p><b>Luma 编辑</b> ☑</p>');
  await store.sync('project');
  assert.equal(requests.at(-1).change.html, '<p><b>Luma 编辑</b> ☑</p>');
  editApple('<p>从手机上补写</p>');
  assert.equal((await store.sync('project')).html, '<p>从手机上补写</p>');
});

test('two-sided edits keep both versions and stale conflict choices require another review', async t => {
  const { store, requests, editApple, reopen } = fixture(t);
  await store.sync('project', 'enable');
  store.save('project', 'Luma 修改');
  editApple('iPhone 修改');
  const conflict = await store.sync('project');
  assert.equal(conflict.html, 'Luma 修改');
  assert.equal(reopen().view('project').conflict.appleHtml, 'iPhone 修改');
  editApple('iPhone 再修改');
  assert.equal((await store.sync('project', 'keep-local')).conflict.appleHtml, 'iPhone 再修改');
  assert(!requests.some(request => request.action === 'write'));
  assert.equal((await store.sync('project', 'keep-apple')).html, 'iPhone 再修改');
});

test('sync avoids overwriting when Apple changes during a push or the link is changed', async t => {
  const { store, race, changeLink, requests, addAttachment } = fixture(t);
  await store.sync('project', 'enable');
  store.save('project', '仅 Luma 编辑');
  race('Apple 在写入前有新修改');
  assert.equal((await store.sync('project')).conflict.appleHtml, 'Apple 在写入前有新修改');
  changeLink('another-note');
  assert.equal((await store.sync('project')).enabled, false);
  assert.equal(requests.at(-1).id, 'apple-id');
  addAttachment();
  assert.match((await store.sync('project', 'enable')).status, /暂不支持/);
  assert.equal(store.view('project').html, '仅 Luma 编辑');
});
