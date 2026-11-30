'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { snapshot, mergeSnapshots, syncCalendar } = require('../main/icloud-sync.cjs');
const { taskToIcloudIcs, parseIcloudEvent } = require('../main/icloud-ics.cjs');
const calendar = { url: 'https://qa.invalid/calendar/', name: 'QA' };
function task(overrides = {}) {
  const value = { id: 'qa', itemType: 'event', title: 'Meeting', dueDate: '2026-09-08', time: '10:00',
    endDate: '2026-09-08', endTime: '11:00', completed: false, eventColor: '#91a9c7',
    projectId: 'inbox', updatedAt: 100, lastIcloudSyncAt: 100, icloudHref: calendar.url + 'qa.ics',
    icloudUid: 'qa@luma', icloudCalendarUrl: calendar.url, lastIcloudEtag: '"1"', icloudEtag: '"1"', ...overrides };
  value.lastIcloudSnapshot = snapshot(value);
  return value;
}
function remote(value, overrides = {}) {
  return { ...parseIcloudEvent(taskToIcloudIcs(value, value.icloudUid || 'qa@luma'), value.icloudHref || calendar.url + 'qa.ics', '"1"', calendar), ...overrides };
}
function harness(tasks, remotes, overrides = {}, deleted = []) {
  const calls = [];
  const state = { tasks: structuredClone(tasks), projects: [], icloudDeletedItems: structuredClone(deleted) };
  const io = {
    list: async () => structuredClone(remotes),
    get: async (href) => { calls.push(['get', href]); return structuredClone(remotes.find((r) => r.href === href) || null); },
    put: async (href, value, uid, etag) => { calls.push(['put', href, structuredClone(value), etag]); return '"saved"'; },
    remove: async (href, etag) => { calls.push(['delete', href, etag]); },
    uid: (id) => id + '@luma', safeId: (id) => id, ensureProject: () => {}, ...overrides,
  };
  return { state, calls, run: () => syncCalendar(state, calendar, io) };
}
function deleted(value) {
  return { href: value.icloudHref, uid: value.icloudUid, calendarUrl: calendar.url, etag: value.lastIcloudEtag,
    itemType: value.itemType, lastIcloudSnapshot: value.lastIcloudSnapshot, task: value };
}
const precondition = () => Object.assign(new Error('changed'), { status: 412 });

for (const itemType of ['todo', 'event']) {
  test(itemType + ': merge separate edits and persist only the successful baseline', async () => {
    const value = task({ itemType });
    const apple = remote(value, { time: '10:30', etag: '"2"' });
    value.title = 'Local title';
    const h = harness([value], [apple]);
    const { state, summary } = await h.run();
    assert.equal(state.tasks[0].title, 'Local title');
    assert.equal(state.tasks[0].time, '10:30');
    assert.equal(state.tasks[0].itemType, itemType);
    assert.equal(h.calls[0][3], '"2"');
    assert.equal(summary.updated, 1);
    assert.deepEqual(state.tasks[0].lastIcloudSnapshot, snapshot(state.tasks[0]));
  });
  test(itemType + ': conflicting same-field edits survive repeated sync and reload', async () => {
    const value = task({ itemType });
    const base = structuredClone(value.lastIcloudSnapshot);
    const apple = remote(value, { time: '10:45', etag: '"2"' });
    value.time = '10:15';
    const h = harness([value], [apple]);
    await h.run();
    const reloaded = harness(JSON.parse(JSON.stringify(h.state.tasks)), [apple]);
    const { state, summary } = await reloaded.run();
    assert.equal(summary.conflicts, 1);
    assert.equal(state.tasks[0].time, '10:15');
    assert.deepEqual(state.tasks[0].lastIcloudSnapshot, base);
    assert.equal(state.tasks[0].lastIcloudEtag, '"1"');
    assert.equal(reloaded.calls.length, 0);
  });
  test(itemType + ': equal edits settle without upload', async () => {
    const value = task({ itemType });
    value.title = 'Same';
    const h = harness([value], [remote(value, { etag: '"2"' })]);
    const result = await h.run();
    assert.equal(result.summary.conflicts, 0);
    assert.equal(h.calls.length, 0);
    assert.equal(h.state.tasks[0].lastIcloudSnapshot.title, 'Same');
  });
  test(itemType + ': Apple deletion preserves unchanged history and local edits for review', async () => {
    const value = task({ itemType });
    const unchanged = harness([value], []);
    await unchanged.run();
    assert.equal(unchanged.state.tasks.length, 1);
    assert.equal(unchanged.state.tasks[0].icloudConflict.type, 'remote-deleted');
    assert.deepEqual(unchanged.calls, [['get', value.icloudHref]]);
    value.title = 'New local work';
    const edited = harness([value], []);
    await edited.run();
    assert.equal(edited.state.tasks[0].icloudConflict.type, 'remote-deleted-local-modified');
    assert.deepEqual(edited.calls, [['get', value.icloudHref]]);
  });
  test(itemType + ': local deletion deletes only the exact approved Apple version', async () => {
    const value = task({ itemType });
    const h = harness([], [remote(value)], {}, [deleted(value)]);
    await h.run();
    assert.deepEqual(h.calls, [['delete', value.icloudHref, '"1"']]);
    assert.equal(h.state.icloudDeletedItems.length, 0);

    const edited = harness([], [remote(value, { title: 'Edited remotely', etag: '"2"' })], {}, [deleted(value)]);
    await edited.run();
    assert.equal(edited.calls.length, 0);
    assert.equal(edited.state.tasks.length, 0, 'do not reimport pending deletion');
    assert.equal(edited.state.icloudDeletedItems[0].icloudConflict.type, 'delete-version-changed');
    assert.equal(edited.state.icloudDeletedItems[0].etag, '"1"');
    assert.equal(edited.state.icloudDeletedItems[0].icloudConflict.remoteEtag, '"2"');
    assert.equal(edited.state.icloudDeletedItems[0].task.title, value.title);
  });
}

