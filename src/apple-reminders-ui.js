'use strict';

let remindersAuthorization = '';
let remindersInFlight = false;
let remindersTimer = null;
let remindersPending = false;
const reminderControls = ['remindersSync', 'remindersPause', 'remindersEnable', 'remindersKeepLocal', 'remindersKeepRemote'];

function reminderStatusText(text) {
  $('#remindersStatus').textContent = text;
}

function showReminderConflict() {
  const pending = [...state.tasks, ...(state.appleReminderDeletedItems || [])].filter((item) => item.appleReminderConflict);
  const resolvable = ['missing', 'edited', 'delete-changed'];
  const target = pending.find((item) => resolvable.includes(item.appleReminderConflict.kind)) || pending[0];
  $('#remindersConflict').hidden = !target;
  if (!target) return;

  const conflict = target.appleReminderConflict;
  const descriptions = {
    missing: '所选列表中暂时找不到这条提醒事项，Luma 已保留本地待办。',
    edited: 'Luma 与 Apple 修改了同一字段。',
    'delete-changed': 'Luma 删除了待办，但 Apple 上的提醒事项已有更新。',
    recurring: '这条提醒事项是重复事项，请在 Apple 提醒事项中处理。',
    ambiguous: '找到多个可能匹配的提醒事项，请在 Apple 提醒事项中核对。',
    schedule: 'Apple 或 Luma 的日期与时间需要重新编辑。',
  };
  const describe = (item, fallback) => item
    ? [item.title, item.dueDate || '无日期', item.time, item.completed ? '已完成' : '待完成'].filter(Boolean).join(' · ')
    : fallback;
  $('#remindersConflictReason').textContent = descriptions[conflict.kind] || '请核对这条提醒事项。';
  $('#remindersConflictLocal').textContent = 'Luma · ' + describe(conflict.local, '已删除');
  $('#remindersConflictRemote').textContent = 'Apple · ' + describe(conflict.remote, '列表中没有匹配项');

  const canResolve = resolvable.includes(conflict.kind);
  $('#remindersKeepLocal').hidden = !canResolve;
  $('#remindersKeepRemote').hidden = !canResolve;
  const choose = async (choice) => {
    if (remindersInFlight || !state.settings.appleReminders?.enabled) return;
    target.appleReminderResolution = choice;
    try {
      await persist({ scheduleReminders: false });
      await runReminderSync(true);
    } catch (error) {
      reminderStatusText(googleErrorMessage(error));
    }
  };
  $('#remindersKeepLocal').onclick = () => choose('local');
  $('#remindersKeepRemote').onclick = () => choose('remote');
}

async function refreshReminderSettings({ authorize = false } = {}) {
  const info = await (authorize ? window.luma.remindersAuthorize() : window.luma?.remindersStatus());
  const supported = Boolean(info?.supported);
  remindersAuthorization = info?.authorization || '';
  $('#remindersSettings').hidden = !supported;
  if (!supported) return;

  const config = state.settings.appleReminders;
  const granted = remindersAuthorization === 'granted';
  const authorizationButton = $('#remindersAuthorize');
  authorizationButton.hidden = granted;
  authorizationButton.textContent = remindersAuthorization === 'blocked' ? '重新检查' : '授权';
  $('#remindersListRow').hidden = !granted;
  $('#remindersSync').hidden = !granted || !config?.enabled;
  $('#remindersPause').hidden = !config?.enabled;
  $('#remindersEnable').hidden = !granted || Boolean(config?.enabled && info.lists?.some((list) => list.id === config.list.id));

  const selector = $('#remindersList');
  const previousSelection = selector.value;
  const lists = info.lists || [];
  selector.replaceChildren(new Option('选择 iCloud 列表…', ''));
  for (const list of lists) selector.add(new Option([list.name, list.source].filter(Boolean).join(' · '), list.id));
  const selected = lists.find((list) => list.id === config?.list?.id)
    || lists.find((list) => list.id === previousSelection)
    || (lists.filter((list) => list.name === 'Luma Todo').length === 1 ? lists.find((list) => list.name === 'Luma Todo') : null);
  selector.value = selected?.id || '';
  selector.disabled = Boolean(config?.enabled && lists.some((list) => list.id === config.list.id));

  if (remindersAuthorization === 'blocked') {
    reminderStatusText('在系统设置 → 隐私与安全性 → 提醒事项中打开 Luma Todo，再点「重新检查」。');
  } else if (!granted) {
    reminderStatusText('请授权访问 iCloud 提醒事项。');
  } else if (!lists.length) {
    reminderStatusText('请先在 Apple 提醒事项的 iCloud 分组中创建一个 Luma Todo 列表。');
  } else if (config?.enabled && !selector.disabled) {
    reminderStatusText('找不到原列表。请确认 iCloud 提醒事项已开启，再重新选择原列表。');
  } else if (!config?.enabled) {
    reminderStatusText(config ? '同步已暂停。' : '请选择专用 iCloud 列表。');
  } else if (!remindersInFlight) {
    reminderStatusText('');
  }
  showReminderConflict();
}

