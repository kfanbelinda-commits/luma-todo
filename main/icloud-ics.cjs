'use strict';

const DEFAULT_EVENT_COLOR = '#91a9c7';

function icsEscapeText(value) {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function compactDateKey(dateKey) {
  return String(dateKey || '').replaceAll('-', '');
}

function nextDateKeyLocal(dateKey) {
  const [year, month, day] = String(dateKey).split('-').map(Number);
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);
  date.setDate(date.getDate() + 1);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')
  ].join('-');
}

function utcIcsDateTime(dateKey, time, minutesLater = 0) {
  const [year, month, day] = String(dateKey).split('-').map(Number);
  const [hour, minute] = String(time).split(':').map(Number);
  const date = new Date(year, month - 1, day, hour, minute, 0, 0);
  date.setTime(date.getTime() + minutesLater * 60_000);
  return date.getUTCFullYear()
    + String(date.getUTCMonth() + 1).padStart(2, '0')
    + String(date.getUTCDate()).padStart(2, '0')
    + 'T'
    + String(date.getUTCHours()).padStart(2, '0')
    + String(date.getUTCMinutes()).padStart(2, '0')
    + '00Z';
}

function icsStamp(updatedAt) {
  const stamp = new Date(Number(updatedAt || Date.now()));
  return stamp.getUTCFullYear()
    + String(stamp.getUTCMonth() + 1).padStart(2, '0')
    + String(stamp.getUTCDate()).padStart(2, '0')
    + 'T'
    + String(stamp.getUTCHours()).padStart(2, '0')
    + String(stamp.getUTCMinutes()).padStart(2, '0')
    + String(stamp.getUTCSeconds()).padStart(2, '0')
    + 'Z';
}

function summaryLine(task) {
  const title = task.itemType === 'event'
    ? (task.title || '未命名日程')
    : ((task.completed ? '✓ ' : '□ ') + (task.title || '未命名待办'));
  return 'SUMMARY:' + icsEscapeText(title);
}

function scheduleLines(task) {
  if (task.time) {
    const end = task.itemType === 'event'
      ? utcIcsDateTime(task.endDate || task.dueDate, task.endTime || task.time)
      : utcIcsDateTime(task.dueDate, task.time, 30);
    return {
      DTSTART: 'DTSTART:' + utcIcsDateTime(task.dueDate, task.time),
      DTEND: 'DTEND:' + end,
    };
  }
  const endDateInclusive = task.endDate || task.dueDate;
  return {
    DTSTART: 'DTSTART;VALUE=DATE:' + compactDateKey(task.dueDate),
    DTEND: 'DTEND;VALUE=DATE:' + compactDateKey(nextDateKeyLocal(endDateInclusive)),
  };
}

function notesDecomposition(task, rawLocation = '') {
  const normalizedNotes = String(task?.notes || '').replace(/\r?\n/g, '\n').trim();
  if (!normalizedNotes) return { description: '', keepLocation: false };
  const locPrefix = rawLocation ? `地点：${rawLocation}` : '';
  if (locPrefix && (normalizedNotes === locPrefix || normalizedNotes.startsWith(locPrefix + '\n'))) {
    const rest = normalizedNotes.slice(locPrefix.length).replace(/^\n+/, '').trim();
    return { description: rest, keepLocation: true };
  }
  return { description: normalizedNotes, keepLocation: false };
}

function buildIcloudIcs(task, uid) {
  const updatedAt = Number(task.updatedAt || Date.now());
  const dtstamp = icsStamp(updatedAt);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Luma Todo//iCloud Calendar//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    'UID:' + uid,
    'DTSTAMP:' + dtstamp,
    'LAST-MODIFIED:' + dtstamp,
    ...foldIcsLine(summaryLine(task)),
    'X-LUMA-TODO:TRUE',
    'X-LUMA-TASK-ID:' + icsEscapeText(task.id),
    'X-LUMA-ITEM-TYPE:' + (task.itemType === 'event' ? 'event' : 'todo'),
    'X-LUMA-COMPLETED:' + (task.completed ? 'true' : 'false'),
    'X-LUMA-UPDATED-AT:' + updatedAt,
  ];

  const { description } = notesDecomposition(task, '');
  if (description) {
    lines.push(...foldIcsLine('DESCRIPTION:' + icsEscapeText(description)));
  }
  if (/^#[0-9a-f]{6}$/i.test(task.eventColor || '')) {
    lines.push('X-LUMA-EVENT-COLOR:' + task.eventColor);
  }
  const schedule = scheduleLines(task);
  lines.push(schedule.DTSTART, schedule.DTEND, 'END:VEVENT', 'END:VCALENDAR', '');
  return lines.join('\r\n');
}