test('Todo prefix completion pullback preserves its identity and local-only fields', async () => {
  const value = task({ itemType: 'todo', eventColor: '#ffffff' });
  const h = harness([value], [remote(value, { title: '✓ 买水果', dueDate: '2026-09-09', lumaItemType: '', etag: '"2"' })]);
  await h.run();
  assert.equal(h.state.tasks[0].completed, true);
  assert.equal(h.state.tasks[0].title, '买水果');
  assert.equal(h.state.tasks[0].itemType, 'todo');
  assert.equal(h.state.tasks[0].eventColor, '#ffffff');
});

test('native Apple Event edits merge without Luma origin metadata', async () => {
  const value = task({ icloudExternal: true, projectId: 'apple-calendar' });
  const h = harness([value], [remote(value, { title: 'Apple edit', lumaItemType: '', lumaTaskId: '', etag: '"2"' })]);
  await h.run();
  assert.equal(h.state.tasks[0].title, 'Apple edit');
  assert.equal(h.state.tasks[0].icloudExternal, true);
  assert.equal(h.state.tasks[0].projectId, 'apple-calendar');
});

test('old data bootstraps only when contents agree; mismatches and missing items stay protected', async () => {
  const value = task();
  delete value.lastIcloudSnapshot;
  const h = harness([value], [remote(value)]);
  await h.run();
  assert.ok(h.state.tasks[0].lastIcloudSnapshot);
  const mismatch = harness([value], [remote(value, { title: 'Other' })]);
  await mismatch.run();
  assert.equal(mismatch.state.tasks[0].icloudConflict.type, 'missing-baseline');
  const missing = harness([value], []);
  await missing.run();
  assert.equal(missing.state.tasks.length, 1);
  assert.deepEqual(missing.calls, [['get', value.icloudHref]]);
});

test('legacy deletion uses the last known etag conservatively', async () => {
  const value = task();
  const entry = deleted(value);
  delete entry.lastIcloudSnapshot;
  delete entry.task;
  const h = harness([], [remote(value, { etag: '"2"' })], {}, [entry]);
  await h.run();
  assert.equal(h.state.icloudDeletedItems.length, 1);
  assert.equal(h.state.icloudDeletedItems[0].etag, '"1"');
  assert.equal(h.state.icloudDeletedItems[0].icloudConflict.type, 'delete-version-changed');
  assert.equal(h.calls.length, 0);
});

test('invalid cross-field time merge and mixed all-day/timed edits become conflicts', () => {
  const base = snapshot(task());
  const invalid = mergeSnapshots(base, { ...base, time: '10:45' }, { ...base, endTime: '10:30' }, 'event');
  assert.equal(invalid.type, 'invalid-schedule');
  const mixed = mergeSnapshots(base, { ...base, time: '', endTime: '' }, { ...base, dueDate: '2026-09-07' }, 'event');
  assert.equal(mixed.type, 'schedule-conflict');
});

