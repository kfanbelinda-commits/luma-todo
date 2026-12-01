'use strict';

// Only fields represented by the Apple mirror belong in the sync baseline.
// Todo duration/color and Event completion remain local presentation details.
const FIELDS = ['title', 'dueDate', 'time', 'endDate', 'endTime', 'completed', 'eventColor', 'notes'];
const SCHEDULE = ['dueDate', 'time', 'endDate', 'endTime'];
const DEFAULT_COLOR = '#91a9c7';

function normalizeNotes(value) {
  return String(value || '').replace(/\r?\n/g, '\n').trim();
}

function snapshotValue(snap, field) {
  if (!snap) return '';
  if (field === 'notes') return normalizeNotes(snap.notes);
  return snap[field];
}

function snapshot(item, itemType = item.itemType, remote = false) {
  const todo = itemType !== 'event';
  let title = String(item.title || '').trim();
  let completed = Boolean(remote ? item.lumaCompleted : item.completed);
  if (todo && remote) {
    if (/^[✓✔]/u.test(title)) completed = true;
    else if (/^[□☐]/u.test(title)) completed = false;
    title = title.replace(/^[✓✔□☐]\s*/u, '').trim();
  }
  const dueDate = String(item.dueDate || '');
  const time = String(item.time || '');
  return {
    title: title || (todo ? '未命名待办' : '未命名日程'),
    dueDate, time,
    endDate: todo ? '' : String(item.endDate || dueDate),
    endTime: todo || !time ? '' : String(item.endTime || time),
    completed: todo && completed,
    eventColor: todo ? '' : (/^#[0-9a-f]{6}$/i.test(item.eventColor || '') ? item.eventColor.toLowerCase() : DEFAULT_COLOR),
    notes: todo ? '' : normalizeNotes(item.notes),
  };
}

function same(a, b) {
  return Boolean(a && b && FIELDS.every((field) => snapshotValue(a, field) === snapshotValue(b, field)));
}

function validSchedule(value, itemType) {
  const validDate = (date) => /^\d{4}-\d{2}-\d{2}$/.test(date)
    && !Number.isNaN(Date.parse(date + 'T12:00:00Z'))
    && new Date(date + 'T12:00:00Z').toISOString().slice(0, 10) === date;
  const validTime = (time) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
  if (!validDate(value.dueDate) || (value.time && !validTime(value.time))) return false;
  if (itemType !== 'event') return true;
  if (!validDate(value.endDate) || value.endDate < value.dueDate) return false;
  if (!value.time) return !value.endTime;
  return validTime(value.endTime)
    && value.endDate + 'T' + value.endTime >= value.dueDate + 'T' + value.time;
}

function mergeSnapshots(base, local, remote, itemType) {
  if (!base && !same(local, remote)) {
    return { type: 'missing-baseline', fields: FIELDS.filter((key) => snapshotValue(local, key) !== snapshotValue(remote, key)) };
  }
  const merged = { ...local, notes: snapshotValue(local, 'notes') };
  const fields = [];
  for (const key of FIELDS) {
    const lVal = snapshotValue(local, key);
    const rVal = snapshotValue(remote, key);
    if (lVal === rVal) continue;
    // Legacy baseline without `notes` adopts remote notes cleanly if local has none.
    if (key === 'notes' && base && !Object.hasOwn(base, 'notes')) {
      if (!lVal) { merged.notes = rVal; continue; }
      if (!rVal) { merged.notes = lVal; continue; }
    }
    const bVal = base ? snapshotValue(base, key) : undefined;
    if (base && lVal === bVal) merged[key] = rVal;
    else if (!base || rVal !== bVal) fields.push(key);
  }
  if (fields.length) return { type: 'both-modified', fields };
  // Switching all-day/timed and changing the other end are coupled edits.
  if (base && Boolean(local.time) !== Boolean(remote.time)
    && SCHEDULE.some((key) => snapshotValue(local, key) !== snapshotValue(base, key))
    && SCHEDULE.some((key) => snapshotValue(remote, key) !== snapshotValue(base, key))) {
    return { type: 'schedule-conflict', fields: SCHEDULE };
  }
  if (!validSchedule(merged, itemType)) return { type: 'invalid-schedule', fields: SCHEDULE };
  return { merged };
}

function applySnapshot(task, value) {
  const keys = task.itemType === 'event'
    ? FIELDS.filter((key) => key !== 'completed' && key !== 'notes')
    : ['title', 'dueDate', 'time', 'completed'];
  for (const key of keys) task[key] = value[key];
  if (task.itemType === 'event') {
    const notes = normalizeNotes(value.notes);
    if (notes) task.notes = notes;
    else delete task.notes;
  }
}

function markConflict(target, type, local, remote, remoteEtag, fields = []) {
  target.icloudConflict = {
    type, fields, detectedAt: Date.now(),
    base: target.lastIcloudSnapshot || null,
    local, remote, remoteEtag: remoteEtag || '',
  };
  delete target.icloudResolution;
}

function resolutionFor(target, local, remote, remoteEtag) {
  const choice = target.icloudResolution;
  const conflict = target.icloudConflict;
  if (!choice || !conflict || !['local', 'remote'].includes(choice.choice)) return '';
  const equalNullable = (a, b) => a === null && b === null || same(a, b);
  if (choice.detectedAt !== conflict.detectedAt
    || !equalNullable(conflict.local, local) || !equalNullable(conflict.remote, remote)
    || conflict.remoteEtag !== (remoteEtag || '')) return '';
  return choice.choice;
}

function finish(task, value, remote, calendar) {
  const changed = !same(snapshot(task), value);
  applySnapshot(task, value);
  task.icloudHref = remote.href;
  task.icloudUid = remote.uid;
  task.icloudEtag = remote.etag || '';
  task.lastIcloudEtag = remote.etag || '';
  task.icloudCalendarUrl = calendar.url;
  task.icloudCalendarName = calendar.name;
  if (remote?.rawIcs) task.icloudRawIcs = String(remote.rawIcs);
  task.lastIcloudSnapshot = { ...value };
  task.lastIcloudSyncAt = Date.now();
  if (changed) task.updatedAt = task.lastIcloudSyncAt;
  delete task.icloudConflict;
  delete task.icloudResolution;
  delete task.icloudSyncError;
  delete task.icloudPendingHref;
  delete task.icloudPendingUid;
}

// The transport is injected so full sync sequences can be tested without Apple
// credentials, Electron, or production data. Retries are bounded per resource.
async function syncCalendar(state, calendar, io, options = {}) {
  const allowUnlinkedUpload = options.allowUnlinkedUpload !== false;
  const allowTodoMirror = options.allowTodoMirror !== false;
  const allowedTypes = allowTodoMirror ? ['todo', 'event'] : ['event'];
  state.tasks ??= [];
  state.projects ??= [];
  state.icloudDeletedItems = Array.isArray(state.icloudDeletedItems) ? state.icloudDeletedItems : [];
  const summary = { created: 0, updated: 0, unchanged: 0, downloaded: 0, deleted: 0, remoteDeleted: 0, conflicts: 0, failed: 0, unreadable: 0, unreadableItems: [], calendarName: calendar.name };
  // A structurally incomplete REPORT still aborts. Individual resources that
  // Apple lists but Luma cannot parse are represented explicitly so they can
  // never be mistaken for remote deletion.
  const remotes = await io.list();
  options.adoptLinks?.(state, calendar, remotes);
  const unreadableRemotes = remotes.filter((item) => item?.unreadable);
  summary.unreadable = unreadableRemotes.length;
  summary.unreadableItems = unreadableRemotes.map((item) => ({
    calendarName: String(item.calendarName || calendar.name || '').trim(),
    title: String(item.title || '').trim(),
    reason: String(item.readError || 'Apple 日历事项暂无法读取').trim(),
    uid: String(item.uid || '').trim(),
    href: String(item.href || '').trim(),
  }));
  const byHref = new Map(remotes.filter((item) => item?.href).map((item) => [item.href, item]));
  const byUid = new Map(remotes.filter((item) => item?.uid).map((item) => [item.uid, item]));
  const byId = new Map(remotes.filter((item) => item?.lumaTaskId).map((item) => [item.lumaTaskId, item]));
  const consumed = new Set();
  const fail = (target, error) => {
    target.icloudSyncError = String(error.message || 'iCloud 单条同步失败');
    summary.failed += 1;
  };
  const consume = (remote) => { if (remote) consumed.add(remote.href); };
  const eligible = (task) => task && allowedTypes.includes(task.itemType)
    && !task.googleCalendarExternal && !task.appleCalendarReadOnly && task.syncTarget !== 'external-calendar'
    && (!task.icloudCalendarUrl || task.icloudCalendarUrl === calendar.url);
  // A valid REPORT can still omit a resource. Only a direct GET may establish
  // absence; transport errors and unknown legacy addresses must preserve data.
  const readMissing = async (href, uid) => {
    if (!href) throw new Error('Apple 列表缺少事项，且本地没有可核实的地址；已保留本地内容');
    const remote = await io.get(href);
    if (remote && uid && remote.uid && remote.uid !== uid) {
      throw new Error('Apple 事项地址对应的身份已变化；已保留本地内容');
    }
    return remote;
  };

  const pending = [];
  for (const entry of state.icloudDeletedItems) {
    if (!entry || entry.calendarUrl !== calendar.url) { pending.push(entry); continue; }
    delete entry.icloudSyncError;
    let remote = byHref.get(entry.href) || byUid.get(entry.uid) || null;
    if (!remote) {
      try { remote = await readMissing(entry.href, entry.uid); }
      catch (error) { fail(entry, error); pending.push(entry); continue; }
    }
    consume(remote);
    if (remote?.unreadable) {
      entry.icloudSyncError = remote.readError || 'Apple 日历事项暂时无法读取；未执行删除';
      pending.push(entry);
      continue;
    }
    let removed = false;
    let restoredFromApple = false;
    try {
      if (!remote || remote.cancelled) {
        removed = true;
      } else {
        const remoteValue = snapshot(remote, entry.itemType, true);
        const choice = resolutionFor(entry, null, remoteValue, remote.etag);
        if (choice === 'remote' && entry.task) {
          const restored = structuredClone(entry.task);
          if (state.tasks.some((task) => task.id === restored.id)) throw new Error('恢复事项时发现相同 ID，请保留冲突并检查本地事项');
          finish(restored, remoteValue, remote, calendar);
          state.tasks.push(restored);
          summary.downloaded += 1;
          restoredFromApple = true;
          removed = true;
        } else {
          let expectedEtag = String(entry.etag || '');
          if (choice === 'local') {
            // The user explicitly approved deleting the exact remote version
            // represented by this conflict. Establish a new deletion basis only
            // from that reviewed version; never from an automatic retry.
            expectedEtag = String(remote.etag || '');
            entry.etag = expectedEtag;
            entry.lastIcloudSnapshot = { ...remoteValue };
          }

          if (!expectedEtag || !remote.etag) {
            markConflict(entry, 'missing-etag', null, remoteValue, remote.etag || '');
          } else if (expectedEtag !== remote.etag) {
            markConflict(entry, 'delete-version-changed', null, remoteValue, remote.etag);
          } else {
            const unchanged = entry.lastIcloudSnapshot ? same(entry.lastIcloudSnapshot, remoteValue) : true;
            if (choice !== 'local' && !unchanged) {
              markConflict(entry, 'local-deleted-remote-modified', null, remoteValue, remote.etag);
            } else {
              try {
                await io.remove(remote.href, expectedEtag);
                removed = true;
              } catch (error) {
                if (error.status !== 412) throw error;
                const latest = await io.get(remote.href);
                consume(latest);
                if (!latest) {
                  removed = true;
                } else {
                  markConflict(entry, 'delete-version-changed', null, snapshot(latest, entry.itemType, true), latest.etag);
                }
              }
            }
          }
        }
      }
    } catch (error) { fail(entry, error); }
    if (removed && !restoredFromApple) summary.remoteDeleted += 1;
    if (!removed) pending.push(entry);
  }
  state.icloudDeletedItems = pending;

  const retained = [];
  for (const task of state.tasks) {
    if (!eligible(task)) { retained.push(task); continue; }
    delete task.icloudSyncError;
    let remote = byHref.get(task.icloudHref) || byUid.get(task.icloudUid) || byId.get(task.id) || null;
    const linked = Boolean(task.icloudHref || task.icloudUid);
    if (!remote && linked) {
      try { remote = await readMissing(task.icloudHref, task.icloudUid); }
      catch (error) { fail(task, error); retained.push(task); continue; }
    }
    consume(remote);
    if (remote?.unreadable) {
      task.icloudCalendarUrl = calendar.url;
      task.icloudCalendarName = calendar.name;
      task.icloudSyncError = remote.readError || 'Apple 日历事项暂时无法读取；本地内容保持不变';
      retained.push(task);
      continue;
    }
    if (!linked && !remote && (!task.dueDate || !allowUnlinkedUpload)) { retained.push(task); continue; }
    task.icloudCalendarUrl = calendar.url;
    task.icloudCalendarName = calendar.name;
    const local = snapshot(task);
    let removeLocal = false;
    try {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const remoteCancelled = Boolean(remote?.cancelled);
        const activeRemote = remoteCancelled ? null : remote;
        const remoteValue = activeRemote ? snapshot(activeRemote, task.itemType, true) : null;
        const effectiveEtag = remoteCancelled ? (remote?.etag || '') : (activeRemote?.etag || '');
        const choice = resolutionFor(task, local, remoteValue, effectiveEtag);
        let value = local;
        if ((!activeRemote && linked) || remoteCancelled) {
          const localUnchanged = Boolean(task.lastIcloudSnapshot && same(task.lastIcloudSnapshot, local));
          // Native Apple external calendar events cancelled in iCloud disappear
          // cleanly when untouched locally; locally edited or Luma-origin items
          // prompt before erasing local work.
          if (choice === 'remote' || (remoteCancelled && task.icloudExternal && localUnchanged)) {
            removeLocal = true;
            summary.deleted += 1;
            break;
          }
          if (choice !== 'local') {
            markConflict(task, localUnchanged
              ? 'remote-deleted' : 'remote-deleted-local-modified', local, null, effectiveEtag);
            break;
          }
        } else if (activeRemote) {
          if (choice === 'remote') value = remoteValue;
          else if (choice !== 'local') {
            const result = mergeSnapshots(task.lastIcloudSnapshot, local, remoteValue, task.itemType);
            if (!result.merged) {
              markConflict(task, result.type, local, remoteValue, activeRemote.etag, result.fields);
              break;
            }
            value = result.merged;
          }
          if (same(value, remoteValue)) {
            finish(task, value, activeRemote, calendar);
            if (!same(local, value)) summary.downloaded += 1;
            else summary.unchanged += 1;
            break;
          }
        }
        if (!validSchedule(value, task.itemType)) {
          markConflict(task, 'invalid-schedule', local, remoteValue, effectiveEtag, SCHEDULE);
          break;
        }
        if (remote && !remote.etag) {
          markConflict(task, 'missing-etag', local, remoteValue, '');
          break;
        }
        const uid = remote?.uid || task.icloudUid || io.uid(task.id);
        const href = remote?.href || task.icloudHref || calendar.url.replace(/\/?$/, '/') + encodeURIComponent(uid) + '.ics';
        const upload = { ...task };
        if (activeRemote?.rawIcs) upload.icloudRawIcs = String(activeRemote.rawIcs);
        else if (remoteCancelled) delete upload.icloudRawIcs;
        applySnapshot(upload, value);
        // Retain the attempted resource if a response is lost after Apple saves
        // it, so a concurrent local deletion can still queue reconciliation.
        task.icloudPendingHref = href;
        task.icloudPendingUid = uid;
        try {
          const etag = await io.put(href, upload, uid, remote?.etag || '');
          let saved = { href, uid, etag };
          if (!etag) {
            saved = await io.get(href);
            if (!saved || saved.cancelled || !same(value, snapshot(saved, task.itemType, true))) {
              markConflict(task, 'write-unconfirmed', local, saved && !saved.cancelled ? snapshot(saved, task.itemType, true) : null, saved?.etag);
              break;
            }
          }
          finish(task, value, saved, calendar);
          if (remote) summary.updated += 1;
          else summary.created += 1;
          break;
        } catch (error) {
          if (error.status !== 412) throw error;
          remote = await io.get(href);
          consume(remote);
          if (attempt === 1) markConflict(task, 'remote-changing', local, remote ? snapshot(remote, task.itemType, true) : null, remote?.etag);
        }
      }
    } catch (error) { fail(task, error); }
    if (!removeLocal) retained.push(task);
  }
  state.tasks = retained;

  for (const remote of remotes) {
    if (remote?.unreadable || remote?.cancelled || consumed.has(remote.href) || remote.lumaItemType === 'todo') continue;
    if (remote.lumaTaskId && state.tasks.some((task) => task.id === remote.lumaTaskId)) continue;
    const id = 'icloud-' + io.safeId(remote.uid);
    if (state.tasks.some((task) => task.id === id)) continue;
    io.ensureProject(state);
    const task = { id, itemType: 'event', projectId: 'apple-calendar', syncTarget: 'calendar', completed: false,
      createdAt: Date.now(), updatedAt: Date.now(), order: Date.now(), reminder: null, icloudExternal: true,
      ...(remote.notes ? { notes: String(remote.notes) } : {}) };
    finish(task, snapshot(remote, 'event', true), remote, calendar);
    state.tasks.push(task);
    summary.downloaded += 1;
  }
  summary.conflicts = state.tasks.filter((task) => eligible(task) && task.icloudConflict).length
    + pending.filter((item) => item?.calendarUrl === calendar.url && item.icloudConflict).length;
  summary.mirroredTodos = state.tasks.filter((task) => eligible(task) && task.itemType === 'todo' && task.dueDate).length;
  summary.syncedEvents = state.tasks.filter((task) => eligible(task) && task.itemType === 'event' && task.dueDate).length;
  return { state, summary };
}

module.exports = { snapshot, same, validSchedule, mergeSnapshots, syncCalendar };
