'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { calendarUrl, status, transport, adoptLinks, syncSystemCalendars } = require('../main/system-calendar.cjs');
const { syncCalendar } = require('../main/icloud-sync.cjs');

test('native status asks for calendar permission only on an explicit connect', async () => {
  const calls = [];
  const exchange = async action => { calls.push(action); return { granted: true, calendars: [{ id: 'a/b', name: '家庭', source: 'iCloud' }, { id: 'work', name: '工作', source: 'iCloud' }] }; };
  assert.equal((await status(exchange, 'a/b')).selectedCalendarUrl, 'eventkit:/a%2Fb/');
  const multi = await status(exchange, { id: 'a/b', extraIds: ['work', 'a/b', 'missing'] });
  assert.deepEqual(multi.extraCalendarUrls, ['eventkit:/work/']);
  assert.equal((await status(exchange, null, true)).calendars[0].name, '家庭 · iCloud');
  assert.deepEqual(calls, ['events-status', 'events-status', 'events-authorize']);
});

test('multi-select system calendar syncs primary and extra calendars without duplicating unlinked uploads', async () => {
  const store = {
    primary: [],
    work: [{ id: 'w1', uid: 'uid-work-1', marker: '', title: '周会', notes: '', dueDate: '2026-12-01', endDate: '2026-12-01', time: '09:30', endTime: '10:30', modified: 1, unsupported: false, cancelled: false }],
    family: [{ id: 'f1', uid: 'uid-fam-1', marker: '', title: '家庭聚餐', notes: '', dueDate: '2026-12-02', endDate: '2026-12-02', time: '18:00', endTime: '20:00', modified: 1, unsupported: false, cancelled: false }],
  };
  let seq = 0;
  const exchange = async (action, args = {}) => {
    if (action === 'events-status') {
      return {
        granted: true,
        authorization: 'fullAccess',
        calendars: [
          { id: 'primary', name: '个人', source: 'iCloud' },
          { id: 'work', name: '工作', source: 'iCloud' },
          { id: 'family', name: '家庭', source: 'iCloud' },
        ],
      };
    }
    const list = store[args.calendarId];
    if (action === 'events-list') return { items: list.map((x) => ({ ...x })) };
    if (action === 'events-get') return { item: list.find((x) => x.id === args.id || x.uid === args.uid) || null };
    if (action === 'events-put') {
      seq += 1;
      const saved = { ...args.value, id: `${args.calendarId}-${seq}`, uid: `uid-${args.calendarId}-${seq}`, marker: args.marker, modified: seq, unsupported: false, cancelled: false };
      list.push(saved);
      return { item: saved };
    }
    throw new Error('unexpected action ' + action);
  };
  const selection = { id: 'primary', extraIds: ['work'] };
  const info = await status(exchange, selection);
  const initialState = {
    tasks: [{ id: 'local-1', itemType: 'event', title: '本地新建', dueDate: '2026-12-03', endDate: '2026-12-03', time: '14:00', endTime: '15:00' }],
    projects: [],
  };
  const result = await syncSystemCalendars(initialState, selection, info, exchange, syncCalendar, {
    uid: (id) => id,
    safeId: (id) => id,
    ensureProject() {},
  });
  assert.equal(result.summary.syncedCalendars, 2);
  assert.equal(result.summary.created, 1);
  assert.equal(result.summary.downloaded, 1);
  assert.equal(result.summary.syncedEvents, 2);
  assert.equal(store.primary.length, 1);
  assert.equal(store.work.length, 1);
  assert.ok(result.state.tasks.some((t) => t.title === '周会'));
  assert.ok(!result.state.tasks.some((t) => t.title === '家庭聚餐'));
});

test('system calendar round trip uses the actual EventKit ID, retries without duplication and guards deletes', async () => {
  let row = null;
  let writes = 0;
  const exchange = async (action, args) => {
    assert.equal(args.calendarId, 'test');
    if (action === 'events-list') return { items: row ? [row] : [] };
    if (action === 'events-get') return { item: row };
    if (action === 'events-remove') { assert.deepEqual(args.expected, row); row = null; return {}; }
    assert.equal(action, 'events-put');
    if (row) assert.deepEqual(args.expected, row);
    writes++;
    row = { ...args.value, id: 'apple-local', uid: 'apple-server', marker: args.marker, modified: writes, unsupported: false, cancelled: false };
    return { item: row };
  };
  const calendar = { url: calendarUrl('test'), name: '测试' };
  const task = { id: 'luma1', itemType: 'event', title: '演示', dueDate: '2026-11-30', time: '10:00', endDate: '2026-11-30', endTime: '11:00', eventColor: '#528987' };
  let state = { tasks: [task, { id: 'todo', itemType: 'todo', dueDate: task.dueDate }], projects: [] };
  const sync = async () => {
    const io = transport(exchange, 'test', state, { uid: id => id, safeId: id => id, ensureProject() {} });
    const result = await syncCalendar(state, calendar, io, { allowTodoMirror: false, adoptLinks });
    state = result.state;
    return result.summary;
  };
  assert.equal((await sync()).created, 1);
  assert.equal(task.icloudUid, 'apple-server');
  assert.equal((await sync()).unchanged, 1);
  row.title = '从 Mac 修改';
  assert.equal((await sync()).downloaded, 1);
  assert.equal(task.title, row.title);
  task.notes = 'Luma 本地编辑';
  assert.equal((await sync()).updated, 1);
  assert.equal(row.notes, task.notes);
  state.tasks = state.tasks.filter(t => t !== task);
  state.icloudDeletedItems = [{ task, href: task.icloudHref, uid: task.icloudUid, itemType: 'event', calendarUrl: calendar.url, etag: task.icloudEtag, lastIcloudSnapshot: task.lastIcloudSnapshot }];
  row.title = '远端又有修改';
  assert.equal((await sync()).conflicts, 1);
  assert.equal(row.title, '远端又有修改');
  assert.equal(writes, 2);
});