test('PUT 412 rereads and merges latest fields with fresh If-Match', async () => {
  const value = task();
  const old = remote(value);
  const latest = remote(value, { time: '10:30', etag: '"2"' });
  value.title = 'Local';
  let puts = 0;
  const h = harness([value], [old], {
    put: async (_href, upload, _uid, etag) => {
      puts += 1;
      if (puts === 1) throw precondition();
      assert.equal(etag, '"2"');
      assert.equal(upload.time, '10:30');
      assert.equal(upload.title, 'Local');
      return '"3"';
    }, get: async () => latest,
  });
  await h.run();
  assert.equal(puts, 2);
  assert.equal(h.state.tasks[0].lastIcloudEtag, '"3"');
});

test('repeated 412 freezes only that item; next item still syncs', async () => {
  const first = task();
  const second = task({ id: 'two', icloudHref: calendar.url + 'two.ics', icloudUid: 'two@luma' });
  const remotes = [remote(first), remote(second)];
  first.title = 'Local one'; second.title = 'Local two';
  let puts = 0;
  const h = harness([first, second], remotes, { put: async (href) => {
    puts += 1;
    if (href === first.icloudHref) throw precondition();
    return '"3"';
  } });
  const { summary } = await h.run();
  assert.equal(puts, 3);
  assert.equal(summary.conflicts, 1);
  assert.equal(summary.updated, 1);
  assert.equal(h.state.tasks[0].lastIcloudSnapshot.title, 'Meeting');
});

test('PUT 412 followed by deletion does not recreate an edited linked item', async () => {
  const value = task(); const apple = remote(value); value.title = 'Local';
  const h = harness([value], [apple], { put: async () => { throw precondition(); }, get: async () => null });
  await h.run();
  assert.equal(h.state.tasks[0].icloudConflict.type, 'remote-deleted-local-modified');
});

test('DELETE 412 rereads, preserves the new version, and continues next deletion', async () => {
  const first = task(); const second = task({ id: 'two', icloudHref: calendar.url + 'two.ics', icloudUid: 'two@luma' });
  const calls = [];
  const h = harness([], [remote(first), remote(second)], {
    remove: async (href) => { calls.push(href); if (href === first.icloudHref) throw precondition(); },
    get: async () => remote(first, { title: 'Apple edit', etag: '"2"' }),
  }, [deleted(first), deleted(second)]);
  const { summary } = await h.run();
  assert.equal(summary.remoteDeleted, 1);
  assert.equal(summary.conflicts, 1);
  assert.equal(calls.length, 2);
  assert.equal(h.state.icloudDeletedItems[0].etag, '"1"');
  assert.equal(h.state.icloudDeletedItems[0].icloudConflict.type, 'delete-version-changed');
  assert.equal(h.state.tasks.length, 0);
});

test('DELETE 412 never adopts a newer ETag automatically; already missing deletion succeeds', async () => {
  const value = task(); let count = 0;
  const h = harness([], [remote(value)], {
    remove: async (_href, etag) => { count += 1; assert.equal(etag, '"1"'); throw precondition(); },
    get: async () => remote(value, { etag: '"2"' }),
  }, [deleted(value)]);
  await h.run();
  assert.equal(count, 1);
  assert.equal(h.state.icloudDeletedItems.length, 1);
  assert.equal(h.state.icloudDeletedItems[0].etag, '"1"');
  assert.equal(h.state.icloudDeletedItems[0].icloudConflict.type, 'delete-version-changed');
  assert.equal(h.state.icloudDeletedItems[0].icloudConflict.remoteEtag, '"2"');

  const missing = harness([], [], {}, [deleted(value)]);
  await missing.run();
  assert.equal(missing.state.icloudDeletedItems.length, 0);
});

test('remote ETag change with identical modeled fields cannot authorize deletion', async () => {
  const value = task();
  const h = harness([], [remote(value, { etag: '"2"' })], {}, [deleted(value)]);
  await h.run();
  assert.equal(h.calls.length, 0);
  assert.equal(h.state.icloudDeletedItems.length, 1);
  assert.equal(h.state.icloudDeletedItems[0].etag, '"1"');
  assert.equal(h.state.icloudDeletedItems[0].icloudConflict.type, 'delete-version-changed');
  assert.equal(h.state.icloudDeletedItems[0].icloudConflict.remoteEtag, '"2"');
});

