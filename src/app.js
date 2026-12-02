const COLORS = [
  '#b83242', '#7a2234', '#d45079', '#de7b8c', '#d96438', '#e58a2e',
  '#d4a22a', '#b7a832', '#b26e3a', '#7d4e34', '#9e7e67', '#a8655e',
  '#6c8c38', '#3f8f5c', '#246850', '#3ea688', '#24858d', '#3395ba',
  '#3474d6', '#24427a', '#5661d1', '#8255c8', '#8c4b7e', '#4f5866',
];
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const DEFAULT_EVENT_COLOR = '#91a9c7';
const EVENT_COLORS = [
  { value: DEFAULT_EVENT_COLOR, label: '默认蓝灰' },
  { value: '#039be5', label: '亮蓝' },
  { value: '#3f51b5', label: '靛蓝' },
  { value: '#00a6a6', label: '青' },
  { value: '#33b679', label: '绿' },
  { value: '#f6bf26', label: '黄' },
  { value: '#f4511e', label: '橙' },
  { value: '#e67c73', label: '珊瑚' },
  { value: '#d50000', label: '红' },
  { value: '#ff2d55', label: '粉红' },
  { value: '#8e24aa', label: '紫' },
  { value: '#616161', label: '石墨' },
];

const $ = (selector) => document.querySelector(selector);
const pad = (value) => String(value).padStart(2, '0');
const toDateKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const fromDateKey = (key) => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
};
const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function dayOffset(offset) {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + offset);
  return toDateKey(date);
}

const FONT_SIZE_STEPS = [
  { label: '极小', scale: 0.84 },
  { label: '偏小', scale: 0.92 },
  { label: '标准', scale: 1 },
  { label: '偏大', scale: 1.12 },
  { label: '特大', scale: 1.24 },
];

const seedState = {
  version: 1,
  settings: { autoStart: false, googleConnected: false, panelOpacity: 88, fontSize: 2, alwaysOnTop: false, lightMode: false, collapsedProjectIds: [] },
  projects: [
    { id: 'inbox', name: '未分类', color: '#9aa4b8', order: 0 },
    { id: 'client', name: '客户项目', color: '#7289f5', order: 1 },
    { id: 'internal', name: '内部系统', color: '#8b6ef5', order: 2 },
  ],
  tasks: [],
  googleDeletedItems: [],
  icloudDeletedItems: [],
  appleReminderDeletedItems: [],
};

let state = structuredClone(seedState);
let expanded = false;
let widgetMode = false;
let widgetLayout = 'calendar';
let calendarCursor = new Date();
calendarCursor.setDate(1);
let expandedCalendarRow = null;
let expandedCalendarMonthKey = '';
let taskDateFilter = null;
let calendarDetailDate = null;
let calendarDetailViewMode = 'detail';
let calendarDetailHeight = Number(localStorage.getItem('luma.calendarDetailHeight')) || 0;
let calendarDetailResizing = false;
let calendarCreateMode = 'todo';
let editingCalendarEventId = null;
let calendarEventResizeState = null;
let selectedEventColor = DEFAULT_EVENT_COLOR;
let pendingReminderTaskId = null;
let draggedTaskId = null;
let draggedCalendarEvent = null;
let draggedProjectId = null;
const isMac = window.luma?.platform === 'darwin';
if (isMac) document.documentElement.dataset.platform = 'darwin';
const googleSyncAvailable = !isMac;
let selectedProjectColor = COLORS[0];
let editingProjectId = null;
let editingScheduleTaskId = null;
let activeQuickProjectId = null;
let highlightedTaskId = null;
let activeTaskMenuId = null;
let activeProjectMenuId = null;
let projectCreationTaskId = null;
let calendarTransitioning = false;
let opacitySaveTimer = null;
let calendarWheelDelta = 0;
let calendarWheelResetTimer = null;
let calendarWheelLockedUntil = 0;
const expandedCompleted = new Set();
const COMPLETION_GRACE_MS = 1500;
const pendingTaskCompletions = new Map();
let collapsedProjects = new Set();
let privateExtensionStatus = { activated: false, plugins: [] };
let privateExtensionsRevealed = false;

function normalizeState(input) {
  if (!input || !Array.isArray(input.tasks) || !Array.isArray(input.projects)) return structuredClone(seedState);
  input.settings ??= {};
  const reminders = input.settings.appleReminders;
  if (reminders && (typeof reminders.list?.id !== 'string' || !reminders.list.id
    || typeof reminders.list.sourceId !== 'string' || !reminders.list.sourceId)) {
    delete input.settings.appleReminders;
  }
  input.appleReminderDeletedItems = Array.isArray(input.appleReminderDeletedItems)
    ? input.appleReminderDeletedItems.filter((entry) => entry?.id && entry?.task?.appleReminder)
    : [];
  input.googleDeletedItems = Array.isArray(input.googleDeletedItems)
    ? input.googleDeletedItems
      .filter((item) => item && (item.googleTaskId || item.googleCalendarEventId))
      .map((item) => ({
        source: item.source === 'calendar' ? 'calendar' : 'tasks',
        googleTaskId: String(item.googleTaskId || ''),
        googleCalendarEventId: String(item.googleCalendarEventId || ''),
        googleCalendarId: String(item.googleCalendarId || ''),
        deletedAt: Number(item.deletedAt || 0),
        task: item.task || null,
        googleConflict: item.googleConflict || null,
        googleResolution: item.googleResolution || null,
        googleSyncError: String(item.googleSyncError || ''),
      }))
    : [];
  input.icloudDeletedItems = Array.isArray(input.icloudDeletedItems)
    ? input.icloudDeletedItems
      .filter((item) => item && typeof item.href === 'string' && item.href && typeof item.calendarUrl === 'string' && item.calendarUrl)
      .map((item) => ({
        href: item.href,
        uid: String(item.uid || ''),
        etag: String(item.etag || ''),
        calendarUrl: item.calendarUrl,
        calendarName: String(item.calendarName || item.task?.icloudCalendarName || ''),
        itemType: item.itemType === 'event' ? 'event' : 'todo',
        deletedAt: Number(item.deletedAt || 0),
        lastIcloudSnapshot: item.lastIcloudSnapshot || null,
        task: item.task || null,
        icloudConflict: item.icloudConflict || null,
        icloudResolution: item.icloudResolution || null,
        icloudSyncError: String(item.icloudSyncError || ''),
      }))
    : [];
  input.settings.googleConnected ??= false;
  input.settings.alwaysOnTop = Boolean(input.settings.alwaysOnTop ?? input.settings.desktopPinned);
  delete input.settings.desktopPinned;
  input.settings.lightMode = Boolean(input.settings.lightMode);
  input.settings.widgetMode = Boolean(input.settings.widgetMode);
  input.settings.widgetLayout = ['calendar', 'editorial', 'looseleaf'].includes(input.settings.widgetLayout)
    ? input.settings.widgetLayout
    : 'calendar';
  input.settings.lifeLogEnabled = input.settings.lifeLogEnabled !== false;
  if (typeof LumaAppearance !== 'undefined') Object.assign(input.settings, LumaAppearance.normalize(input.settings));
  else if (input.settings.palette != null) input.settings.palette = String(input.settings.palette);
  input.settings.collapsedProjectIds = Array.isArray(input.settings.collapsedProjectIds)
    ? input.settings.collapsedProjectIds.map(String)
    : [];
  {
    const savedOpacity = Number(input.settings.panelOpacity);
    input.settings.panelOpacity = Math.min(100, Math.max(0, Number.isFinite(savedOpacity) ? savedOpacity : 88));
  }
  {
    const savedFontSize = Number(input.settings.fontSize);
    input.settings.fontSize = Number.isFinite(savedFontSize)
      ? Math.min(FONT_SIZE_STEPS.length - 1, Math.max(0, Math.round(savedFontSize)))
      : 2;
  }
  input.projects.forEach((project, index) => {
    project.order ??= index;
    project.updatedAt = Number(project.updatedAt || 0);
    if (project.id === 'google-calendar') {
      project.name = 'Google 日历';
      project.color = '#8b93a3';
    }
  });
  input.projectsUpdatedAt = Number(input.projectsUpdatedAt || Math.max(0, ...input.projects.map((project) => project.updatedAt)));
  input.tasks.forEach((task) => {
    task.completed = Boolean(task.completed);
    task.googleCalendarExternal = Boolean(task.googleCalendarExternal || task.syncTarget === 'external-calendar');
    task.icloudExternal = Boolean(task.icloudExternal);
    task.appleCalendarReadOnly = Boolean(task.appleCalendarReadOnly);
    task.itemType = (task.itemType === 'event' || task.googleCalendarExternal || task.icloudExternal) ? 'event' : 'todo';
    task.projectId ??= 'inbox';
    task.syncTarget ??= task.itemType === 'event' ? 'calendar' : 'tasks';

    if (task.itemType === 'event') {
      task.endDate = task.endDate || task.dueDate || '';
      task.eventColor = /^#[0-9a-f]{6}$/i.test(task.eventColor || '') ? task.eventColor : DEFAULT_EVENT_COLOR;
      task.endTime = task.time ? (task.endTime || addMinutesToTime(task.time, 30)) : '';
    }
    task.updatedAt ??= task.createdAt || Date.now();
  });
  return input;
}

async function persist({ scheduleReminders = true, scheduleIcloud = true } = {}) {
  await window.luma?.save(state);
  if (scheduleReminders) scheduleReminderSync();
  if (scheduleIcloud) scheduleIcloudSync();
}

function renderPrivateExtensionStatus(status = privateExtensionStatus, force = false) {
  privateExtensionStatus = status || {activated:false,plugins:[]};
  $('#privateExtensionsSettings').hidden = !(isMac || privateExtensionsRevealed || privateExtensionStatus.activated || privateExtensionStatus.plugins.length);
  $('#privateExtensionSummary').textContent = privateExtensionStatus.plugins.length ? '已安装 '+privateExtensionStatus.plugins.length+' 个' : privateExtensionStatus.activated ? '已保存授权' : '未启用';
  $('#installPrivateExtension').hidden = !privateExtensionStatus.activated;
  window.LumaExtensions.setStatus(privateExtensionStatus,force);
}
async function refreshPrivateExtensionStatus() {
  try {renderPrivateExtensionStatus(await window.luma?.privateExtensionsStatus?.());}
  catch(error){$('#privateExtensionStatus').textContent=error?.message || '无法读取私人扩展';}
  return privateExtensionStatus;
}

async function activatePrivateExtension() {
  const input = $('#privateExtensionCode');
  const button = $('#activatePrivateExtension');
  const status = $('#privateExtensionStatus');
  const code = String(input?.value || '').trim();
  if (!code) {
    status.textContent = '请输入收到的授权码。';
    return;
  }
  button.disabled = true;
  status.textContent = '正在保存授权…';
  try {
    const result = await window.luma.privateExtensionsActivate(code);
    input.value = '';
    renderPrivateExtensionStatus(result);
    status.textContent = '授权已安全保存在本机。请选择收到的 .luma-plugin 文件完成安装。';
  } catch (error) {
    status.textContent = error?.message || '授权保存失败';
  } finally {
    button.disabled = false;
  }
}

async function installPrivateExtension() {
  const button = $('#installPrivateExtension');
  const status = $('#privateExtensionStatus');
  button.disabled = true;
  status.textContent = '正在读取扩展文件…';
  try {
    const result = await window.luma.privateExtensionsInstall();
    if (result?.canceled) {
      status.textContent = '';
      return;
    }
    renderPrivateExtensionStatus(result,true);
    status.textContent = '扩展安装完成。';
    renderCalendar();
    if (calendarDetailDate) renderCalendarDetail();

  } catch (error) {
    status.textContent = error?.message || '扩展安装失败';
  } finally {
    button.disabled = false;
  }
}

function googleDeleteQueueKey(item) {
  return [
    item?.source || '',
    item?.googleCalendarId || '',
    item?.googleCalendarEventId || '',
    item?.googleTaskId || '',
    item?.task?.id || '',
  ].join('\n');
}

function projectById(id) {
  return state.projects.find((project) => project.id === id) || state.projects[0];
}

function isSystemCalendarProject(projectOrId) {
  const id = typeof projectOrId === 'string' ? projectOrId : projectOrId?.id;
  return id === 'google-calendar' || id === 'apple-calendar';
}

function projectOptions(selectedId = 'inbox') {
  return [...state.projects]
    .filter((project) => !isSystemCalendarProject(project))
    .sort((a, b) => a.order - b.order)
    .map((project) => `<option value="${escapeAttribute(project.id)}"${project.id === selectedId ? ' selected' : ''}>${escapeAttribute(project.name)}</option>`)
    .join('');
}

function isCalendarEvent(task) {
  return Boolean(task && (task.itemType === 'event' || task.googleCalendarExternal || task.syncTarget === 'external-calendar'));
}

function eventCoversDate(task, dateKey) {
  if (!isCalendarEvent(task) || !task?.dueDate || !dateKey) return false;
  const endDate = task.endDate || task.dueDate;
  return task.dueDate <= dateKey && endDate >= dateKey;
}

function eventRangeLabel(task) {
  const endDate = task.endDate || task.dueDate;
  if (!task.dueDate) return task.time || '全天';

  if (!task.time) {
    return endDate === task.dueDate
      ? '全天'
      : `${formatShortDate(task.dueDate)}–${formatShortDate(endDate)}`;
  }

  const endTime = task.endTime || addMinutesToTime(task.time, 30);
  if (endDate === task.dueDate) return `${task.time}–${endTime}`;
  return `${formatShortDate(task.dueDate)} ${task.time}–${formatShortDate(endDate)} ${endTime}`;
}

function eventColorFor(task) {
  return /^#[0-9a-f]{6}$/i.test(task?.eventColor || '') ? task.eventColor : DEFAULT_EVENT_COLOR;
}

function renderEventColorChoices() {
  const host = $('#calendarEventColors');
  if (!host) return;
  if (!host.children.length) {
    EVENT_COLORS.forEach((option) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'event-color-choice';
      button.dataset.eventColor = option.value;
      button.title = option.label;
      button.setAttribute('aria-label', `日程颜色：${option.label}`);
      button.style.setProperty('--choice-color', option.value);
      button.addEventListener('click', () => {
        selectedEventColor = option.value;
        renderEventColorChoices();
      });
      host.appendChild(button);
    });
  }
  host.querySelectorAll('[data-event-color]').forEach((button) => {
    const active = button.dataset.eventColor === selectedEventColor;
    button.classList.toggle('selected', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

function localResizableCalendarEvent(task) {
  return Boolean(task
    && isCalendarEvent(task)
    && !task.googleCalendarExternal
    && !task.appleCalendarReadOnly
    && task.syncTarget !== 'external-calendar');
}

function bindCalendarEventMove(host, task, dateKey) {
  host.draggable = localResizableCalendarEvent(task) && !task.completed;
  host.dataset.taskId = task.id;
  if (!host.draggable) return;
  host.addEventListener('dragstart', (event) => {
    if (calendarEventResizeState || event.target.closest('.event-resize-handle')) {
      event.preventDefault();
      return;
    }
    draggedCalendarEvent = { taskId: task.id, anchorDate: dateKey };
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', task.id);
  });
  host.addEventListener('dragend', () => {
    draggedCalendarEvent = null;
    document.querySelectorAll('.calendar-day.drag-over').forEach(day => day.classList.remove('drag-over'));
  });
}

function addCalendarEventResizeHandle(host, task, edge) {
  if (!localResizableCalendarEvent(task)) return;
  const handle = document.createElement('button');
  handle.type = 'button';
  handle.className = `event-resize-handle event-resize-${edge}`;
  handle.setAttribute('aria-label', edge === 'start' ? '拖动修改日程开始日期' : '拖动修改日程结束日期');
  handle.title = edge === 'start' ? '拖动修改开始日期' : '拖动修改结束日期';
  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    handle.parentElement?.classList.add('event-resizing');
    beginCalendarEventResize(task.id, edge, event.pointerId);
  });
  handle.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  host.appendChild(handle);
}

function beginCalendarEventResize(taskId, edge, pointerId) {
  const task = state.tasks.find((item) => item.id === taskId);
  if (!localResizableCalendarEvent(task)) return;

  const panel = $('#calendarPanel');
  if (panel && Number.isInteger(pointerId)) {
    try {
      panel.setPointerCapture(pointerId);
    } catch {
      // Continue with the document-level pointer listeners.
    }
  }

  calendarEventResizeState = {
    taskId,
    edge,
    pointerId,
    originalStart: task.dueDate,
    originalEnd: task.endDate || task.dueDate,
    previewDate: edge === 'start' ? task.dueDate : (task.endDate || task.dueDate),
  };
  document.body.classList.add('calendar-event-resizing');
}

function calendarResizeDateAtPoint(clientX, clientY) {
  const target = document.elementFromPoint(clientX, clientY);
  return target?.closest('.calendar-day')?.dataset.date || '';
}

function updateCalendarEventResize(event) {
  const resize = calendarEventResizeState;
  if (!resize) return;
  const dateKey = calendarResizeDateAtPoint(event.clientX, event.clientY);
  if (!dateKey || dateKey === resize.previewDate) return;

  const task = state.tasks.find((item) => item.id === resize.taskId);
  if (!task) return;

  if (resize.edge === 'start') {
    if (dateKey > resize.originalEnd) return;
    task.dueDate = dateKey;
    task.endDate = resize.originalEnd;
  } else {
    if (dateKey < resize.originalStart) return;
    task.dueDate = resize.originalStart;
    task.endDate = dateKey;
  }
  resize.previewDate = dateKey;
  renderCalendar();
}

async function finishCalendarEventResize(cancel = false) {
  const resize = calendarEventResizeState;
  if (!resize) return;

  const panel = $('#calendarPanel');
  if (panel && Number.isInteger(resize.pointerId)) {
    try {
      if (panel.hasPointerCapture(resize.pointerId)) panel.releasePointerCapture(resize.pointerId);
    } catch {
      // Capture may already have been released by the browser.
    }
  }

  calendarEventResizeState = null;
  document.body.classList.remove('calendar-event-resizing');

  const task = state.tasks.find((item) => item.id === resize.taskId);
  if (!task) {
    renderCalendar();
    return;
  }

  if (cancel) {
    task.dueDate = resize.originalStart;
    task.endDate = resize.originalEnd;
    renderCalendar();
    return;
  }

  task.updatedAt = Date.now();
  await persist();
  render();
}

function daysLate(task) {
  if (!task.dueDate || task.completed) return 0;
  const due = fromDateKey(task.dueDate);
  const today = fromDateKey(dayOffset(0));
  return Math.max(0, Math.round((today - due) / 86400000));
}

function taskSort(a, b) {
  const rank = (task) => {
    const externalCalendar = task.googleCalendarExternal || task.syncTarget === 'external-calendar';
    if (externalCalendar) return 0;
    if (!task.time) return 1;
    return 2;
  };
  const rankDifference = rank(a) - rank(b);
  if (rankDifference) return rankDifference;
  if (a.time && b.time) return a.time.localeCompare(b.time);
  return (a.order ?? a.createdAt) - (b.order ?? b.createdAt);
}

function projectTaskSort(a, b) {
  return (a.order ?? a.createdAt) - (b.order ?? b.createdAt);
}

function dismissEmptyProjectQuickAdd() {
  if (!activeQuickProjectId) return false;
  const input = document.querySelector(`[data-project-composer="${activeQuickProjectId}"]`);
  if (input?.value.trim()) return false;
  activeQuickProjectId = null;
  renderProjects();
  return true;
}

function formatChineseLunarDay(value) {
  const day = Number(value);
  if (!Number.isInteger(day) || day < 1 || day > 30) return String(value || '');
  const digits = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
  if (day <= 9) return `初${digits[day - 1]}`;
  if (day === 10) return '初十';
  if (day < 20) return `十${digits[day - 11]}`;
  if (day === 20) return '二十';
  if (day < 30) return `廿${digits[day - 21]}`;
  return '三十';
}

function formatLunarDate(date) {
  try {
    const parts = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', {
      month: 'long',
      day: 'numeric',
    }).formatToParts(date);
    const month = parts.find((part) => part.type === 'month')?.value || '';
    const rawDay = parts.find((part) => part.type === 'day')?.value || '';
    const day = /^\d+$/.test(rawDay) ? formatChineseLunarDay(rawDay) : rawDay;
    return month && day ? `农历${month}${day}` : '';
  } catch {
    return '';
  }
}

function renderHeader() {
  const dateSummary = $('#dateSummary');
  const dateSummaryText = $('#dateSummaryText');
  const pinButton = $('#pinWindowButton');
  const pinned = Boolean(state.settings.alwaysOnTop);
  pinButton.classList.toggle('active', pinned);
  pinButton.setAttribute('aria-pressed', String(pinned));
  pinButton.title = isMac
    ? (pinned ? '取消固定在桌面' : '固定在桌面（所有桌面可见，不遮挡其他应用）')
    : (pinned ? '取消置顶' : '置顶在其他窗口上方');
  pinButton.setAttribute('aria-label', pinButton.title);

  const displayDate = taskDateFilter ? fromDateKey(taskDateFilter) : new Date();
  const lunar = formatLunarDate(displayDate);
  const shortDate = `${displayDate.getMonth() + 1}月${displayDate.getDate()}日`;
  const weekdayText = `周${WEEKDAYS[displayDate.getDay()]}`;
  const dateText = `${shortDate} ${weekdayText}`;
  dateSummaryText.innerHTML = `${shortDate}<span class="date-summary-weekday"> ${weekdayText}</span>`;
  dateSummary.classList.toggle('filtered-date', Boolean(taskDateFilter));
  dateSummary.classList.toggle('expanded', expanded);
  dateSummary.setAttribute('aria-expanded', String(expanded));
  dateSummary.title = `${displayDate.getFullYear()}年${dateText}${lunar ? ` · ${lunar}` : ''}`;
  dateSummary.setAttribute('aria-label', expanded ? '收起日历' : '展开日历');
}

async function toggleAlwaysOnTop() {
  const button = $('#pinWindowButton');
  button.disabled = true;
  try {
    const actual = await window.luma?.setAlwaysOnTop(!state.settings.alwaysOnTop);
    state.settings.alwaysOnTop = Boolean(actual);
    renderHeader();
    await persist();
  } finally {
    button.disabled = false;
  }
}

function applyPanelOpacity(value) {
  const numericValue = Number(value);
  const opacity = Math.min(100, Math.max(0, Number.isFinite(numericValue) ? numericValue : 88));
  document.documentElement.style.setProperty('--panel-opacity', String(opacity / 100));
  $('#opacityValue').textContent = `${opacity}%`;
  const slider = $('#opacitySlider');
  slider.value = String(opacity);
  slider.style.setProperty('--ll-opacity-progress', String(slider.valueAsNumber / 100));
  return opacity;
}

function applyFontSize(value) {
  const numericValue = Number(value);
  const index = Number.isFinite(numericValue)
    ? Math.min(FONT_SIZE_STEPS.length - 1, Math.max(0, Math.round(numericValue)))
    : 2;
  const step = FONT_SIZE_STEPS[index] || FONT_SIZE_STEPS[2];
  document.documentElement.style.setProperty('--luma-font-scale', String(step.scale));
  const label = $('#fontSizeValue');
  if (label) label.textContent = step.label;
  const slider = $('#fontSizeSlider');
  if (slider) {
    slider.value = String(index);
    slider.style.setProperty('--ll-opacity-progress', String(index / (FONT_SIZE_STEPS.length - 1)));
  }
  const down = $('#fontSizeDown');
  const up = $('#fontSizeUp');
  if (down) down.disabled = index <= 0;
  if (up) up.disabled = index >= FONT_SIZE_STEPS.length - 1;
  if (expanded) requestAnimationFrame(fitAllCalendarCells);
  return index;
}

function schedulePanelOpacitySave() {
  clearTimeout(opacitySaveTimer);
  opacitySaveTimer = setTimeout(() => {
    opacitySaveTimer = null;
    persist().catch((error) => console.error('无法保存窗口外观设置', error));
  }, 120);
}

async function flushPanelOpacitySave() {
  clearTimeout(opacitySaveTimer);
  opacitySaveTimer = null;
  await persist();
}

function applyColorMode(lightMode) {
  const enabled = Boolean(lightMode);
  document.documentElement.dataset.theme = enabled ? 'light' : 'dark';
  $('#lightModeToggle').checked = enabled;
  return enabled;
}

function applyLifeLogEnabled(enabled) {
  const active = enabled !== false;
  document.documentElement.dataset.lifelog = active ? 'on' : 'off';
  const toggle = $('#lifeLogEnabledToggle');
  if (toggle) toggle.checked = active;
  window.LumaLifelog?.setEnabled?.(active);
  return active;
}