function unfoldIcsLines(ics) {
  return String(ics || '').replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
}

function unescapeIcsText(value) {
  return String(value || '')
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

function icsProperty(lines, name) {
  const upper = String(name).toUpperCase();
  const line = lines.find((item) => {
    const head = String(item || '').split(':', 1)[0].toUpperCase();
    return head === upper || head.startsWith(upper + ';');
  });
  if (!line) return null;
  const colon = line.indexOf(':');
  return {
    head: line.slice(0, colon),
    value: line.slice(colon + 1),
  };
}

// Extract only root-level properties of the primary BEGIN:VEVENT so nested
// BEGIN:VALARM or preceding BEGIN:VTIMEZONE DTSTART/UID/SUMMARY never collide.
function primaryVeventLines(ics) {
  const analysis = analyzeRawEvent(ics);
  if (analysis.primaryEnd < 0) return null;
  return analysis.groups
    .filter((group) => Boolean(group.primaryProperty))
    .map((group) => group.logical);
}

// Extract TZOFFSETTO fallback (in minutes) per TZID from VTIMEZONE blocks in case
// a custom non-IANA TZID is used by a calendar client.
function parseVtimezoneOffsets(ics) {
  const lines = unfoldIcsLines(ics);
  const offsets = new Map();
  let inTz = false;
  let currentTzid = '';
  for (const rawLine of lines) {
    const upper = rawLine.trim().toUpperCase();
    if (upper === 'BEGIN:VTIMEZONE') {
      inTz = true;
      currentTzid = '';
      continue;
    }
    if (upper === 'END:VTIMEZONE') {
      inTz = false;
      currentTzid = '';
      continue;
    }
    if (!inTz) continue;
    const colon = rawLine.indexOf(':');
    if (colon < 0) continue;
    const key = rawLine.slice(0, colon).split(';', 1)[0].trim().toUpperCase();
    const val = rawLine.slice(colon + 1).trim();
    if (key === 'TZID' && val) {
      currentTzid = val.replace(/^"|"$/g, '');
    } else if (key === 'TZOFFSETTO' && currentTzid && !offsets.has(currentTzid)) {
      const m = val.match(/^([+-])(\d{2})(\d{2})(?:\d{2})?$/);
      if (m) {
        const sign = m[1] === '-' ? -1 : 1;
        offsets.set(currentTzid, sign * (Number(m[2]) * 60 + Number(m[3])));
      }
    }
  }
  return offsets;
}

function localDateKeyFromDate(date) {
  return date.getFullYear()
    + '-' + String(date.getMonth() + 1).padStart(2, '0')
    + '-' + String(date.getDate()).padStart(2, '0');
}

function localTimeFromDate(date) {
  return String(date.getHours()).padStart(2, '0')
    + ':' + String(date.getMinutes()).padStart(2, '0');
}

function zonedWallTimeToDate(y, mo, d, h, mi, sec, tzid, tzOffsets) {
  const utcGuess = Date.UTC(y, mo - 1, d, h, mi, sec);
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: tzid,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const offsetAt = (epochMs) => {
      const parts = Object.fromEntries(
        formatter.formatToParts(new Date(epochMs)).map((part) => [part.type, part.value])
      );
      const hour = Number(parts.hour) === 24 ? 0 : Number(parts.hour);
      const asUtc = Date.UTC(
        Number(parts.year),
        Number(parts.month) - 1,
        Number(parts.day),
        hour,
        Number(parts.minute),
        Number(parts.second)
      );
      return asUtc - epochMs;
    };
    const firstPass = utcGuess - offsetAt(utcGuess);
    return new Date(utcGuess - offsetAt(firstPass));
  } catch {
    if (tzOffsets && tzOffsets.has(tzid)) {
      return new Date(utcGuess - tzOffsets.get(tzid) * 60_000);
    }
    return new Date(y, mo - 1, d, h, mi, sec);
  }
}

