'use strict';

const { createHash } = require('node:crypto');
const { equal, snapshot, ownsTask } = require('../src/apple-reminders-state.js');
const markerPrefix = 'x-luma-todo://task/';
const markerFor = (id) => markerPrefix + encodeURIComponent(id);
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

function validValue(value) {
  if (!value.dueDate) return !value.time;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value.dueDate) || (value.time && !timePattern.test(value.time))) return false;
  const date = new Date(value.dueDate + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value.dueDate;
}

function applySnapshot(task, value, remote) {
  const changed = !equal(snapshot(task), value);
  const existingCompletion = task.completed ? task.completedDate : null;
  Object.assign(task, value);
  task.completedDate = value.completed ? (existingCompletion || remote.completedDate || null) : null;
  if (changed) task.updatedAt = Date.now();
}

function finish(task, remote) {
  const value = snapshot(remote);
  applySnapshot(task, value, remote);
  task.appleReminder = {
    id: remote.id,
    externalId: remote.externalId,
    marker: String(remote.marker || '').startsWith(markerPrefix) ? remote.marker : '',
    baseline: value,
    modified: Number(remote.modified || 0),
  };
  delete task.appleReminderConflict;
  delete task.appleReminderResolution;
  delete task.appleReminderError;
}

function indexBy(items, field) {
  const index = new Map();
  for (const item of items) {
    if (!item[field]) continue;
    const matches = index.get(item[field]) || [];
    matches.push(item);
    index.set(item[field], matches);
  }
  return index;
}

function matchTask(task, indexes) {
  const link = task.appleReminder;
  const external = indexes.external.get(link?.externalId) || [];
  const local = indexes.local.get(link?.id) || [];
  const marked = indexes.marker.get(link?.marker || markerFor(task.id)) || [];
  if (marked.length > 1) return marked;
  if (marked.length) return marked;
  if (local.length && (!external.length || external.includes(local[0]))) return local;
  return external.length ? external : local;
}

function conflict(target, kind, local, remote) {
  target.appleReminderConflict = {
    kind, local, remote: remote ? snapshot(remote) : null,
    remoteId: remote?.id || '', modified: remote?.modified || 0,
  };
  delete target.appleReminderResolution;
}

function resolution(target, local, remote) {
  const saved = target.appleReminderConflict;
  const choice = target.appleReminderResolution;
  return saved && ['local', 'remote'].includes(choice) && equal(local, saved.local)
    && equal(remote ? snapshot(remote) : null, saved.remote)
    && (remote?.id || '') === saved.remoteId && (remote?.modified || 0) === saved.modified
    ? choice : '';
}

function mergeValues(base, local, remote) {
  if (equal(local, remote)) return local;
  if (!base) return null;
  const result = { ...local };
  // A date and its time describe one schedule. Preserve an intentional pair.
  for (const keys of [['title'], ['dueDate', 'time'], ['completed']]) {
    const localChanged = keys.some((key) => local[key] !== base[key]);
    const remoteChanged = keys.some((key) => remote[key] !== base[key]);
    if (!remoteChanged) continue;
    if (localChanged && keys.some((key) => local[key] !== remote[key])) return null;
    for (const key of keys) result[key] = remote[key];
  }
  return result;
}