function taskElement(task) {
  const project = projectById(task.projectId);
  const externalCalendar = Boolean(task.googleCalendarExternal || task.syncTarget === 'external-calendar');
  const pendingCompletion = isTaskPendingCompletion(task.id);
  const visuallyCompleted = task.completed || pendingCompletion;
  const canDrag = !visuallyCompleted && !externalCalendar;
  const item = document.createElement('article');
  item.className = `task-item${visuallyCompleted ? ' completed' : ''}${pendingCompletion ? ' pending-completion' : ''}${externalCalendar ? ' external-calendar-event' : ''}${activeTaskMenuId === task.id ? ' menu-open' : ''}`;
  item.draggable = false;
  item.dataset.taskId = task.id;
  item.style.setProperty('--task-color', project.color);

  const late = daysLate(task);
  const meta = [];
  if (externalCalendar) meta.push(`<span class="sync-icon">${escapeAttribute(task.googleCalendarName || 'Google Calendar')}</span>`);
  if (late) meta.push(`<span class="overdue-chip">已顺延 ${late} 天</span>`);
  const scheduleParts = [];
  if (task.time) scheduleParts.push(task.time);
  if (task.dueDate) scheduleParts.push(task.dueDate === dayOffset(0) ? '今天' : formatShortDate(task.dueDate));

  item.innerHTML = `
    <span class="task-drag-handle no-drag" draggable="${canDrag && !isMac}" ${canDrag && isMac ? 'data-list-drag="task"' : ''} ${canDrag ? '' : 'data-drag-disabled'} title="拖动调整顺序" aria-hidden="true">⠿</span>
    <button class="check" aria-label="${externalCalendar ? 'Google Calendar 事件' : (visuallyCompleted ? '恢复任务' : '完成任务')}"${externalCalendar ? ' disabled' : ''}></button>
    <div class="task-copy">
      <input class="task-title" value="${escapeAttribute(task.title)}" aria-label="任务标题"${externalCalendar ? ' readonly' : ''} />
      ${meta.length ? `<div class="task-meta">${meta.join('')}</div>` : ''}
    </div>
    <div class="task-actions">
      <span class="task-date-label">${scheduleParts.join(' · ')}</span>
      <button class="task-time task-more" title="更多操作" aria-label="${escapeAttribute(task.title)}的更多操作" aria-expanded="${String(activeTaskMenuId === task.id)}">•••</button>
    </div>`;

  if (!externalCalendar) item.querySelector('.check').addEventListener('click', () => toggleTask(task.id));
  if (!externalCalendar) item.querySelector('.task-title').addEventListener('change', (event) => updateTaskTitle(task.id, event.target.value));
  item.querySelector('.task-title').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') event.target.blur();
  });
  item.querySelector('.task-more').addEventListener('click', (event) => {
    event.stopPropagation();
    openTaskMenu(task.id, event.currentTarget);
  });
  item.addEventListener('dragstart', (event) => {
    if (isMac || event.target !== item.querySelector('.task-drag-handle') || !canDrag) {
      event.preventDefault();
      return;
    }
    draggedTaskId = task.id;
    item.classList.add('dragging');
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', task.id);
    event.dataTransfer.setDragImage(item, 16, item.offsetHeight / 2);
  });
  item.addEventListener('dragover', (event) => {
    if (!draggedTaskId || draggedTaskId === task.id) return;
    event.preventDefault();
    event.stopPropagation();
    const after = event.clientY > item.getBoundingClientRect().top + item.offsetHeight / 2;
    item.classList.toggle('drop-before', !after);
    item.classList.toggle('drop-after', after);
  });
  item.addEventListener('dragleave', () => item.classList.remove('drop-before', 'drop-after'));
  item.addEventListener('drop', async (event) => {
    if (!draggedTaskId || draggedTaskId === task.id) return;
    event.preventDefault();
    event.stopPropagation();
    const after = event.clientY > item.getBoundingClientRect().top + item.offsetHeight / 2;
    item.classList.remove('drop-before', 'drop-after');
    await reorderTask(draggedTaskId, task.id, after, task.projectId);
    draggedTaskId = null;
  });
  item.addEventListener('dragend', () => {
    draggedTaskId = null;
    item.classList.remove('dragging');
    document.querySelectorAll('.task-item.drop-before, .task-item.drop-after').forEach((row) => row.classList.remove('drop-before', 'drop-after'));
  });
  return item;
}

function escapeAttribute(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

let projectNotesAvailable = isMac && typeof window.luma?.showProjectNote === 'function';
let linkedProjectNotes = new Set();

function projectNoteAnchor() {
  const { x, y, width, height } = $('.todo-panel').getBoundingClientRect();
  return { x, y, width, height };
}

function projectNoteAppearance() {
  const root = document.documentElement;
  const { theme, palette } = root.dataset;
  const style = getComputedStyle($('.todo-panel'));
  const { backgroundColor, backgroundImage, backgroundSize, backgroundRepeat, backgroundPosition, borderColor, borderRadius, boxShadow } = style;
  return {
    light: theme === 'light', palette,
    fontScale: Number(root.style.getPropertyValue('--luma-font-scale')) || 1,
    opacity: Number.parseFloat(root.style.getPropertyValue('--panel-opacity')),
    surface: { backgroundColor, backgroundImage, backgroundSize, backgroundRepeat, backgroundPosition, borderColor, borderRadius, boxShadow,
      ink: style.getPropertyValue('--ink').trim(), muted: style.getPropertyValue('--muted').trim() },
  };
}

async function openProjectNote(projectId, manage = false) {
  try {
    await window.luma.showProjectNote(projectId, projectNoteAnchor(), projectNoteAppearance(), manage);
  } catch (error) { console.warn('无法打开项目笔记', error); }
}

function renderProjects() {
  const host = $('#projectGroups');
  host.innerHTML = '';
  const orderedProjects = [...state.projects].sort((a, b) => a.order - b.order);

  for (const project of orderedProjects) {
    const systemCalendarProject = isSystemCalendarProject(project);
    if (systemCalendarProject) continue;
    const relevant = state.tasks.filter((task) => !isCalendarEvent(task) && task.projectId === project.id && (!taskDateFilter || task.dueDate === taskDateFilter));
    const active = relevant.filter((task) => !task.completed).sort(projectTaskSort);
    const completed = relevant.filter((task) => task.completed);
    const projectCollapsed = collapsedProjects.has(project.id);
    const group = document.createElement('section');
    group.className = `project-group${projectCollapsed ? ' collapsed' : ''}`;
    group.dataset.projectId = project.id;
    group.style.setProperty('--group-color', project.color);
    const title = `<div class="project-title" role="button" tabindex="0" draggable="${!isMac}" aria-expanded="${String(!projectCollapsed)}" title="点击展开或收起，双击编辑分类">${isMac ? '<span class="project-drag-handle no-drag" data-list-drag="project" title="拖动调整分类顺序" aria-hidden="true">⠿</span>' : ''}<span class="project-color-dot" aria-hidden="true"></span><span class="project-name">${escapeAttribute(project.name)}</span><button class="project-collapse" type="button" tabindex="-1" aria-hidden="true"></button></div>`;
    const noteLinked = linkedProjectNotes.has(project.id);
    const noteAction = '打开项目笔记';
    const noteButton = `<button class="project-note${noteLinked ? ' is-linked' : ''}" type="button" title="${noteAction}" aria-label="${noteAction} ${escapeAttribute(project.name)}">
      <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2.5h8a1 1 0 0 1 1 1V11l-2.5 2.5H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Z M5.5 6h5m-5 2.5h4M10.5 13.5V11H13"/></svg>
    </button>`;
    group.innerHTML = `
      <header class="project-header">
        ${projectNotesAvailable ? `<div class="project-title-line">${title}${noteButton}</div>` : title}
        <div class="project-header-actions">
          <button class="project-more" type="button" aria-label="分类选项 ${escapeAttribute(project.name)}" aria-expanded="${String(activeProjectMenuId === project.id)}" title="分类选项"><svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.15"/><circle cx="8" cy="8" r="1.15"/><circle cx="12.5" cy="8" r="1.15"/></svg></button>
          <button class="project-add-task" type="button" aria-label="在${escapeAttribute(project.name)}中添加待办" title="添加待办"><svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" aria-hidden="true"><path d="M4 8h8M8 4v8"/></svg></button>
        </div>
      </header>
      <div class="task-list" data-project-id="${project.id}"></div>
      ${activeQuickProjectId === project.id ? `<div class="project-quick-add">
        <input class="project-quick-input" autocomplete="off" aria-label="在${escapeAttribute(project.name)}中添加待办" placeholder="在此分类中快速添加待办…" />
        <button class="project-quick-submit" type="button" aria-label="添加到${escapeAttribute(project.name)}">＋</button>
      </div>` : ''}
      ${completed.length ? `<div class="completed-list ${expandedCompleted.has(project.id) ? '' : 'collapsed'}"></div>` : ''}`;

    const list = group.querySelector('.task-list');
    active.forEach((task) => list.appendChild(taskElement(task)));
    list.addEventListener('dragover', (event) => {
      if (!draggedTaskId) return;
      event.preventDefault();
      list.classList.add('drag-over');
    });
    list.addEventListener('dragleave', () => list.classList.remove('drag-over'));
    list.addEventListener('drop', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      list.classList.remove('drag-over');
      if (draggedTaskId) {
        const taskId = draggedTaskId;
        draggedTaskId = null;
        await moveTaskToProject(taskId, project.id);
      }
    });

    const completedList = group.querySelector('.completed-list');
    if (completedList) completed.forEach((task) => completedList.appendChild(taskElement(task)));
    group.querySelector('.project-note')?.addEventListener('click', () => { void openProjectNote(project.id); });
    const projectTitle = group.querySelector('.project-title');
    const collapseButton = group.querySelector('.project-collapse');
    let projectTitleClickTimer = null;
    let projectWasDragged = false;
    const toggleProjectCollapsed = async () => {
      if (collapsedProjects.has(project.id)) collapsedProjects.delete(project.id);
      else collapsedProjects.add(project.id);
      activeQuickProjectId = null;
      state.settings.collapsedProjectIds = [...collapsedProjects];
      await persist();
      renderProjects();
    };
    collapseButton.addEventListener('click', (event) => {
      event.stopPropagation();
      toggleProjectCollapsed();
    });
    collapseButton.addEventListener('dblclick', (event) => event.stopPropagation());
    projectTitle.draggable = !isMac;
    projectTitle.addEventListener('dragstart', (event) => {
      projectWasDragged = true;
      draggedProjectId = project.id;
      group.classList.add('project-dragging');
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', project.id);
    });
    projectTitle.addEventListener('dragend', () => {
      draggedProjectId = null;
      group.classList.remove('project-dragging');
      document.querySelectorAll('.project-group.project-drop-before, .project-group.project-drop-after').forEach((item) => item.classList.remove('project-drop-before', 'project-drop-after'));
      setTimeout(() => { projectWasDragged = false; }, 0);
    });
    projectTitle.addEventListener('click', (event) => {
      if (event.target.closest('.project-collapse, .project-drag-handle') || projectWasDragged) return;
      clearTimeout(projectTitleClickTimer);
      projectTitleClickTimer = setTimeout(() => {
        projectTitleClickTimer = null;
        toggleProjectCollapsed();
      }, 180);
    });
    if (!systemCalendarProject) projectTitle.addEventListener('dblclick', (event) => {
      if (event.target.closest('.project-collapse, .project-drag-handle')) return;
      clearTimeout(projectTitleClickTimer);
      projectTitleClickTimer = null;
      openProjectDialog(project.id);
    });
    projectTitle.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        toggleProjectCollapsed();
      }
    });
    group.addEventListener('dragover', (event) => {
      if (draggedTaskId) {
        event.preventDefault();
        group.classList.add('task-drop-target');
        return;
      }
      if (!draggedProjectId || draggedProjectId === project.id) return;
      event.preventDefault();
      const after = event.clientY > group.getBoundingClientRect().top + group.offsetHeight / 2;
      group.classList.toggle('project-drop-before', !after);
      group.classList.toggle('project-drop-after', after);
    });
    group.addEventListener('dragleave', (event) => {
      if (!group.contains(event.relatedTarget)) group.classList.remove('project-drop-before', 'project-drop-after', 'task-drop-target');
    });
    group.addEventListener('drop', async (event) => {
      if (draggedTaskId) {
        event.preventDefault();
        event.stopPropagation();
        group.classList.remove('task-drop-target');
        const taskId = draggedTaskId;
        draggedTaskId = null;
        await moveTaskToProject(taskId, project.id);
        return;
      }
      if (!draggedProjectId || draggedProjectId === project.id) return;
      event.preventDefault();
      event.stopPropagation();
      const after = event.clientY > group.getBoundingClientRect().top + group.offsetHeight / 2;
      group.classList.remove('project-drop-before', 'project-drop-after');
      await reorderProject(draggedProjectId, project.id, after);
      draggedProjectId = null;
    });
    group.querySelector('.project-more').addEventListener('click', (event) => {
      event.stopPropagation();
      openProjectMenu(project.id, event.currentTarget, completed.length);
    });
    const projectAddButton = group.querySelector('.project-add-task');
    projectAddButton.hidden = systemCalendarProject;
    projectAddButton.addEventListener('click', async () => {
      if (systemCalendarProject) return;
      if (collapsedProjects.delete(project.id)) {
        state.settings.collapsedProjectIds = [...collapsedProjects];
        await persist();
      }
      activeQuickProjectId = activeQuickProjectId === project.id ? null : project.id;
      renderProjects();
      if (activeQuickProjectId) requestAnimationFrame(() => document.querySelector(`[data-project-composer="${activeQuickProjectId}"]`)?.focus());
    });
    const quickInput = group.querySelector('.project-quick-input');
    if (quickInput) {
      quickInput.dataset.projectComposer = project.id;
      const submitQuickTask = () => addTaskToProject(project.id, quickInput);
      quickInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          submitQuickTask();
        }
      });
      group.querySelector('.project-quick-submit').addEventListener('click', submitQuickTask);
    }
    host.appendChild(group);
  }
}

function formatShortDate(key) {
  const date = fromDateKey(key);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

function animateCalendarMonth(direction = 0) {
  const grid = $('#calendarGrid');
  const title = $('#monthTitle');
  grid.classList.remove('month-enter-next', 'month-enter-prev');
  title.classList.remove('month-feedback');
  void grid.offsetWidth;
  if (direction > 0) grid.classList.add('month-enter-next');
  else if (direction < 0) grid.classList.add('month-enter-prev');
  title.classList.add('month-feedback');
  setTimeout(() => {
    grid.classList.remove('month-enter-next', 'month-enter-prev');
    title.classList.remove('month-feedback');
  }, 220);
}

window.addEventListener('resize', () => {
  if (calendarDetailDate) requestAnimationFrame(positionCalendarDetail);
  requestAnimationFrame(fitAllCalendarCells);
});

function changeCalendarMonth(offset, animate = true) {
  if (!offset) return;
  calendarDetailDate = null;
  window.LumaExtensions?.closeWindow?.();
  calendarCursor = new Date(calendarCursor.getFullYear(), calendarCursor.getMonth() + offset, 1);
  renderCalendar();
  if (animate) animateCalendarMonth(offset);
}

function goToCurrentCalendarMonth() {
  calendarDetailDate = null;
  window.LumaExtensions?.closeWindow?.();
  const now = new Date();
  const currentIndex = calendarCursor.getFullYear() * 12 + calendarCursor.getMonth();
  const targetIndex = now.getFullYear() * 12 + now.getMonth();
  calendarCursor = new Date(now.getFullYear(), now.getMonth(), 1);
  renderCalendar();
  animateCalendarMonth(Math.sign(targetIndex - currentIndex));
}

function applyExpandedCalendarRowLayout() {
  const grid = $('#calendarGrid');
  if (!grid) return;
  if (expandedCalendarRow == null || expandedCalendarRow < 0 || expandedCalendarRow > 5) {
    grid.style.gridTemplateRows = '';
    delete grid.dataset.expandedRow;
    return;
  }
  grid.dataset.expandedRow = String(expandedCalendarRow);
  const gridHeight = grid.clientHeight;
  if (!gridHeight) return;
  const rowCells = [...grid.querySelectorAll(`.calendar-day[data-row="${expandedCalendarRow}"]`)];
  let neededHeight = 0;
  for (const cell of rowCells) {
    const events = cell.querySelector('.day-events');
    if (events) {
      events.querySelectorAll('.day-event').forEach((item) => { item.hidden = false; });
      events.querySelector('.day-overflow')?.remove();
    }
    const headerEl = cell.querySelector('.day-heading') || cell.querySelector('.day-number');
    const spansEl = cell.querySelector('.day-spans');
    const cellNeeded = (headerEl ? headerEl.offsetHeight : 26)
      + (spansEl ? spansEl.scrollHeight : 0)
      + (events ? events.scrollHeight : 0)
      + 18;
    if (cellNeeded > neededHeight) neededHeight = cellNeeded;
  }
  const maxExpanded = Math.max(160, Math.floor(gridHeight * 0.56));
  const minExpanded = Math.min(maxExpanded, Math.max(124, Math.round(gridHeight * 0.34)));
  const expandedHeight = Math.min(maxExpanded, Math.max(minExpanded, Math.ceil(neededHeight)));
  grid.style.gridTemplateRows = Array.from({ length: 6 }, (_, row) => (
    row === expandedCalendarRow ? `${expandedHeight}px` : 'minmax(0, 1fr)'
  )).join(' ');
}

function fitCalendarCellContent(cell) {
  if (!cell) return;
  const events = cell.querySelector('.day-events');
  if (!events) return;

  const items = [...events.querySelectorAll('.day-event')];
  items.forEach((item) => { item.hidden = false; });
  events.querySelector('.day-overflow')?.remove();

  if (cell.classList.contains('row-expanded')) return;

  let hiddenCount = Number(cell.dataset.hiddenCalendarCount || 0);
  let overflow = null;
  const ensureOverflow = () => {
    if (!overflow) {
      overflow = document.createElement('div');
      overflow.className = 'day-overflow';
      overflow.addEventListener('click', (event) => {
        event.stopPropagation();
        openCalendarDetail(cell.dataset.date);
      });
      events.appendChild(overflow);
    }
    overflow.textContent = `+${hiddenCount}`;
    overflow.title = `还有 ${hiddenCount} 项未显示，点击日期查看`;
  };

  if (hiddenCount > 0) ensureOverflow();

  // Measure only after layout exists. Hide items from the end until the actual
  // rendered cell fits; do not reserve a fixed number of rows in advance.
  let index = items.length - 1;
  while (events.scrollHeight > events.clientHeight + 1 && index >= 0) {
    items[index].hidden = true;
    hiddenCount += 1;
    ensureOverflow();
    index -= 1;
  }

  // Adding the overflow indicator itself can consume the last line.
  while (overflow && events.scrollHeight > events.clientHeight + 1 && index >= 0) {
    items[index].hidden = true;
    hiddenCount += 1;
    overflow.textContent = `+${hiddenCount}`;
    overflow.title = `还有 ${hiddenCount} 项未显示，点击日期查看`;
    index -= 1;
  }

  if (overflow && hiddenCount <= 0) overflow.remove();
}

function fitAllCalendarCells() {
  applyExpandedCalendarRowLayout();
  document.querySelectorAll('.calendar-day').forEach((cell) => fitCalendarCellContent(cell));
}

function calendarHolidayHeading(dateKey, dayLabel, mark) {
  const extensionBadges = window.LumaExtensions.badges(dateKey,'day-extension-mark',true);
  if (!mark && !extensionBadges) return `<span class="day-number">${dayLabel}</span>`;
  const lead = mark && typeof cnHolidayIsLeadDay === 'function' && cnHolidayIsLeadDay(dateKey, mark);
  const fest = lead && typeof cnFestivalName === 'function' ? cnFestivalName(mark) : '';
  const badge = mark
    ? (typeof cnHolidayBadgeText === 'function' ? cnHolidayBadgeText(mark) : (mark.type === 'work' ? '班' : '休'))
    : '';
  const detail = mark && typeof cnHolidayDetailLabel === 'function' ? cnHolidayDetailLabel(mark) : '';
  const escaped = String(detail)
    .replace(/&/g, '&')
    .replace(/"/g, '"')
    .replace(/</g, '<');
  const holidayBadge = mark
    ? `<span class="day-holiday day-holiday-${mark.type}" title="${escaped}" aria-label="${escaped}">${badge}</span>`
    : '';
  return `<div class="day-heading">`
    + `<span class="day-number">${dayLabel}</span>`
    + (fest ? `<span class="day-fest">${fest}</span>` : '')
    + `<span class="day-heading-marks">${extensionBadges}${holidayBadge}</span>`
    + `</div>`;
}

function renderCalendar() {
  const year = calendarCursor.getFullYear();
  const month = calendarCursor.getMonth();
  const monthKey = `${year}-${month + 1}`;
  if (expandedCalendarMonthKey && expandedCalendarMonthKey !== monthKey) {
    expandedCalendarRow = null;
  }
  expandedCalendarMonthKey = monthKey;
  $('#monthTitle').textContent = `${year} 年 ${month + 1} 月`;
  const referenceDate = calendarDetailDate ? fromDateKey(calendarDetailDate) : (taskDateFilter ? fromDateKey(taskDateFilter) : new Date());
  const monthLunar = $('#monthLunar');
  if (referenceDate.getFullYear() === year && referenceDate.getMonth() === month) {
    const lunar = formatLunarDate(referenceDate);
    monthLunar.textContent = `${referenceDate.getMonth() + 1}月${referenceDate.getDate()}日 周${WEEKDAYS[referenceDate.getDay()]}${lunar ? ` · ${lunar}` : ''}`;
  } else {
    monthLunar.textContent = '';
  }

  const first = new Date(year, month, 1);
  const mondayIndex = (first.getDay() + 6) % 7;
  const start = new Date(year, month, 1 - mondayIndex);
  const end = new Date(start);
  end.setDate(start.getDate() + 41);
  window.LumaExtensions.ensureRange(toDateKey(start), toDateKey(end));
  const host = $('#calendarGrid');
  host.innerHTML = '';
  delete host.dataset.hoverRow;

  for (let index = 0; index < 42; index += 1) {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    const key = toDateKey(date);
    const weekdayIndex = index % 7;
    const rowIndex = Math.floor(index / 7);
    const isRowExpanded = expandedCalendarRow === rowIndex;

    const spanningEvents = state.tasks
      .filter((task) => !task.completed
        && isCalendarEvent(task)
        && task.dueDate
        && (task.endDate || task.dueDate) !== task.dueDate
        && eventCoversDate(task, key))
      .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || '') || (a.title || '').localeCompare(b.title || ''));

    const singleEvents = state.tasks
      .filter((task) => !task.completed
        && isCalendarEvent(task)
        && task.dueDate === key
        && (task.endDate || task.dueDate) === task.dueDate)
      .sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));

    const activeTodos = state.tasks
      .filter((task) => !isCalendarEvent(task) && !task.completed && task.dueDate === key)
      .sort(taskSort);

    const completedTodos = state.tasks
      .filter((task) => !isCalendarEvent(task) && task.completed && (task.dueDate || task.completedDate) === key)
      .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));

    const visibleSpans = isRowExpanded ? spanningEvents : spanningEvents.slice(0, 1);
    const visibleItems = [...singleEvents, ...activeTodos, ...completedTodos];
    const totalCount = spanningEvents.length + visibleItems.length;
    const hiddenCount = Math.max(0, spanningEvents.length - visibleSpans.length);
    const allCalendarItems = [...spanningEvents, ...singleEvents, ...activeTodos, ...completedTodos];

    const cell = document.createElement('div');
    cell.dataset.date = key;
    cell.dataset.row = String(rowIndex);
    cell.dataset.hiddenCalendarCount = String(hiddenCount);
    const holidayMark = typeof getCnHolidayMark === 'function' ? getCnHolidayMark(key) : null;
    cell.className = `calendar-day${date.getMonth() !== month ? ' muted' : ''}${key === dayOffset(0) ? ' today' : ''}${key === calendarDetailDate ? ' selected-date' : ''}${isRowExpanded ? ' row-expanded' : ''}${holidayMark?.type === 'off' ? ' holiday-off' : ''}${holidayMark?.type === 'work' ? ' holiday-work' : ''}`;
    if (totalCount > 4) cell.classList.add('crowded');
    if (allCalendarItems.some((task) => task.id === highlightedTaskId)) cell.classList.add('focused-date');

    const dayLabel = date.getMonth() !== month ? `${date.getMonth() + 1}/${date.getDate()}` : String(date.getDate());
    cell.innerHTML = `${calendarHolidayHeading(key, dayLabel, holidayMark)}<div class="day-spans"></div><div class="day-events"></div>`;

    const spanHost = cell.querySelector('.day-spans');
    visibleSpans.forEach((task) => {
      const endDate = task.endDate || task.dueDate;
      const beginsSegment = key === task.dueDate || weekdayIndex === 0;
      const endsSegment = key === endDate || weekdayIndex === 6;
      const segment = document.createElement('div');
      const external = Boolean(task.googleCalendarExternal || task.syncTarget === 'external-calendar');
      const appleReadOnly = Boolean(task.appleCalendarReadOnly);
      segment.className = `calendar-span-event${beginsSegment ? ' span-left-round' : ''}${endsSegment ? ' span-right-round' : ''}${external ? ' google-calendar-event readonly' : (appleReadOnly ? ' readonly' : '')}${calendarEventResizeState?.taskId === task.id ? ' event-resizing' : ''}`;
      segment.style.setProperty('--event-color', eventColorFor(task));
      segment.textContent = beginsSegment ? `${task.time ? `${task.time} ` : ''}${task.title}` : '';
      if (key === task.dueDate) addCalendarEventResizeHandle(segment, task, 'start');
      if (key === endDate) addCalendarEventResizeHandle(segment, task, 'end');
      segment.title = `${task.title} · ${eventRangeLabel(task)}${external ? ' · Google Calendar' : (appleReadOnly ? ` · ${task.icloudCalendarName || 'Apple 日历'}（只读）` : '')}`;
      bindCalendarEventMove(segment, task, key);
      if (segment.draggable) segment.title += ' · 拖动主体移动日期，两端调整范围';
      segment.addEventListener('click', (clickEvent) => {
        clickEvent.stopPropagation();
        openCalendarDetail(key);
      });
      spanHost.appendChild(segment);
    });

    const events = cell.querySelector('.day-events');
    visibleItems.forEach((task) => {
      const item = document.createElement('div');
      const project = projectById(task.projectId);
      const calendarEvent = isCalendarEvent(task);
      const external = Boolean(task.googleCalendarExternal || task.syncTarget === 'external-calendar');
      const pendingCompletion = !calendarEvent && isTaskPendingCompletion(task.id);
      const visuallyCompleted = task.completed || pendingCompletion;
      item.className = `day-event${calendarEvent ? ' calendar-event-item' : ' calendar-todo-item'}${visuallyCompleted ? ' completed-calendar-event' : ''}${pendingCompletion ? ' pending-completion' : ''}${task.id === highlightedTaskId ? ' highlighted' : ''}${external ? ' google-calendar-event' : ''}${calendarEventResizeState?.taskId === task.id ? ' event-resizing' : ''}`;
      item.dataset.taskId = task.id;
      item.draggable = !calendarEvent && !visuallyCompleted;
      item.setAttribute('role', 'button');
      item.setAttribute('tabindex', '0');
      item.style.setProperty('--event-color', calendarEvent ? eventColorFor(task) : project.color);
      const calendarItemText = `${task.time ? `${task.time} ` : ''}${task.title}`;
      if (!calendarEvent) {
        const checked = task.completed || pendingCompletion;
        item.innerHTML = `<button class="calendar-todo-check${checked ? ' is-checked' : ''}" type="button" draggable="false" aria-label="${checked ? '恢复' : '完成'} ${escapeAttribute(task.title)}"></button><span class="calendar-item-label">${escapeAttribute(calendarItemText)}</span>`;
      } else {
        item.innerHTML = `<span class="calendar-item-label">${escapeAttribute(calendarItemText)}</span>`;
      }
      item.title = pendingCompletion
        ? `${task.title} · 已完成 · 再点方框可撤销`
        : (task.completed
          ? `${task.title} · 已完成 · 点击方框恢复`
          : (calendarEvent
            ? `${task.title} · 日程${external ? ' · Google Calendar（只读）' : ''}`
            : `${task.title} · 待办 · 点击文字修改安排，点击方框完成`));
      if (!calendarEvent) {
        const todoCheck = item.querySelector('.calendar-todo-check');
        todoCheck.addEventListener('pointerdown', (pointerEvent) => pointerEvent.stopPropagation());
        todoCheck.addEventListener('dblclick', (doubleClickEvent) => doubleClickEvent.stopPropagation());
        todoCheck.addEventListener('click', async (checkEvent) => {
          checkEvent.preventDefault();
          checkEvent.stopPropagation();
          await toggleTask(task.id, { preserveCalendar: true });
        });
      }
      if (calendarEvent && !external) {
        addCalendarEventResizeHandle(item, task, 'start');
        addCalendarEventResizeHandle(item, task, 'end');
        bindCalendarEventMove(item, task, key);
        if (item.draggable) item.title += ' · 拖动主体移动日期，两端调整范围';
      }

      item.addEventListener('dragstart', (dragEvent) => {
        if (calendarEvent) return;
        if (task.completed) {
          dragEvent.preventDefault();
          return;
        }
        draggedTaskId = task.id;
        item.classList.add('dragging');
        dragEvent.dataTransfer.effectAllowed = 'move';
        dragEvent.dataTransfer.setData('text/plain', task.id);
      });
      item.addEventListener('dragend', () => {
        draggedTaskId = null;
        item.classList.remove('dragging');
        document.querySelectorAll('.calendar-day.drag-over').forEach((day) => day.classList.remove('drag-over'));
        document.querySelectorAll('.day-event.drop-before, .day-event.drop-after').forEach((el) => el.classList.remove('drop-before', 'drop-after'));
      });
      if (!calendarEvent && !visuallyCompleted) {
        item.addEventListener('dragover', (dragEvent) => {
          if (!draggedTaskId || draggedCalendarEvent || draggedTaskId === task.id) return;
          dragEvent.preventDefault();
          dragEvent.stopPropagation();
          dragEvent.dataTransfer.dropEffect = 'move';
          const rect = item.getBoundingClientRect();
          const before = dragEvent.clientY < rect.top + rect.height / 2;
          document.querySelectorAll('.day-event.drop-before, .day-event.drop-after').forEach((el) => {
            if (el !== item) el.classList.remove('drop-before', 'drop-after');
          });
          item.classList.toggle('drop-before', before);
          item.classList.toggle('drop-after', !before);
          cell.classList.add('drag-over');
        });
        item.addEventListener('dragleave', () => {
          item.classList.remove('drop-before', 'drop-after');
        });
        item.addEventListener('drop', async (dropEvent) => {
          if (!draggedTaskId || draggedCalendarEvent) return;
          const draggedId = draggedTaskId;
          if (draggedId === task.id) return;
          dropEvent.preventDefault();
          dropEvent.stopPropagation();
          const rect = item.getBoundingClientRect();
          const position = dropEvent.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
          item.classList.remove('drop-before', 'drop-after');
          cell.classList.remove('drag-over');
          draggedTaskId = null;
          await reorderCalendarTodo(draggedId, task.id, position);
        });
      }
      item.addEventListener('click', (clickEvent) => {
        clickEvent.stopPropagation();
        if (calendarEvent) openCalendarDetail(key);
        else if (!task.completed) openCalendarTaskDialog(key, 'todo', task.id);
      });
      item.addEventListener('keydown', (keyEvent) => {
        if (keyEvent.key === 'Enter' || keyEvent.key === ' ') {
          keyEvent.preventDefault();
          if (calendarEvent) openCalendarDetail(key);
          else if (!task.completed) openCalendarTaskDialog(key, 'todo', task.id);
        }
      });
      events.appendChild(item);
    });

    cell.setAttribute('role', 'button');
    cell.setAttribute('tabindex', '0');
    cell.setAttribute('title', `${date.getMonth() + 1}月${date.getDate()}日 · 单击查看当天详情，双击添加事项`);
    cell.addEventListener('dragover', (dragEvent) => {
      if (!draggedTaskId && !draggedCalendarEvent) return;
      dragEvent.preventDefault();
      dragEvent.dataTransfer.dropEffect = 'move';
      cell.classList.add('drag-over');
    });
    cell.addEventListener('dragleave', (dragEvent) => {
      if (!cell.contains(dragEvent.relatedTarget)) cell.classList.remove('drag-over');
    });
    cell.addEventListener('drop', async (dropEvent) => {
      dropEvent.preventDefault();
      dropEvent.stopPropagation();
      cell.classList.remove('drag-over');
      const eventMove = draggedCalendarEvent;
      const taskId = eventMove?.taskId || draggedTaskId || dropEvent.dataTransfer.getData('text/plain');
      draggedTaskId = null;
      draggedCalendarEvent = null;
      if (taskId) await moveTaskToDate(taskId, key, eventMove?.anchorDate);
    });
    cell.addEventListener('click', () => openCalendarDetail(key));
    cell.addEventListener('dblclick', (event) => {
      if (event.target.closest('.day-event, .calendar-span-event, .day-overflow, .calendar-row-edge')) return;
      openCalendarTaskDialog(key);
    });
    cell.addEventListener('keydown', (event) => {
      if ((event.key === 'Enter' || event.key === ' ') && event.target === cell) {
        event.preventDefault();
        openCalendarDetail(key);
      }
    });
    const rowEdge = document.createElement('div');
    rowEdge.className = `calendar-row-edge${rowIndex === 5 ? ' is-last-row' : ''}`;
    rowEdge.title = isRowExpanded ? '双击恢复默认行高' : '双击展开这一行';
    rowEdge.addEventListener('mouseenter', () => { host.dataset.hoverRow = String(rowIndex); });
    rowEdge.addEventListener('mouseleave', () => {
      if (host.dataset.hoverRow === String(rowIndex)) delete host.dataset.hoverRow;
    });
    rowEdge.addEventListener('click', (event) => { event.stopPropagation(); });
    rowEdge.addEventListener('dblclick', (event) => {
      event.preventDefault();
      event.stopPropagation();
      expandedCalendarRow = expandedCalendarRow === rowIndex ? null : rowIndex;
      renderCalendar();
    });
    cell.appendChild(rowEdge);
    host.appendChild(cell);
  }

  requestAnimationFrame(fitAllCalendarCells);
}

