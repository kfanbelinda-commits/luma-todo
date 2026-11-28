'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { syncReminders } = require('../main/apple-reminders-sync.cjs');
const { protectAppleDispatch, protectGoogleDispatch } = require('../main/provider-ownership.cjs');
const { deletionFor, mergeResult, snapshot } = require('../src/apple-reminders-state.js');

const list = { id: 'list-1', sourceId: 'icloud-1', name: 'Luma Todo' };
const state = (tasks = [], queue = []) => ({
  settings: { appleReminders: { enabled: true, list } }, tasks,
  projects: [{ id: 'inbox' }], appleReminderDeletedItems: queue,
});
const todo = (extra = {}) => ({
  id: 'luma-1', title: '买菜', itemType: 'todo', dueDate: '', time: '', completed: false,
  projectId: 'inbox', syncTarget: 'tasks', ...extra,
});
const apple = (extra = {}) => ({
  id: 'local-1', externalId: 'icloud-task-1', marker: '', modified: 20, recurring: false,
  title: '买菜', dueDate: '', time: '', completed: false, completedDate: '', ...extra,
});

function fixture(initial = []) {
  let items = structuredClone(initial);
  const writes = [];
  return {
    writes,
    items: () => structuredClone(items),
    set: (next) => { items = structuredClone(next); },
    io: {
      read: async (selection) => {
        assert.deepEqual(selection, list);
        return { items: structuredClone(items) };
      },
      write: async (selection, changes) => {
        assert.deepEqual(selection, list);
        writes.push(...structuredClone(changes));
        return changes.map((change) => {
          if (change.kind === 'create') {
            const item = apple({ ...change.value, marker: change.marker });
            items.push(item);
            return { item };
          }
          const at = items.findIndex((item) => item.id === change.id);
          if (at < 0 || JSON.stringify(items[at]) !== JSON.stringify(change.expected)) return { error: 'changed' };
          if (change.kind === 'delete') {
            items.splice(at, 1);
            return { removed: true };
          }
          items[at] = { ...items[at], ...change.value, modified: 21 };
          return { item: items[at] };
        });
      },
    },
  };
}

function linked(task = todo(), remote = apple()) {
  return { ...task, appleReminder: {
    id: remote.id, externalId: remote.externalId, marker: remote.marker,
    baseline: snapshot(remote), modified: remote.modified,
  } };
}

test('uploads unscheduled and completed legacy Todos, preserves old calendar links, and retries by stable marker', async () => {
  const remote = fixture();
  const task = todo({ completed: true, completedDate: '2026-11-14', icloudHref: 'old-calendar.ics' });
  const first = await syncReminders(state([task]), remote.io);
  assert.equal(first.summary.uploaded, 1);
  assert.equal(first.state.tasks[0].icloudHref, task.icloudHref);
  assert.equal(first.state.tasks[0].completedDate, task.completedDate);
  assert.deepEqual(remote.writes[0].value, { ...snapshot(task), completedDate: task.completedDate });
  assert.equal(remote.writes[0].marker, 'x-luma-todo://task/luma-1');
  const retry = await syncReminders(state([task]), remote.io);
  assert.equal(retry.state.tasks[0].appleReminder.id, 'local-1');
  assert.equal(remote.writes.length, 1);
});

test('pulls iPhone schedule and completion after the EventKit local identifier changes', async () => {
  const task = linked();
  const remote = fixture([apple({ id: 'replaced-local-id', completed: true, completedDate: '2026-11-15', dueDate: '2026-11-20', time: '09:30' })]);
  const result = await syncReminders(state([task]), remote.io);
  assert.equal(result.summary.downloaded, 1);
  assert.equal(result.state.tasks[0].itemType, 'todo');
  assert.equal(result.state.tasks[0].appleReminder.id, 'replaced-local-id');
  assert.equal(result.state.tasks[0].completedDate, '2026-11-15');
  assert.equal(result.state.tasks[0].time, '09:30');
  assert.equal(remote.writes.length, 0);
});

test('merges title and schedule edits, but stops if the two devices changed the same schedule', async () => {
  const base = apple({ dueDate: '2026-11-14', time: '08:30' });
  const local = linked(todo({ title: 'Local', dueDate: base.dueDate, time: base.time }), base);
  const remote = fixture([{ ...base, dueDate: '2026-11-15', modified: 25 }]);
  const result = await syncReminders(state([local]), remote.io);
  assert.equal(result.state.tasks[0].title, 'Local');
  assert.equal(result.state.tasks[0].dueDate, '2026-11-15');
  assert.equal(remote.writes[0].expected.modified, 25);
  const other = fixture([{ ...base, dueDate: '2026-11-15' }]);
  const harder = await syncReminders(state([{ ...local, time: '09:30' }]), other.io);
  assert.equal(harder.state.tasks[0].appleReminderConflict.kind, 'edited');
  assert.equal(other.writes.length, 0);
});