test('network failure preserves baseline and pending deletion while other items continue', async () => {
  const value = task(); const apple = remote(value); value.title = 'Local';
  const h = harness([value], [apple], { put: async () => { throw new Error('offline'); } });
  const { summary } = await h.run();
  assert.equal(summary.failed, 1);
  assert.equal(h.state.tasks[0].lastIcloudSnapshot.title, 'Meeting');
  assert.equal(h.state.tasks[0].title, 'Local');
  const del = harness([], [apple], { remove: async () => { throw new Error('offline'); } }, [deleted(task())]);
  await del.run();
  assert.equal(del.state.icloudDeletedItems.length, 1);
  assert.equal(del.state.tasks.length, 0);
});

test('unreadable Apple resource protects linked local item while other items continue', async () => {
  const blocked = task();
  const other = task({ id: 'two', icloudHref: calendar.url + 'two.ics', icloudUid: 'two@luma' });
  const otherRemote = remote(other);
  other.title = 'Local two';
  const unreadable = { href: blocked.icloudHref, uid: blocked.icloudUid, lumaTaskId: blocked.id, unreadable: true, readError: 'unsupported Apple event' };
  const h = harness([blocked, other], [unreadable, otherRemote]);
  const { summary } = await h.run();
  assert.equal(h.state.tasks.length, 2);
  assert.equal(h.state.tasks[0].title, blocked.title);
  assert.equal(h.state.tasks[0].icloudSyncError, 'unsupported Apple event');
  assert.equal(summary.unreadable, 1);
  assert.equal(summary.updated, 1);
  assert.equal(h.calls.filter((call) => call[0] === 'put').length, 1);
});

test('unreadable Apple resource never confirms a pending local deletion', async () => {
  const value = task();
  const unreadable = { href: value.icloudHref, uid: value.icloudUid, lumaTaskId: value.id, unreadable: true, readError: 'unsupported Apple event' };
  const h = harness([], [unreadable], {}, [deleted(value)]);
  const { summary } = await h.run();
  assert.equal(h.state.icloudDeletedItems.length, 1);
  assert.equal(h.state.icloudDeletedItems[0].icloudSyncError, 'unsupported Apple event');
  assert.equal(summary.remoteDeleted, 0);
  assert.equal(summary.unreadable, 1);
  assert.equal(h.calls.length, 0);
});

test('unreadable unlinked Apple resource is skipped instead of imported', async () => {
  const unreadable = { href: calendar.url + 'odd.ics', uid: 'odd@apple', title: '奇异日程', calendarName: '工作', unreadable: true, readError: '缺少开始时间（DTSTART）' };
  const h = harness([], [unreadable]);
  const { summary } = await h.run();
  assert.equal(h.state.tasks.length, 0);
  assert.equal(summary.downloaded, 0);
  assert.equal(summary.unreadable, 1);
  assert.deepEqual(summary.unreadableItems, [{
    calendarName: '工作',
    title: '奇异日程',
    reason: '缺少开始时间（DTSTART）',
    uid: 'odd@apple',
    href: calendar.url + 'odd.ics',
  }]);
});

test('list failure makes no changes or deletion calls', async () => {
  const value = task();
  const h = harness([value], [], { list: async () => { throw new Error('incomplete'); } }, [deleted(value)]);
  await assert.rejects(h.run, /incomplete/);
  assert.equal(h.state.tasks.length, 1);
  assert.equal(h.state.icloudDeletedItems.length, 1);
  assert.equal(h.calls.length, 0);
});

test('missing PUT etag requires readback; mismatched readback does not advance baseline', async () => {
  const value = task(); const apple = remote(value); value.title = 'Local';
  const h = harness([value], [apple], { put: async () => '', get: async () => remote(value, { etag: '"2"' }) });
  await h.run();
  assert.equal(h.state.tasks[0].lastIcloudEtag, '"2"');
  const mismatch = harness([value], [apple], { put: async () => '', get: async () => apple });
  await mismatch.run();
  assert.equal(mismatch.state.tasks[0].icloudConflict.type, 'write-unconfirmed');
  assert.equal(mismatch.state.tasks[0].lastIcloudSnapshot.title, 'Meeting');
});