function setCalendarDetailView(mode) {
  calendarDetailViewMode = mode === 'editor' ? 'editor' : 'detail';
  $('#calendarDetailView')?.classList.toggle('hidden', calendarDetailViewMode !== 'detail');
  $('#calendarEditorView')?.classList.toggle('hidden', calendarDetailViewMode !== 'editor');
  requestAnimationFrame(positionCalendarDetail);
}

function closeCalendarDetail() {
  calendarDetailDate = null;
  calendarDetailViewMode = 'detail';
  editingCalendarEventId = null;
  closeTimePickers();
  window.LumaExtensions?.closeWindow?.();
  const detail = $('#calendarDetail');
  $('#calendarPanel')?.classList.remove('calendar-detail-open');
  detail.classList.add('hidden');
  detail.setAttribute('aria-hidden', 'true');
  renderCalendar();
}

function applyCalendarDetailHeight(detail, panel) {
  if (!detail || !panel) return;
  const panelRect = panel.getBoundingClientRect();
  const maxH = Math.max(280, panelRect.height - 56);
  const minH = calendarDetailViewMode === 'editor' ? Math.min(520, maxH) : 280;
  let h = calendarDetailHeight || Math.min(560, maxH);
  h = Math.max(minH, Math.min(h, maxH));
  detail.style.setProperty('--calendar-detail-height', `${Math.round(h)}px`);
  detail.style.height = `${Math.round(h)}px`;
  detail.style.bottom = 'auto';
}

let extensionAnchorSyncFrame = 0;
let pendingExtensionDateSync = false;

function calendarDetailAnchorRect({ ensurePositioned = false } = {}) {
  const detail = $('#calendarDetail');
  const panel = $('#calendarPanel');
  if (!detail || !panel || !expanded || !calendarDetailDate || detail.classList.contains('hidden')) return null;
  if (ensurePositioned) positionCalendarDetail({ syncExtension: false });
  const panelRect = panel.getBoundingClientRect();
  const width = detail.offsetWidth;
  const height = detail.offsetHeight;
  if (width <= 0 || height <= 0) return null;
  return {
    x: Math.round(panelRect.left + panel.clientLeft + detail.offsetLeft),
    y: Math.round(panelRect.top + panel.clientTop + detail.offsetTop),
    width: Math.round(width),
    height: Math.round(height),
  };
}

function scheduleExtensionWindowSync(options = {}) {
  if (options?.syncDate) pendingExtensionDateSync = true;
  if (extensionAnchorSyncFrame) return;
  extensionAnchorSyncFrame = requestAnimationFrame(() => {
    extensionAnchorSyncFrame = 0;
    const syncDate = pendingExtensionDateSync;
    pendingExtensionDateSync = false;
    window.LumaExtensions?.syncWindowAnchor?.({ syncDate });
  });
}

function findVisibleCalendarDateCell(panel, dateKey) {
  if (!panel || !dateKey) return null;
  if (panel.classList.contains('is-lifelog')) {
    const lifelogCell = panel.querySelector(`.lifelog-cell[data-date="${dateKey}"]`);
    if (lifelogCell?.offsetWidth) return lifelogCell;
  }
  if (panel.classList.contains('is-week')) {
    const weekCell = panel.querySelector(`#weekBoard [data-date="${dateKey}"]`);
    if (weekCell?.offsetWidth) return weekCell;
  }
  const monthCell = panel.querySelector(`.calendar-day[data-date="${dateKey}"]`);
  if (monthCell?.offsetWidth) return monthCell;
  return monthCell;
}

function positionCalendarDetail(options) {
  const syncExtension = !(options && typeof options === 'object' && options.syncExtension === false);
  const detail = $('#calendarDetail');
  const panel = $('#calendarPanel');
  const selectedCell = findVisibleCalendarDateCell(panel, calendarDetailDate);
  if (!detail || !panel || detail.classList.contains('hidden')) return;
  if (!selectedCell || (!selectedCell.offsetWidth && !selectedCell.offsetHeight)) {
    applyCalendarDetailHeight(detail, panel);
    if (syncExtension) scheduleExtensionWindowSync();
    return;
  }

  applyCalendarDetailHeight(detail, panel);

  const panelRect = panel.getBoundingClientRect();
  const cellRect = selectedCell.getBoundingClientRect();
  const detailRect = detail.getBoundingClientRect();
  const gap = 10;
  const inset = 18;
  const width = detailRect.width;
  const height = detailRect.height;

  const spaceRight = panelRect.right - cellRect.right - inset;
  const spaceLeft = cellRect.left - panelRect.left - inset;
  let left;
  if (spaceRight >= width + gap || spaceRight >= spaceLeft) {
    left = cellRect.right - panelRect.left + gap;
  } else {
    left = cellRect.left - panelRect.left - width - gap;
  }
  left = Math.max(inset, Math.min(left, panelRect.width - width - inset));

  const preferredTop = cellRect.top - panelRect.top - 8;
  const minTop = 72;
  const maxTop = Math.max(minTop, panelRect.height - height - inset);
  const top = Math.max(minTop, Math.min(preferredTop, maxTop));

  detail.style.left = `${Math.round(left)}px`;
  detail.style.top = `${Math.round(top)}px`;
  detail.style.right = 'auto';
  if (syncExtension) scheduleExtensionWindowSync();
}

function bindCalendarDetailResize() {
  const handle = $('#calendarDetailResize');
  const detail = $('#calendarDetail');
  const panel = $('#calendarPanel');
  if (!handle || !detail || handle.dataset.bound === '1') return;
  handle.dataset.bound = '1';

  const onMove = (clientY) => {
    if (!calendarDetailResizing) return;
    const top = detail.getBoundingClientRect().top;
    const panelRect = panel.getBoundingClientRect();
    const maxH = Math.max(280, panelRect.bottom - top - 12);
    const next = Math.max(280, Math.min(clientY - top, maxH));
    calendarDetailHeight = next;
    detail.style.setProperty('--calendar-detail-height', `${Math.round(next)}px`);
    detail.style.height = `${Math.round(next)}px`;
    scheduleExtensionWindowSync();
  };

  const stop = () => {
    if (!calendarDetailResizing) return;
    calendarDetailResizing = false;
    detail.classList.remove('is-resizing');
    try { localStorage.setItem('luma.calendarDetailHeight', String(Math.round(calendarDetailHeight))); } catch (_) {}
    document.removeEventListener('pointermove', pointerMove);
    document.removeEventListener('pointerup', stop);
    document.removeEventListener('pointercancel', stop);
  };

  const pointerMove = (event) => onMove(event.clientY);

  handle.addEventListener('pointerdown', (event) => {
    if (event.button != null && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    calendarDetailResizing = true;
    detail.classList.add('is-resizing');
    handle.setPointerCapture?.(event.pointerId);
    document.addEventListener('pointermove', pointerMove);
    document.addEventListener('pointerup', stop);
    document.addEventListener('pointercancel', stop);
  });

  handle.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const delta = event.key === 'ArrowUp' ? -24 : 24;
    const panelRect = panel.getBoundingClientRect();
    const top = detail.getBoundingClientRect().top;
    const maxH = Math.max(280, panelRect.bottom - top - 12);
    calendarDetailHeight = Math.max(280, Math.min((calendarDetailHeight || detail.getBoundingClientRect().height) + delta, maxH));
    detail.style.setProperty('--calendar-detail-height', `${Math.round(calendarDetailHeight)}px`);
    detail.style.height = `${Math.round(calendarDetailHeight)}px`;
    scheduleExtensionWindowSync();
    try { localStorage.setItem('luma.calendarDetailHeight', String(Math.round(calendarDetailHeight))); } catch (_) {}
  });
}

function openCalendarDetail(dateKey) {
  calendarDetailDate = dateKey;
  calendarDetailViewMode = 'detail';
  editingCalendarEventId = null;
  closeTimePickers();
  $('#calendarPanel')?.classList.add('calendar-detail-open');
  const selected = fromDateKey(dateKey);
  if (selected.getFullYear() !== calendarCursor.getFullYear() || selected.getMonth() !== calendarCursor.getMonth()) {
    calendarCursor = new Date(selected.getFullYear(), selected.getMonth(), 1);
  }
  renderCalendar();
  renderCalendarDetail();
  setCalendarDetailView('detail');
  scheduleExtensionWindowSync({ syncDate: true });
}

function renderCalendarDetail() {
  const detail = $('#calendarDetail');
  if (!detail || !calendarDetailDate || !expanded) {
    $('#calendarPanel')?.classList.remove('calendar-detail-open');
    detail?.classList.add('hidden');
    detail?.setAttribute('aria-hidden', 'true');
    return;
  }
  $('#calendarPanel')?.classList.add('calendar-detail-open');

  const selectedDate = fromDateKey(calendarDetailDate);
  const lunar = formatLunarDate(selectedDate);
  const holidayLine = typeof getCnHolidayMark === 'function' && typeof cnHolidayDetailLabel === 'function'
    ? cnHolidayDetailLabel(getCnHolidayMark(calendarDetailDate))
    : '';
  $('#calendarDetailTitle').textContent = `${selectedDate.getMonth() + 1}月${selectedDate.getDate()}日 周${WEEKDAYS[selectedDate.getDay()]}`;
  $('#calendarDetailLunar').textContent = [lunar, holidayLine].filter(Boolean).join(' · ');

  detail.classList.remove('hidden');
  detail.setAttribute('aria-hidden', 'false');
  setCalendarDetailView(calendarDetailViewMode);

  const schedules = state.tasks
    .filter((task) => !task.completed && isCalendarEvent(task) && eventCoversDate(task, calendarDetailDate))
    .sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));

  const todos = state.tasks
    .filter((task) => !isCalendarEvent(task)
      && !task.completed
      && task.dueDate
      && task.dueDate <= calendarDetailDate)
    .sort((a, b) => {
      const dateDifference = (b.dueDate || '').localeCompare(a.dueDate || '');
      if (dateDifference) return dateDifference;
      if (a.time && b.time) return a.time.localeCompare(b.time);
      return projectTaskSort(a, b);
    });

  $('#calendarScheduleCount').textContent = schedules.length ? `(${schedules.length})` : '';
  $('#calendarTodoCount').textContent = todos.length ? `(${todos.length})` : '';

  const scheduleHost = $('#calendarScheduleList');
  scheduleHost.innerHTML = '';
  if (!schedules.length) {
    scheduleHost.innerHTML = '<p class="calendar-detail-empty">当天没有日程</p>';
  } else {
    schedules.forEach((task) => {
      const googleExternal = Boolean(task.googleCalendarExternal || task.syncTarget === 'external-calendar');
      const appleReadOnly = Boolean(task.appleCalendarReadOnly);
      const appleExternal = Boolean(task.icloudExternal);
      const readOnly = googleExternal || appleReadOnly;
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'calendar-detail-schedule event-detail-row';
      row.style.setProperty('--detail-color', eventColorFor(task));
      row.innerHTML = `
        <span class="calendar-detail-dot"></span>
        <span class="calendar-detail-time">${escapeAttribute(eventRangeLabel(task))}</span>
        <span class="calendar-detail-task-title">${escapeAttribute(task.title)}</span>
        <span class="calendar-detail-project">${escapeAttribute(googleExternal ? (task.googleCalendarName || 'Google Calendar') : (appleExternal ? (task.icloudCalendarName || 'Apple 日历') : '日程'))}</span>
      `;
      row.title = googleExternal ? '来自 Google Calendar（只读）' : (appleReadOnly ? '来自 Apple 日历（周期/邀请日程，只读）' : (appleExternal ? '来自 Apple 日历 · 点击编辑' : '点击编辑日程'));
      row.classList.toggle('readonly', readOnly);
      if (!readOnly) row.addEventListener('click', () => openCalendarTaskDialog(task.dueDate, 'event', task.id));
      scheduleHost.appendChild(row);
    });
  }

  const todoHost = $('#calendarTodoList');
  todoHost.innerHTML = '';
  if (!todos.length) {
    todoHost.innerHTML = '<p class="calendar-detail-empty">没有未完成待办</p>';
  } else {
    todos.forEach((task) => {
      const project = projectById(task.projectId);
      const row = document.createElement('div');
      const pendingCompletion = isTaskPendingCompletion(task.id);
      row.className = `calendar-detail-todo-row${pendingCompletion ? ' pending-completion' : ''}`;
      row.style.setProperty('--detail-color', project.color);
      const overdue = task.dueDate < calendarDetailDate;
      row.innerHTML = `
        <button class="calendar-detail-check${pendingCompletion ? ' is-checked' : ''}" type="button" aria-label="${pendingCompletion ? '撤销完成' : '完成'} ${escapeAttribute(task.title)}"></button>
        <span class="calendar-detail-task-title">${escapeAttribute(task.time ? `${task.time} ${task.title}` : task.title)}</span>
        ${overdue ? '<span class="calendar-detail-overdue">之前</span>' : ''}
        <span class="calendar-detail-project">${escapeAttribute(project.name)}</span>
      `;
      row.title = '点击编辑待办';
      row.querySelector('.calendar-detail-check').addEventListener('click', (event) => {
        event.stopPropagation();
        toggleTask(task.id);
      });
      row.addEventListener('click', () => openCalendarTaskDialog(task.dueDate || calendarDetailDate, 'todo', task.id));
      todoHost.appendChild(row);
    });
  }
}

async function moveTaskToDate(taskId, dateKey, anchorDate) {
  const task = state.tasks.find((item) => item.id === taskId);
  if (!task || task.completed || task.googleCalendarExternal || task.appleCalendarReadOnly || task.syncTarget === 'external-calendar') return;
  if (isCalendarEvent(task)) {
    const days = Math.round((fromDateKey(dateKey) - fromDateKey(anchorDate || task.dueDate)) / 86400000);
    if (!Number.isFinite(days) || days === 0) return;
    const shift = key => { const date = fromDateKey(key); date.setDate(date.getDate() + days); return toDateKey(date); };
    task.dueDate = shift(task.dueDate);
    if (task.endDate) task.endDate = shift(task.endDate);
  } else {
    if (task.dueDate === dateKey) return;
    task.dueDate = dateKey;
  }
  task.updatedAt = Date.now();
  await persist();
  render();
}

function syncCalendarEventEndTimeState() {
  const endTimeInput = $('#calendarTaskEndTime');
  if (!endTimeInput) return;

  const eventMode = calendarCreateMode === 'event';
  const rawStart = String($('#calendarTaskTime')?.value || '').trim();
  const allDay = eventMode && (!rawStart || rawStart === '全天');

  endTimeInput.disabled = allDay;
  if (!eventMode) return;

  if (allDay) {
    endTimeInput.value = '全天';
    return;
  }

  const normalizedStart = normalizeTimeValue(rawStart);
  if (normalizedStart && (!endTimeInput.value || endTimeInput.value === '全天')) {
    endTimeInput.value = addMinutesToTime(normalizedStart, 30);
  }
}