function extractTzid(head) {
  const match = String(head || '').match(/(?:^|;)TZID=([^;:]+)/i);
  return match ? match[1].trim().replace(/^"|"$/g, '') : '';
}

function parseIcsDateProperty(prop, tzOffsets) {
  if (!prop || !prop.value) return null;
  const raw = prop.value.trim();
  const allDay = /(?:^|;)VALUE=DATE(?:;|$)/i.test(prop.head) || /^\d{8}$/.test(raw);
  if (allDay) {
    const match = raw.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (!match) return null;
    return { allDay: true, dateKey: match[1] + '-' + match[2] + '-' + match[3], time: '', epochMs: null };
  }

  const match = raw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);
  if (!match) return null;
  const [, y, mo, d, h, mi, sec = '00', z] = match;
  const yn = Number(y), mon = Number(mo), dn = Number(d), hn = Number(h), min = Number(mi), secn = Number(sec);
  let date;
  if (z) {
    date = new Date(Date.UTC(yn, mon - 1, dn, hn, min, secn));
  } else {
    const tzid = extractTzid(prop.head);
    date = tzid
      ? zonedWallTimeToDate(yn, mon, dn, hn, min, secn, tzid, tzOffsets)
      : new Date(yn, mon - 1, dn, hn, min, secn);
  }
  return {
    allDay: false,
    dateKey: localDateKeyFromDate(date),
    time: localTimeFromDate(date),
    epochMs: date.getTime(),
  };
}

function parseIcsDuration(prop) {
  if (!prop || !prop.value) return null;
  const raw = prop.value.trim().toUpperCase();
  const match = raw.match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!match) return null;
  const [, signSymbol, weeks, days, hours, minutes, seconds] = match;
  if (!weeks && !days && !hours && !minutes && !seconds) return null;
  const sign = signSymbol === '-' ? -1 : 1;
  const totalDays = Number(weeks || 0) * 7 + Number(days || 0);
  const totalMs = sign * (
    ((totalDays * 24 + Number(hours || 0)) * 60 + Number(minutes || 0)) * 60 + Number(seconds || 0)
  ) * 1000;
  return { sign, totalDays: sign * totalDays, totalMs };
}

function parseIcloudEventIdentity(ics) {
  const lines = primaryVeventLines(ics);
  if (!lines) return null;
  return {
    uid: unescapeIcsText(icsProperty(lines, 'UID')?.value || ''),
    title: unescapeIcsText(icsProperty(lines, 'SUMMARY')?.value || ''),
    lumaTaskId: unescapeIcsText(icsProperty(lines, 'X-LUMA-TASK-ID')?.value || ''),
    lumaItemType: String(icsProperty(lines, 'X-LUMA-ITEM-TYPE')?.value || '').toLowerCase(),
    extensionProperties: Object.fromEntries(
      lines
        .filter((line) => /^X-LUMA-/i.test(line) && !/^X-LUMA-(TASK-ID|ITEM-TYPE|COMPLETED|EVENT-COLOR):/i.test(line))
        .map((line) => {
          const i = line.indexOf(':');
          return [line.slice(0, i).toUpperCase(), line.slice(i + 1)];
        })
    ),
  };
}

function diagnoseUnreadableIcloudEvent(ics) {
  const raw = String(ics || '').trim();
  if (!raw) return 'Apple 返回空内容';
  const lines = primaryVeventLines(raw);
  if (!lines) {
    const compMatch = raw.match(/BEGIN:(VTODO|VJOURNAL|VFREEBUSY|VALARM)\b/i);
    if (compMatch) return `非日程组件（${compMatch[1].toUpperCase()}）`;
    return '缺少完整 VEVENT 日程块';
  }
  const uid = unescapeIcsText(icsProperty(lines, 'UID')?.value || '').trim();
  if (!uid) return '缺少 UID';
  const dtstartProp = icsProperty(lines, 'DTSTART');
  if (!dtstartProp || !String(dtstartProp.value || '').trim()) {
    const status = String(icsProperty(lines, 'STATUS')?.value || '').trim().toUpperCase();
    return status === 'CANCELLED' ? '已取消且缺少开始时间（DTSTART）' : '缺少开始时间（DTSTART）';
  }
  const tzOffsets = parseVtimezoneOffsets(raw);
  if (!parseIcsDateProperty(dtstartProp, tzOffsets)) {
    const sample = String(dtstartProp.value || '').trim().slice(0, 32);
    return `开始时间格式暂不支持（${sample}）`;
  }
  return 'Apple 日历事项格式暂不支持';
}