test('imports only native list items and leaves recurring, orphaned mirrors, Google and events alone', async () => {
  const remote = fixture([
    apple({ id: 'grocery' }),
    apple({ id: 'recurring', externalId: 'other', recurring: true }),
    apple({ id: 'orphan', externalId: 'old', marker: 'x-luma-todo://task/deleted' }),
  ]);
  const result = await syncReminders(state([
    todo({ id: 'google', googleTaskId: 'google-1' }),
    todo({ id: 'event', itemType: 'event' }),
  ]), remote.io);
  assert.equal(result.summary.downloaded, 1);
  assert.equal(result.summary.recurring, 1);
  assert.equal(result.state.tasks.at(-1).sourceProvider, 'apple');
  assert.equal(result.state.tasks.at(-1).itemType, 'todo');
  assert.equal(remote.writes.length, 0);
});

test('keeps local history when Apple cannot find an item until the user resolves it', async () => {
  const remote = fixture();
  const first = await syncReminders(state([linked()]), remote.io);
  assert.equal(first.state.tasks[0].appleReminderConflict.kind, 'missing');
  assert.equal(first.summary.removed, 0);
  first.state.tasks[0].appleReminderResolution = 'remote';
  const second = await syncReminders(first.state, remote.io);
  assert.equal(second.state.tasks.length, 0);
  assert.equal(remote.writes.length, 0);
});

test('a conflicting local delete can restore the Apple version or delete the exact confirmed version', async () => {
  const remote = fixture([apple({ title: 'Apple 改名', modified: 30 })]);
  const queue = deletionFor(linked());
  const first = await syncReminders(state([], [queue]), remote.io);
  assert.equal(first.state.appleReminderDeletedItems[0].appleReminderConflict.kind, 'delete-changed');
  assert.equal(remote.writes.length, 0);
  const adoptApple = structuredClone(first.state);
  adoptApple.appleReminderDeletedItems[0].appleReminderResolution = 'remote';
  const restored = await syncReminders(adoptApple, remote.io);
  assert.equal(restored.state.tasks[0].title, 'Apple 改名');
  assert.equal(restored.summary.conflicts, 0);
  first.state.appleReminderDeletedItems[0].appleReminderResolution = 'local';
  const removed = await syncReminders(first.state, remote.io);
  assert.equal(removed.state.appleReminderDeletedItems.length, 0);
  assert.equal(remote.items().length, 0);
  assert.equal(remote.writes[0].expected.modified, 30);
});

test('an empty fetch preserves pending deletion and does not later reimport a matching item', async () => {
  const remote = fixture();
  const queue = deletionFor(linked());
  const first = await syncReminders(state([], [queue]), remote.io);
  assert.equal(first.state.appleReminderDeletedItems.length, 1);
  remote.set([apple()]);
  const second = await syncReminders(first.state, remote.io);
  assert.equal(second.state.tasks.length, 0);
  assert.equal(remote.items().length, 0);
});

test('merges in-flight local edits and queues deletion of a first upload completed after local removal', async () => {
  const remote = fixture();
  const before = state([todo()]);
  const result = await syncReminders(before, remote.io);
  const local = state([todo({ title: '新标题', projectId: 'work' })]);
  const edited = mergeResult(before, local, result.state);
  assert.equal(edited.tasks[0].title, '新标题');
  assert.equal(edited.tasks[0].projectId, 'work');
  assert.equal(edited.tasks[0].appleReminder.baseline.title, '买菜');
  const deleted = mergeResult(before, state(), result.state);
  assert.equal(deleted.tasks.length, 0);
  assert.equal(deleted.appleReminderDeletedItems[0].task.appleReminder.id, 'local-1');
});

test('CalDAV does not take ownership of native tasks or old mirrors and Google keeps already-linked tasks', () => {
  const native = todo({ icloudHref: 'https://qa.invalid/mirror.ics' });
  const google = todo({ id: 'google', googleTaskId: 'google-task' });
  const event = todo({ id: 'event', itemType: 'event' });
  const local = state([native, google, event]);
  local.icloudDeletedItems = [{ task: native, href: native.icloudHref }];
  const appleDispatch = protectAppleDispatch(local);
  assert.deepEqual(appleDispatch.state.tasks.map((item) => item.id), ['event']);
  assert.equal(appleDispatch.state.icloudDeletedItems.length, 0);
  assert.ok(appleDispatch.protection.protectedHrefs.has(native.icloudHref));
  const googleDispatch = protectGoogleDispatch(local);
  assert.equal(googleDispatch.state.tasks[0].syncTarget, 'provider-protected');
  assert.equal(googleDispatch.state.tasks[1].googleTaskId, 'google-task');
});