async function reorderCalendarTodo(draggedId, targetId, position = 'before') {
  const dragged = state.tasks.find((item) => item.id === draggedId);
  const target = state.tasks.find((item) => item.id === targetId);
  if (!dragged || !target || dragged.id === target.id) return;
  if (dragged.completed || target.completed) return;
  if (isCalendarEvent(dragged) || isCalendarEvent(target)) return;
  if (dragged.googleCalendarExternal || dragged.appleCalendarReadOnly || dragged.syncTarget === 'external-calendar') return;
  if (target.googleCalendarExternal || target.appleCalendarReadOnly || target.syncTarget === 'external-calendar') return;
  const targetDate = target.dueDate;
  if (!targetDate) return;
  const siblings = state.tasks
    .filter((item) => !isCalendarEvent(item) && !item.completed && item.dueDate === targetDate && item.id !== dragged.id)
    .sort(taskSort);
  const targetIndex = siblings.findIndex((item) => item.id === target.id);
  if (targetIndex === -1) return;
  const insertAt = position === 'after' ? targetIndex + 1 : targetIndex;
  siblings.splice(insertAt, 0, dragged);
  const now = Date.now();
  dragged.dueDate = targetDate;
  const base = Math.min(...siblings.map((item) => Number(item.order ?? item.createdAt ?? now)), now);
  siblings.forEach((item, index) => {
    item.order = base + index * 1000;
  });
  dragged.updatedAt = now;
  await persist();
  render();
}

function setCalendarItemMode(mode) {
  const nextMode = mode === 'event' ? 'event' : 'todo';
  calendarCreateMode = nextMode;

  if (nextMode === 'event') {
    const startInput = $('#calendarTaskTime');
    if (!String(startInput?.value || '').trim()) startInput.value = '全天';
    if (!$('#calendarTaskEndDate').value) $('#calendarTaskEndDate').value = $('#calendarTaskDate').value;
  } else if (String($('#calendarTaskTime')?.value || '').trim() === '全天') {
    $('#calendarTaskTime').value = '';
  }

  syncCalendarEventEndTimeState();
  updateCalendarItemDialogMode();
}

function updateCalendarItemDialogMode() {
  const eventMode = calendarCreateMode === 'event';
  $('#calendarTaskEndDateLabel').hidden = !eventMode;
  $('#calendarTaskEndTimeLabel').hidden = !eventMode;
  $('#calendarTaskProjectLabel').hidden = eventMode;
  $('#calendarEventColorLabel').hidden = !eventMode;
  $('#calendarEventNotesLabel').hidden = !eventMode || (!$('#calendarEventNotes').value && !$('#calendarEventNotesLabel').dataset.imported);

  document.querySelectorAll('[data-calendar-mode]').forEach((button) => {
    const active = button.dataset.calendarMode === calendarCreateMode;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });

  if (eventMode) renderEventColorChoices();
  syncCalendarEventEndTimeState();

  if (!editingCalendarEventId) {
    $('#calendarTaskDialogTitle').textContent = '新建事项';
    $('#calendarTaskTitleText').textContent = '事项内容';
    $('#calendarTaskSubmit').textContent = '添加事项';
  } else {
    $('#calendarTaskDialogTitle').textContent = eventMode ? '编辑日程' : '编辑待办';
    $('#calendarTaskTitleText').textContent = eventMode ? '日程内容' : '待办内容';
    $('#calendarTaskSubmit').textContent = eventMode ? '保存日程' : '保存待办';
  }

  $('#calendarTaskDateText').textContent = eventMode ? '开始日期' : '待办日期';
  $('#calendarTaskTimeText').textContent = eventMode ? '开始时间' : '时间';
  const typeHint = $('#calendarItemTypeHint');
  if (typeHint) {
    const editingItem = editingCalendarEventId ? state.tasks.find((task) => task.id === editingCalendarEventId) : null;
    typeHint.textContent = eventMode && editingItem?.icloudExternal
      ? '来自 Apple 日历；保存后自动同步回 iPhone'
      : '';
    typeHint.hidden = !typeHint.textContent;
  }
  $('#deleteCalendarEventButton').hidden = !editingCalendarEventId;
  if (editingCalendarEventId) $('#deleteCalendarEventButton').textContent = '删除事项';
}

function openCalendarTaskDialog(dateKey, mode = 'todo', itemId = null, draft = null) {
  const editingItem = itemId
    ? state.tasks.find((task) => task.id === itemId && !task.googleCalendarExternal && task.syncTarget !== 'external-calendar')
    : null;
  const editingEvent = editingItem && isCalendarEvent(editingItem);

  calendarDetailDate = dateKey;
  calendarDetailViewMode = 'editor';
  $('#calendarPanel')?.classList.add('calendar-detail-open');

  const selected = fromDateKey(dateKey);
  if (selected.getFullYear() !== calendarCursor.getFullYear() || selected.getMonth() !== calendarCursor.getMonth()) {
    calendarCursor = new Date(selected.getFullYear(), selected.getMonth(), 1);
  }

  editingCalendarEventId = editingItem?.id || null;
  calendarCreateMode = editingItem
    ? (editingEvent ? 'event' : 'todo')
    : (mode === 'event' ? 'event' : 'todo');
  selectedEventColor = editingEvent ? eventColorFor(editingItem) : DEFAULT_EVENT_COLOR;

  $('#calendarTaskTitle').value = editingItem?.title || draft?.title || '';
  $('#calendarTaskDate').value = editingItem?.dueDate || dateKey;
  $('#calendarTaskEndDate').value = editingEvent
    ? (editingItem.endDate || editingItem.dueDate || dateKey)
    : (draft?.endDate || dateKey);
  $('#calendarTaskTime').value = editingItem
    ? (editingEvent ? (editingItem.time || '全天') : (editingItem.time || ''))
    : (draft?.time || (calendarCreateMode === 'event' ? '全天' : ''));
  $('#calendarTaskEndTime').value = editingEvent
    ? (editingItem.time ? (editingItem.endTime || addMinutesToTime(editingItem.time, 30)) : '全天')
    : (draft?.endTime || (calendarCreateMode === 'event' ? '全天' : ''));
  $('#calendarEventNotes').value = (editingEvent && editingItem.notes) || draft?.notes || '';
  $('#calendarEventNotesLabel').dataset.imported = draft || editingItem?.notes ? 'true' : '';
  $('#calendarTaskProject').innerHTML = projectOptions(editingItem && !editingEvent ? editingItem.projectId : 'inbox');

  renderCalendar();
  renderCalendarDetail();
  updateCalendarItemDialogMode();
  setCalendarDetailView('editor');
  scheduleExtensionWindowSync({ syncDate: true });
  requestAnimationFrame(() => $('#calendarTaskTitle').focus());
}

async function createCalendarTask(event) {
  event.preventDefault();
  const title = $('#calendarTaskTitle').value.trim();
  if (!title) return;

  const eventMode = calendarCreateMode === 'event';
  const notes = eventMode ? $('#calendarEventNotes').value.trim() : '';
  const rawStartTime = String($('#calendarTaskTime').value || '').trim();
  const allDay = eventMode && (!rawStartTime || rawStartTime === '全天');
  let time = '';

  if (!allDay && rawStartTime) {
    const normalized = normalizeTimeValue(rawStartTime);
    if (normalized === null) {
      $('#calendarTaskTime').setCustomValidity(eventMode
        ? '请选择“全天”或输入 00:00–23:59'
        : '请选择“无时间”或输入 00:00–23:59');
      $('#calendarTaskTime').reportValidity();
      return;
    }
    time = normalized;
  } else if (!eventMode && rawStartTime === '全天') {
    $('#calendarTaskTime').setCustomValidity('待办可以无时间或设置具体时间');
    $('#calendarTaskTime').reportValidity();
    return;
  }
  $('#calendarTaskTime').setCustomValidity('');

  const dueDate = $('#calendarTaskDate').value;
  let endDate = '';
  let endTime = '';

  if (eventMode) {
    endDate = $('#calendarTaskEndDate').value || dueDate;
    if (endDate < dueDate) {
      $('#calendarTaskEndDate').setCustomValidity('结束日期不能早于开始日期');
      $('#calendarTaskEndDate').reportValidity();
      return;
    }
    $('#calendarTaskEndDate').setCustomValidity('');

    if (!allDay) {
      const rawEndTime = String($('#calendarTaskEndTime').value || '').trim();
      endTime = normalizeTimeValue(rawEndTime) || '';
      if (!endTime) {
        endTime = addMinutesToTime(time, 30);
        $('#calendarTaskEndTime').value = endTime;
      }

      const startMoment = new Date(`${dueDate}T${time}:00`);
      const endMoment = new Date(`${endDate}T${endTime}:00`);
      if (endMoment <= startMoment) {
        $('#calendarTaskEndTime').setCustomValidity('结束时间必须晚于开始时间');
        $('#calendarTaskEndTime').reportValidity();
        return;
      }
    }
  }
  $('#calendarTaskEndTime').setCustomValidity('');

  if (editingCalendarEventId) {
    const task = state.tasks.find((item) => item.id === editingCalendarEventId);
    if (eventMode && LumaAppleReminders.ownsTask(task, state.settings)) return;
    if (task && !task.googleCalendarExternal && task.syncTarget !== 'external-calendar') {
      task.title = title;
      task.dueDate = dueDate;
      task.completed = false;

      if (eventMode) {
        task.endDate = endDate;
        task.time = allDay ? '' : time;
        task.endTime = allDay ? '' : endTime;
        task.eventColor = selectedEventColor;
        task.itemType = 'event';
        task.projectId = task.icloudExternal ? 'apple-calendar' : 'inbox';
        task.syncTarget = 'calendar';
      } else {
        task.endDate = '';
        task.endTime = '';
        task.time = time;
        task.eventColor = '';
        task.itemType = 'todo';
        task.projectId = $('#calendarTaskProject').value || 'inbox';
        task.syncTarget = 'tasks';
      }

      if (notes) task.notes = notes;
      else if (task.notes) delete task.notes;
      task.updatedAt = Date.now();
      editingCalendarEventId = null;
      calendarDetailDate = dueDate;
      calendarDetailViewMode = 'detail';
      closeTimePickers();
      await persist();
      render();
      setCalendarDetailView('detail');
      return;
    }
  }

  const task = {
    id: uid(),
    title,
    projectId: eventMode ? 'inbox' : ($('#calendarTaskProject').value || 'inbox'),
    dueDate,
    endDate,
    endTime: eventMode && !allDay ? endTime : '',
    time: allDay ? '' : time,
    eventColor: eventMode ? selectedEventColor : '',
    itemType: eventMode ? 'event' : 'todo',
    completed: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    order: Date.now(),
    syncTarget: eventMode ? 'calendar' : 'tasks',
    ...(notes ? { notes } : {}),
  };

  state.tasks.push(task);
  calendarDetailDate = dueDate;
  calendarDetailViewMode = 'detail';
  closeTimePickers();
  await persist();
  render();
  setCalendarDetailView('detail');
}

async function deleteEditingCalendarEvent() {
  const taskId = editingCalendarEventId;
  if (!taskId) return;
  editingCalendarEventId = null;
  calendarDetailViewMode = 'detail';
  closeTimePickers();
  await deleteTask(taskId);
  setCalendarDetailView('detail');
}


const TIME_OPTIONS = Array.from({ length: 96 }, (_, index) => {
  const hour = Math.floor(index / 4);
  const minute = (index % 4) * 15;
  return `${pad(hour)}:${pad(minute)}`;
});

function normalizeTimeValue(raw) {
  const value = String(raw || '').trim().replaceAll('：', ':');
  if (!value) return '';
  let hour;
  let minute;
  let match = value.match(/^(\d{1,2})(?::(\d{1,2}))?$/);
  if (match) {
    hour = Number(match[1]);
    minute = match[2] == null ? 0 : Number(match[2]);
  } else if (/^\d{3,4}$/.test(value)) {
    hour = Number(value.slice(0, -2));
    minute = Number(value.slice(-2));
  } else {
    return null;
  }
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return `${pad(hour)}:${pad(minute)}`;
}

function addMinutesToTime(time, minutes) {
  const normalized = normalizeTimeValue(time);
  if (!normalized) return '';
  const [hour, minute] = normalized.split(':').map(Number);
  const total = (hour * 60 + minute + minutes + 1440) % 1440;
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

function validatedTimeField(input) {
  const normalized = normalizeTimeValue(input.value);
  if (normalized === null) {
    input.setCustomValidity('请输入 00:00–23:59 之间的时间');
    input.reportValidity();
    return { valid: false, value: '' };
  }
  input.setCustomValidity('');
  input.value = normalized;
  return { valid: true, value: normalized };
}

function closeTimePickers(except = null) {
  document.querySelectorAll('.time-picker').forEach((picker) => {
    if (picker !== except) picker.hidden = true;
  });
}

function populateTimePicker(picker) {
  if (picker.dataset.ready === '1') return;
  picker.dataset.ready = '1';
  const none = document.createElement('button');
  none.type = 'button';
  none.className = 'time-option time-option-none';
  none.dataset.time = '';
  none.textContent = '无时间';
  picker.appendChild(none);
  if (picker.closest('#calendarTaskForm')) {
    const allDay = document.createElement('button');
    allDay.type = 'button';
    allDay.className = 'time-option time-option-all-day';
    allDay.dataset.time = '全天';
    allDay.textContent = '全天';
    picker.appendChild(allDay);
  }
  TIME_OPTIONS.forEach((time) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'time-option';
    button.dataset.time = time;
    button.textContent = time;
    picker.appendChild(button);
  });
}

function openTimePicker(input) {
  const picker = input.closest('.time-field')?.querySelector('.time-picker');
  if (!picker || input.disabled) return;

  populateTimePicker(picker);
  closeTimePickers(picker);

  const isCalendarStart = input.id === 'calendarTaskTime';
  const isCalendarEnd = input.id === 'calendarTaskEndTime';
  const calendarEventTime = calendarCreateMode === 'event' && (isCalendarStart || isCalendarEnd);
  const allowAllDay = isCalendarStart && calendarCreateMode === 'event';
  const noneOption = picker.querySelector('.time-option-none');
  const allDayOption = picker.querySelector('.time-option-all-day');
  if (noneOption) noneOption.hidden = calendarEventTime;
  if (allDayOption) allDayOption.hidden = !allowAllDay;

  const rawValue = String(input.value || '').trim();
  const selected = allowAllDay && rawValue === '全天'
    ? '全天'
    : normalizeTimeValue(rawValue);

  picker.querySelectorAll('.time-option').forEach((option) => {
    option.classList.toggle('selected', option.dataset.time === (selected || ''));
  });

  picker.hidden = false;
  requestAnimationFrame(() => {
    if (allowAllDay && allDayOption) {
      picker.scrollTop = Math.max(0, allDayOption.offsetTop);
      return;
    }

    let target = selected ? picker.querySelector(`.time-option[data-time="${selected}"]`) : null;
    if (!target) {
      const now = new Date();
      const roundedMinutes = Math.min(45, Math.round(now.getMinutes() / 15) * 15);
      const roundedHour = roundedMinutes === 60 ? (now.getHours() + 1) % 24 : now.getHours();
      const minute = roundedMinutes === 60 ? 0 : roundedMinutes;
      const near = `${pad(roundedHour)}:${pad(minute)}`;
      target = picker.querySelector(`.time-option[data-time="${near}"]`);
    }
    target?.scrollIntoView({ block: 'center' });
  });
}

function bindTimePickers() {
  document.querySelectorAll('.time-text-input').forEach((input) => {
    const picker = input.closest('.time-field')?.querySelector('.time-picker');
    if (!picker) return;

    populateTimePicker(picker);
    input.addEventListener('focus', () => openTimePicker(input));
    input.addEventListener('click', () => openTimePicker(input));
    input.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        openTimePicker(input);
      } else if (event.key === 'Escape') {
        picker.hidden = true;
      }
    });

    input.addEventListener('blur', () => {
      const raw = String(input.value || '').trim();
      const allowAllDay = input.id === 'calendarTaskTime' && calendarCreateMode === 'event';
      if (allowAllDay && raw === '全天') {
        input.setCustomValidity('');
        syncCalendarEventEndTimeState();
        return;
      }

      const normalized = normalizeTimeValue(raw);
      if (normalized !== null) {
        input.value = normalized;
        input.setCustomValidity('');
      }
      if (input.id === 'calendarTaskTime') syncCalendarEventEndTimeState();
    });

    picker.addEventListener('pointerdown', (event) => event.preventDefault());
    picker.addEventListener('click', (event) => {
      const option = event.target.closest('.time-option');
      if (!option || option.hidden) return;

      input.value = option.dataset.time;
      input.setCustomValidity('');

      if (input.id === 'calendarTaskTime') {
        syncCalendarEventEndTimeState();
      }

      input.dispatchEvent(new Event('change', { bubbles: true }));
      picker.hidden = true;
      input.focus();
    });
  });

  $('#calendarTaskTime')?.addEventListener('input', syncCalendarEventEndTimeState);
  $('#calendarTaskTime')?.addEventListener('change', syncCalendarEventEndTimeState);

  document.addEventListener('pointerdown', (event) => {
    if (event.target.closest('.time-field')) return;
    closeTimePickers();
  });
  $('#scheduleDialog')?.addEventListener('close', () => closeTimePickers());
}

function widgetUpcomingSchedules(todayKey, limit = 8) {
  const horizonKey = dayOffset(14);
  return state.tasks
    .filter((task) => {
      if (task.completed || !isCalendarEvent(task) || !task.dueDate) return false;
      const endKey = task.endDate || task.dueDate;
      return endKey >= todayKey && task.dueDate <= horizonKey;
    })
    .map((task) => {
      const coversToday = eventCoversDate(task, todayKey);
      const sortDate = coversToday ? todayKey : task.dueDate;
      return { task, coversToday, sortDate };
    })
    .sort((a, b) => {
      if (a.sortDate !== b.sortDate) return a.sortDate.localeCompare(b.sortDate);
      return (a.task.time || '99:99').localeCompare(b.task.time || '99:99');
    })
    .slice(0, limit);
}

function widgetTodayTodos(todayKey) {
  const activeTodos = state.tasks
    .filter((task) => !isCalendarEvent(task) && !task.completed && (!task.dueDate || task.dueDate <= todayKey))
    .sort((a, b) => {
      const aDue = a.dueDate || '9999-99-99';
      const bDue = b.dueDate || '9999-99-99';
      if (aDue !== bDue) return aDue.localeCompare(bDue);
      return taskSort(a, b);
    });
  const doneTodayTodos = state.tasks
    .filter((task) => !isCalendarEvent(task) && task.completed && (task.completedDate === todayKey || task.dueDate === todayKey))
    .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
  return [...activeTodos, ...doneTodayTodos];
}

async function openFullCalendarAt(dateKey) {
  await setWidgetMode(false);
  if (!expanded) await toggleExpanded(true);
  openCalendarDetail(dateKey);
}

function renderWidgetCalendar(todayKey, todayDate, lunar) {
  const monthWeekEl = $('#widgetCalMonthWeek');
  const dayNumEl = $('#widgetCalDayNum');
  const lunarEl = $('#widgetCalLunar');
  if (monthWeekEl) monthWeekEl.textContent = `${todayDate.getMonth() + 1}月 · 周${WEEKDAYS[todayDate.getDay()]}`;
  if (dayNumEl) dayNumEl.textContent = String(todayDate.getDate());
  if (lunarEl) lunarEl.textContent = lunar;

  const miniGrid = $('#widgetMiniGrid');
  if (miniGrid) {
    const year = todayDate.getFullYear();
    const month = todayDate.getMonth();
    const first = new Date(year, month, 1);
    const last = new Date(year, month + 1, 0);
    const startOffset = (first.getDay() + 6) % 7;
    const start = new Date(year, month, 1 - startOffset);
    const totalCells = Math.ceil((startOffset + last.getDate()) / 7) * 7;
    const activeEvents = state.tasks.filter((task) => !task.completed && isCalendarEvent(task) && task.dueDate);
    miniGrid.innerHTML = '';
    for (let i = 0; i < totalCells; i += 1) {
      const date = new Date(start);
      date.setDate(start.getDate() + i);
      const key = toDateKey(date);
      const inMonth = date.getMonth() === month;
      const hasEvent = activeEvents.some((task) => eventCoversDate(task, key));
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = `widget-mini-cell${inMonth ? '' : ' is-muted'}${key === todayKey ? ' is-today' : ''}${hasEvent ? ' has-event' : ''}`;
      cell.textContent = String(date.getDate());
      cell.title = `${date.getMonth() + 1}月${date.getDate()}日 · 点击在完整日历中查看`;
      cell.addEventListener('click', () => { void openFullCalendarAt(key); });
      miniGrid.appendChild(cell);
    }
  }

  const agendaHost = $('#widgetAgendaScroll');
  if (!agendaHost) return;
  agendaHost.innerHTML = '';

  const tomorrowKey = dayOffset(1);
  const schedules = widgetUpcomingSchedules(todayKey, 8);
  const grouped = new Map();
  schedules.forEach((entry) => {
    if (!grouped.has(entry.sortDate)) grouped.set(entry.sortDate, []);
    grouped.get(entry.sortDate).push(entry);
  });

  if (!grouped.size) {
    const emptyGroup = document.createElement('div');
    emptyGroup.className = 'widget-agenda-group';
    emptyGroup.innerHTML = '<div class="widget-agenda-date">近期日程</div><p class="widget-empty">近期暂无日程</p>';
    agendaHost.appendChild(emptyGroup);
  } else {
    for (const [dateKey, entries] of grouped.entries()) {
      const groupEl = document.createElement('div');
      groupEl.className = 'widget-agenda-group';
      const d = fromDateKey(dateKey);
      let dateHeader;
      if (dateKey === todayKey) dateHeader = `今天 · ${d.getMonth() + 1}月${d.getDate()}日`;
      else if (dateKey === tomorrowKey) dateHeader = `明天 · ${d.getMonth() + 1}月${d.getDate()}日`;
      else dateHeader = `${d.getMonth() + 1}月${d.getDate()}日 周${WEEKDAYS[d.getDay()]}`;
      const headerEl = document.createElement('div');
      headerEl.className = 'widget-agenda-date';
      headerEl.textContent = dateHeader;
      groupEl.appendChild(headerEl);

      entries.forEach(({ task, coversToday, sortDate }) => {
        const isMultiDay = Boolean(task.endDate && task.endDate !== task.dueDate);
        const isPill = coversToday || isMultiDay || !task.time;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `widget-agenda-event${isPill ? ' is-pill' : ''}`;
        btn.style.setProperty('--event-color', eventColorFor(task));
        const timeText = task.time || (isMultiDay ? '' : '全天');
        const spanText = isMultiDay ? `${formatShortDate(task.dueDate)}–${formatShortDate(task.endDate)}` : '';
        btn.innerHTML = `${timeText ? `<span class="widget-agenda-time">${escapeAttribute(timeText)}</span>` : ''}<span class="widget-agenda-title">${escapeAttribute(task.title)}</span>${spanText ? `<span class="widget-agenda-span">${escapeAttribute(spanText)}</span>` : ''}`;
        btn.title = `${task.title} · ${eventRangeLabel(task)} · 点击在完整日历中查看`;
        btn.addEventListener('click', () => { void openFullCalendarAt(sortDate); });
        groupEl.appendChild(btn);
      });
      agendaHost.appendChild(groupEl);
    }
  }

  const todos = widgetTodayTodos(todayKey);
  const todoGroup = document.createElement('div');
  todoGroup.className = 'widget-agenda-group';
  const todoHeader = document.createElement('div');
  todoHeader.className = 'widget-agenda-date';
  todoHeader.textContent = '今日待办';
  todoGroup.appendChild(todoHeader);
  if (!todos.length) {
    todoGroup.insertAdjacentHTML('beforeend', '<p class="widget-empty">今日待办已清空</p>');
  } else {
    todos.forEach((task) => {
      const project = projectById(task.projectId);
      const pendingCompletion = isTaskPendingCompletion(task.id);
      const visuallyDone = task.completed || pendingCompletion;
      const row = document.createElement('div');
      row.className = `widget-cal-todo-row${visuallyDone ? ' is-done' : ''}`;
      row.style.setProperty('--task-color', project.color);
      const overdue = !visuallyDone && task.dueDate && task.dueDate < todayKey;
      const metaText = overdue ? formatShortDate(task.dueDate) : (task.time || '');
      row.innerHTML = `<button class="widget-cal-check" type="button" aria-label="${visuallyDone ? '恢复' : '完成'} ${escapeAttribute(task.title)}"></button><span class="widget-todo-title">${escapeAttribute(task.title)}</span>${metaText ? `<span class="widget-todo-meta${overdue ? ' is-overdue' : ''}">${escapeAttribute(metaText)}</span>` : '<span></span>'}`;
      row.querySelector('.widget-cal-check').addEventListener('click', (event) => {
        event.stopPropagation();
        toggleTask(task.id);
      });
      todoGroup.appendChild(row);
    });
  }
  agendaHost.appendChild(todoGroup);
}