function parseIcloudEvent(ics, href, etag, calendar) {
  const lines = primaryVeventLines(ics);
  if (!lines) return null;
  const identity = parseIcloudEventIdentity(ics);
  if (!identity) return null;

  const tzOffsets = parseVtimezoneOffsets(ics);
  const uid = identity.uid;
  const summary = identity.title || '未命名日程';
  const start = parseIcsDateProperty(icsProperty(lines, 'DTSTART'), tzOffsets);
  const end = parseIcsDateProperty(icsProperty(lines, 'DTEND'), tzOffsets);
  const duration = !end ? parseIcsDuration(icsProperty(lines, 'DURATION')) : null;
  if (!uid || !start) return null;

  const status = String(icsProperty(lines, 'STATUS')?.value || '').trim().toUpperCase();
  const cancelled = status === 'CANCELLED';

  const lumaTaskId = identity.lumaTaskId;
  const lumaItemType = identity.lumaItemType;
  const lumaCompleted = String(icsProperty(lines, 'X-LUMA-COMPLETED')?.value || '').toLowerCase() === 'true';
  const color = String(icsProperty(lines, 'X-LUMA-EVENT-COLOR')?.value || '');
  const description = unescapeIcsText(icsProperty(lines, 'DESCRIPTION')?.value || '').trim();
  const location = unescapeIcsText(icsProperty(lines, 'LOCATION')?.value || '').trim();
  const notes = [location ? `地点：${location}` : '', description].filter(Boolean).join('\n');
  const lastModifiedRaw = icsProperty(lines, 'LAST-MODIFIED') || icsProperty(lines, 'DTSTAMP');
  const lastModified = parseIcsDateProperty(lastModifiedRaw, tzOffsets);
  const remoteUpdatedAt = lastModified
    ? new Date((lastModified.dateKey || '') + 'T' + (lastModified.time || '00:00') + ':00').getTime()
    : Date.now();

  let endDate = start.dateKey;
  let endTime = '';
  if (start.allDay) {
    if (end?.dateKey) {
      const endExclusive = new Date(end.dateKey + 'T12:00:00');
      endExclusive.setDate(endExclusive.getDate() - 1);
      endDate = localDateKeyFromDate(endExclusive);
    } else if (duration && duration.totalDays > 0) {
      const inclusive = new Date(start.dateKey + 'T12:00:00');
      inclusive.setDate(inclusive.getDate() + Math.max(0, duration.totalDays - 1));
      endDate = localDateKeyFromDate(inclusive);
    }
  } else if (end) {
    endDate = end.dateKey || start.dateKey;
    endTime = end.time || '';
  } else if (duration && Number.isFinite(start.epochMs) && duration.totalMs >= 0) {
    const computedEnd = new Date(start.epochMs + duration.totalMs);
    endDate = localDateKeyFromDate(computedEnd);
    endTime = localTimeFromDate(computedEnd);
  }

  return {
    uid,
    href,
    etag,
    title: summary,
    dueDate: start.dateKey,
    time: start.allDay ? '' : start.time,
    endDate,
    endTime,
    notes,
    cancelled,
    lumaTaskId,
    lumaItemType,
    lumaCompleted,
    extensionProperties: identity.extensionProperties || {},
    eventColor: /^#[0-9a-f]{6}$/i.test(color) ? color : DEFAULT_EVENT_COLOR,
    remoteUpdatedAt: Number.isFinite(remoteUpdatedAt) ? remoteUpdatedAt : Date.now(),
    calendarUrl: calendar.url,
    calendarName: calendar.name,
    rawIcs: String(ics || ''),
  };
}

function foldIcsLine(line) {
  const text = String(line || '');
  const result = [];
  let chunk = '';
  let bytes = 0;
  let first = true;
  for (const char of text) {
    const charBytes = Buffer.byteLength(char, 'utf8');
    const limit = first ? 75 : 74;
    if (chunk && bytes + charBytes > limit) {
      result.push((first ? '' : ' ') + chunk);
      first = false;
      chunk = char;
      bytes = charBytes;
    } else {
      chunk += char;
      bytes += charBytes;
    }
  }
  result.push((first ? '' : ' ') + chunk);
  return result;
}