test('user choice applies only to the exact reviewed local and remote versions', async () => {
  const value = task(); const apple = remote(value, { title: 'Apple', etag: '"2"' }); value.title = 'Local';
  const h = harness([value], [apple]); await h.run();
  h.state.tasks[0].icloudResolution = { choice: 'local', detectedAt: h.state.tasks[0].icloudConflict.detectedAt };
  await h.run();
  assert.equal(h.state.tasks[0].icloudConflict, undefined);
  assert.equal(h.calls[0][3], '"2"');
  const stale = harness([value], [apple]); await stale.run();
  stale.state.tasks[0].icloudResolution = { choice: 'remote', detectedAt: stale.state.tasks[0].icloudConflict.detectedAt };
  stale.state.tasks[0].title = 'Newer local edit';
  await stale.run();
  assert.equal(stale.state.tasks[0].title, 'Newer local edit');
  assert.ok(stale.state.tasks[0].icloudConflict);
});

test('deletion conflict can restore Apple version with original task identity', async () => {
  const value = task();
  const h = harness([], [remote(value, { title: 'Apple', etag: '"2"' })], {}, [deleted(value)]);
  await h.run();
  const entry = h.state.icloudDeletedItems[0];
  entry.icloudResolution = { choice: 'remote', detectedAt: entry.icloudConflict.detectedAt };
  await h.run();
  assert.equal(h.state.icloudDeletedItems.length, 0);
  assert.equal(h.state.tasks.length, 1);
  assert.equal(h.state.tasks[0].id, value.id);
  assert.equal(h.state.tasks[0].title, 'Apple');
  assert.equal(h.state.tasks[0].projectId, 'inbox');
  assert.equal(h.calls.length, 0);
});

test('accepting local deletion sends DELETE with the reviewed remote etag', async () => {
  const value = task();
  const h = harness([], [remote(value, { title: 'Apple', etag: '"2"' })], {}, [deleted(value)]);
  await h.run();
  const entry = h.state.icloudDeletedItems[0];
  entry.icloudResolution = { choice: 'local', detectedAt: entry.icloudConflict.detectedAt };
  await h.run();
  assert.equal(h.state.icloudDeletedItems.length, 0);
  assert.deepEqual(h.calls, [['delete', value.icloudHref, '"2"']]);
});

test('accepting remote deletion removes local item; keeping local recreates conditionally', async () => {
  for (const choice of ['local', 'remote']) {
    const value = task(); value.title = 'Local edit';
    const h = harness([value], []); await h.run();
    h.state.tasks[0].icloudResolution = { choice, detectedAt: h.state.tasks[0].icloudConflict.detectedAt };
    await h.run();
    assert.equal(h.state.tasks.length, choice === 'local' ? 1 : 0);
    assert.equal(h.calls.filter((call) => call[0] === 'get').length, 2);
    if (choice === 'local') assert.equal(h.calls.find((call) => call[0] === 'put')[3], '');
    else assert.equal(h.calls.filter((call) => call[0] !== 'get').length, 0);
  }
});

test('remote change after a user choice requires fresh confirmation', async () => {
  const value = task(); value.title = 'Local';
  const first = harness([value], [remote(value, { title: 'Apple', etag: '"2"' })]); await first.run();
  first.state.tasks[0].icloudResolution = { choice: 'local', detectedAt: first.state.tasks[0].icloudConflict.detectedAt };
  const latest = harness(first.state.tasks, [remote(value, { title: 'Apple newer', etag: '"3"' })]);
  await latest.run();
  assert.equal(latest.calls.length, 0);
  assert.equal(latest.state.tasks[0].icloudConflict.remote.title, 'Apple newer');
});

test('other calendars and Google read-only items remain untouched', async () => {
  const value = task({ icloudCalendarUrl: 'https://qa.invalid/other/' });
  const google = task({ id: 'google', googleCalendarExternal: true });
  const h = harness([value, google], []);
  await h.run();
  assert.deepEqual(h.state.tasks, [value, google]);
  assert.equal(h.calls.length, 0);
});