function renderWidgetEditorial(todayKey, todayDate, lunar) {
  const monthEl = $('#widgetEdMonth');
  const dayEl = $('#widgetEdDay');
  const weekdayEl = $('#widgetEdWeekday');
  const lunarEl = $('#widgetEdLunar');
  if (monthEl) monthEl.textContent = pad(todayDate.getMonth() + 1);
  if (dayEl) dayEl.textContent = pad(todayDate.getDate());
  if (weekdayEl) weekdayEl.textContent = `周${WEEKDAYS[todayDate.getDay()]}`;
  if (lunarEl) lunarEl.textContent = lunar.replace(/^农历/, '');

  const scheduleHost = $('#widgetScheduleList');
  if (scheduleHost) {
    const tomorrowKey = dayOffset(1);
    const schedules = widgetUpcomingSchedules(todayKey, 8);
    scheduleHost.innerHTML = '';
    if (!schedules.length) {
      scheduleHost.innerHTML = '<p class="widget-empty">近期暂无日程</p>';
    } else {
      schedules.forEach(({ task, coversToday, sortDate }) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = `widget-schedule-row${coversToday ? '' : ' is-upcoming'}`;
        row.style.setProperty('--event-color', eventColorFor(task));
        let timeLabel;
        if (coversToday) {
          timeLabel = task.time || '全天';
        } else {
          const dayLabel = sortDate === tomorrowKey ? '明天' : formatShortDate(sortDate);
          timeLabel = task.time ? `${dayLabel} ${task.time}` : dayLabel;
        }
        row.innerHTML = `<span class="widget-schedule-time">${escapeAttribute(timeLabel)}</span><span class="widget-schedule-title">${escapeAttribute(task.title)}</span><span class="widget-schedule-dot" aria-hidden="true"></span>`;
        row.title = `${task.title} · ${eventRangeLabel(task)} · 点击在完整日历中查看`;
        row.addEventListener('click', () => { void openFullCalendarAt(sortDate); });
        scheduleHost.appendChild(row);
      });
    }
  }

  const todoHost = $('#widgetTodoList');
  if (todoHost) {
    const items = widgetTodayTodos(todayKey);
    todoHost.innerHTML = '';
    if (!items.length) {
      todoHost.innerHTML = '<p class="widget-empty">今日待办已清空</p>';
    } else {
      items.forEach((task) => {
        const project = projectById(task.projectId);
        const pendingCompletion = isTaskPendingCompletion(task.id);
        const visuallyDone = task.completed || pendingCompletion;
        const row = document.createElement('div');
        row.className = `widget-todo-row${visuallyDone ? ' is-done' : ''}`;
        row.style.setProperty('--task-color', project.color);
        const overdue = !visuallyDone && task.dueDate && task.dueDate < todayKey;
        const metaText = overdue ? formatShortDate(task.dueDate) : (task.time || '');
        row.innerHTML = `<button class="widget-todo-check" type="button" aria-label="${visuallyDone ? '恢复' : '完成'} ${escapeAttribute(task.title)}"></button><span class="widget-todo-title">${escapeAttribute(task.title)}</span>${metaText ? `<span class="widget-todo-meta${overdue ? ' is-overdue' : ''}">${escapeAttribute(metaText)}</span>` : '<span></span>'}`;
        row.querySelector('.widget-todo-check').addEventListener('click', (event) => {
          event.stopPropagation();
          toggleTask(task.id);
        });
        todoHost.appendChild(row);
      });
    }
  }
}

function isWarmPaletteActive() {
  return document.documentElement.dataset.palette === 'warm' || state.settings?.palette === 'warm';
}

function resolveWidgetLayout(requestedLayout, { entering = false } = {}) {
  const warm = isWarmPaletteActive();
  if (warm) {
    if (requestedLayout === 'calendar' && !entering) return 'calendar';
    if (requestedLayout === 'looseleaf') return 'looseleaf';
    return 'looseleaf';
  }
  return requestedLayout === 'editorial' ? 'editorial' : 'calendar';
}

function renderWidgetLooseleaf(todayKey, todayDate, lunar) {
  const dayEl = $('#widgetLlDay');
  const monthWeekEl = $('#widgetLlMonthWeek');
  const lunarEl = $('#widgetLlLunar');
  if (dayEl) dayEl.textContent = String(todayDate.getDate());
  if (monthWeekEl) monthWeekEl.textContent = `${todayDate.getMonth() + 1}月 · 周${WEEKDAYS[todayDate.getDay()]}`;
  if (lunarEl) lunarEl.textContent = lunar;

  const scheduleWrap = $('#widgetLlScheduleWrap');
  const scheduleHost = $('#widgetLlScheduleList');
  if (scheduleHost) {
    const tomorrowKey = dayOffset(1);
    const schedules = widgetUpcomingSchedules(todayKey, 5);
    scheduleHost.innerHTML = '';
    if (scheduleWrap) scheduleWrap.hidden = !schedules.length;
    schedules.forEach(({ task, coversToday, sortDate }) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'widget-ll-schedule-row';
      row.style.setProperty('--event-color', eventColorFor(task));
      const timeLabel = coversToday
        ? (task.time || '全天')
        : `${sortDate === tomorrowKey ? '明天' : formatShortDate(sortDate)}${task.time ? ` ${task.time}` : ''}`;
      row.innerHTML = `<span class="widget-ll-schedule-time">${escapeAttribute(timeLabel)}</span><span class="widget-ll-schedule-title">${escapeAttribute(task.title)}</span>`;
      row.title = `${task.title} · ${eventRangeLabel(task)} · 点击在完整日历中查看`;
      row.addEventListener('click', () => { void openFullCalendarAt(sortDate); });
      scheduleHost.appendChild(row);
    });
  }

  const todoHost = $('#widgetLlTodoList');
  if (todoHost) {
    const items = widgetTodayTodos(todayKey);
    todoHost.innerHTML = '';
    if (!items.length) {
      todoHost.innerHTML = '<p class="widget-empty">今日待办已清空</p>';
    } else {
      items.forEach((task) => {
        const pendingCompletion = isTaskPendingCompletion(task.id);
        const visuallyDone = task.completed || pendingCompletion;
        const row = document.createElement('div');
        row.className = `widget-ll-todo-row${visuallyDone ? ' is-done' : ''}`;
        const overdue = !visuallyDone && task.dueDate && task.dueDate < todayKey;
        const metaText = overdue ? formatShortDate(task.dueDate) : (task.time || '');
        row.innerHTML = `<button class="widget-ll-check" type="button" aria-label="${visuallyDone ? '恢复' : '完成'} ${escapeAttribute(task.title)}"></button><span class="widget-todo-title">${escapeAttribute(task.title)}</span>${metaText ? `<span class="widget-todo-meta${overdue ? ' is-overdue' : ''}">${escapeAttribute(metaText)}</span>` : '<span></span>'}`;
        row.querySelector('.widget-ll-check').addEventListener('click', (event) => {
          event.stopPropagation();
          toggleTask(task.id);
        });
        todoHost.appendChild(row);
      });
    }
  }
}

function renderWidget() {
  const panel = $('#widgetPanel');
  if (!panel) return;
  const layout = resolveWidgetLayout(widgetLayout);
  widgetLayout = layout;
  panel.dataset.widgetLayout = layout;
  const calView = $('#widgetCalendarView');
  const edView = $('#widgetEditorialView');
  const llView = $('#widgetLooseleafView');
  if (calView) calView.hidden = layout !== 'calendar';
  if (edView) edView.hidden = layout !== 'editorial';
  if (llView) llView.hidden = layout !== 'looseleaf';
  const layoutBtn = $('#widgetLayoutToggle');
  if (layoutBtn) {
    const nextLabel = isWarmPaletteActive()
      ? (layout === 'looseleaf' ? '切换为双栏月历样式' : '切换为 Looseleaf 手账便签')
      : (layout === 'calendar' ? '切换为竖排印刷样式' : '切换为双栏月历样式');
    layoutBtn.title = nextLabel;
    layoutBtn.setAttribute('aria-label', nextLabel);
  }
  const todayKey = dayOffset(0);
  const todayDate = fromDateKey(todayKey);
  const lunar = formatLunarDate(todayDate);
  if (layout === 'looseleaf') renderWidgetLooseleaf(todayKey, todayDate, lunar);
  else if (layout === 'calendar') renderWidgetCalendar(todayKey, todayDate, lunar);
  else renderWidgetEditorial(todayKey, todayDate, lunar);
}

async function setWidgetMode(enabled, { layout, save = true, syncWindow = true } = {}) {
  const next = Boolean(enabled);
  const entering = next && !widgetMode && layout == null;
  const nextLayout = resolveWidgetLayout(layout ?? widgetLayout, { entering });
  widgetMode = next;
  widgetLayout = nextLayout;
  state.settings.widgetMode = next;
  state.settings.widgetLayout = nextLayout;
  if (next) {
    expanded = false;
    calendarDetailDate = null;
    closeProjectMenu();
    closeTaskMenu();
    window.LumaExtensions?.closeWindow?.();
    const settingsDlg = $('#settingsDialog');
    if (settingsDlg?.open) settingsDlg.close();
  }
  const appEl = $('#app');
  const panel = $('#widgetPanel');
  appEl?.classList.toggle('widget-mode', next);
  if (next) appEl?.classList.remove('expanded');
  document.documentElement.dataset.widget = next ? 'true' : 'false';
  if (panel) {
    panel.dataset.widgetLayout = nextLayout;
    panel.hidden = !next;
    panel.setAttribute('aria-hidden', String(!next));
  }
  const btn = $('#widgetModeButton');
  if (btn) {
    btn.classList.toggle('active', next);
    btn.setAttribute('aria-pressed', String(next));
  }
  const toggle = $('#widgetModeToggle');
  if (toggle) toggle.checked = next;
  if (syncWindow) await window.luma?.setWidgetMode?.({ enabled: next, layout: nextLayout });
  if (save) await persist({ scheduleReminders: false, scheduleIcloud: false });
  render();
}

async function toggleWidgetLayout() {
  const nextLayout = isWarmPaletteActive()
    ? (widgetLayout === 'looseleaf' ? 'calendar' : 'looseleaf')
    : (widgetLayout === 'calendar' ? 'editorial' : 'calendar');
  await setWidgetMode(true, { layout: nextLayout, save: true, syncWindow: true });
}

function render() {
  renderHeader();
  renderProjects();
  renderCalendar();
  renderCalendarDetail();
  renderWidget();
}

async function addTaskToProject(projectId, input) {
  const raw = input.value.trim();
  if (!raw) return;
  const task = {
    id: uid(),
    title: raw,
    projectId,
    dueDate: taskDateFilter || dayOffset(0),
    time: '',
    itemType: 'todo',
    completed: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    order: Date.now(),
    syncTarget: 'tasks',
  };
  state.tasks.push(task);
  input.value = '';
  activeQuickProjectId = null;
  await persist();
  render();
}

async function addTask() {
  await addTaskToProject('inbox', $('#quickInput'));
}

function isTaskPendingCompletion(id) {
  return pendingTaskCompletions.has(id);
}

function cancelPendingTaskCompletion(id) {
  const timer = pendingTaskCompletions.get(id);
  if (timer) clearTimeout(timer);
  pendingTaskCompletions.delete(id);
}

function syncCalendarTodoCompletionUi(id) {
  const task = state.tasks.find((item) => item.id === id);
  if (!task) return;

  const pendingCompletion = isTaskPendingCompletion(id);
  const visuallyCompleted = task.completed || pendingCompletion;

  document.querySelectorAll('.calendar-todo-item').forEach((item) => {
    if (item.dataset.taskId !== id) return;

    item.classList.toggle('completed-calendar-event', visuallyCompleted);
    item.classList.toggle('pending-completion', pendingCompletion);
    item.draggable = !visuallyCompleted;

    const check = item.querySelector('.calendar-todo-check');
    if (check) {
      check.classList.toggle('is-checked', visuallyCompleted);
      check.setAttribute('aria-label', `${visuallyCompleted ? '恢复' : '完成'} ${task.title}`);
    }

    item.title = pendingCompletion
      ? `${task.title} · 已完成 · 再点方框可撤销`
      : (task.completed
        ? `${task.title} · 已完成 · 点击方框恢复`
        : `${task.title} · 待办 · 点击文字修改安排，点击方框完成`);
  });
}

function renderTaskCompletionChange(id, preserveCalendar = false) {
  if (!preserveCalendar) {
    render();
    return;
  }

  renderHeader();
  renderProjects();
  syncCalendarTodoCompletionUi(id);
  renderCalendarDetail();
  renderWidget();
}

async function finalizeTaskCompletion(id, { preserveCalendar = false } = {}) {
  if (!pendingTaskCompletions.has(id)) return;
  pendingTaskCompletions.delete(id);

  const task = state.tasks.find((item) => item.id === id);
  if (!task || task.completed || task.googleCalendarExternal || task.syncTarget === 'external-calendar') return;

  task.completed = true;
  task.completedDate = dayOffset(0);
  task.updatedAt = Date.now();
  await persist();
  renderTaskCompletionChange(id, preserveCalendar);
}

async function toggleTask(id, { preserveCalendar = false } = {}) {
  const task = state.tasks.find((item) => item.id === id);
  if (!task || task.googleCalendarExternal || task.syncTarget === 'external-calendar') return;

  // A second click during the grace period is the undo action.
  if (isTaskPendingCompletion(id)) {
    cancelPendingTaskCompletion(id);
    renderTaskCompletionChange(id, preserveCalendar);
    return;
  }

  // Tasks already stored in Completed restore immediately.
  if (task.completed) {
    task.completed = false;
    task.completedDate = null;
    task.updatedAt = Date.now();
    await persist();
    renderTaskCompletionChange(id, preserveCalendar);
    return;
  }

  // Show completion feedback immediately, but do not persist/move the task yet.
  const timer = setTimeout(() => {
    finalizeTaskCompletion(id, { preserveCalendar }).catch((error) => console.error('无法完成待办', error));
  }, COMPLETION_GRACE_MS);
  pendingTaskCompletions.set(id, timer);
  renderTaskCompletionChange(id, preserveCalendar);
}

async function updateTaskTitle(id, title) {
  const task = state.tasks.find((item) => item.id === id);
  if (!task || task.googleCalendarExternal || task.syncTarget === 'external-calendar') return;
  task.title = title.trim() || task.title;
  task.updatedAt = Date.now();
  await persist();
  render();
}

async function moveTaskToProject(id, projectId) {
  const task = state.tasks.find((item) => item.id === id);
  if (!task || isSystemCalendarProject(projectId) || task.googleCalendarExternal || task.syncTarget === 'external-calendar') return;
  task.projectId = projectId;
  task.updatedAt = Date.now();
  const targetOrders = state.tasks
    .filter((item) => item.projectId === projectId && item.id !== id)
    .map((item) => item.order ?? item.createdAt);
  task.order = targetOrders.length ? Math.max(...targetOrders) + 1 : 0;
  await persist();
  render();
}

async function reorderProject(draggedId, targetId, placeAfter) {
  const projects = [...state.projects].sort((a, b) => a.order - b.order);
  const dragged = projects.find((project) => project.id === draggedId);
  if (!dragged) return;
  const remaining = projects.filter((project) => project.id !== draggedId);
  const targetIndex = remaining.findIndex((project) => project.id === targetId);
  if (targetIndex < 0) return;
  remaining.splice(targetIndex + (placeAfter ? 1 : 0), 0, dragged);
  const updatedAt = Date.now();
  remaining.forEach((project, index) => {
    project.order = index;
    project.updatedAt = updatedAt;
  });
  state.projectsUpdatedAt = updatedAt;
  await persist();
  render();
}

async function reorderTask(draggedId, targetId, placeAfter, projectId) {
  const dragged = state.tasks.find((item) => item.id === draggedId);
  const target = state.tasks.find((item) => item.id === targetId);
  if (!dragged || !target || dragged.googleCalendarExternal || dragged.syncTarget === 'external-calendar') return;
  const siblings = state.tasks
    .filter((item) => item.projectId === projectId && !item.completed && item.id !== draggedId)
    .sort(projectTaskSort);
  const targetIndex = siblings.findIndex((item) => item.id === targetId);
  if (targetIndex < 0) return;
  dragged.projectId = projectId;
  siblings.splice(targetIndex + (placeAfter ? 1 : 0), 0, dragged);
  const updatedAt = Date.now();
  siblings.forEach((item, index) => {
    item.order = index;
    item.updatedAt = updatedAt;
  });
  await persist();
  render();
}

function closeProjectMenu() {
  activeProjectMenuId = null;
  const menu = $('#projectMenu');
  if (!menu) return;
  menu.classList.add('hidden');
  menu.setAttribute('aria-hidden', 'true');
  document.querySelectorAll('.project-more[aria-expanded="true"]').forEach((button) => button.setAttribute('aria-expanded', 'false'));
}

function openProjectMenu(projectId, anchor, completedCount = 0) {
  if (activeProjectMenuId === projectId && !$('#projectMenu')?.classList.contains('hidden')) {
    closeProjectMenu();
    return;
  }
  closeTaskMenu();
  activeProjectMenuId = projectId;
  document.querySelectorAll('.project-more[aria-expanded="true"]').forEach((button) => button.setAttribute('aria-expanded', 'false'));
  anchor?.setAttribute('aria-expanded', 'true');
  const showing = expandedCompleted.has(projectId);
  const completedAction = $('#projectCompletedAction');
  const completedLabel = $('#projectCompletedLabel');
  const completedCountEl = $('#projectCompletedCount');
  if (completedAction) completedAction.disabled = completedCount === 0;
  if (completedLabel) {
    completedLabel.textContent = completedCount === 0
      ? '暂无已完成'
      : (showing ? '隐藏已完成' : '显示已完成');
  }
  if (completedCountEl) completedCountEl.textContent = completedCount > 0 ? String(completedCount) : '';
  const menu = $('#projectMenu');
  if (!menu) return;
  menu.classList.remove('hidden');
  menu.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => {
    const rect = anchor.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const left = Math.max(10, Math.min(rect.right - menuRect.width, window.innerWidth - menuRect.width - 10));
    const top = Math.max(10, Math.min(rect.bottom + 6, window.innerHeight - menuRect.height - 10));
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  });
}

function closeTaskMenu() {
  activeTaskMenuId = null;
  $('#taskMenu').classList.add('hidden');
  $('#taskMenu').setAttribute('aria-hidden', 'true');
  document.querySelectorAll('.task-item.menu-open').forEach((item) => item.classList.remove('menu-open'));
  document.querySelectorAll('.task-more[aria-expanded="true"]').forEach((button) => button.setAttribute('aria-expanded', 'false'));
}

function openTaskMenu(taskId, anchor) {
  const task = state.tasks.find((item) => item.id === taskId);
  if (!task) return;
  const externalCalendar = Boolean(task.googleCalendarExternal || task.syncTarget === 'external-calendar');
  const reminderOwned = LumaAppleReminders.ownsTask(task, state.settings);
  activeTaskMenuId = taskId;
  document.querySelectorAll('.task-item.menu-open').forEach((item) => item.classList.remove('menu-open'));
  document.querySelectorAll('.task-more[aria-expanded="true"]').forEach((button) => button.setAttribute('aria-expanded', 'false'));
  anchor.closest('.task-item')?.classList.add('menu-open');
  anchor.setAttribute('aria-expanded', 'true');
  $('#taskMenuTitle').textContent = task.title;
  $('#taskScheduleSummary').textContent = `${task.dueDate ? formatShortDate(task.dueDate) : '无日期'}${task.time ? ` · ${task.time}` : ''}`;
  $('#taskScheduleAction').hidden = externalCalendar;
  $('#taskProjectChoices').closest('.task-menu-section').hidden = externalCalendar;
  $('#taskDeleteAction').hidden = externalCalendar;
  $('#taskConvertEventAction').hidden = externalCalendar || reminderOwned || task.completed || isCalendarEvent(task);
  $('#taskCalendarAction').hidden = !googleSyncAvailable && !externalCalendar && !reminderOwned;
  $('#taskCalendarAction').disabled = externalCalendar || reminderOwned;
  $('#taskCalendarAction').innerHTML = externalCalendar
    ? `<span>来自 ${escapeAttribute(task.googleCalendarName || 'Google Calendar')}</span><small>只读同步</small>`
    : reminderOwned ? '<span>Apple 提醒事项</span><small>待办同步</small>'
      : `<span>同步到 Google Calendar</span><small>${state.settings.googleConnected ? (task.syncTarget === 'calendar' ? '已选择' : '未选择') : '未连接'}</small>`;
  const choices = $('#taskProjectChoices');
  choices.innerHTML = '';
  [...state.projects].filter((project) => project.id !== 'google-calendar').sort((a, b) => a.order - b.order).forEach((project) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `task-project-choice${project.id === task.projectId ? ' selected' : ''}`;
    button.innerHTML = `<i style="--choice-color:${project.color}"></i><span>${escapeAttribute(project.name)}</span>${project.id === task.projectId ? '<b>✓</b>' : ''}`;
    button.addEventListener('click', async () => {
      closeTaskMenu();
      await moveTaskToProject(task.id, project.id);
    });
    choices.appendChild(button);
  });
  const menu = $('#taskMenu');
  menu.classList.remove('hidden');
  menu.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => {
    const rect = anchor.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const left = Math.max(10, Math.min(rect.right - menuRect.width, window.innerWidth - menuRect.width - 10));
    const top = Math.max(10, Math.min(rect.bottom + 6, window.innerHeight - menuRect.height - 10));
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  });
}

async function convertTaskToCalendarEvent(taskId) {
  const task = state.tasks.find((item) => item.id === taskId);
  if (!task || task.completed || isCalendarEvent(task) || task.googleCalendarExternal || task.syncTarget === 'external-calendar') return;
  if (LumaAppleReminders.ownsTask(task, state.settings)) return;
  task.itemType = 'event';
  task.dueDate = task.dueDate || dayOffset(0);
  task.endDate = task.dueDate;
  task.endTime = task.time ? addMinutesToTime(task.time, 30) : '';
  task.eventColor = DEFAULT_EVENT_COLOR;
  task.syncTarget = 'calendar';
  task.updatedAt = Date.now();
  activeTaskMenuId = null;
  closeTaskMenu();
  await persist();
  render();
}

async function toggleTaskCalendar() {
  if (!googleSyncAvailable) return;
  const task = state.tasks.find((item) => item.id === activeTaskMenuId);
  if (!task || task.googleCalendarExternal || task.syncTarget === 'external-calendar') return;
  if (LumaAppleReminders.ownsTask(task, state.settings)) return;
  if (!state.settings.googleConnected) {
    closeTaskMenu();
    $('#googleNote').textContent = 'Google Calendar 尚未连接。配置 Google OAuth 凭据后，才可以同步任务。';
    $('#settingsDialog').showModal();
    return;
  }
  task.syncTarget = task.syncTarget === 'calendar' ? 'tasks' : 'calendar';
  task.updatedAt = Date.now();
  closeTaskMenu();
  await persist();
  render();
}

async function deleteTask(id) {
  cancelPendingTaskCompletion(id);
  const task = state.tasks.find((item) => item.id === id);
  if (task?.googleCalendarExternal || task?.syncTarget === 'external-calendar') return;

  let googleDeleteEntry = null;
  if (googleSyncAvailable && task && (task.googleCalendarEventId || task.googleTaskId)) {
    googleDeleteEntry = {
      source: task.googleCalendarEventId ? 'calendar' : 'tasks',
      googleTaskId: String(task.googleTaskId || ''),
      googleCalendarEventId: String(task.googleCalendarEventId || ''),
      googleCalendarId: String(task.googleCalendarId || ''),
      deletedAt: Date.now(),
      task: structuredClone(task),
      googleSyncError: '',
    };
    state.googleDeletedItems ??= [];
    const key = googleDeleteQueueKey(googleDeleteEntry);
    state.googleDeletedItems = state.googleDeletedItems.filter((item) => googleDeleteQueueKey(item) !== key);
    state.googleDeletedItems.push(googleDeleteEntry);
  }

  const reminderOwned = LumaAppleReminders.ownsTask(task, state.settings);
  if (task?.appleReminder) {
    state.appleReminderDeletedItems = state.appleReminderDeletedItems.filter((entry) => entry.id !== task.id);
    state.appleReminderDeletedItems.push(LumaAppleReminders.deletionFor(task));
  }
  const icloudDeleteHref = reminderOwned ? null : (task?.icloudHref || task?.icloudPendingHref);
  if (icloudDeleteHref && task?.icloudCalendarUrl) {
    state.icloudDeletedItems ??= [];
    state.icloudDeletedItems = state.icloudDeletedItems.filter((item) => item.href !== icloudDeleteHref);
    state.icloudDeletedItems.push({
      href: icloudDeleteHref,
      uid: task.icloudUid || task.icloudPendingUid || '',
      etag: task.lastIcloudEtag || task.icloudEtag || '',
      calendarUrl: task.icloudCalendarUrl,
      calendarName: String(task.icloudCalendarName || ''),
      itemType: task.itemType === 'event' ? 'event' : 'todo',
      deletedAt: Date.now(),
      lastIcloudSnapshot: task.lastIcloudSnapshot ? structuredClone(task.lastIcloudSnapshot) : null,
      task: structuredClone(task),
      icloudConflict: task.icloudConflict ? { ...structuredClone(task.icloudConflict), local: null } : null,
    });
  }
  state.tasks = state.tasks.filter((task) => task.id !== id);
  await persist();
  render();

  // Queue first, then attempt the remote delete. A network/API failure leaves
  // the queue intact so the next Google sync can retry safely.
  if (googleDeleteEntry && state.settings.googleConnected) {
    const key = googleDeleteQueueKey(googleDeleteEntry);
    try {
      await window.luma?.googleDeleteTask(googleDeleteEntry);
      state.googleDeletedItems = (state.googleDeletedItems || []).filter((item) => googleDeleteQueueKey(item) !== key);
      await persist();
    } catch (error) {
      const pending = (state.googleDeletedItems || []).find((item) => googleDeleteQueueKey(item) === key);
      if (pending) pending.googleSyncError = googleErrorMessage(error);
      await persist();
      $('#googleNote').textContent = `Google 中的对应事项未能删除，已保留待删除记录：${googleErrorMessage(error)}`;
    }
  }
}