async function syncReminders(input, io) {
  const state = structuredClone(input);
  const selection = state.settings?.appleReminders;
  if (!selection?.enabled) throw new Error('请先选定并启用提醒事项列表');
  const { items } = await io.read(selection.list);
  if (!Array.isArray(items) || items.some((item) => typeof item.id !== 'string' || !item.id)) {
    throw new Error('Apple 返回的提醒事项列表不完整');
  }

  const indexes = { local: indexBy(items, 'id'), external: indexBy(items, 'externalId'), marker: indexBy(items, 'marker') };
  const used = new Set();
  const writes = [];
  const removed = new Set();
  const clearedDeletes = new Set();
  const pending = state.appleReminderDeletedItems || [];
  const tasksForSync = [...state.tasks];
  const summary = { uploaded: 0, downloaded: 0, removed: 0, conflicts: 0, failed: 0, recurring: 0 };

  function identify(task, holder, value) {
    const matches = matchTask(task, indexes);
    const available = matches.length === 1 && !used.has(matches[0].id);
    if (available) {
      used.add(matches[0].id);
      return { item: matches[0] };
    }
    if (!matches.length) return {};
    for (const match of matches) used.add(match.id);
    conflict(holder, 'ambiguous', value, null);
    return { ambiguous: true };
  }

  for (const entry of pending) {
    if (!entry?.task?.appleReminder) continue;
    const { item, ambiguous } = identify(entry.task, entry, null);
    if (ambiguous) continue;
    if (!item) {
      delete entry.appleReminderConflict;
      delete entry.appleReminderResolution;
      delete entry.appleReminderError;
      continue;
    }
    if (item.recurring) {
      conflict(entry, 'recurring', null, item);
      continue;
    }
    const choice = resolution(entry, null, item);
    if (choice === 'remote') {
      const restored = { ...entry.task };
      finish(restored, item);
      if (!state.tasks.some((task) => task.id === restored.id)) state.tasks.push(restored);
      clearedDeletes.add(entry.id);
      summary.downloaded += 1;
      continue;
    }
    const link = entry.task.appleReminder;
    if (choice !== 'local' && (!equal(link.baseline, snapshot(item)) || link.modified !== item.modified)) {
      conflict(entry, 'delete-changed', null, item);
      continue;
    }
    writes.push({ change: { kind: 'delete', id: item.id, expected: item }, target: entry });
  }

  for (const task of tasksForSync) {
    if (!ownsTask(task, state.settings)) continue;
    const local = snapshot(task);
    // Calendar and Google identities may remain in old snapshots. Native sync
    // never claims a task that still has an active Google identity.
    if (task.googleTaskId || task.googleCalendarEventId) continue;
    const { item, ambiguous } = identify(task, task, local);
    if (ambiguous) continue;
    if (item?.recurring) {
      conflict(task, 'recurring', local, item);
      continue;
    }
    const choice = resolution(task, local, item);
    if (!item && task.appleReminder) {
      if (choice === 'remote') {
        removed.add(task.id);
        summary.removed += 1;
        continue;
      }
      if (choice !== 'local') {
        conflict(task, 'missing', local, null);
        continue;
      }
    }
    const fromApple = item ? snapshot(item) : null;
    const value = !item || choice === 'local' ? local
      : choice === 'remote' ? fromApple : mergeValues(task.appleReminder?.baseline, local, fromApple);
    if (!value || !validValue(value)) {
      conflict(task, !value ? 'edited' : 'schedule', local, item);
      continue;
    }
    if (equal(value, fromApple)) {
      finish(task, item);
      if (!equal(local, value)) summary.downloaded += 1;
      continue;
    }
    const writeValue = { ...value };
    if (value.completed && !item?.completed && task.completedDate
      && validValue({ dueDate: task.completedDate, time: '' })) {
      writeValue.completedDate = task.completedDate;
    }
    const change = item
      ? { kind: 'update', id: item.id, expected: item, value: writeValue }
      : { kind: 'create', marker: markerFor(task.id), value: writeValue };
    writes.push({ change, target: task });
  }

  for (const item of items) {
    if (item.recurring) {
      summary.recurring += 1;
      continue;
    }
    if (used.has(item.id) || String(item.marker || '').startsWith(markerPrefix)) continue;
    const identity = item.externalId && indexes.external.get(item.externalId)?.length === 1 ? item.externalId : item.id;
    const id = 'apple-reminder-' + createHash('sha256').update(identity).digest('hex').slice(0, 32);
    if (state.tasks.some((task) => task.id === id) || !validValue(snapshot(item))) continue;
    const now = Date.now();
    const task = { id, itemType: 'todo', sourceProvider: 'apple', syncTarget: 'tasks',
      projectId: 'inbox', order: now, createdAt: now, updatedAt: now };
    finish(task, item);
    state.tasks.push(task);
    summary.downloaded += 1;
  }

  if (writes.length) {
    const results = await io.write(selection.list, writes.map(({ change }) => change));
    if (!Array.isArray(results) || results.length !== writes.length) throw new Error('无法确认 Apple 提醒事项写入结果');
    writes.forEach(({ change, target }, index) => {
      const result = results[index];
      if (change.kind === 'delete' && result?.removed) {
        clearedDeletes.add(target.id);
        summary.removed += 1;
      } else if (change.kind !== 'delete' && result?.item?.id && equal(snapshot(result.item), snapshot(change.value))) {
        finish(target, result.item);
        summary.uploaded += 1;
      } else {
        target.appleReminderError = result?.error || 'Apple 返回的提醒事项与写入内容不同';
        summary.failed += 1;
      }
    });
  }

  state.tasks = state.tasks.filter((task) => !removed.has(task.id));
  state.appleReminderDeletedItems = pending.filter((entry) => entry?.task?.appleReminder && !clearedDeletes.has(entry.id));
  summary.conflicts = [...state.tasks, ...state.appleReminderDeletedItems].filter((item) => item.appleReminderConflict).length;
  return { state, summary };
}

module.exports = { syncReminders };