test('empty remote lists preserve all 135 records and 14 completed Todos across sync and reload', async () => {
  const values = Array.from({ length: 135 }, (_, i) => task({
    id: 'history-' + i, icloudUid: 'history-' + i + '@luma',
    icloudHref: calendar.url + 'history-' + i + '.ics',
    itemType: i < 18 ? 'todo' : 'event', completed: i < 14,
    completedDate: i < 14 ? '2026-09-08' : null,
  }));
  let saved = { tasks: values, projects: [{ id: 'inbox', name: 'QA history' }], settings: { lightMode: true } };
  const { mergeResult } = require('../src/icloud-state.js');
  for (let run = 0; run < 3; run++) {
    const before = structuredClone(saved);
    const h = harness(saved.tasks, []);
    h.state.projects = structuredClone(saved.projects);
    const result = await h.run();
    saved = JSON.parse(JSON.stringify(mergeResult(before, saved, result.state)));
    assert.deepEqual(saved.tasks.map((item) => item.id), values.map((item) => item.id));
    assert.equal(saved.tasks.filter((item) => item.completed).length, 14);
    assert.equal(saved.tasks.filter((item) => item.completedDate === '2026-09-08').length, 14);
    assert.equal(result.summary.deleted, 0);
    assert.equal(result.summary.conflicts, 135);
    assert.equal(h.calls.filter((call) => call[0] === 'get').length, 135);
    assert.equal(h.calls.filter((call) => call[0] !== 'get').length, 0);
    assert.deepEqual(saved.projects, before.projects);
    assert.deepEqual(saved.settings, before.settings);
  }
});

test('REPORT omission is recovered with GET without creating a duplicate or deletion conflict', async () => {
  const value = task({ itemType: 'todo', completed: true, completedDate: '2026-09-08' });
  let reads = 0;
  const h = harness([value], [], { get: async (href) => { reads++; assert.equal(href, value.icloudHref); return remote(value); } });
  const { summary } = await h.run();
  assert.equal(reads, 1);
  assert.equal(summary.unchanged, 1);
  assert.equal(summary.deleted, 0);
  assert.equal(h.state.tasks[0].icloudConflict, undefined);
  assert.equal(h.state.tasks[0].completed, true);
  assert.equal(h.state.tasks[0].completedDate, value.completedDate);
  assert.equal(h.calls.length, 0);
});

test('failed verification preserves local history, baseline and pending deletions', async () => {
  for (const reason of ['HTTP 403', 'HTTP 503', 'unreadable resource']) {
    const value = task({ itemType: 'todo', completed: true });
    const h = harness([value], [], { get: async () => { throw new Error(reason); } });
    const result = await h.run();
    assert.equal(result.summary.deleted, 0);
    assert.equal(result.summary.failed, 1);
    assert.equal(h.state.tasks[0].completed, true);
    assert.deepEqual(h.state.tasks[0].lastIcloudSnapshot, value.lastIcloudSnapshot);
    assert.equal(h.state.tasks[0].icloudSyncError, reason);
    const pending = harness([], [], { get: async () => { throw new Error(reason); } }, [deleted(value)]);
    await pending.run();
    assert.equal(pending.state.icloudDeletedItems.length, 1);
    assert.equal(pending.state.icloudDeletedItems[0].icloudSyncError, reason);
  }
});

test('legacy UID without an address and replaced resource identities cannot authorize removal', async () => {
  const value = task({ icloudHref: '' });
  const missingAddress = harness([value], []);
  await missingAddress.run();
  assert.equal(missingAddress.state.tasks.length, 1);
  assert.match(missingAddress.state.tasks[0].icloudSyncError, /地址/);
  assert.equal(missingAddress.calls.length, 0);
  const original = task();
  const replaced = harness([original], [], { get: async () => remote(original, { uid: 'different@apple' }) });
  await replaced.run();
  assert.equal(replaced.state.tasks.length, 1);
  assert.match(replaced.state.tasks[0].icloudSyncError, /身份/);
});

test('a pending deletion omitted from REPORT keeps the original version basis', async () => {
  const value = task();
  const h = harness([], [], { get: async () => remote(value, { title: 'New Apple work', etag: '"2"' }) }, [deleted(value)]);
  await h.run();
  assert.equal(h.state.icloudDeletedItems.length, 1);
  assert.equal(h.state.icloudDeletedItems[0].etag, '"1"');
  assert.equal(h.state.icloudDeletedItems[0].icloudConflict.type, 'delete-version-changed');
  assert.equal(h.state.icloudDeletedItems[0].icloudConflict.remoteEtag, '"2"');
  assert.equal(h.calls.length, 0);
});