async function editTaskSchedule(id) {
  const task = state.tasks.find((item) => item.id === id);
  if (!task || task.googleCalendarExternal || task.syncTarget === 'external-calendar') return;
  editingScheduleTaskId = id;
  $('#scheduleTaskTitle').textContent = task.title;
  $('#scheduleDate').value = task.dueDate || '';
  $('#scheduleTime').value = task.time || '';
  $('#scheduleDialog').showModal();
  requestAnimationFrame(() => $('#scheduleDate').focus());
}

async function saveTaskSchedule(event) {
  event.preventDefault();
  const task = state.tasks.find((item) => item.id === editingScheduleTaskId);
  if (!task || task.googleCalendarExternal || task.syncTarget === 'external-calendar') return;

  const timeResult = validatedTimeField($('#scheduleTime'));
  if (!timeResult.valid) return;

  task.dueDate = $('#scheduleDate').value;
  task.time = timeResult.value;
  task.itemType = 'todo';
  task.endDate = '';
  task.endTime = '';
  task.eventColor = '';
  task.updatedAt = Date.now();

  $('#scheduleDialog').close();
  editingScheduleTaskId = null;
  await persist();
  render();
}

async function clearTaskSchedule() {
  const task = state.tasks.find((item) => item.id === editingScheduleTaskId);
  if (!task || task.googleCalendarExternal || task.syncTarget === 'external-calendar') return;
  task.dueDate = '';
  task.time = '';
  task.reminder = null;
  task.syncTarget = 'tasks';
  task.updatedAt = Date.now();
  $('#scheduleDialog').close();
  editingScheduleTaskId = null;
  await persist();
  render();
}

async function toggleExpanded(force) {
  const nextExpanded = typeof force === 'boolean' ? force : !expanded;
  if (calendarTransitioning || nextExpanded === expanded) return;

  const app = $('#app');
  const calendarPanel = $('#calendarPanel');
  const toggleButton = $('#dateSummary');
  const todoWidth = Math.round(document.querySelector('.todo-panel').getBoundingClientRect().width);
  const shellStyle = getComputedStyle(app);
  const shellPadX = Math.round((parseFloat(shellStyle.paddingLeft) || 0) + (parseFloat(shellStyle.paddingRight) || 0));
  const todoOuterWidth = todoWidth + shellPadX;

  calendarTransitioning = true;
  app.style.setProperty('--transition-todo-width', `${todoWidth}px`);
  app.classList.add('calendar-transition');
  calendarPanel.setAttribute('aria-hidden', 'true');
  toggleButton.disabled = true;
  toggleButton.setAttribute('aria-busy', 'true');

  try {
    // Paint the hidden transition state before resizing the transparent window.
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const nextBounds = await window.luma?.setExpanded({ expanded: nextExpanded, todoWidth, todoOuterWidth });
    if (nextExpanded && nextBounds?.width > 0 && todoWidth >= 280) {
      const innerWidth = Math.max(1, nextBounds.width - shellPadX);
      const ratio = Math.max(20, Math.min(60, (todoWidth / innerWidth) * 100));
      app.style.setProperty('--todo-column-ratio', `${ratio.toFixed(3)}%`);
      try { localStorage.setItem('luma.todoColumnRatio', ratio.toFixed(3)); } catch {}
    }
    expanded = nextExpanded;
    if (!expanded) {
      calendarDetailDate = null;
      window.LumaExtensions?.closeWindow?.();
      $('#calendarPanel')?.classList.remove('calendar-detail-open');
    }
    app.classList.toggle('expanded', expanded);
    await new Promise((resolve) => requestAnimationFrame(resolve));
  } finally {
    app.classList.remove('calendar-transition');
    calendarPanel.setAttribute('aria-hidden', String(!expanded));
    const displayDate = taskDateFilter ? fromDateKey(taskDateFilter) : new Date();
    const lunar = formatLunarDate(displayDate);
    const dateText = `${displayDate.getMonth() + 1}月${displayDate.getDate()}日 周${WEEKDAYS[displayDate.getDay()]}`;
    toggleButton.title = `${displayDate.getFullYear()}年${dateText}${lunar ? ` · ${lunar}` : ''}`;
    toggleButton.setAttribute('aria-label', expanded ? '收起日历' : '展开日历');
    toggleButton.setAttribute('aria-expanded', String(expanded));
    toggleButton.classList.toggle('expanded', expanded);
    toggleButton.disabled = false;
    toggleButton.removeAttribute('aria-busy');
    calendarTransitioning = false;
  }
}

function bindPanelSplitter() {
  const app = $('#app');
  const calendar = $('#calendarPanel');
  const todo = $('#todoPanel');
  const splitter = $('#panelSplitter');
  const key = 'luma.todoColumnRatio';
  const savedRatio = Number(localStorage.getItem(key));
  if (savedRatio >= 20 && savedRatio <= 60) app.style.setProperty('--todo-column-ratio', `${savedRatio.toFixed(3)}%`);

  const totalWidth = () => calendar.offsetWidth + splitter.offsetWidth + todo.offsetWidth;
  const todoPercent = () => 100 * todo.offsetWidth / Math.max(1, totalWidth());
  const setTodoWidth = (width) => {
    const total = Math.max(1, totalWidth());
    const clamped = Math.max(300, Math.min(Math.round(width), Math.max(300, total - 440 - splitter.offsetWidth)));
    const ratio = (clamped / total) * 100;
    app.style.setProperty('--todo-column-ratio', `${ratio.toFixed(3)}%`);
  };
  const save = () => {
    const ratio = todoPercent();
    if (ratio >= 18 && ratio <= 65) {
      try { localStorage.setItem(key, ratio.toFixed(3)); } catch {}
    }
  };

  const observer = new ResizeObserver(() => {
    if (!splitter.offsetWidth) return;
    const percent = Math.round(todoPercent());
    splitter.setAttribute('aria-valuenow', String(percent));
    splitter.setAttribute('aria-valuetext', '待办宽度 ' + percent + '%');
    if (calendarDetailDate) positionCalendarDetail();
    requestAnimationFrame(fitAllCalendarCells);
  });
  observer.observe(calendar);

  let drag = null;
  splitter.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    splitter.focus({ preventScroll: true });
    splitter.setPointerCapture(event.pointerId);
    splitter.classList.add('is-dragging');
    drag = { id: event.pointerId, x: event.clientX, width: todo.offsetWidth };
  });
  splitter.addEventListener('pointermove', (event) => {
    if (event.pointerId === drag?.id) setTodoWidth(drag.width + drag.x - event.clientX);
  });
  const finish = (event) => {
    if (event.pointerId !== drag?.id) return;
    drag = null;
    splitter.classList.remove('is-dragging');
    if (splitter.offsetWidth) save();
  };
  splitter.addEventListener('pointerup', finish);
  splitter.addEventListener('pointercancel', finish);
  splitter.addEventListener('lostpointercapture', finish);
  splitter.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    setTodoWidth(todo.offsetWidth + (event.key === 'ArrowLeft' ? 24 : -24));
    save();
  });
}

function renderColorChoices() {
  const host = $('#colorChoices');
  host.innerHTML = '';
  const normalizedSelected = /^#[0-9a-f]{6}$/i.test(selectedProjectColor || '')
    ? selectedProjectColor.toLowerCase()
    : COLORS[0];
  const isCustomSelected = !COLORS.some((c) => c.toLowerCase() === normalizedSelected);

  const syncSelected = (nextColor) => {
    selectedProjectColor = nextColor;
    const target = nextColor.toLowerCase();
    const matchedPreset = COLORS.some((c) => c.toLowerCase() === target);
    host.querySelectorAll('.color-choice').forEach((choice) => {
      const selected = choice.classList.contains('color-choice-custom')
        ? !matchedPreset
        : choice.dataset.color?.toLowerCase() === target;
      choice.classList.toggle('selected', selected);
      choice.setAttribute('aria-pressed', String(selected));
    });
  };

  COLORS.forEach((color) => {
    const button = document.createElement('button');
    button.type = 'button';
    const isSelected = color.toLowerCase() === normalizedSelected;
    button.className = `color-choice${isSelected ? ' selected' : ''}`;
    button.dataset.color = color;
    button.setAttribute('aria-label', `选择分类颜色 ${color}`);
    button.setAttribute('aria-pressed', String(isSelected));
    button.style.background = color;
    button.style.color = color;
    button.addEventListener('click', () => syncSelected(color));
    host.appendChild(button);
  });

  const customLabel = document.createElement('label');
  customLabel.className = `color-choice color-choice-custom${isCustomSelected ? ' selected' : ''}`;
  customLabel.title = '自定义分类颜色';
  customLabel.setAttribute('aria-label', '自定义分类颜色');
  customLabel.setAttribute('aria-pressed', String(isCustomSelected));
  customLabel.dataset.color = normalizedSelected;
  if (isCustomSelected) {
    customLabel.style.background = normalizedSelected;
    customLabel.style.color = normalizedSelected;
  }
  const customInput = document.createElement('input');
  customInput.type = 'color';
  customInput.className = 'color-choice-native';
  customInput.value = normalizedSelected;
  customInput.setAttribute('aria-label', '选择自定义分类颜色');
  customInput.addEventListener('input', (event) => {
    const picked = String(event.target.value || '').toLowerCase();
    if (!/^#[0-9a-f]{6}$/i.test(picked)) return;
    customLabel.dataset.color = picked;
    customLabel.style.background = picked;
    customLabel.style.color = picked;
    syncSelected(picked);
  });
  const customGlyph = document.createElement('span');
  customGlyph.className = 'color-choice-custom-glyph';
  customGlyph.setAttribute('aria-hidden', 'true');
  customGlyph.textContent = '＋';
  customLabel.append(customInput, customGlyph);
  host.appendChild(customLabel);
}

async function saveProject(event) {
  event.preventDefault();
  const name = $('#projectName').value.trim();
  if (!name) return;
  const selectedButtonColor = $('#colorChoices .color-choice.selected')?.dataset.color;
  if (/^#[0-9a-f]{6}$/i.test(selectedButtonColor || '')) selectedProjectColor = selectedButtonColor;
  const updatedAt = Date.now();
  if (editingProjectId) {
    const project = state.projects.find((item) => item.id === editingProjectId);
    if (project) {
      project.name = name;
      project.color = selectedProjectColor;
      project.updatedAt = updatedAt;
    }
  } else {
    const project = { id: uid(), name, color: selectedProjectColor, order: state.projects.length, updatedAt };
    state.projects.push(project);
    const task = state.tasks.find((item) => item.id === projectCreationTaskId);
    if (task) {
      task.projectId = project.id;
      task.updatedAt = Date.now();
    }
  }
  state.projectsUpdatedAt = updatedAt;
  projectCreationTaskId = null;
  $('#projectName').value = '';
  $('#projectDialog').close();
  await persist();
  render();
}

function openProjectDialog(projectId = null, taskId = null) {
  editingProjectId = projectId;
  projectCreationTaskId = projectId ? null : taskId;
  const project = state.projects.find((item) => item.id === projectId);
  selectedProjectColor = project?.color || COLORS[state.projects.length % COLORS.length];
  $('#projectDialogTitle').textContent = project ? '编辑分类' : '添加分类';
  $('#projectSubmitButton').textContent = project ? '保存修改' : '创建分类';
  $('#projectName').value = project?.name || '';
  $('#deleteProjectButton').hidden = !project || project.id === 'inbox';
  renderColorChoices();
  $('#projectDialog').showModal();
  requestAnimationFrame(() => $('#projectName').focus());
}

async function deleteProject() {
  const project = state.projects.find((item) => item.id === editingProjectId);
  if (!project || project.id === 'inbox') return;
  if (!window.confirm(`删除分类“${project.name}”？其中的任务会移到“未分类”。`)) return;
  state.tasks.forEach((task) => {
    if (task.projectId === project.id) {
      task.projectId = 'inbox';
      task.updatedAt = Date.now();
    }
  });
  state.projects = state.projects.filter((item) => item.id !== project.id);
  state.projectsUpdatedAt = Date.now();
  $('#projectDialog').close();
  editingProjectId = null;
  await persist();
  render();
}

function googleErrorMessage(error) {
  return String(error?.message || error || '未知错误').replace(/^Error invoking remote method '[^']+':\s*/i, '');
}

function googleExternalCalendarItems() {
  return state.tasks.filter((task) => task?.googleCalendarExternal || task?.syncTarget === 'external-calendar');
}

function refreshGoogleCalendarResidueButton() {
  const button = $('#cleanupGoogleCalendarResidue');
  if (!button) return;
  const count = googleExternalCalendarItems().length;
  button.hidden = Boolean(state.settings.googleConnected) || count === 0;
  button.textContent = count > 0 ? `清理 Google 日历遗留（${count}）` : '清理 Google 日历遗留';
}

function renderGoogleStatus(status) {
  const connected = Boolean(status?.connected);
  state.settings.googleConnected = connected;
  $('#googleStatusText').textContent = connected ? '已连接 · Tasks 与 Calendar' : '未连接';
  $('#connectGoogle').textContent = status?.requiresCalendarReauth ? '重新授权' : (connected ? '同步' : '连接');
  $('#disconnectGoogle').hidden = !connected;
  if (!status?.credentialsAvailable) {
    $('#googleNote').textContent = '项目目录中没有找到 credentials.json。';
    $('#connectGoogle').disabled = true;
  } else {
    $('#connectGoogle').disabled = false;
    if (status?.requiresCalendarReauth) {
      $('#googleNote').textContent = '同步多个 Google 日历需要新增权限，请点击“重新授权”。';
    }
  }
  refreshGoogleCalendarResidueButton();
}

function googleConflictEntries() {
  return [
    ...state.tasks.filter((task) => task.googleConflict),
    ...(state.googleDeletedItems || []).filter((item) => item.googleConflict),
  ];
}

function refreshGoogleConflictButton() {
  const button = $('#resolveGoogleConflicts');
  if (!button) return;
  const count = googleConflictEntries().length;
  button.hidden = count === 0;
  button.textContent = '处理同步冲突（' + count + '）';
}

function showGoogleConflict(requestedIndex = 0) {
  if (googleRequestInFlight) return;
  const entries = googleConflictEntries();
  const index = Math.max(0, Math.min(Number.isInteger(requestedIndex) ? requestedIndex : 0, entries.length - 1));
  const entry = entries[index];
  if (!entry) { refreshGoogleConflictButton(); return; }

  const conflict = entry.googleConflict;
  const fieldNames = {
    title: '标题', dueDate: '开始日期', time: '开始时间', endDate: '结束日期', endTime: '结束时间',
    completed: '完成状态', itemType: '类型', eventColor: '颜色', projectId: '分类', reminder: '提醒', order: '排序',
  };
  const fieldText = (conflict.conflictFields || []).map((field) => fieldNames[field] || field).join('、');
  const reasons = {
    'both-modified': fieldText ? 'Luma 和 Google 都修改了' + fieldText + '。' : 'Luma 和 Google 修改了同一内容。',
    'missing-baseline': '这条旧任务尚无安全同步基线，需要确认保留哪一版。',
    'remote-deleted-local-modified': 'Google 已删除这条事项，但 Luma 仍有新的修改。',
    'local-deleted-remote-modified': 'Luma 已删除这条事项，但 Google 端还有新的修改。',
    'schedule-conflict': '双方都修改了日期或时间，合并后无法可靠保持原来的时间安排。',
    'invalid-schedule': '双方修改合并后会形成无效的开始/结束时间。',
  };
  const format = (value) => {
    if (value === null) return '已删除';
    if (conflict.source === 'calendar') {
      const start = (value.dueDate || '无日期') + (value.time ? ' ' + value.time : ' · 全天');
      const end = value.endDate
        ? value.endDate + (value.endTime ? ' ' + value.endTime : '')
        : '';
      return [value.title || '未命名日程', '开始：' + start, end ? '结束：' + end : '', value.itemType === 'todo' ? (value.completed ? '已完成' : '未完成') : '日程'].filter(Boolean).join('\n');
    }
    return [
      value.title || '未命名任务',
      '日期：' + (value.dueDate || '无'),
      value.completed ? '已完成' : '未完成',
    ].join('\n');
  };

  $('#googleConflictPosition').textContent = (index + 1) + ' / ' + entries.length;
  $('#googleConflictPrevious').disabled = index === 0;
  $('#googleConflictNext').disabled = index === entries.length - 1;
  $('#googleConflictPrevious').onclick = () => showGoogleConflict(index - 1);
  $('#googleConflictNext').onclick = () => showGoogleConflict(index + 1);
  $('#googleConflictReason').textContent = reasons[conflict.type] || '双方内容需要确认。';
  $('#googleConflictLocal').value = format(conflict.local ?? null);
  $('#googleConflictRemote').value = format(conflict.remote ?? null);
  $('#googleConflictRemoteLabel').firstChild.textContent = conflict.source === 'calendar' ? 'Google Calendar' : 'Google Tasks';
  $('#googleKeepLocal').textContent = conflict.local === null ? '保留 Luma 删除' : '保留 Luma';
  $('#googleKeepRemote').textContent = conflict.remote === null ? '保留 Google 删除' : '保留 Google';

  let choosing = false;
  const choose = async (choice) => {
    if (choosing || googleRequestInFlight) return;
    choosing = true;
    entry.googleResolution = { choice, detectedAt: conflict.detectedAt };
    try {
      await persist();
      $('#googleConflictDialog').close();
      await syncGoogle();
    } catch (error) {
      $('#googleConflictReason').textContent = '保存选择失败：' + googleErrorMessage(error);
    } finally {
      choosing = false;
    }
  };
  $('#googleKeepLocal').onclick = () => choose('local');
  $('#googleKeepRemote').onclick = () => choose('remote');
  if (!$('#googleConflictDialog').open) $('#googleConflictDialog').showModal();
}

async function refreshGoogleStatus() {
  if (!googleSyncAvailable) return;
  try {
    const status = await window.luma?.googleStatus();
    renderGoogleStatus(status);
    return status;
  } catch (error) {
    renderGoogleStatus({ connected: false, credentialsAvailable: false });
    $('#googleNote').textContent = `无法检查 Google 连接：${googleErrorMessage(error)}`;
    return { connected: false, credentialsAvailable: false };
  }
}

let googleRequestInFlight = false;
async function syncGoogle() {
  if (!googleSyncAvailable) return;
  if (googleRequestInFlight || remindersInFlight) {
    if (remindersInFlight) $('#googleNote').textContent = '提醒事项正在同步，请稍后再同步 Google。';
    return;
  }
  const button = $('#connectGoogle');
  const dispatchedState = structuredClone(state);
  googleRequestInFlight = true;
  button.disabled = true;
  $('#googleNote').textContent = '正在同步，请稍候…';
  try {
    const result = await window.luma?.googleSync(dispatchedState);
    state = normalizeState(LumaGoogleState.mergeResult(dispatchedState, state, result.state));
    state.settings.googleConnected = true;
    await persist();
    render();
    const {
      uploaded = 0,
      downloaded = 0,
      deleted = 0,
      conflicts = 0,
      remoteDeleted = 0,
      failed = 0,
      calendarReadFailed = 0,
      tasksReadFailed = 0,
      duplicatesRemoved = 0,
      duplicatesDeferred = 0,
      externalCalendarDownloaded = 0,
      projectsUploaded = 0,
      projectsDownloaded = 0,
    } = result.summary || {};
    const projectNote = projectsUploaded || projectsDownloaded
      ? `，分类上传 ${projectsUploaded} 组、下载 ${projectsDownloaded} 组`
      : '';
    const calendarNote = externalCalendarDownloaded ? `，其中 Google 日历事件 ${externalCalendarDownloaded} 项` : '';
    const remoteDeleteNote = remoteDeleted ? `，远端删除 ${remoteDeleted} 项` : '';
    const conflictNote = conflicts ? `，冲突 ${conflicts} 项` : '';
    const failedNote = failed ? `，失败 ${failed} 项` : '';
    const readNote = calendarReadFailed || tasksReadFailed
      ? `，读取异常：Calendar ${calendarReadFailed}、Tasks ${tasksReadFailed}`
      : '';
    const duplicateNote = duplicatesRemoved || duplicatesDeferred
      ? `，重复项清理 ${duplicatesRemoved} 项${duplicatesDeferred ? '、保留待确认 ' + duplicatesDeferred + ' 项' : ''}`
      : '';
    $('#googleNote').textContent = `同步完成：任务上传 ${uploaded} 项、下载 ${downloaded} 项、移除 ${deleted} 项${remoteDeleteNote}${conflictNote}${failedNote}${readNote}${duplicateNote}${calendarNote}${projectNote}。`;
  } catch (error) {
    $('#googleNote').textContent = `同步失败：${googleErrorMessage(error)}。请确认 Calendar API 和 Tasks API 均已启用。`;
  } finally {
    googleRequestInFlight = false;
    button.disabled = false;
    refreshGoogleConflictButton();
  }
}

async function connectOrSyncGoogle() {
  if (googleRequestInFlight) return;
  const button = $('#connectGoogle');
  button.disabled = true;
  try {
    let status = await window.luma?.googleStatus();
    if (!status.connected || status.requiresCalendarReauth) {
      $('#googleNote').textContent = '请在浏览器中选择 Google 账号并允许访问…';
      status = await window.luma?.googleConnect();
      status.credentialsAvailable = true;
      renderGoogleStatus(status);
      state.settings.googleConnected = true;
      await persist();
    }
    await syncGoogle();
  } catch (error) {
    $('#googleNote').textContent = `连接失败：${googleErrorMessage(error)}`;
    await refreshGoogleStatus();
  } finally {
    button.disabled = false;
  }
}

function showGoogleDisconnectDialog() {
  if (googleRequestInFlight) return;
  const dialog = $('#googleDisconnectDialog');
  if (!dialog.open) dialog.showModal();
}

async function disconnectGoogle(removeExternalCalendarItems = false) {
  const button = $('#disconnectGoogle');
  const keepButton = $('#googleDisconnectKeep');
  const removeButton = $('#googleDisconnectRemove');
  button.disabled = true;
  keepButton.disabled = true;
  removeButton.disabled = true;
  $('#googleDisconnectDialog').close();
  try {
    const status = await window.luma?.googleDisconnect();
    let removed = 0;
    if (removeExternalCalendarItems && typeof LumaGoogleState !== 'undefined' && LumaGoogleState.removeExternalCalendarItems) {
      const cleanup = LumaGoogleState.removeExternalCalendarItems(state);
      state = normalizeState(cleanup.state);
      removed = Number(cleanup.removed || 0);
    }
    renderGoogleStatus(status);
    state.settings.googleConnected = false;
    await persist();
    render();
    $('#googleNote').textContent = removeExternalCalendarItems
      ? `已断开 Google；已从 Luma 移除 ${removed} 项 Google Calendar 日程，Google 原日历未删除。`
      : '已断开 Google；Google Calendar 日程继续保留在 Luma。';
  } catch (error) {
    $('#googleNote').textContent = `断开失败：${googleErrorMessage(error)}`;
  } finally {
    button.disabled = false;
    keepButton.disabled = false;
    removeButton.disabled = false;
  }
}


async function cleanupGoogleCalendarResidue() {
  const button = $('#cleanupGoogleCalendarResidue');
  button.disabled = true;
  try {
    if (typeof LumaGoogleState === 'undefined' || !LumaGoogleState.removeExternalCalendarItems) {
      throw new Error('当前版本不支持本地遗留清理');
    }
    const cleanup = LumaGoogleState.removeExternalCalendarItems(state);
    state = normalizeState(cleanup.state);
    state.settings.googleConnected = false;
    await persist();
    render();
    refreshGoogleCalendarResidueButton();
    $('#googleNote').textContent = `已从 Luma 清理 ${Number(cleanup.removed || 0)} 项 Google Calendar 遗留；Google 云端未改动。`;
  } catch (error) {
    $('#googleNote').textContent = `清理失败：${googleErrorMessage(error)}`;
  } finally {
    button.disabled = false;
  }
}


let icloudNeedsUnlock = false;
let usingSystemCalendar = false;
let systemCalendarItems = [];
let systemCalendarExtraUrls = [];

function renderSystemCalendarExtras() {
  const host = $('#systemCalendarExtras');
  const list = $('#systemCalendarExtraList');
  const summaryText = $('#systemCalendarExtraSummaryText');
  const dropdown = $('#systemCalendarExtraDropdown');
  if (!host || !list) return;
  const primaryUrl = $('#icloudCalendarSelect')?.value || '';
  const primaryCalendar = usingSystemCalendar && icloudConnectedSession && primaryUrl
    ? systemCalendarItems.find((calendar) => calendar.url === primaryUrl) || null
    : null;
  const others = usingSystemCalendar && icloudConnectedSession && primaryUrl
    ? systemCalendarItems.filter((calendar) => calendar.url !== primaryUrl)
    : [];
  if (!others.length) {
    host.hidden = true;
    if (dropdown) dropdown.open = false;
    if (summaryText) summaryText.textContent = '仅写入日历';
    if (typeof list.replaceChildren === 'function') list.replaceChildren();
    return;
  }
  host.hidden = false;
  const selectedSet = new Set(systemCalendarExtraUrls);
  const selectedOthers = others.filter((calendar) => selectedSet.has(calendar.url));
  if (summaryText) {
    if (selectedOthers.length === 0) summaryText.textContent = '仅写入日历';
    else summaryText.textContent = `已选 ${selectedOthers.length + 1} 个日历`;
  }
  if (typeof document === 'undefined' || typeof document.createElement !== 'function' || typeof list.replaceChildren !== 'function') return;
  const rows = [];
  if (primaryCalendar) {
    const primaryItem = document.createElement('button');
    primaryItem.type = 'button';
    primaryItem.className = 'system-calendar-extra-item is-primary';
    primaryItem.disabled = true;
    primaryItem.setAttribute('role', 'checkbox');
    primaryItem.setAttribute('aria-checked', 'true');
    primaryItem.title = `${primaryCalendar.name || '未命名日历'}（新建写入日历，默认参与同步）`;
    const box = document.createElement('span');
    box.className = 'system-calendar-extra-check';
    box.setAttribute('aria-hidden', 'true');
    box.textContent = '✓';
    const text = document.createElement('span');
    text.className = 'system-calendar-extra-name';
    text.textContent = primaryCalendar.name || '未命名日历';
    const badge = document.createElement('span');
    badge.className = 'system-calendar-extra-badge';
    badge.textContent = '默认';
    if (primaryCalendar.color) {
      const dot = document.createElement('span');
      dot.className = 'system-calendar-extra-dot';
      dot.setAttribute('aria-hidden', 'true');
      dot.style.setProperty('--cal-dot-color', primaryCalendar.color);
      primaryItem.append(box, dot, text, badge);
    } else {
      primaryItem.append(box, text, badge);
    }
    rows.push(primaryItem);
  }
  for (const calendar of others) {
    const checked = selectedSet.has(calendar.url);
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'system-calendar-extra-item';
    item.setAttribute('role', 'checkbox');
    item.setAttribute('aria-checked', String(checked));
    item.title = calendar.name || '未命名日历';
    const box = document.createElement('span');
    box.className = 'system-calendar-extra-check';
    box.setAttribute('aria-hidden', 'true');
    box.textContent = checked ? '✓' : '';
    const text = document.createElement('span');
    text.className = 'system-calendar-extra-name';
    text.textContent = calendar.name || '未命名日历';
    if (calendar.color) {
      const dot = document.createElement('span');
      dot.className = 'system-calendar-extra-dot';
      dot.setAttribute('aria-hidden', 'true');
      dot.style.setProperty('--cal-dot-color', calendar.color);
      item.append(box, dot, text);
    } else {
      item.append(box, text);
    }
    item.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const nextSet = new Set(systemCalendarExtraUrls);
      if (nextSet.has(calendar.url)) nextSet.delete(calendar.url);
      else nextSet.add(calendar.url);
      const nextExtras = others.map((c) => c.url).filter((url) => nextSet.has(url));
      systemCalendarExtraUrls = nextExtras;
      try {
        const updated = await window.luma.systemCalendarSelect({ url: primaryUrl, extraUrls: nextExtras });
        if (updated) renderIcloudStatus(updated);
        scheduleIcloudSync(1200);
      } catch (error) {
        await refreshIcloudStatus();
        $('#icloudNote').textContent = googleErrorMessage(error);
      }
    });
    rows.push(item);
  }
  list.replaceChildren(...rows);
}