test('switching an existing CalDAV link preserves identity and deletion review baseline', () => {
  const calendar = { url: calendarUrl('id') };
  const remote = { uid:'known', href:calendar.url+'new' };
  const old = 'https://caldav.icloud.com/calendar/';
  const task = { id:'existing', itemType:'event', icloudCalendarUrl:old, icloudHref:old+'old', icloudUid:'known' };
  const entry = { itemType:'event', uid:'known', etag:'before', calendarUrl:old };
  const state = { tasks:[task], icloudDeletedItems:[entry] };
  adoptLinks(state, calendar, [remote]);
  assert.equal(task.id,'existing');
  assert.equal(task.icloudHref,remote.href);
  assert.equal(entry.etag,'before');
  assert.equal(entry.calendarUrl,calendar.url);
});

test('recurring and attendee events sync as read-only occurrences with calendar color and zero skipped warnings', async () => {
  const calls = [];
  const exchange = async (action, options = {}) => {
    calls.push({ action, options });
    if (action === 'events-status') {
      return {
        granted: true,
        authorization: 'fullAccess',
        calendars: [
          { id: 'home', name: '个人', source: 'iCloud', color: '#e06c75' },
          { id: 'flight', name: '飞行计划', source: 'iCloud', color: '#61afef' },
        ],
      };
    }
    if (action === 'events-list' && options.calendarId === 'home') {
      return {
        items: [
          { id: 'rec-1', uid: 'cat-uid', marker: '', title: '提醒换猫砂盆', notes: '', dueDate: '2026-12-06', endDate: '2026-12-06', time: '09:00', endTime: '09:30', unsupported: true, cancelled: false, calendarColor: '#e06c75' },
          { id: 'rec-1', uid: 'cat-uid', marker: '', title: '提醒换猫砂盆', notes: '', dueDate: '2026-12-13', endDate: '2026-12-13', time: '09:00', endTime: '09:30', unsupported: true, cancelled: false, calendarColor: '#e06c75' },
          { id: 'evt-1', uid: 'plain-uid', marker: '', title: '单次日程', notes: '', dueDate: '2026-12-08', endDate: '2026-12-08', time: '', endTime: '', unsupported: false, cancelled: false, calendarColor: '#e06c75' },
        ],
      };
    }
    if (action === 'events-list' && options.calendarId === 'flight') {
      return { items: [] };
    }
    return {};
  };

  const info = await status(exchange, { id: 'home', extraIds: ['flight'] });
  assert.equal(info.calendars[0].color, '#e06c75');
  assert.equal(info.calendars[1].color, '#61afef');

  const result = await syncSystemCalendars(
    { projects: [{ id: 'inbox', name: '收件箱', color: '#79a7ff' }], tasks: [] },
    { id: 'home', extraIds: ['flight'] },
    info,
    exchange,
    syncCalendar,
    { uid: (id) => id, safeId: (id) => id, ensureProject() {} }
  );

  assert.equal(result.summary.unreadable, 0);
  const ro = result.state.tasks.filter((t) => t.appleCalendarReadOnly);
  assert.equal(ro.length, 2);
  assert.deepEqual(ro.map((t) => t.dueDate).sort(), ['2026-12-06', '2026-12-13']);
  assert.equal(ro[0].eventColor, '#e06c75');
  assert.equal(ro[0].sourceProvider, 'apple');
  const plain = result.state.tasks.find((t) => t.title === '单次日程');
  assert.equal(plain.eventColor, '#e06c75');
  assert.equal(Boolean(plain.appleCalendarReadOnly), false);
});

test('native calendar authorization honors the callback and keeps status checks passive', { skip: process.platform !== 'darwin' }, () => {
  const { execFileSync } = require('node:child_process');
  const { mkdtempSync, rmSync } = require('node:fs');
  const { tmpdir } = require('node:os');
  const { join } = require('node:path');
  const temporary = mkdtempSync(join(tmpdir(), 'luma-calendar-access-'));
  try {
    const executable = join(temporary, 'authorization');
    execFileSync('xcrun', ['clang', '-fobjc-arc', '-mmacosx-version-min=14.0',
      '-framework', 'Foundation', '-framework', 'EventKit', '-framework', 'CoreGraphics', join(__dirname, 'eventkit-authorization.m'), '-o', executable]);
    execFileSync(executable);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
});
