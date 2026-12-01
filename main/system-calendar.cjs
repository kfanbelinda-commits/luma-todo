'use strict';

const { createHash } = require('node:crypto');
const prefix = 'eventkit:';
const calendarUrl = id => prefix + '/' + encodeURIComponent(id) + '/';

async function status(exchange, selection, authorize = false) {
  const { granted, calendars, authorization } = await exchange(authorize ? 'events-authorize' : 'events-status');
  const primaryId = typeof selection === 'string' ? selection : String(selection?.id || '');
  const rawExtras = typeof selection === 'object' && selection && Array.isArray(selection.extraIds) ? selection.extraIds : [];
  const validIds = new Set(calendars.map(({ id }) => id));
  const extraCalendarUrls = [...new Set(rawExtras.filter((id) => typeof id === 'string' && id && id !== primaryId && validIds.has(id)))].map(calendarUrl);
  return {
    systemCalendar: true, granted, authorization, connected: granted,
    calendars: calendars.map(({ id, name, source }) => ({ url: calendarUrl(id), name: [name, source].filter(Boolean).join(' · ') })),
    selectedCalendarUrl: primaryId ? calendarUrl(primaryId) : '',
    extraCalendarUrls,
  };
}

function transport(exchange, id, state, helpers) {
  const url = calendarUrl(id);
  const cache = new Map();
  const items = new Map();
  const colors = new Map();
  for (const t of state.tasks) {
    if (t.icloudUid) colors.set(t.icloudUid, t.lastIcloudSnapshot?.eventColor || t.eventColor);
  }
  const invoke = (action, options = {}) => exchange('events-' + action, { calendarId: id, ...options });
  const remember = (raw) => {
    if (!raw) return null;
    const uid = raw.uid || raw.id;
    const href = url + encodeURIComponent(raw.id) + '/' + encodeURIComponent(uid);
    const marker = 'x-luma-todo://event/';
    let taskId = '';
    if (raw.marker.startsWith(marker)) {
      try { taskId = decodeURIComponent(raw.marker.slice(marker.length)); } catch { /* unrelated URL */ }
    }
    const event = {
      ...raw, uid, href, lumaTaskId: taskId, unreadable: raw.unsupported || !raw.id,
      readError: raw.unsupported
        ? '重复日程或含参与人邀请（暂不支持双向同步）'
        : (!raw.id ? '缺少系统日历标识' : ''),
      eventColor: colors.get(uid),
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
    list: async () => (await invoke('list')).items.map(remember),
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

async function syncSystemCalendars(state, selection, info, exchange, syncCalendar, helpers) {
  const primaryId = String(selection?.id || '');
  const primaryUrl = primaryId ? calendarUrl(primaryId) : '';
  const primary = (info?.calendars || []).find((c) => c.url === primaryUrl);
  if (!primary) throw new Error('系统日历授权或所选日历已变化，请重新检查');

  const primaryIo = transport(exchange, primaryId, state, helpers);
  const result = await syncCalendar(state, primary, primaryIo, {
    allowUnlinkedUpload: true,
    allowTodoMirror: false,
    adoptLinks,
  });

  const extraIds = [...new Set(Array.isArray(selection?.extraIds) ? selection.extraIds : [])]
    .filter((id) => typeof id === 'string' && id && id !== primaryId);

  let syncedCalendars = 1;
  let workingState = result.state;
  for (const extraId of extraIds) {
    const extraUrl = calendarUrl(extraId);
    const companion = (info?.calendars || []).find((c) => c.url === extraUrl);
    if (!companion) continue;
    const snapshotBefore = structuredClone(workingState);
    try {
      const subIo = transport(exchange, extraId, workingState, helpers);
      const sub = await syncCalendar(workingState, companion, subIo, {
        allowUnlinkedUpload: false,
        allowTodoMirror: false,
        adoptLinks,
      });
      workingState = sub.state;
      syncedCalendars += 1;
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
      result.summary.failed = (result.summary.failed || 0) + 1;
    }
  }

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