test('confirmed remote deletion of unchanged history requires an explicit choice and fresh GET', async () => {
  const value = task({ itemType: 'todo', completed: true });
  const h = harness([value], []);
  await h.run();
  const entry = h.state.tasks[0];
  entry.icloudResolution = { choice: 'remote', detectedAt: entry.icloudConflict.detectedAt };
  const reappeared = harness(h.state.tasks, [], { get: async () => remote(value) });
  await reappeared.run();
  assert.equal(reappeared.state.tasks.length, 1, 'an item that reappears cannot use a stale deletion choice');
  const result = await h.run();
  assert.equal(h.state.tasks.length, 0);
  assert.equal(result.summary.deleted, 1);
  assert.deepEqual(h.calls, [['get', value.icloudHref], ['get', value.icloudHref]]);
});

test('macOS allowTodoMirror=false skips uploading Todos while syncing Events', async () => {
  const localTodo = {
    id: 'mac-todo',
    itemType: 'todo',
    title: '电脑资料整理',
    dueDate: '2026-11-28',
    time: '',
    completed: false,
    projectId: 'inbox',
    updatedAt: 100,
  };
  const localEvent = {
    id: 'mac-event',
    itemType: 'event',
    title: '北京面试',
    dueDate: '2026-11-17',
    endDate: '2026-11-19',
    time: '',
    endTime: '',
    eventColor: '#91a9c7',
    projectId: 'inbox',
    updatedAt: 100,
  };
  const state = { tasks: [localTodo, localEvent], projects: [], icloudDeletedItems: [] };
  const puts = [];
  const io = {
    list: async () => [],
    get: async () => null,
    put: async (href, value) => { puts.push({ href, id: value.id, itemType: value.itemType }); return '"etag-1"'; },
    remove: async () => {},
    uid: (id) => id + '@luma',
    safeId: (id) => id,
    ensureProject: () => {},
  };
  const { summary } = await syncCalendar(state, calendar, io, { allowTodoMirror: false });
  assert.equal(puts.length, 1);
  assert.equal(puts[0].id, 'mac-event');
  assert.equal(summary.mirroredTodos, 0);
  assert.equal(summary.syncedEvents, 1);
  assert.equal(state.tasks.find((item) => item.id === 'mac-todo').icloudHref, undefined);
});

test('companion calendar allowUnlinkedUpload=false imports flights with notes and skips cancelled or unlinked uploads', async () => {
  const flightCalendar = { url: 'https://qa.invalid/flights/', name: '飞行计划' };
  const unlinkedLocalEvent = {
    id: 'local-only',
    itemType: 'event',
    title: '本地新建日程',
    dueDate: '2026-12-01',
    endDate: '2026-12-01',
    time: '09:00',
    endTime: '10:00',
    eventColor: '#91a9c7',
    projectId: 'inbox',
    updatedAt: 100,
  };
  const remoteFlight = {
    uid: 'eu2861@icloud',
    href: flightCalendar.url + 'eu2861.ics',
    etag: '"f1"',
    title: '乘坐 EU2861',
    dueDate: '2026-12-04',
    time: '21:00',
    endDate: '2026-12-05',
    endTime: '00:30',
    notes: '地点：天府机场 T2',
    cancelled: false,
    lumaTaskId: '',
    lumaItemType: '',
    lumaCompleted: false,
    eventColor: '#91a9c7',
    rawIcs: 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:eu2861@icloud\r\nDTSTART:20261204T130000Z\r\nDTEND:20261204T163000Z\r\nSUMMARY:乘坐 EU2861\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n',
  };
  const cancelledFlight = {
    ...remoteFlight,
    uid: 'cancelled@icloud',
    href: flightCalendar.url + 'cancelled.ics',
    title: '已取消航班',
    cancelled: true,
  };
  const state = { tasks: [unlinkedLocalEvent], projects: [], icloudDeletedItems: [] };
  const puts = [];
  const io = {
    list: async () => [remoteFlight, cancelledFlight],
    get: async () => null,
    put: async (href) => { puts.push(href); return '"e"'; },
    remove: async () => {},
    uid: (id) => id + '@luma',
    safeId: (id) => id.replace(/[^a-z0-9]/gi, '-'),
    ensureProject: () => {},
  };
  const { summary } = await syncCalendar(state, flightCalendar, io, { allowUnlinkedUpload: false, allowTodoMirror: false });
  assert.equal(puts.length, 0, 'companion calendar must not upload unlinked local events');
  assert.equal(summary.downloaded, 1);
  const imported = state.tasks.find((item) => item.icloudUid === 'eu2861@icloud');
  assert.ok(imported);
  assert.equal(imported.icloudCalendarName, '飞行计划');
  assert.equal(imported.endDate, '2026-12-05');
  assert.equal(imported.notes, '地点：天府机场 T2');
  assert.equal(state.tasks.some((item) => item.icloudUid === 'cancelled@icloud'), false);
});