function rawGroups(raw) {
  const source = String(raw || '');
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const trailing = source.endsWith(newline);
  const physical = source.split(/\r\n|\n/);
  if (trailing && physical.at(-1) === '') physical.pop();
  const groups = [];
  for (const line of physical) {
    if (/^[ \t]/.test(line) && groups.length) groups.at(-1).lines.push(line);
    else groups.push({ lines: [line] });
  }
  for (const group of groups) {
    group.logical = group.lines[0] + group.lines.slice(1).map((line) => line.slice(1)).join('');
  }
  return { groups, newline, trailing };
}

function propertyName(logical) {
  const colon = String(logical || '').indexOf(':');
  if (colon < 0) return '';
  return String(logical).slice(0, colon).split(';', 1)[0].trim().toUpperCase();
}

function analyzeRawEvent(raw) {
  const parsed = rawGroups(raw);
  const groups = parsed.groups;
  const eventCount = groups.filter((group) => group.logical.trim().toUpperCase() === 'BEGIN:VEVENT').length;
  let primary = false;
  let seenPrimary = false;
  let nested = 0;
  let primaryEnd = -1;
  const rootProperties = new Map();

  for (let index = 0; index < groups.length; index += 1) {
    const group = groups[index];
    const upper = group.logical.trim().toUpperCase();
    if (!primary && upper === 'BEGIN:VEVENT' && !seenPrimary) {
      primary = true;
      seenPrimary = true;
      group.primaryBegin = true;
      continue;
    }
    if (!primary) continue;
    if (upper === 'END:VEVENT' && nested === 0) {
      group.primaryEnd = true;
      primaryEnd = index;
      primary = false;
      continue;
    }
    if (upper.startsWith('BEGIN:')) {
      nested += 1;
      continue;
    }
    if (upper.startsWith('END:')) {
      if (nested > 0) nested -= 1;
      continue;
    }
    if (nested !== 0) continue;
    const name = propertyName(group.logical);
    if (!name) continue;
    group.primaryProperty = name;
    if (!rootProperties.has(name)) rootProperties.set(name, []);
    rootProperties.get(name).push(index);
  }

  return { ...parsed, eventCount, primaryEnd, rootProperties };
}

function taskScheduleSnapshot(task) {
  if (task.itemType === 'event') {
    return {
      dueDate: String(task.dueDate || ''),
      time: String(task.time || ''),
      endDate: String(task.endDate || task.dueDate || ''),
      endTime: task.time ? String(task.endTime || task.time || '') : '',
    };
  }
  return { dueDate: String(task.dueDate || ''), time: String(task.time || '') };
}

function remoteScheduleSnapshot(remote, itemType) {
  if (itemType === 'event') {
    return {
      dueDate: String(remote?.dueDate || ''),
      time: String(remote?.time || ''),
      endDate: String(remote?.endDate || remote?.dueDate || ''),
      endTime: remote?.time ? String(remote?.endTime || remote?.time || '') : '',
    };
  }
  return { dueDate: String(remote?.dueDate || ''), time: String(remote?.time || '') };
}