function renderIcloudStatus(status) {
  usingSystemCalendar = status?.systemCalendar === true;
  const connected = Boolean(status && status.connected);
  icloudNeedsUnlock = status?.needsUnlock === true;
  const calendars = Array.isArray(status && status.calendars) ? status.calendars : [];
  systemCalendarItems = usingSystemCalendar && connected ? calendars : [];
  systemCalendarExtraUrls = usingSystemCalendar && connected && Array.isArray(status?.extraCalendarUrls)
    ? [...status.extraCalendarUrls]
    : [];
  const credentialPanel = $('#icloudCredentialPanel');
  const calendarPanel = $('#icloudCalendarPanel');
  const calendarSelect = $('#icloudCalendarSelect');
  const connectButton = $('#connectIcloud');

  const systemButton = $('#useSystemCalendar');
  if (systemButton) {
    systemButton.hidden = !(status?.systemAvailable || (usingSystemCalendar && !status.granted));
    systemButton.textContent = usingSystemCalendar ? '重新授权' : '使用系统日历';
  }
  $('#icloudStatusText').textContent = usingSystemCalendar
    ? (connected ? '已连接系统日历' : '日历访问未授权')
    : connected
    ? '已连接'
    : (icloudNeedsUnlock ? '已保存连接' : status?.demo ? '演示模式' : '未连接');

  connectButton.hidden = usingSystemCalendar && !connected;
  connectButton.textContent = connected ? '同步' : icloudNeedsUnlock ? '读取连接' : '连接';
  $('#disconnectIcloud').hidden = !usingSystemCalendar && !connected && !icloudNeedsUnlock;
  $('#disconnectIcloud').textContent = usingSystemCalendar ? '退出系统日历' : '断开';
  credentialPanel.hidden = usingSystemCalendar || connected || icloudNeedsUnlock;
  calendarPanel.hidden = !connected;

  if (icloudNeedsUnlock) {
    connectButton.disabled = false;
    $('#icloudNote').textContent = '';
  } else if (connected) {
    $('#icloudEmail').value = (status && status.email) || '';
    $('#icloudPassword').value = '';

    const currentValue = calendarSelect.value;
    calendarSelect.innerHTML = '<option value="">选择 iCloud 日历…</option>';
    calendars.forEach((calendar) => {
      const option = document.createElement('option');
      option.value = calendar.url;
      option.textContent = calendar.name || '未命名日历';
      calendarSelect.appendChild(option);
    });

    const preferred = (status && status.selectedCalendarUrl) || currentValue || '';
    if (preferred && calendars.some((calendar) => calendar.url === preferred)) {
      calendarSelect.value = preferred;
    }

    connectButton.disabled = false;
    icloudConnectedSession = true;
    $('#icloudNote').textContent = calendarSelect.value ? '' : usingSystemCalendar
      ? (calendars.length ? '请选择主写入日历；下方可勾选同时同步的其他日历。' : '没有可写的系统日历。')
      : '请先选择同步日历。';
  } else if (status && status.demo) {
    icloudConnectedSession = false;
    $('#icloudNote').textContent = '演示模式无法连接 iCloud。';
    connectButton.disabled = true;
    calendarSelect.innerHTML = '<option value="">选择 iCloud 日历…</option>';
  } else {
    icloudConnectedSession = false;
    $('#icloudNote').textContent = '';
    connectButton.disabled = false;
    calendarSelect.innerHTML = '<option value="">选择 iCloud 日历…</option>';
  }
  renderSystemCalendarExtras();
}

async function refreshIcloudStatus() {
  try {
    const status = await window.luma?.icloudStatus();
    renderIcloudStatus(status);
    return status;
  } catch (error) {
    renderIcloudStatus({ connected: false });
    $('#icloudNote').textContent = '无法检查 iCloud 连接：' + googleErrorMessage(error);
    return { connected: false };
  }
}

async function refreshUpdateStatus() {
  const status = $('#updateStatusText');
  if (!status) return;
  try {
    const info = await window.luma?.appVersion();
    if (!info) {
      status.textContent = '无法读取版本';
      return;
    }
    if (info.manualUpdates) {
      $('#checkUpdatesButton').hidden = true;
      status.textContent = `当前 ${info.currentVersion} · 通过安装包更新`;
      return;
    }
    status.textContent = info.downloaded
      ? `当前 ${info.currentVersion} · ${info.downloaded} 已下载`
      : `当前 ${info.currentVersion}`;
  } catch (_) {
    status.textContent = '无法读取版本';
  }
}

async function connectIcloud() {
  const button = $('#connectIcloud');
  const email = $('#icloudEmail').value.trim();
  const password = $('#icloudPassword').value.trim();
  if (!email || !password) {
    $('#icloudNote').textContent = '请先填写 Apple 账户邮箱和 App 专用密码。';
    return;
  }

  button.disabled = true;
  $('#icloudNote').textContent = '正在连接 iCloud 并发现日历…';
  try {
    const status = await window.luma?.icloudConnect({ email, password });
    renderIcloudStatus(status);
    await window.LumaExtensions.refreshSettings();
  } catch (error) {
    $('#icloudPassword').value = '';
    $('#icloudNote').textContent = '连接失败：' + googleErrorMessage(error);
  } finally {
    button.disabled = false;
  }
}

function icloudConflictEntries() {
  const checkingTodoMirrors = !state.settings?.appleReminders?.enabled;
  return [
    ...state.tasks.filter((task) => (checkingTodoMirrors || task.itemType === 'event')
      && !task.appleReminder && Boolean(task.icloudCalendarUrl) && task.icloudConflict),
    ...(state.icloudDeletedItems || []).filter((item) => (checkingTodoMirrors || item.itemType === 'event')
      && !item.task?.appleReminder && Boolean(item.calendarUrl) && item.icloudConflict),
  ];
}

function refreshIcloudConflictButton() {
  const resolveCalLabel = (item) => {
    const direct = String(item?.icloudCalendarName || item?.calendarName || item?.task?.icloudCalendarName || '').trim();
    if (direct) return direct;
    const targetUrl = String(item?.icloudCalendarUrl || item?.calendarUrl || '');
    if (!targetUrl) return '';
    const option = [...($('#icloudCalendarSelect')?.options || [])].find((opt) => opt.value === targetUrl);
    return option ? String(option.textContent || '').trim() : '';
  };
  const selectedUrl = $('#icloudCalendarSelect')?.value || '';
  const count = icloudConflictEntries().length;
  const button = $('#resolveIcloudConflicts');
  button.hidden = count === 0;
  button.textContent = '处理同步冲突（' + count + '）';
  const failures = [
    ...state.tasks.filter((task) => Boolean(task.icloudCalendarUrl) && task.icloudSyncError),
    ...(state.icloudDeletedItems || []).filter((item) => Boolean(item.calendarUrl) && item.icloudSyncError),
  ];
  $('#icloudFailures').hidden = failures.length === 0;
  $('#icloudFailureList').replaceChildren(...failures.map((item) => {
    const row = document.createElement('li');
    const itemUrl = String(item?.icloudCalendarUrl || item?.calendarUrl || '');
    const calLabel = itemUrl && itemUrl !== selectedUrl ? resolveCalLabel(item) : '';
    const prefix = calLabel ? `[${calLabel}] ` : '';
    row.textContent = prefix + (item.title || item.task?.title || '已删除事项') + (item.href ? '（待同步删除）' : '') + '：' + item.icloudSyncError;
    return row;
  }));
}

function showIcloudConflict(requestedIndex = 0) {
  if (icloudRequestInFlight) return;
  const entries = icloudConflictEntries();
  const index = Math.max(0, Math.min(Number.isInteger(requestedIndex) ? requestedIndex : 0, entries.length - 1));
  const entry = entries[index];
  if (!entry) { refreshIcloudConflictButton(); return; }
  $('#icloudConflictPosition').textContent = (index + 1) + ' / ' + entries.length;
  $('#icloudConflictPrevious').disabled = index === 0;
  $('#icloudConflictNext').disabled = index === entries.length - 1;
  $('#icloudConflictPrevious').onclick = () => showIcloudConflict(index - 1);
  $('#icloudConflictNext').onclick = () => showIcloudConflict(index + 1);
  const conflict = entry.icloudConflict;
  const selectedUrl = $('#icloudCalendarSelect')?.value || '';
  const entryUrl = String(entry?.icloudCalendarUrl || entry?.calendarUrl || '');
  const directCal = String(entry?.icloudCalendarName || entry?.calendarName || entry?.task?.icloudCalendarName || '').trim();
  const optionCal = !directCal && entryUrl
    ? String(([...($('#icloudCalendarSelect')?.options || [])].find((opt) => opt.value === entryUrl)?.textContent) || '').trim()
    : '';
  const calLabel = (entryUrl && entryUrl !== selectedUrl) ? (directCal || optionCal) : '';
  const calPrefix = calLabel ? `【日历：${calLabel}】` : '';
  const reasons = {
    'both-modified': '双方修改了相同内容。',
    'missing-baseline': '这条旧事项尚无同步基线，无法安全判断修改来自哪一边。',
    'local-deleted-remote-modified': 'Luma 已删除，Apple 仍有修改后的内容。',
    'delete-version-changed': 'Luma 待删除事项在 Apple 端版本已变化，请确认是否继续删除或恢复。',
    'remote-deleted': 'Apple 中已找不到这条事项，本地记录已保留。请确认是否保留本地内容，或从本地移除。',
    'remote-deleted-local-modified': 'Apple 已删除或已取消，Luma 内容有修改或尚无同步基线。',
    'schedule-conflict': '双方日期和时间修改相互关联，需要选择完整版本。',
    'invalid-schedule': '合并后的日期和时间无效，请选择有效版本或先编辑事项。',
    'missing-etag': 'Apple 未返回可用于安全写入的版本信息，请稍后重试同步。',
    'remote-changing': '重试期间 Apple 内容仍在变化。',
    'write-unconfirmed': '写入后读到的 Apple 内容有变化。',
  };
  const format = (value) => value === null ? '已删除'
    : [value.title, '开始：' + value.dueDate + (value.time ? ' ' + value.time : ' · 全天'),
      value.endDate ? '结束：' + value.endDate + (value.endTime ? ' ' + value.endTime : '') : '',
      entry.itemType === 'todo' ? (value.completed ? '已完成' : '未完成') : '',
      value.eventColor ? '颜色：' + value.eventColor : '',
      value.notes ? '备注：' + value.notes : ''].filter(Boolean).join('\n');
  $('#icloudConflictReason').textContent = calPrefix + (reasons[conflict.type] || '双方内容需要确认。');
  $('#icloudConflictLocal').value = format(conflict.local ?? null);
  $('#icloudConflictRemote').value = format(conflict.remote ?? null);
  $('#icloudKeepLocal').textContent = conflict.local === null ? '保留 Luma 删除' : '保留 Luma';
  $('#icloudKeepRemote').textContent = conflict.remote === null ? '从本地移除这条记录' : '保留 Apple';
  // Older queue entries do not contain enough information to restore the task.
  $('#icloudKeepRemote').disabled = Boolean(entry.href && !entry.task && conflict.remote);
  if ($('#icloudKeepRemote').disabled) $('#icloudConflictReason').textContent += ' 旧删除记录没有本地副本，暂不能在这里恢复。';
  let choosing = false;
  const choose = async (choice) => {
    if (choosing || icloudRequestInFlight) return;
    choosing = true;
    entry.icloudResolution = { choice, detectedAt: conflict.detectedAt };
    try {
      await persist();
      $('#icloudConflictDialog').close();
      await syncIcloud();
    } catch (error) {
      $('#icloudConflictReason').textContent = '保存选择失败：' + googleErrorMessage(error);
    } finally { choosing = false; }
  };
  $('#icloudKeepLocal').onclick = () => choose('local');
  $('#icloudKeepRemote').onclick = () => choose('remote');
  if (!$('#icloudConflictDialog').open) $('#icloudConflictDialog').showModal();
}

let icloudConnectedSession = false;
let icloudRequestInFlight = false;
let icloudSyncTimer = null;
let icloudSyncPending = false;
let lastIcloudSyncAt = 0;
let lastIcloudUnreadableItems = [];

function renderIcloudSkippedItems(items = lastIcloudUnreadableItems) {
  lastIcloudUnreadableItems = Array.isArray(items) ? items : [];
  const details = $('#icloudSkipped');
  const summaryEl = $('#icloudSkippedSummary');
  const listEl = $('#icloudSkippedList');
  if (!details || !listEl) return;
  if (!lastIcloudUnreadableItems.length) {
    details.hidden = true;
    details.open = false;
    if (typeof listEl.replaceChildren === 'function') listEl.replaceChildren();
    return;
  }
  details.hidden = false;
  if (summaryEl) summaryEl.textContent = `查看跳过事项明细（${lastIcloudUnreadableItems.length}）`;
  if (typeof document === 'undefined' || typeof document.createElement !== 'function' || typeof listEl.replaceChildren !== 'function') return;
  const grouped = new Map();
  for (const item of lastIcloudUnreadableItems) {
    const calName = String(item?.calendarName || '').trim();
    const rawHref = String(item?.href || '').trim();
    let hrefTail = '';
    if (rawHref) {
      try { hrefTail = decodeURIComponent(rawHref.split('/').pop() || ''); }
      catch { hrefTail = rawHref.split('/').pop() || ''; }
    }
    const title = String(item?.title || '').trim() || String(item?.uid || '').trim() || hrefTail || '未命名日程';
    const reason = String(item?.reason || '').trim() || 'Apple 暂无法读取';
    const key = `${calName}\0${title}\0${reason}`;
    const existing = grouped.get(key);
    if (existing) existing.count += 1;
    else grouped.set(key, { calName, title, reason, count: 1 });
  }
  listEl.replaceChildren(...[...grouped.values()].map(({ calName, title, reason, count }) => {
    const row = document.createElement('li');
    const repeatSuffix = count > 1 ? `（×${count}）` : '';
    row.textContent = (calName ? `[${calName}] ` : '') + `${title}${repeatSuffix}：${reason}`;
    return row;
  }));
}

function scheduleIcloudSync(delay = 2500) {
  const locked = typeof icloudNeedsUnlock !== 'undefined' && icloudNeedsUnlock;
  if (!icloudConnectedSession || locked || !$('#icloudCalendarSelect')?.value) return;
  if (icloudRequestInFlight) {
    icloudSyncPending = true;
    return;
  }
  if (typeof clearTimeout === 'function') clearTimeout(icloudSyncTimer);
  if (typeof setTimeout === 'function') {
    icloudSyncTimer = setTimeout(() => {
      icloudSyncTimer = null;
      void syncIcloud({ manual: false });
    }, delay);
  }
}

async function syncIcloud({ manual = true } = {}) {
  if (icloudRequestInFlight) return;
  const googleBusy = typeof googleRequestInFlight !== 'undefined' && googleRequestInFlight;
  if (remindersInFlight || googleBusy) {
    if (manual) $('#icloudNote').textContent = '另一项同步正在进行，完成后将自动同步 iCloud 日历…';
    scheduleIcloudSync(2500);
    return;
  }
  const button = $('#connectIcloud');
  const calendarUrl = $('#icloudCalendarSelect').value;
  if (!calendarUrl) {
    if (manual) $('#icloudNote').textContent = '请先选择要写入的 iCloud 日历。';
    return;
  }

  icloudRequestInFlight = true;
  if (typeof clearTimeout === 'function') clearTimeout(icloudSyncTimer);
  const dispatchedState = structuredClone(state);
  button.disabled = true;
  $('#resolveIcloudConflicts').disabled = true;
  if (manual) $('#icloudNote').textContent = '正在同步 iCloud 日历…';
  try {
    const result = await window.luma?.icloudSync({ state: dispatchedState, calendarUrl });
    state = normalizeState(LumaIcloudState.mergeResult(dispatchedState, state, result.state));
    lastIcloudSyncAt = Date.now();
    await persist({ scheduleIcloud: false });
    render();
    const summary = result.summary || {};
    renderIcloudSkippedItems(Array.isArray(summary.unreadableItems) ? summary.unreadableItems : []);
    const calendarCountNote = summary.syncedCalendars > 1 ? `（${summary.syncedCalendars} 个日历）` : '';
    const macEnv = typeof isMac !== 'undefined' && isMac;
    const mirrorTail = !macEnv && summary.mirroredTodos ? ` · 待办镜像 ${summary.mirroredTodos} 项` : '';
    const downloaded = summary.downloaded || 0;
    const uploaded = (summary.created || 0) + (summary.updated || 0);
    const deleted = summary.deleted || 0;
    const remoteDeleted = summary.remoteDeleted || 0;
    const changedCount = downloaded + uploaded + deleted + remoteDeleted;
    if (manual || changedCount || summary.failed || summary.conflicts || summary.unreadable) {
      const changeParts = [];
      if (downloaded) changeParts.push(`下载 ${downloaded}`);
      if (uploaded) changeParts.push(`上传 ${uploaded}`);
      if (deleted) changeParts.push(`本地移除 ${deleted}`);
      if (remoteDeleted) changeParts.push(`远端删除 ${remoteDeleted}`);
      const mainLine = changeParts.length
        ? `已同步${calendarCountNote} · ${changeParts.join(' · ')} · 共 ${summary.syncedEvents || 0} 项${mirrorTail}`
        : `已是最新${calendarCountNote} · 共 ${summary.syncedEvents || 0} 项${mirrorTail}`;
      const warnParts = [];
      if (summary.conflicts) warnParts.push(`冲突 ${summary.conflicts} 项待处理`);
      if (summary.failed) warnParts.push(`失败 ${summary.failed} 项`);
      if (summary.unreadable) warnParts.push(`跳过 ${summary.unreadable} 项（Apple 暂无法读取）`);
      const noteEl = $('#icloudNote');
      if (warnParts.length && typeof document !== 'undefined' && typeof document.createElement === 'function' && typeof noteEl.replaceChildren === 'function') {
        const mainSpan = document.createElement('span');
        mainSpan.className = 'sync-note-main';
        mainSpan.textContent = mainLine;
        const warnSpan = document.createElement('span');
        warnSpan.className = 'sync-note-warn';
        warnSpan.textContent = warnParts.join(' · ');
        noteEl.replaceChildren(mainSpan, warnSpan);
      } else {
        noteEl.textContent = warnParts.length ? `${mainLine}\n${warnParts.join(' · ')}` : mainLine;
      }
    }
    await window.LumaExtensions?.refreshSettings?.(result.extensions || {});
  } catch (error) {
    $('#icloudNote').textContent = '同步失败：' + googleErrorMessage(error);
  } finally {
    icloudRequestInFlight = false;
    button.disabled = false;
    $('#resolveIcloudConflicts').disabled = false;
    refreshIcloudConflictButton();
    if (icloudSyncPending) {
      icloudSyncPending = false;
      scheduleIcloudSync(1800);
    }
  }
}

async function connectOrSyncIcloud() {
  if (icloudNeedsUnlock) {
    const button = $('#connectIcloud');
    button.disabled = true;
    try {
      const status = await window.luma.icloudStatus(true);
      renderIcloudStatus(status);
      refreshIcloudConflictButton();
      if (status.connected) {
        await window.LumaExtensions.refreshSettings();
        if ($('#icloudCalendarSelect').value) await syncIcloud({ manual: true });
      } else if (status.needsUnlock) {
        $('#icloudNote').textContent = '无法读取连接。请允许 Luma 访问登录钥匙串，再重试。';
      }
    } catch (error) {
      $('#icloudNote').textContent = '读取连接失败：' + googleErrorMessage(error);
    } finally {
      button.disabled = false;
    }
    return;
  }
  const status = await window.luma?.icloudStatus();
  if (status && status.connected) {
    await syncIcloud({ manual: true });
    return;
  }
  await connectIcloud();
}

async function disconnectIcloud() {
  const button = $('#disconnectIcloud');
  button.disabled = true;
  try {
    const status = await window.luma?.icloudDisconnect();
    renderIcloudStatus(status);
    renderIcloudSkippedItems([]);
    $('#icloudEmail').value = '';
    $('#icloudPassword').value = '';
    $('#icloudNote').textContent = '已断开 iCloud；Luma 本地日程不会被删除。';
    await window.LumaExtensions.refreshSettings();
  } catch (error) {
    $('#icloudNote').textContent = '断开失败：' + googleErrorMessage(error);
  } finally {
    button.disabled = false;
  }
}