test('event notes upload on creation and round-trip two-way edits and conflicts', async () => {
  const newEvent = {
    id: 'notes-create',
    itemType: 'event',
    title: '项目复盘',
    dueDate: '2026-12-10',
    endDate: '2026-12-10',
    time: '14:00',
    endTime: '15:00',
    eventColor: '#91a9c7',
    notes: '第一行备注\n第二行详情',
    projectId: 'inbox',
    updatedAt: 100,
  };
  let savedIcs = '';
  const createH = harness([newEvent], [], {
    put: async (_href, upload, uid) => {
      savedIcs = taskToIcloudIcs(upload, uid);
      return '"n1"';
    },
  });
  const created = await createH.run();
  assert.equal(created.summary.created, 1);
  assert.match(savedIcs, /DESCRIPTION:第一行备注\\n第二行详情/);

  const linked = createH.state.tasks[0];
  const remoteBase = parseIcloudEvent(savedIcs, linked.icloudHref, '"n1"', calendar);

  // Only local notes changed -> uploads to iCloud
  linked.notes = '本地修改后的备注';
  let updatedIcs = '';
  const localNotesH = harness([linked], [remoteBase], {
    put: async (_href, upload, uid) => {
      updatedIcs = taskToIcloudIcs(upload, uid);
      return '"n2"';
    },
  });
  const localNotesRes = await localNotesH.run();
  assert.equal(localNotesRes.summary.updated, 1);
  assert.match(updatedIcs, /DESCRIPTION:本地修改后的备注/);

  // Only remote notes changed -> pulls into Luma
  const syncedTask = localNotesH.state.tasks[0];
  const remoteNotesChanged = parseIcloudEvent(
    updatedIcs.replace('DESCRIPTION:本地修改后的备注', 'DESCRIPTION:iCloud 侧补充备注'),
    syncedTask.icloudHref,
    '"n3"',
    calendar
  );
  const remoteNotesH = harness([syncedTask], [remoteNotesChanged]);
  const remoteNotesRes = await remoteNotesH.run();
  assert.equal(remoteNotesRes.summary.downloaded, 1);
  assert.equal(remoteNotesH.state.tasks[0].notes, 'iCloud 侧补充备注');

  // Both sides changed notes differently -> flags conflict
  const baseForConflict = remoteNotesH.state.tasks[0];
  baseForConflict.notes = 'Luma 侧新备注';
  const conflictingRemote = { ...remoteNotesChanged, notes: 'Apple 侧新备注', etag: '"n4"' };
  const conflictH = harness([baseForConflict], [conflictingRemote]);
  const conflictRes = await conflictH.run();
  assert.equal(conflictRes.summary.conflicts, 1);
  assert.equal(conflictH.state.tasks[0].icloudConflict.type, 'both-modified');
  assert.deepEqual(conflictH.state.tasks[0].icloudConflict.fields, ['notes']);
});

test('already-imported event becoming STATUS:CANCELLED in iCloud updates Luma safely', async () => {
  const externalEvent = task({
    id: 'icloud-ext-cancel',
    icloudExternal: true,
    projectId: 'apple-calendar',
  });
  const cancelledRemote = remote(externalEvent, { cancelled: true, etag: '"c2"' });

  // Untouched external Apple event cancelled in iCloud -> removed cleanly
  const cleanH = harness([externalEvent], [cancelledRemote]);
  const cleanRes = await cleanH.run();
  assert.equal(cleanRes.summary.deleted, 1);
  assert.equal(cleanH.state.tasks.length, 0);

  // Locally modified event cancelled in iCloud -> preserved with conflict
  const editedLocal = task({ id: 'icloud-edited-cancel', icloudExternal: true, projectId: 'apple-calendar' });
  editedLocal.title = '本地刚改过标题';
  const editedH = harness([editedLocal], [remote(editedLocal, { title: 'Meeting', cancelled: true, etag: '"c3"' })]);
  const editedRes = await editedH.run();
  assert.equal(editedRes.summary.conflicts, 1);
  assert.equal(editedH.state.tasks.length, 1);
  assert.equal(editedH.state.tasks[0].icloudConflict.type, 'remote-deleted-local-modified');
});