function samePlain(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function complexScheduleResource(analysis) {
  if (analysis.eventCount !== 1) return true;
  for (const name of ['RRULE', 'RDATE', 'EXDATE', 'RECURRENCE-ID', 'DURATION']) {
    if (analysis.rootProperties.has(name)) return true;
  }
  return false;
}

function patchRawIcs(raw, replacements) {
  const analysis = analyzeRawEvent(raw);
  if (analysis.primaryEnd < 0) {
    const error = new Error('Apple 原始日历内容缺少完整 VEVENT，已停止覆盖');
    error.code = 'ICLOUD_RAW_ICS_INVALID';
    throw error;
  }

  const emitted = new Set();
  const output = [];
  for (const group of analysis.groups) {
    if (group.primaryEnd) {
      for (const [name, line] of replacements) {
        if (emitted.has(name) || line == null) continue;
        output.push(...foldIcsLine(line));
        emitted.add(name);
      }
      output.push(...group.lines);
      continue;
    }

    const name = group.primaryProperty;
    if (name && replacements.has(name)) {
      if (!emitted.has(name)) {
        const line = replacements.get(name);
        if (line != null) output.push(...foldIcsLine(line));
        emitted.add(name);
      }
      continue;
    }
    output.push(...group.lines);
  }

  return output.join(analysis.newline) + (analysis.trailing ? analysis.newline : '');
}

function preserveAppleIcs(task, uid, raw) {
  const identity = parseIcloudEventIdentity(raw);
  if (!identity?.uid) {
    const error = new Error('Apple 原始日历内容缺少 UID，已停止覆盖');
    error.code = 'ICLOUD_RAW_ICS_INVALID';
    throw error;
  }
  if (uid && identity.uid !== uid) {
    const error = new Error('Apple 原始日历 UID 与当前事项不一致，已停止覆盖');
    error.code = 'ICLOUD_RAW_ICS_IDENTITY_MISMATCH';
    throw error;
  }

  const baseline = parseIcloudEvent(raw, '', '', { url: '', name: '' });
  if (!baseline) {
    const error = new Error('Apple 原始日历内容无法建立安全编辑基线，已停止覆盖');
    error.code = 'ICLOUD_RAW_ICS_INVALID';
    throw error;
  }
  const analysis = analyzeRawEvent(raw);
  const scheduleChanged = !samePlain(taskScheduleSnapshot(task), remoteScheduleSnapshot(baseline, task.itemType));
  if (scheduleChanged && complexScheduleResource(analysis)) {
    const error = new Error('Apple 事项包含重复规则、DURATION 或多个 VEVENT；Luma 已停止重写日期时间以保留原始日历结构');
    error.code = 'ICLOUD_COMPLEX_SCHEDULE_EDIT';
    throw error;
  }

  const rawLines = primaryVeventLines(raw) || [];
  const rawLocation = unescapeIcsText(icsProperty(rawLines, 'LOCATION')?.value || '').trim();
  const localNotes = String(task.notes || '').replace(/\r?\n/g, '\n').trim();
  const baselineNotes = String(baseline.notes || '').replace(/\r?\n/g, '\n').trim();
  const notesChanged = Object.hasOwn(task, 'notes') && localNotes !== baselineNotes;

  const updatedAt = Number(task.updatedAt || Date.now());
  const replacements = new Map([
    ['SUMMARY', summaryLine(task)],
    ['DTSTAMP', 'DTSTAMP:' + icsStamp(updatedAt)],
    ['LAST-MODIFIED', 'LAST-MODIFIED:' + icsStamp(updatedAt)],
    ['X-LUMA-TODO', 'X-LUMA-TODO:TRUE'],
    ['X-LUMA-TASK-ID', 'X-LUMA-TASK-ID:' + icsEscapeText(task.id)],
    ['X-LUMA-ITEM-TYPE', 'X-LUMA-ITEM-TYPE:' + (task.itemType === 'event' ? 'event' : 'todo')],
    ['X-LUMA-COMPLETED', 'X-LUMA-COMPLETED:' + (task.completed ? 'true' : 'false')],
    ['X-LUMA-UPDATED-AT', 'X-LUMA-UPDATED-AT:' + updatedAt],
    ['X-LUMA-EVENT-COLOR', /^#[0-9a-f]{6}$/i.test(task.eventColor || '') ? 'X-LUMA-EVENT-COLOR:' + task.eventColor : null],
  ]);

  if (notesChanged) {
    const { description, keepLocation } = notesDecomposition(task, rawLocation);
    replacements.set('DESCRIPTION', description ? 'DESCRIPTION:' + icsEscapeText(description) : null);
    if (rawLocation && !keepLocation) {
      replacements.set('LOCATION', null);
    }
  }

  if (!analysis.rootProperties.has('UID')) replacements.set('UID', 'UID:' + uid);
  if (scheduleChanged) {
    const schedule = scheduleLines(task);
    replacements.set('DTSTART', schedule.DTSTART);
    replacements.set('DTEND', schedule.DTEND);
  }
  return patchRawIcs(raw, replacements);
}

function taskToIcloudIcs(task, uid) {
  const raw = String(task?.icloudRawIcs || '');
  return raw ? preserveAppleIcs(task, uid, raw) : buildIcloudIcs(task, uid);
}

module.exports = {
  taskToIcloudIcs,
  parseIcloudEvent,
  parseIcloudEventIdentity,
  diagnoseUnreadableIcloudEvent,
};