function isTextEditor(element) {
  return element?.isContentEditable || element instanceof HTMLTextAreaElement
    || (element instanceof HTMLInputElement && /^(text|search|email|url|tel|password|number)$/.test(element.type));
}

function clearTextSelection() {
  const field = document.activeElement;
  if (isTextEditor(field) && typeof field.selectionStart === 'number' && field.selectionStart !== field.selectionEnd) {
    field.setSelectionRange(field.selectionEnd, field.selectionEnd);
    return true;
  }
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed) return false;
  selection.removeAllRanges();
  return true;
}

function bindEvents() {
  if (isMac) {
    LumaProjectListDrag.bind($('#projectGroups'), { reorderTask, moveTaskToProject, reorderProject, moveTaskToDate });
  }
  document.addEventListener('pointerdown', (event) => {
    if (!isTextEditor(event.target)) clearTextSelection();
    // Pin owns its own WorkerW detach/topmost transition; resize handles own
    // pointer capture. Running generic activation here can race either gesture.
    if (event.target.closest('#pinWindowButton, .resize-handle')) return;
    window.luma?.activate();
  }, { capture: true });
  document.addEventListener('selectionchange', () => {
    if (isTextEditor(document.activeElement)) return;
    const selection = document.getSelection();
    if (selection && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode($('#app'))) {
      selection.removeAllRanges();
    }
  });
  document.addEventListener('pointerdown', (event) => {
    if (!activeQuickProjectId || event.target.closest('.project-quick-add, .project-add-task')) return;
    dismissEmptyProjectQuickAdd();
  });
  bindPanelSplitter();
  let activeResize = null;
  const endWindowResize = () => {
    if (!activeResize) return;
    const { handle, pointerId } = activeResize;
    activeResize = null;
    try {
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
    } catch {}
    window.luma?.resizeEnd();
  };
  document.querySelectorAll('.resize-handle').forEach((handle) => {
    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      activeResize = { handle, pointerId: event.pointerId };
      try { handle.setPointerCapture(event.pointerId); } catch {}
      window.luma?.resizeStart(handle.dataset.edge);
    });
  });
  window.addEventListener('pointermove', (event) => {
    if (!activeResize || event.pointerId !== activeResize.pointerId) return;
    window.luma?.resizeMove();
  });
  window.addEventListener('pointerup', (event) => {
    if (!activeResize || event.pointerId !== activeResize.pointerId) return;
    endWindowResize();
  });
  window.addEventListener('pointercancel', (event) => {
    if (!activeResize || event.pointerId !== activeResize.pointerId) return;
    endWindowResize();
  });
  window.addEventListener('blur', endWindowResize);
  $('#addTask')?.addEventListener('click', addTask);
  $('#quickInput').addEventListener('keydown', (event) => { if (event.key === 'Enter') addTask(); });
  $('#dateSummary').addEventListener('click', () => toggleExpanded());
  $('#widgetModeButton')?.addEventListener('click', () => setWidgetMode(!widgetMode));
  $('#widgetLayoutToggle')?.addEventListener('click', () => { void toggleWidgetLayout(); });
  $('#widgetExitButton')?.addEventListener('click', () => setWidgetMode(false));
  ['#widgetQuickInput', '#widgetCalQuickInput', '#widgetLlQuickInput'].forEach((selector) => {
    $(selector)?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        addTaskToProject('inbox', event.currentTarget);
      }
    });
  });
  window.luma?.onToggleWidgetMode?.(() => { void setWidgetMode(!widgetMode); });
  $('#pinWindowButton').addEventListener('click', toggleAlwaysOnTop);
  ['#hideButton', '#macHideButton', '#calendarHideButton'].forEach((selector) => {
    $(selector)?.addEventListener('click', () => window.luma?.hide());
  });
  $('#prevMonth').addEventListener('click', () => changeCalendarMonth(-1));
  $('#nextMonth').addEventListener('click', () => changeCalendarMonth(1));
  $('#todayMonth').addEventListener('click', goToCurrentCalendarMonth);
  $('#closeCalendarDetail').addEventListener('click', closeCalendarDetail);
  $('#backCalendarDetail').addEventListener('click', () => {
    editingCalendarEventId = null;
    closeTimePickers();
    setCalendarDetailView('detail');
    renderCalendarDetail();
  });

  document.addEventListener('pointermove', (event) => {
    if (calendarEventResizeState && event.pointerId === calendarEventResizeState.pointerId) {
      updateCalendarEventResize(event);
    }
  });
  document.addEventListener('pointerup', (event) => {
    if (calendarEventResizeState && event.pointerId === calendarEventResizeState.pointerId) {
      finishCalendarEventResize(false);
    }
  });
  document.addEventListener('pointercancel', (event) => {
    if (calendarEventResizeState && event.pointerId === calendarEventResizeState.pointerId) {
      finishCalendarEventResize(true);
    }
  });
  window.addEventListener('blur', () => {
    if (calendarEventResizeState) finishCalendarEventResize(true);
  });

  document.addEventListener('pointerdown', (event) => {
    if (!calendarDetailDate) return;
    if (event.target.closest('#calendarDetail')) return;
    if (event.target.closest('#calendarHideButton')) return;
    if (event.target.closest('.calendar-day')) return;
    if (event.target.closest('.month-controls')) return;
    if (event.target.closest('#dateSummary')) return;
    if (!event.target.closest('#calendarPanel')) return;
    closeCalendarDetail();
  }, { capture: true });
  $('#addCalendarItem').addEventListener('click', () => {
    if (calendarDetailDate) openCalendarTaskDialog(calendarDetailDate);
  });
  window.luma?.onLuckyDayCalendarDraft?.(async (draft) => {
    if (calendarDetailDate && calendarDetailViewMode === 'editor'
      && !window.confirm('当前事项仍在编辑。要放弃当前编辑并打开吉课日程吗？')) return;
    if (!expanded) await toggleExpanded(true);
    openCalendarTaskDialog(draft.dateKey, 'event', null, draft);
  });

  $('#calendarPanel').addEventListener('wheel', (event) => {
    if (event.target.closest('#calendarDetail')) return;
    if (!expanded || event.ctrlKey || event.shiftKey || document.querySelector('dialog[open]')) return;
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;

    const delta = event.deltaMode === 1
      ? event.deltaY * 16
      : event.deltaMode === 2
        ? event.deltaY * window.innerHeight
        : event.deltaY;
    if (Math.abs(delta) < 1) return;

    event.preventDefault();

    const now = performance.now();
    if (now < calendarWheelLockedUntil) return;

    calendarWheelDelta += delta;
    if (calendarWheelResetTimer) clearTimeout(calendarWheelResetTimer);
    calendarWheelResetTimer = setTimeout(() => {
      calendarWheelDelta = 0;
      calendarWheelResetTimer = null;
    }, 180);

    if (Math.abs(calendarWheelDelta) < 90) return;

    const direction = calendarWheelDelta > 0 ? 1 : -1;
    calendarWheelDelta = 0;
    calendarWheelLockedUntil = now + 300;
    changeCalendarMonth(direction);
  }, { passive: false });
  $('#newProjectButton').addEventListener('click', () => openProjectDialog());
  $('#cancelProjectButton').addEventListener('click', () => $('#projectDialog').close());
  $('#deleteProjectButton').addEventListener('click', deleteProject);
  $('#projectForm').addEventListener('submit', saveProject);
  $('#cancelScheduleButton').addEventListener('click', () => $('#scheduleDialog').close());
  $('#clearScheduleButton').addEventListener('click', clearTaskSchedule);
  $('#scheduleForm').addEventListener('submit', saveTaskSchedule);
  $('#cancelCalendarTaskButton').addEventListener('click', closeCalendarDetail);
  $('#deleteCalendarEventButton').addEventListener('click', deleteEditingCalendarEvent);
  $('#calendarTaskForm').addEventListener('submit', createCalendarTask);
  $('#calendarModeTodo').addEventListener('click', () => setCalendarItemMode('todo'));
  $('#calendarModeEvent').addEventListener('click', () => setCalendarItemMode('event'));
  $('#closeTaskMenu').addEventListener('click', closeTaskMenu);
  $('#taskScheduleAction').addEventListener('click', () => {
    const taskId = activeTaskMenuId;
    closeTaskMenu();
    if (taskId) editTaskSchedule(taskId);
  });
  $('#taskNewProjectAction').addEventListener('click', () => {
    const taskId = activeTaskMenuId;
    closeTaskMenu();
    openProjectDialog(null, taskId);
  });
  $('#taskCalendarAction').addEventListener('click', toggleTaskCalendar);
  $('#taskConvertEventAction').addEventListener('click', () => {
    const taskId = activeTaskMenuId;
    if (taskId) convertTaskToCalendarEvent(taskId);
  });
  $('#taskDeleteAction').addEventListener('click', () => {
    const taskId = activeTaskMenuId;
    closeTaskMenu();
    if (taskId) deleteTask(taskId);
  });
  $('#projectCompletedAction')?.addEventListener('click', async () => {
    const projectId = activeProjectMenuId;
    closeProjectMenu();
    if (!projectId) return;
    if (expandedCompleted.has(projectId)) {
      expandedCompleted.delete(projectId);
    } else {
      expandedCompleted.add(projectId);
      if (collapsedProjects.delete(projectId)) {
        state.settings.collapsedProjectIds = [...collapsedProjects];
        await persist({ scheduleReminders: false, scheduleIcloud: false });
      }
    }
    renderProjects();
  });
  if (projectNotesAvailable) {
    $('#projectNotesAction').hidden = false;
    window.luma.onProjectNoteLinks(links => {
      linkedProjectNotes = new Set(links);
      renderProjects();
    });
    let appearanceFrame;
    const trackNote = () => {
      if (appearanceFrame) return;
      appearanceFrame = requestAnimationFrame(() => {
        appearanceFrame = null;
        window.luma.trackProjectNote(projectNoteAnchor(), projectNoteAppearance()).catch(() => {});
      });
    };
    new ResizeObserver(trackNote).observe($('.todo-panel'));
    new MutationObserver(trackNote).observe(document.documentElement, {
      attributeFilter: ['style', 'data-theme', 'data-palette'],
    });
  }
  $('#projectNotesAction')?.addEventListener('click', () => {
    const projectId = activeProjectMenuId;
    closeProjectMenu();
    if (projectNotesAvailable && projectId) void openProjectNote(projectId, true);
  });
  $('#projectEditAction')?.addEventListener('click', () => {
    const projectId = activeProjectMenuId;
    closeProjectMenu();
    if (projectId) openProjectDialog(projectId);
  });
  document.addEventListener('click', (event) => {
    if (!$('#taskMenu').classList.contains('hidden') && !$('#taskMenu').contains(event.target) && !event.target.closest('.task-more')) closeTaskMenu();
    const projectMenu = $('#projectMenu');
    if (projectMenu && !projectMenu.classList.contains('hidden') && !projectMenu.contains(event.target) && !event.target.closest('.project-more')) closeProjectMenu();
    const extraDropdown = $('#systemCalendarExtraDropdown');
    if (extraDropdown?.open && !extraDropdown.contains(event.target)) extraDropdown.open = false;
  });

  document.querySelectorAll('[data-reminder]').forEach((button) => button.addEventListener('click', async () => {
    const task = state.tasks.find((item) => item.id === pendingReminderTaskId);
    if (task) task.reminder = button.dataset.reminder === 'none' ? null : Number(button.dataset.reminder);
    pendingReminderTaskId = null;
    $('#reminderPopover').classList.add('hidden');
    await persist();
    render();
  }));

  const settingsDialog = $('#settingsDialog');
  let settingsCloseTimer = null;
  const closeSettingsDialog = () => {
    if (!settingsDialog.open || settingsDialog.classList.contains('closing')) return;
    settingsDialog.classList.add('closing');
    settingsCloseTimer = setTimeout(() => {
      if (settingsDialog.open) settingsDialog.close();
      settingsDialog.classList.remove('closing');
      settingsCloseTimer = null;
    }, 150);
  };
  const SETTINGS_BASE_WIDTH = 296;
  const SETTINGS_BASE_HEIGHT = 560;
  const SETTINGS_MIN_SCALE = 0.64;
  const positionSettingsDialog = () => {
    if (!settingsDialog.open) return;
    const anchor = $('#settingsButton').getBoundingClientRect();
    const availW = Math.max(190, Math.min(window.innerWidth - 32, window.innerWidth * 0.84));
    const availH = Math.max(220, window.innerHeight - Math.max(24, anchor.bottom + 17));
    const scale = Math.max(
      SETTINGS_MIN_SCALE,
      Math.min(1, availW / SETTINGS_BASE_WIDTH, availH / SETTINGS_BASE_HEIGHT)
    );
    const scaleValue = scale.toFixed(4);
    if (settingsDialog.style.getPropertyValue('--settings-scale') !== scaleValue) {
      settingsDialog.style.setProperty('--settings-scale', scaleValue);
    }
    // Use layout dimensions here. getBoundingClientRect() includes the opening
    // scale transform, which made the first position a few pixels different
    // from later clicks after the animation had finished.
    const width = settingsDialog.offsetWidth;
    const height = settingsDialog.offsetHeight;
    const left = Math.max(10, Math.min(anchor.right - width, window.innerWidth - width - 10));
    const top = Math.max(10, Math.min(anchor.bottom + 7, window.innerHeight - height - 10));
    settingsDialog.style.left = `${Math.round(left)}px`;
    settingsDialog.style.top = `${Math.round(top)}px`;
  };
  new ResizeObserver(positionSettingsDialog).observe(settingsDialog);
  window.addEventListener('resize', positionSettingsDialog);
  const openSettingsDialog = () => {
    if (settingsCloseTimer) clearTimeout(settingsCloseTimer);
    settingsCloseTimer = null;
    settingsDialog.classList.remove('closing');
    if (!settingsDialog.open) settingsDialog.show();
    positionSettingsDialog();
    requestAnimationFrame(positionSettingsDialog);
  };

  $('#settingsButton').addEventListener('click', async () => {
    $('#autoStartToggle').checked = await window.luma?.getAutoStart();
    $('#lightModeToggle').checked = Boolean(state.settings.lightMode);
    const widgetToggle = $('#widgetModeToggle');
    if (widgetToggle) widgetToggle.checked = Boolean(widgetMode);
    applyLifeLogEnabled(state.settings.lifeLogEnabled);
    applyPanelOpacity(state.settings.panelOpacity);
    applyFontSize(state.settings.fontSize);
    openSettingsDialog();
    await Promise.all([refreshGoogleStatus(), refreshIcloudStatus(), refreshUpdateStatus(), refreshPrivateExtensionStatus(), refreshReminderSettings().catch(console.warn)]);
  });
  $('#checkUpdatesButton').addEventListener('click', async () => {
    const button = $('#checkUpdatesButton');
    const status = $('#updateStatusText');
    if (!window.luma?.checkUpdates) {
      status.textContent = '当前环境不支持检查更新';
      return;
    }
    button.disabled = true;
    status.textContent = '正在检查…';
    try {
      const result = await window.luma.checkUpdates();
      status.textContent = result?.message || `当前 ${result?.currentVersion || ''}`.trim();
    } catch (error) {
      status.textContent = error?.message || '检查失败';
    } finally {
      button.disabled = false;
    }
  });
  $('#closeSettingsButton').addEventListener('click', closeSettingsDialog);
  settingsDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeSettingsDialog();
  });
  document.addEventListener('pointerdown', (event) => {
    if (!settingsDialog.open || settingsDialog.classList.contains('closing')) return;
    if (settingsDialog.contains(event.target) || event.target.closest('#settingsButton')) return;
    // Sync conflict dialogs are launched from Settings. Interacting with them
    // must not dismiss the Settings panel underneath.
    if (event.target.closest('#icloudConflictDialog') || event.target.closest('#googleConflictDialog') || event.target.closest('#googleDisconnectDialog')) return;
    closeSettingsDialog();
  });
  settingsDialog.addEventListener('close', () => {
    if (settingsCloseTimer) clearTimeout(settingsCloseTimer);
    settingsCloseTimer = null;
    settingsDialog.classList.remove('closing');
  });
  $('#opacitySlider').addEventListener('input', (event) => {
    state.settings.panelOpacity = applyPanelOpacity(event.target.value);
    schedulePanelOpacitySave();
  });
  $('#opacitySlider').addEventListener('change', flushPanelOpacitySave);
  const stepFontSize = async (delta) => {
    const next = applyFontSize((state.settings.fontSize ?? 2) + delta);
    if (next === state.settings.fontSize) return;
    state.settings.fontSize = next;
    await persist({ scheduleReminders: false, scheduleIcloud: false });
  };
  $('#fontSizeSlider')?.addEventListener('input', (event) => {
    state.settings.fontSize = applyFontSize(event.target.value);
    schedulePanelOpacitySave();
  });
  $('#fontSizeSlider')?.addEventListener('change', flushPanelOpacitySave);
  $('#fontSizeDown')?.addEventListener('click', () => { void stepFontSize(-1); });
  $('#fontSizeUp')?.addEventListener('click', () => { void stepFontSize(1); });
  $('#lightModeToggle').addEventListener('change', async (event) => {
    state.settings.lightMode = applyColorMode(event.target.checked);
    await persist();
  });
  $('#widgetModeToggle')?.addEventListener('change', async (event) => {
    await setWidgetMode(event.target.checked);
  });
  $('#lifeLogEnabledToggle')?.addEventListener('change', async (event) => {
    state.settings.lifeLogEnabled = applyLifeLogEnabled(event.target.checked);
    await persist({ scheduleReminders: false, scheduleIcloud: false });
  });
  $('#autoStartToggle').addEventListener('change', async (event) => {
    const actual = await window.luma?.setAutoStart(event.target.checked);
    event.target.checked = Boolean(actual);
    state.settings.autoStart = Boolean(actual);
    await persist();
  });
  $('#exportButton').addEventListener('click', async () => {
    const success = await window.luma?.exportData(state);
    if (success) $('#exportButton').textContent = '已导出 ✓';
    setTimeout(() => { $('#exportButton').textContent = '导出待办备份'; }, 1800);
  });
  window.LumaExtensions.configure({
    date:()=>calendarDetailDate,
    selectDate:key=>openCalendarDetail(key),
    status:renderPrivateExtensionStatus,
    refresh:()=>{renderCalendar();window.LumaWeekView?.refresh?.();},
    anchorRect:()=>calendarDetailAnchorRect({ ensurePositioned: true }),
    context:dateKey=>({firstTime:state.tasks.filter(task=>!task.completed && task.time && (isCalendarEvent(task)?eventCoversDate(task,dateKey):task.dueDate===dateKey)).sort((a,b)=>a.time.localeCompare(b.time))[0]?.time || ''})
  });
  $('#activatePrivateExtension').addEventListener('click',activatePrivateExtension);
  $('#installPrivateExtension').addEventListener('click',installPrivateExtension);
  if (googleSyncAvailable) {
    $('#connectGoogle').addEventListener('click', connectOrSyncGoogle);
    $('#disconnectGoogle').addEventListener('click', showGoogleDisconnectDialog);
    $('#googleDisconnectKeep').addEventListener('click', () => disconnectGoogle(false));
    $('#googleDisconnectRemove').addEventListener('click', () => disconnectGoogle(true));
    $('#cleanupGoogleCalendarResidue').addEventListener('click', cleanupGoogleCalendarResidue);
    $('#resolveGoogleConflicts').addEventListener('click', showGoogleConflict);
  }
  $('#useSystemCalendar')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      renderIcloudStatus(await window.luma.systemCalendarConnect());
    } catch (error) { $('#icloudNote').textContent = googleErrorMessage(error); }
    finally { button.disabled = false; }
  });
  $('#connectIcloud').addEventListener('click', connectOrSyncIcloud);
  $('#disconnectIcloud').addEventListener('click', disconnectIcloud);
  $('#resolveIcloudConflicts').addEventListener('click', showIcloudConflict);
  $('#icloudCalendarSelect').addEventListener('change', async (event) => {
    if (usingSystemCalendar) {
      const nextPrimary = event.target.value;
      const nextExtras = systemCalendarExtraUrls.filter((u) => u !== nextPrimary);
      try {
        const updated = await window.luma.systemCalendarSelect({ url: nextPrimary, extraUrls: nextExtras });
        if (updated) renderIcloudStatus(updated);
        if (nextPrimary) scheduleIcloudSync(1200);
      } catch (error) { await refreshIcloudStatus(); $('#icloudNote').textContent = googleErrorMessage(error); return; }
    }
    if (!icloudRequestInFlight) $('#icloudNote').textContent = event.target.value ? '' : '请先选择同步日历。';
    refreshIcloudConflictButton();
  });
  window.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && !event.altKey) {
      if (event.key === '=' || event.key === '+') {
        event.preventDefault();
        void stepFontSize(1);
        return;
      }
      if (event.key === '-') {
        event.preventDefault();
        void stepFontSize(-1);
        return;
      }
      if (event.key === '0') {
        event.preventDefault();
        const next = applyFontSize(2);
        if (next !== state.settings.fontSize) {
          state.settings.fontSize = next;
          void persist({ scheduleReminders: false, scheduleIcloud: false });
        }
        return;
      }
    }
    if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'a'
        && !isTextEditor(document.activeElement)) {
      event.preventDefault();
      clearTextSelection();
      return;
    }
    if (event.key === 'Escape' && !event.defaultPrevented && clearTextSelection()) {
      event.preventDefault();
      return;
    }
    if (event.ctrlKey && event.altKey && event.shiftKey && event.key.toLowerCase() === 'l') {
      event.preventDefault();
      privateExtensionsRevealed = true;
      renderPrivateExtensionStatus();
      openSettingsDialog();
      $('#privateExtensionsSettings').open = true;
      $('#privateExtensionCode').focus();
      return;
    }
    if (event.key === 'Escape' && ($('#icloudConflictDialog').open || $('#googleConflictDialog').open || $('#googleDisconnectDialog').open)) return;
    if (event.key === 'Escape' && settingsDialog.open) {
      closeSettingsDialog();
      return;
    }
    if (event.key === 'Escape' && dismissEmptyProjectQuickAdd()) return;
    if (event.key === 'Escape' && !$('#projectMenu')?.classList.contains('hidden')) {
      closeProjectMenu();
      return;
    }
    if (event.key === 'Escape' && !$('#taskMenu').classList.contains('hidden')) {
      closeTaskMenu();
      return;
    }
    if (event.key === 'Escape' && calendarDetailDate && !document.querySelector('dialog[open]')) {
      event.preventDefault();
      closeCalendarDetail();
      return;
    }
    if (event.key === 'Escape' && expanded && !document.querySelector('dialog[open]')) toggleExpanded(false);
  });
}

async function init() {
  const saved = await window.luma?.load();
  state = normalizeState(saved);
  if (projectNotesAvailable) {
    try {
      const links = await window.luma.projectNotesLinked();
      projectNotesAvailable = Array.isArray(links);
      linkedProjectNotes = new Set(links || []);
    } catch (error) { console.warn('无法读取项目备忘录关联', error); }
  }
  widgetLayout = state.settings.widgetLayout || 'calendar';
  collapsedProjects = new Set(state.settings.collapsedProjectIds);
  applyColorMode(state.settings.lightMode);
  applyLifeLogEnabled(state.settings.lifeLogEnabled);
  applyPanelOpacity(state.settings.panelOpacity);
  applyFontSize(state.settings.fontSize);
  bindEvents();
  $('#googleSyncSettings').hidden = !googleSyncAvailable;
  $('#syncProviders').textContent = googleSyncAvailable ? 'Google · Apple' : 'Apple';
  bindReminderSettings();
  bindTimePickers();
  renderColorChoices();
  render();
  if (state.settings.widgetMode) {
    await setWidgetMode(true, { layout: widgetLayout, save: false, syncWindow: true });
  }
  await Promise.all([refreshGoogleStatus(), refreshIcloudStatus(), refreshPrivateExtensionStatus(), refreshReminderSettings().catch(console.warn)]);
  scheduleReminderSync(0);
  scheduleIcloudSync(800);
  window.addEventListener('focus', () => {
    if (Date.now() - lastIcloudSyncAt >= 45_000) scheduleIcloudSync(600);
  });
  setInterval(() => {
    if (document.visibilityState === 'visible' && Date.now() - lastIcloudSyncAt >= 180_000) scheduleIcloudSync(0);
  }, 60_000);
  if (googleSyncAvailable) refreshGoogleConflictButton();
  refreshIcloudConflictButton();
}

init();

/* calendar-detail-resize-boot */
document.addEventListener('DOMContentLoaded', () => {
  try { bindCalendarDetailResize(); } catch (_) {}
});
