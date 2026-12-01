'use strict';

const { createHash } = require('node:crypto');
const prefix = 'eventkit:';
const DEFAULT_EVENT_COLOR = '#91a9c7';
const calendarUrl = id => prefix + '/' + encodeURIComponent(id) + '/';
const normalizeHexColor = (value) => (/^#[0-9a-f]{6}$/i.test(String(value || '').trim()) ? String(value).trim().toLowerCase() : '');

async function status(exchange, selection, authorize = false) {
  const { granted, calendars, authorization } = await exchange(authorize ? 'events-authorize' : 'events-status');
  const primaryId = typeof selection === 'string' ? selection : String(selection?.id || '');
  const rawExtras = typeof selection === 'object' && selection && Array.isArray(selection.extraIds) ? selection.extraIds : [];
  const validIds = new Set(calendars.map(({ id }) => id));
  const extraCalendarUrls = [...new Set(rawExtras.filter((id) => typeof id === 'string' && id && id !== primaryId && validIds.has(id)))].map(calendarUrl);
  return {
    systemCalendar: true, granted, authorization, connected: granted,
    calendars: calendars.map(({ id, name, source, color }) => ({
      url: calendarUrl(id),
      name: [name, source].filter(Boolean).join(' · '),
      color: normalizeHexColor(color),
    })),
    selectedCalendarUrl: primaryId ? calendarUrl(primaryId) : '',
    extraCalendarUrls,
  };
}

function transport(exchange, id, state, helpers, calendarMeta = {}) {
  const url = calendarUrl(id);
  const calendarName = String(calendarMeta?.name || '').trim();
  const calendarColor = normalizeHexColor(calendarMeta?.color);
  const cache = new Map();
  const items = new Map();
  const colors = new Map();
  const linkedWritableUids = new Set();
  const readonlyOccurrences = [];
  for (const t of state.tasks || []) {
    if (!t || t.appleCalendarReadOnly) continue;
    if (t.icloudUid) {
      linkedWritableUids.add(t.icloudUid);
      colors.set(t.icloudUid, t.lastIcloudSnapshot?.eventColor || t.eventColor);
    }
  }
  const invoke = (action, options = {}) => exchange('events-' + action, { calendarId: id, ...options });
  const resolveColor = (uid, raw) => {
    const saved = normalizeHexColor(colors.get(uid));
    if (saved && saved !== DEFAULT_EVENT_COLOR) return saved;
    return calendarColor || normalizeHexColor(raw?.calendarColor) || saved || DEFAULT_EVENT_COLOR;
  };
  const remember = (raw) => {
    if (!raw) return null;
    const uid = raw.uid || raw.id;
    const href = url + encodeURIComponent(raw.id) + '/' + encodeURIComponent(uid);
    const marker = 'x-luma-todo://event/';
    let taskId = '';
    if (String(raw.marker || '').startsWith(marker)) {
      try { taskId = decodeURIComponent(raw.marker.slice(marker.length)); } catch { /* unrelated URL */ }
    }
    const event = {
      ...raw, uid, href, lumaTaskId: taskId, unreadable: raw.unsupported || !raw.id,
      readError: raw.unsupported
        ? '重复日程或含参与人邀请（暂不支持双向同步）'
        : (!raw.id ? '缺少系统日历标识' : ''),
      eventColor: resolveColor(uid, raw),
      etag: createHash('sha256').update(JSON.stringify(Object.entries(raw).sort(([a], [b]) => a.localeCompare(b)))).digest('hex'),
    };
    items.set(href, raw);
    cache.set(href, event);
    return event;
  };
  const identity = href => {
    if (!href.startsWith(url)) throw new Error('日程不属于所选系统日历');
    const parts = href.slice(url.length).split('/').map(decodeURIComponent);
    return parts.length === 2 ? { id: parts[0], uid: parts[1] } : { uid: parts[0].replace(/\.ics$/, '') };
  };
  const get = async href => {
    if (cache.has(href)) return cache.get(href);
    return remember((await invoke('get', identity(href))).item);
  };
  const write = async (action, href, etag, extra = {}) => {
    const current = cache.get(href);
    const expected = etag && current?.etag === etag ? items.get(current.href) : undefined;
    let result;
    if (!etag || expected) result = await invoke(action, { ...identity(href), expected: expected || undefined, ...extra });
    if (!result || result.changed) {
      cache.delete(href);
      throw Object.assign(new Error('系统日历中的日程已变化'), { status: 412 });
    }
    return result;
  };
  return {
    ...helpers,
    list: async () => {
      readonlyOccurrences.length = 0;
      const rawItems = (await invoke('list')).items || [];
      const syncItems = [];
      for (const raw of rawItems) {
        if (!raw) continue;
        const uid = raw.uid || raw.id;
        if (raw.unsupported && raw.id && raw.dueDate && !raw.cancelled && !linkedWritableUids.has(uid)) {
          readonlyOccurrences.push({
            calendarUrl: url,
            calendarName,
            calendarColor: calendarColor || normalizeHexColor(raw.calendarColor) || DEFAULT_EVENT_COLOR,
            uid,
            id: raw.id,
            title: String(raw.title || '').trim() || '未命名日程',
            notes: String(raw.notes || ''),
            dueDate: String(raw.dueDate || ''),
            endDate: String(raw.endDate || raw.dueDate || ''),
            time: String(raw.time || ''),
            endTime: String(raw.endTime || ''),
          });
          continue;
        }
        syncItems.push(remember(raw));
      }
      return syncItems;
    },
    getReadonlyOccurrences: () => readonlyOccurrences,
    get,
    put: async (href, task, uid, etag) => {
      const { item } = await write('put', href, etag, {
        marker: 'x-luma-todo://event/' + encodeURIComponent(task.id),
        value: { title: task.title, notes: task.notes || '', dueDate: task.dueDate, endDate: task.endDate || task.dueDate,
          time: task.time || '', endTime: task.endTime || task.time || '' },
      });
      // EventKit assigns both IDs on creation. Return the actual saved identity through the engine's verification read.
      colors.set(item.uid || item.id, task.eventColor);
      cache.set(href, remember(item));
      return '';
    },
    remove: (href, etag) => write('remove', href, etag),
  };
}

// Rebind only a unique, exact server UID when changing transports. Never match titles or dates.
// A deletion keeps its previous version so the conflict UI reviews it before a cross-transport delete.
function adoptLinks(state, calendar, remotes) {
  const native = calendar.url.startsWith(prefix);
  const other = url => Boolean(url) && url.startsWith(prefix) !== native;
  const byUid = new Map();
  for (const r of remotes) if (r.uid) byUid.set(r.uid, byUid.has(r.uid) ? null : r);
  for (const task of state.tasks) {
    if (task.appleCalendarReadOnly) continue;
    const remote = byUid.get(task.icloudUid);
    if (task.itemType !== 'event' || !other(task.icloudCalendarUrl) || !remote || remote.unreadable) continue;
    task.icloudCalendarUrl = calendar.url;
    task.icloudHref = remote.href;
  }
  for (const entry of state.icloudDeletedItems || []) {
    const remote = byUid.get(entry.uid);
    if (entry.itemType !== 'event' || !other(entry.calendarUrl) || !remote || remote.unreadable) continue;
    entry.calendarUrl = calendar.url;
    entry.href = remote.href;
  }
}

function reconcileReadonlyOccurrences(workingState, occurrences, activeCalendarUrls, failedCalendarUrls) {
  workingState.tasks = Array.isArray(workingState.tasks) ? workingState.tasks : [];
  workingState.projects = Array.isArray(workingState.projects) ? workingState.projects : [];
  const existingByKey = new Map();
  const keptTasks = [];
  for (const task of workingState.tasks) {
    if (task?.appleCalendarReadOnly) {
      if (failedCalendarUrls.has(task.icloudCalendarUrl)) {
        keptTasks.push(task);
      } else if (task.appleOccurrenceKey) {
        existingByKey.set(task.appleOccurrenceKey, task);
      }
    } else {
      keptTasks.push(task);
    }
  }

  const now = Date.now();
  const seenKeys = new Set();
  const nextReadonly = [];
  for (const occ of occurrences) {
    if (!occ || !occ.dueDate || !activeCalendarUrls.has(occ.calendarUrl)) continue;
    const key = [occ.calendarUrl, occ.uid || occ.id, occ.dueDate, occ.time || ''].join('\0');
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const prev = existingByKey.get(key);
    const id = prev?.id || ('apple-ro-' + createHash('sha256').update(key).digest('hex').slice(0, 16));
    nextReadonly.push({
      id,
      title: occ.title || '未命名日程',
      notes: occ.notes || '',
      dueDate: occ.dueDate,
      endDate: occ.endDate || occ.dueDate,
      time: occ.time || '',
      endTime: occ.endTime || '',
      completed: false,
      itemType: 'event',
      projectId: 'apple-calendar',
      sourceProvider: 'apple',
      icloudExternal: true,
      appleCalendarReadOnly: true,
      syncTarget: 'apple-readonly',
      icloudCalendarUrl: occ.calendarUrl,
      icloudCalendarName: occ.calendarName || 'Apple 日历',
      appleOccurrenceKey: key,
      eventColor: normalizeHexColor(occ.calendarColor) || DEFAULT_EVENT_COLOR,
      createdAt: prev?.createdAt || now,
      updatedAt: now,
    });
  }

  if (nextReadonly.length && !workingState.projects.some((p) => p?.id === 'apple-calendar')) {
    workingState.projects.push({
      id: 'apple-calendar',
      name: 'Apple 日历',
      color: '#8b93a3',
      updatedAt: now,
    });
  }

  workingState.tasks = [...keptTasks, ...nextReadonly];
}

async function syncSystemCalendars(state, selection, info, exchange, syncCalendar, helpers) {
  const primaryId = String(selection?.id || '');
  const primaryUrl = primaryId ? calendarUrl(primaryId) : '';
  const primary = (info?.calendars || []).find((c) => c.url === primaryUrl);
  if (!primary) throw new Error('系统日历授权或所选日历已变化，请重新检查');

  const primaryIo = transport(exchange, primaryId, state, helpers, primary);
  const result = await syncCalendar(state, primary, primaryIo, {
    allowUnlinkedUpload: true,
    allowTodoMirror: false,
    adoptLinks,
  });

  const extraIds = [...new Set(Array.isArray(selection?.extraIds) ? selection.extraIds : [])]
    .filter((id) => typeof id === 'string' && id && id !== primaryId);

  const activeCalendarUrls = new Set([primary.url]);
  const failedCalendarUrls = new Set();
  const calendarColorByUrl = new Map();
  if (normalizeHexColor(primary.color)) calendarColorByUrl.set(primary.url, normalizeHexColor(primary.color));
  const collectedReadonly = [...primaryIo.getReadonlyOccurrences()];

  let syncedCalendars = 1;
  let workingState = result.state;
  for (const extraId of extraIds) {
    const extraUrl = calendarUrl(extraId);
    const companion = (info?.calendars || []).find((c) => c.url === extraUrl);
    if (!companion) continue;
    activeCalendarUrls.add(companion.url);
    if (normalizeHexColor(companion.color)) calendarColorByUrl.set(companion.url, normalizeHexColor(companion.color));
    const snapshotBefore = structuredClone(workingState);
    try {
      const subIo = transport(exchange, extraId, workingState, helpers, companion);
      const sub = await syncCalendar(workingState, companion, subIo, {
        allowUnlinkedUpload: false,
        allowTodoMirror: false,
        adoptLinks,
      });
      workingState = sub.state;
      syncedCalendars += 1;
      collectedReadonly.push(...subIo.getReadonlyOccurrences());
      for (const key of ['created', 'updated', 'unchanged', 'downloaded', 'deleted', 'remoteDeleted', 'conflicts', 'failed', 'unreadable']) {
        result.summary[key] = (result.summary[key] || 0) + (sub.summary?.[key] || 0);
      }
      if (Array.isArray(sub.summary?.unreadableItems) && sub.summary.unreadableItems.length) {
        result.summary.unreadableItems = [
          ...(Array.isArray(result.summary.unreadableItems) ? result.summary.unreadableItems : []),
          ...sub.summary.unreadableItems,
        ];
      }
    } catch {
      workingState = snapshotBefore;
      failedCalendarUrls.add(companion.url);
      result.summary.failed = (result.summary.failed || 0) + 1;
    }
  }

  // Apply real iCloud calendar color to already-synced Apple events that still carry the generic default color.
  for (const task of workingState.tasks || []) {
    if (!task || task.appleCalendarReadOnly || task.itemType !== 'event') continue;
    const calColor = calendarColorByUrl.get(task.icloudCalendarUrl);
    if (!calColor) continue;
    const currentColor = normalizeHexColor(task.eventColor);
    if (!currentColor || currentColor === DEFAULT_EVENT_COLOR) {
      task.eventColor = calColor;
      if (task.lastIcloudSnapshot && typeof task.lastIcloudSnapshot === 'object') {
        task.lastIcloudSnapshot.eventColor = calColor;
      }
    }
  }

  reconcileReadonlyOccurrences(workingState, collectedReadonly, activeCalendarUrls, failedCalendarUrls);

  result.state = workingState;
  result.summary.syncedCalendars = syncedCalendars;
  result.summary.syncedEvents = (workingState.tasks || []).filter((task) => (
    task
    && task.itemType === 'event'
    && task.dueDate
    && !task.googleCalendarExternal
    && task.syncTarget !== 'external-calendar'
  )).length;
  return result;
}

module.exports = { calendarUrl, status, transport, adoptLinks, syncSystemCalendars };