function scheduleReminderSync(delay = 1800) {
  if (remindersAuthorization !== 'granted' || !state.settings.appleReminders?.enabled) return;
  if (remindersInFlight) {
    remindersPending = true;
    return;
  }
  clearTimeout(remindersTimer);
  remindersTimer = setTimeout(() => { void runReminderSync(); }, delay);
}

async function runReminderSync(manual = false) {
  if (remindersAuthorization !== 'granted' || !state.settings.appleReminders?.enabled || remindersInFlight) return;
  if (googleRequestInFlight || icloudRequestInFlight) {
    if (manual) reminderStatusText('另一项同步正在进行，完成后会继续同步提醒事项。');
    scheduleReminderSync(3000);
    return;
  }

  remindersInFlight = true;
  clearTimeout(remindersTimer);
  const dispatched = structuredClone(state);
  for (const id of reminderControls) $('#' + id).disabled = true;
  reminderStatusText('正在同步…');
  try {
    const result = await window.luma.remindersSync(dispatched);
    const merged = LumaAppleReminders.mergeResult(dispatched, state, result.state);
    if (!LumaAppleReminders.equal(state, merged)) {
      state = normalizeState(merged);
      await persist({ scheduleReminders: false });
      render();
    }
    const { uploaded = 0, downloaded = 0, removed = 0, conflicts = 0, failed = 0, recurring = 0 } = result.summary || {};
    const changes = uploaded + downloaded + removed;
    if (manual || changes || conflicts || failed || recurring) {
      const parts = [];
      if (uploaded) parts.push('上传 ' + uploaded);
      if (downloaded) parts.push('下载 ' + downloaded);
      if (removed) parts.push('删除 ' + removed);
      const mainLine = parts.length ? '已同步 · ' + parts.join(' · ') : '已是最新';
      const warnParts = [];
      if (conflicts) warnParts.push('待核对 ' + conflicts);
      if (failed) warnParts.push('失败 ' + failed);
      if (recurring) warnParts.push('跳过重复事项 ' + recurring);
      const host = $('#remindersStatus');
      if (warnParts.length && typeof document !== 'undefined' && typeof document.createElement === 'function' && typeof host.replaceChildren === 'function') {
        const mainSpan = document.createElement('span');
        mainSpan.className = 'sync-note-main';
        mainSpan.textContent = mainLine;
        const warnSpan = document.createElement('span');
        warnSpan.className = 'sync-note-warn';
        warnSpan.textContent = warnParts.join(' · ');
        host.replaceChildren(mainSpan, warnSpan);
      } else {
        reminderStatusText(warnParts.length ? mainLine + ' · ' + warnParts.join(' · ') : mainLine);
      }
    } else {
      reminderStatusText('');
    }
  } catch (error) {
    const message = googleErrorMessage(error);
    if (message.includes('请在系统设置中授权')) await refreshReminderSettings().catch(() => reminderStatusText(message));
    else reminderStatusText('提醒事项同步失败 · ' + message);
  } finally {
    remindersInFlight = false;
    for (const id of reminderControls) $('#' + id).disabled = false;
    showReminderConflict();
    if (remindersPending) {
      remindersPending = false;
      scheduleReminderSync();
    }
  }
}

function bindReminderSettings() {
  const handleError = (error) => reminderStatusText(googleErrorMessage(error));
  $('#remindersAuthorize').addEventListener('click', async (event) => {
    event.currentTarget.disabled = true;
    try {
      await refreshReminderSettings({ authorize: remindersAuthorization !== 'blocked' });
      scheduleReminderSync(0);
    } catch (error) {
      handleError(error);
    } finally {
      $('#remindersAuthorize').disabled = false;
    }
  });
  $('#remindersEnable').addEventListener('click', async () => {
    try {
      const list = await window.luma.remindersSelect($('#remindersList').value);
      const previous = state.settings.appleReminders?.list;
      if (previous && list.id !== previous.id && (list.name !== previous.name || list.sourceId !== previous.sourceId)) {
        throw new Error('已有待办关联，请选择原 iCloud 提醒事项列表。');
      }
      state.settings.appleReminders = { enabled: true, list };
      await persist({ scheduleReminders: false });
      await refreshReminderSettings();
      await runReminderSync(true);
    } catch (error) {
      handleError(error);
    }
  });
  $('#remindersSync').addEventListener('click', () => { void runReminderSync(true); });
  $('#remindersPause').addEventListener('click', async () => {
    try {
      state.settings.appleReminders.enabled = false;
      await persist({ scheduleReminders: false });
      await refreshReminderSettings();
    } catch (error) {
      handleError(error);
    }
  });
  window.addEventListener('focus', () => scheduleReminderSync());
  setInterval(() => {
    if (document.visibilityState === 'visible') scheduleReminderSync(0);
  }, 60_000);
}
