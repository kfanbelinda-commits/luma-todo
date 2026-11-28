# Luma Todo Mac 版同步逻辑

仓库地址：[https://github.com/kfanbelinda-commits/luma-todo](https://github.com/kfanbelinda-commits/luma-todo)

本文依据当前工作区代码整理，工程路径为 `luma-todo/.codex-tmp/luma-macos-port/luma-todo/`。分支 `codex/macos-port`，版本 **1.9.5**（提交 `af00829`，2026-11-28 19:44，Asia/Shanghai）。Mac 版是同一套 Electron 工程的 darwin 构建，入口在 `package.json` 的 `dist:mac`。

已对外打包的 **1.9.4** 与当前 **1.9.5** 在几处同步行为上不同：启动时自动读取钥匙串、日程备注双向同步、以及把 `STATUS:CANCELLED` 的外部事件当作远端删除。下文以 1.9.5 为准，并在相应步骤注明差异。代码摘录均来自当前工作区，只截取说明逻辑所需的片段。

---

## 1. 两条轨道

Mac 上待办和日程分开同步，互不混写。

- **待办 ↔ Apple 提醒事项**：通过系统 EventKit 读写用户选定的、可写的 iCloud 提醒列表。同步字段是标题、日期、时间、完成状态。
- **日程 ↔ iCloud 日历**：用 Apple ID 和 App 专用密码走 CalDAV（`https://caldav.icloud.com`）。用户选定的主日历可读写，本机新建的日程默认写到该日历；同一账号下的其他日程日历会自动拉取，编辑后按事项自己的日历地址回写。

Life Log、照片只保存在本机（`lifelog.json`、`lifelog-media/`），不参与上述两条轨道。待办备注、优先级、分类颜色也不会上传到提醒事项。含重复规则的提醒会被跳过。日历里带 `RRULE`、多个 VEVENT 或 `DURATION` 的复杂事项可以显示，但改日期时间时会拒绝重写，以免破坏原始 ICS。Mac 上不提供 Google 同步入口，主进程也不会注册 `google:` 通道。

```javascript
// src/app.js 第 71–73 行
const isMac = window.luma?.platform === 'darwin';
if (isMac) document.documentElement.dataset.platform = 'darwin';
const googleSyncAvailable = !isMac;
```

```javascript
// main.cjs 第 2805–2807 行
function trustedHandle(channel, handler) {
  if (IS_MAC && channel.startsWith('google:')) return;
  ipcMain.handle(channel, (event, ...args) => {
```

---

## 2. 本地数据存在哪里

正式运行时，Mac 把应用数据目录设为 `~/Library/Application Support/Luma Todo`。待办和日程的主文件是该目录（或用户在设置里改过的存储位置）下的 `luma-data.json`。设置里的存储位置写在 `local-preferences.json` 的 `storagePath`。这不是默认的 iCloud 云盘路径；只有用户主动把存储位置指到云盘文件夹时，文件才会出现在那里。

```javascript
// main.cjs 第 34、44–47、105–106 行
const IS_MAC = process.platform === 'darwin';
// ...
} else if (IS_MAC) {
  app.setName('Luma Todo');
  const appDataName = DEMO_MODE ? 'Luma Todo Demo' : 'Luma Todo';
  app.setPath('userData', path.join(app.getPath('appData'), appDataName));
}

function dataPath() {
  return path.join(localData.root(), 'luma-data.json');
}
```

```javascript
// main/local-data.cjs 中 root() 的含义
const root = () => {
  if (config.storagePath && !fs.statSync(config.storagePath).isDirectory()) throw new Error('数据存储位置不可用');
  return config.storagePath || home;
};
```

界面的加载和保存并不直接走 `main.cjs` 里裸的 `JSON.parse`，而是由 `safety-bootstrap.cjs` 把 `data:load` / `data:save` 接到 `state-store.cjs`：读取时校验 `tasks`、`projects` 和修订信息，保存时核对快照凭证和修订号，避免旧状态覆盖新状态。

```javascript
// main/safety-bootstrap.cjs 第 321–331 行
if (channel === 'data:load') {
  return async (event) => {
    assertMainRenderer(event);
    try {
      const result = store().load();
      remember(event, result);
      return { state: result.state, token: snapshotToken(result) };
    } catch (error) {
      showRecovery(error);
      throw error;
    }
  };
}
```

```javascript
// main/state-store.cjs 第 107–114 行
function parseStored(raw, filename) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw stateError('STATE_PARSE_FAILED', `Luma 数据文件损坏：${filename}`, error);
  }
```

这里对文件内容做的是直接 `JSON.parse`，**不会**自动去掉 UTF-8 BOM，也不会把损坏文件静默当成空数据继续同步。解析失败会进入恢复流程，并禁止普通保存。1.9.4 与 1.9.5 在这一点上相同。

Life Log 另存在同一数据根目录：

```javascript
// main.cjs 第 119–124 行
function lifelogPath() {
  return path.join(localData.root(), 'lifelog.json');
}

function lifelogMediaDir() {
  return path.join(localData.root(), 'lifelog-media');
}
```

---

## 3. 何时触发同步

本地改动先写入 `luma-data.json`，再按需排队同步。保存函数默认会同时安排两条轨道：

```javascript
// src/app.js 第 178–182 行
async function persist({ scheduleReminders = true, scheduleIcloud = true } = {}) {
  await window.luma?.save(state);
  if (scheduleReminders) scheduleReminderSync();
  if (scheduleIcloud) scheduleIcloudSync();
}
```

具体时机：

- 本地编辑保存后：提醒事项默认延迟 1.8 秒，日历默认延迟 2.5 秒。
- 应用启动：提醒事项立即同步；若已连接 iCloud 且已选定主日历，约 0.8 秒后同步日历。
- 窗口重新获得焦点：距上次日历同步超过 45 秒会再同步；提醒事项在聚焦时也会再排一次。
- 窗口可见时每分钟检查一次：距上次日历同步超过 180 秒再同步。
- 设置里可以手动点「立即同步」。

```javascript
// src/app.js 第 3041–3054、3480–3501 行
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

// init() 末尾
scheduleReminderSync(0);
scheduleIcloudSync(800);
window.addEventListener('focus', () => {
  if (Date.now() - lastIcloudSyncAt >= 45_000) scheduleIcloudSync(600);
});
setInterval(() => {
  if (document.visibilityState === 'visible' && Date.now() - lastIcloudSyncAt >= 180_000) scheduleIcloudSync(0);
}, 60_000);
```

```javascript
// src/apple-reminders-ui.js 第 97 行、第 193 行
function scheduleReminderSync(delay = 1800) {
// ...
window.addEventListener('focus', () => scheduleReminderSync());
```

日历同步进行中不会并行再开一次；提醒事项或日历有一方正在跑时，另一方会延后。启动时会调用 `icloudStatus()`，在 1.9.5 里这会尝试自动解锁已保存的钥匙串连接（见第 9 节）。

---

## 4. 待办 ↔ Apple 提醒事项

### 4.1 系统接口与权限

这条轨道只在 darwin 上加载原生模块，并且要求 macOS 14 或更高。打包后的组件位于应用资源里的 `native/apple-reminders.node`。授权使用 EventKit 的提醒事项完全访问权限（`NSRemindersFullAccessUsageDescription`）。只列出可写的 CalDAV（iCloud）列表，本机或其它来源的不可写列表不会出现在选项里。这里不另存 Apple 密码，身份由系统授权完成。

```javascript
// main/apple-reminders-native.cjs 第 6–17 行
function binding() {
  if (process.platform !== 'darwin' || Number(process.getSystemVersion().split('.')[0]) < 14) return null;
  const root = app.isPackaged
    ? path.join(process.resourcesPath, 'native')
    : path.join(__dirname, '..', 'native', 'build', process.arch);
  try {
    return require(path.join(root, 'apple-reminders.node'));
  } catch (error) {
    if (error.code === 'MODULE_NOT_FOUND') return null;
    throw error;
  }
}
```

```objc
// native/apple-reminders.m 第 12–31、163 行附近
static NSString *authorization(void) {
    EKAuthorizationStatus status = [EKEventStore authorizationStatusForEntityType:EKEntityTypeReminder];
    if (status == EKAuthorizationStatusFullAccess) return @"granted";
    if (status == EKAuthorizationStatusNotDetermined) return @"prompt";
    return @"blocked";
}

static NSArray<EKCalendar *> *writableLists(EKEventStore *store) {
    NSMutableArray *lists = [NSMutableArray array];
    for (EKCalendar *list in [store calendarsForEntityType:EKEntityTypeReminder]) {
        if (list.source.sourceType == EKSourceTypeCalDAV && list.allowsContentModifications) {
            [lists addObject:list];
        }
    }
    return lists;
}

// 授权：
[store requestFullAccessToRemindersWithCompletion:^(BOOL granted, NSError *error) { ... }];
```

本机新建的待办写入提醒时，会在提醒的 URL 上放标识 `x-luma-todo://task/<任务id>`，方便下次配对。

```objc
// native/apple-reminders.m 第 111–125 行
if (![marker hasPrefix:@"x-luma-todo://task/"]) {
    [results addObject:failure(@"Apple 提醒标识无效")];
    continue;
}
// ...
EKReminder *created = [EKReminder reminderWithEventStore:store];
created.calendar = list;
created.URL = [NSURL URLWithString:marker];
applyFields(created, change[@"value"]);
```

原生层读出的字段包括标题、日期、时间、完成、完成日、最后修改时间，以及是否带重复规则。写入前会拿当前快照和本次期望值做整份比较，对不上或已是重复提醒则拒绝修改。

```objc
// native/apple-reminders.m 第 49–62、136–137 行
static NSDictionary *snapshot(EKReminder *reminder) {
    // ...
    return @{@"id": reminder.calendarItemIdentifier ?: @"", @"externalId": reminder.calendarItemExternalIdentifier ?: @"",
             @"marker": reminder.URL.absoluteString ?: @"", @"title": reminder.title ?: @"",
             @"dueDate": day, @"time": time, @"completed": @(reminder.completed), @"completedDate": dateKey(completed),
             @"modified": @(reminder.lastModifiedDate.timeIntervalSince1970), @"recurring": @(reminder.hasRecurrenceRules)};
}

if (!reminder || reminder.hasRecurrenceRules || ![snapshot(reminder) isEqual:change[@"expected"]]) {
    [results addObject:failure(@"提醒事项已变化，请重新同步")];
```

### 4.2 谁会被同步、字段如何对齐

启用并选定列表后，本地 `itemType === 'todo'`、且不属于外部日历事件、也不带 Google 身份的待办会参与同步。已经链到提醒事项、或来源标记为 apple 的条目也会纳入。同步比较只用这四个字段：

```javascript
// src/apple-reminders-state.js 第 10–27 行
function snapshot(item) {
  const dueDate = String(item.dueDate || '');
  return {
    title: String(item.title || '').trim() || '未命名待办',
    dueDate,
    time: dueDate ? String(item.time || '') : '',
    completed: Boolean(item.completed),
  };
}

function ownsTask(task, settings) {
  if (task?.itemType !== 'todo') return false;
  if (task.appleReminder || task.sourceProvider === 'apple') return true;
  return Boolean(settings?.appleReminders?.enabled)
    && task.sourceProvider !== 'google' && !task.googleCalendarExternal && !task.icloudExternal
    && !task.googleTaskId && !task.googleCalendarEventId
    && task.syncTarget !== 'calendar' && task.syncTarget !== 'external-calendar';
}
```

### 4.3 增删改如何映射

主流程在 `main/apple-reminders-sync.cjs` 的 `syncReminders`：

1. 先完整读取选定列表。若返回的不是数组，或有条目缺少 id，直接报「列表不完整」并停止，不会据此删除本地待办。
2. 先处理本地删除队列 `appleReminderDeletedItems`：远端已经没有了就清队列；远端还在且内容相对基线未变，则提交删除；远端已改过则标冲突，等用户选择跟本地删除还是把远端版本恢复回来。
3. 再处理本地待办：用标记、本地 id、`externalId` 配对。配对到多条则标「身份不明确」。带重复规则的只标冲突，不改写。配对成功后做三路合并（见第 6 节）；需要写入时先收集 create / update，最后一次性交给原生层。
4. 列表里尚未被本地认领、也没有 Luma 标记的普通提醒，会作为新待办下载，默认进入收件箱，id 由 `externalId` 或提醒 id 的哈希生成。
5. 写入结果必须与请求条数一致，并且读回的内容要和打算写入的快照一致，否则记失败、不更新本地链接。

```javascript
// main/apple-reminders-sync.cjs 第 93–100、204–216 行
async function syncReminders(input, io) {
  const state = structuredClone(input);
  const selection = state.settings?.appleReminders;
  if (!selection?.enabled) throw new Error('请先选定并启用提醒事项列表');
  const { items } = await io.read(selection.list);
  if (!Array.isArray(items) || items.some((item) => typeof item.id !== 'string' || !item.id)) {
    throw new Error('Apple 返回的提醒事项列表不完整');
  }
  // ...
  if (used.has(item.id) || String(item.marker || '').startsWith(markerPrefix)) continue;
  const identity = item.externalId && indexes.external.get(item.externalId)?.length === 1 ? item.externalId : item.id;
  const id = 'apple-reminder-' + createHash('sha256').update(identity).digest('hex').slice(0, 32);
  // 新建本地待办：itemType: 'todo'，sourceProvider: 'apple'，projectId: 'inbox'
```

IPC 入口在同步前提前做一份每日备份（见第 8 节）：

```javascript
// main.cjs 第 3291–3296 行
trustedHandle('reminders:sync', async (_event, state) => {
  if (DEMO_MODE || remindersSyncInFlight) throw new Error('当前无法开始 Apple 提醒事项同步');
  remindersSyncInFlight = true;
  try {
    ensureDailyBackup();
    return await syncReminders(state, appleReminders);
```

---

## 5. 日程 ↔ iCloud 日历

### 5.1 连接与发现

设置里填写 Apple ID 邮箱和 App 专用密码后，应用用 CalDAV PROPFIND 发现 Principal、日历主目录和可访问的 VEVENT 日历，再把连接信息加密保存。同步前会再尝试刷新日历列表；若刷新暂时失败，则沿用上次缓存的列表。

```javascript
// main.cjs 第 848–867 行
async function syncIcloudEvents(state, calendarUrl) {
  const credentials = loadIcloudCredentials();
  if (!credentials) throw new Error('iCloud 尚未连接');
  if (!state || !Array.isArray(state.tasks) || !Array.isArray(state.projects)) throw new Error('Luma 同步数据无效');

  if (credentials.email && credentials.password) {
    try {
      const discovery = await discoverIcloudCalendars({ email: credentials.email, password: credentials.password });
      if (Array.isArray(discovery?.calendars) && discovery.calendars.length) {
        credentials.principalUrl = discovery.principalUrl;
        credentials.calendarHomeUrl = discovery.calendarHomeUrl;
        credentials.calendars = discovery.calendars;
      }
    } catch {
      // Keep cached calendar list if discovery refresh fails transiently.
    }
  }
```

传输层把每本日历的 list / get / put / remove 交给同步引擎。新事项的 UID 形如 `luma-<本地id>@luma-todo`。下载到的外部日程会归入名为「Apple 日历」的本地分类。

```javascript
// main.cjs 第 869–880 行
const makeIo = (cal) => {
  const resource = (href) => icloudCalendarResourceUrl(href, cal.url);
  return {
    list: async () => (await listIcloudCalendarEvents(credentials, cal)).filter((item) => !isExtensionEvent(item)),
    get: (href) => getIcloudEvent(resource(href), credentials, cal),
    put: (href, task, uid, etag) => putIcloudEvent(resource(href), credentials, taskToIcloudIcs(task, uid), etag),
    remove: (href, etag) => deleteIcloudEvent(resource(href), credentials, etag),
    uid: (id) => 'luma-' + icsSafeUidPart(id) + '@luma-todo',
    safeId: icsSafeUidPart,
    ensureProject: ensureAppleCalendarProject,
  };
};
```

整次日历同步的入口会先做同步前备份，再跑 `syncIcloudEvents`；若安装了带日历能力的私人扩展（例如 LuckyDay），最后再按扩展各自选定的日历单独同步。

```javascript
// main.cjs 第 3249–3265 行
trustedHandle('icloud:sync', async (_event, payload) => {
  if (icloudSyncInFlight) throw new Error('Apple 同步正在进行，请等待完成');
  // ...
  try {
    try { backupBeforeIcloudSync(localData.root(), payload?.state); }
    catch (error) { throw new Error('无法保存同步前备份，已停止 iCloud 同步：' + error.message); }
    const result = await syncIcloudEvents(payload?.state || {}, String(payload?.calendarUrl || ''));
    // ... 私人扩展日历
    return result;
```

### 5.2 主日历与伴随日历

用户先选定一本主日历。本机新建、尚未链到远端的日程，只允许上传到这本主日历。随后会遍历同一账号下的其它日程日历（排除主日历、私人扩展占用的日历，以及名称为 `luckyday` 的日历）。这些伴随日历不会接收「尚未关联到该日历」的本地新事项；已出现在该日历上的事件会下载或按原地址回写。某一本伴随日历失败时，只把状态回滚到该本开始前，不影响已经完成的主日历同步。

```javascript
// main.cjs 第 894–914 行
const companionCalendars = (credentials.calendars || []).filter((item) => (
  item?.url
  && !excludedUrls.has(item.url)
  && !/^luckyday$/i.test(String(item.name || '').trim())
));

let syncedCalendars = 1;
let workingState = result.state;
for (const companion of companionCalendars) {
  const snapshotBefore = structuredClone(workingState);
  try {
    // 以 allowUnlinkedUpload: false 调用 syncCalendar，不把未关联到该日历的本地事项上传上去
    const sub = await syncCalendar(workingState, companion, makeIo(companion), /* ... */);
    workingState = sub.state;
    syncedCalendars += 1;
    // 累计各本日历的 summary
  } catch {
    workingState = snapshotBefore;
  }
}
```

Mac 上日历这条轨道只处理 `itemType === 'event'` 的事项；待办由第 4 节的提醒事项轨道负责。

### 5.3 拉取：REPORT 必须完整

读取一本日历时使用 CalDAV `REPORT`，过滤 `VEVENT`。返回的 XML 必须是完整的 `multistatus`，且 `response` 开闭标签数量一致；任一事项缺少 href，或整份列表结构不完整，都会抛错并**停止本次同步**，不会把「列表里没出现」理解成本地该删。

单条解析失败时，会再对原地址 GET 一次；仍读不明白的会收成 `unreadable` 记录，而不是当成远端已删除。

```javascript
// main.cjs 第 755–808 行
async function listIcloudCalendarEvents(credentials, calendar) {
  const body = '<?xml version="1.0" encoding="UTF-8"?>'
    + '<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">'
    + '<d:prop><d:getetag/><c:calendar-data/></d:prop>'
    + '<c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"/></c:comp-filter></c:filter>'
    + '</c:calendar-query>';
  // method: 'REPORT' ...
  if (!/<(?:[A-Za-z0-9_-]+:)?multistatus\b/i.test(xml)
    || !/<\/(?:[A-Za-z0-9_-]+:)?multistatus\s*>\s*$/i.test(xml)
    || (xml.match(/<(?:[A-Za-z0-9_-]+:)?response\b/gi) || []).length !== blocks.length) {
    throw new Error('iCloud 日历列表不完整，已停止同步');
  }
  // 缺 href 同样停止；解析失败则 GET，再不行记为 unreadable
```

已链接的本地事项如果没出现在这次 REPORT 里，同步引擎还会对本地记下的地址再 GET 一次，只有确认确实不存在（或身份对得上）才会进入「远端删除」逻辑；网络错误或 UID 对不上时保留本地。

```javascript
// main/icloud-sync.cjs 第 163–175、169–175 行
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
```

### 5.4 解析与回写

解析时会读取标题、开始/结束（含时区 `TZID` 和跨夜 `DURATION`）、颜色、以及备注。备注由 `DESCRIPTION` 和 `LOCATION` 拼成；若有地点，本地备注会带上 `地点：` 前缀。`STATUS:CANCELLED` 会标成 `cancelled`，供后面的删除逻辑使用。原始 ICS 会保存在 `icloudRawIcs`，以便回写时做补丁，而不是整份重写。

```javascript
// main/icloud-ics.cjs 第 327–336、373–374 行
const status = String(icsProperty(lines, 'STATUS')?.value || '').trim().toUpperCase();
const cancelled = status === 'CANCELLED';
// ...
const description = unescapeIcsText(icsProperty(lines, 'DESCRIPTION')?.value || '').trim();
const location = unescapeIcsText(icsProperty(lines, 'LOCATION')?.value || '').trim();
const notes = [location ? `地点：${location}` : '', description].filter(Boolean).join('\n');
```

当前 1.9.5 会把日程备注纳入同步基线，并在本地备注变化时更新 `DESCRIPTION`；若备注不再包含原来的「地点：」前缀，才会去掉 `LOCATION`。已打包的 1.9.4 还没有这段备注同步。

```javascript
// main/icloud-sync.cjs 第 5、9–16、36 行
const FIELDS = ['title', 'dueDate', 'time', 'endDate', 'endTime', 'completed', 'eventColor', 'notes'];

function normalizeNotes(value) {
  return String(value || '').replace(/\r?\n/g, '\n').trim();
}
// snapshot() 对日程写入 notes: normalizeNotes(item.notes)；待办的 notes 保持为空字符串
```

```javascript
// main/icloud-ics.cjs 第 78–90、596–601 行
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

// preserveAppleIcs() 中：
if (notesChanged) {
  const { description, keepLocation } = notesDecomposition(task, rawLocation);
  replacements.set('DESCRIPTION', description ? 'DESCRIPTION:' + icsEscapeText(description) : null);
  if (rawLocation && !keepLocation) {
    replacements.set('LOCATION', null);
  }
}
```

回写时，若本地还留着原始 ICS，就只替换 SUMMARY、时间、备注等字段；若该事项带重复规则、多个 VEVENT 或 `DURATION`，改期会被拒绝：

```javascript
// main/icloud-ics.cjs 第 506–511、571–574、613–615 行
function complexScheduleResource(analysis) {
  if (analysis.eventCount !== 1) return true;
  for (const name of ['RRULE', 'RDATE', 'EXDATE', 'RECURRENCE-ID', 'DURATION']) {
    if (analysis.rootProperties.has(name)) return true;
  }
  return false;
}

if (scheduleChanged && complexScheduleResource(analysis)) {
  const error = new Error('Apple 事项包含重复规则、DURATION 或多个 VEVENT；Luma 已停止重写日期时间以保留原始日历结构');
  // ...
}

function taskToIcloudIcs(task, uid) {
  const raw = String(task?.icloudRawIcs || '');
  return raw ? preserveAppleIcs(task, uid, raw) : buildIcloudIcs(task, uid);
}
```

没有原始 ICS 的新日程，会按 `buildIcloudIcs` 生成一份新的日历文件再 PUT。写入和删除都带版本条件：已有 ETag 时用 `If-Match`；新建用 `If-None-Match: *`。远端版本已变会返回 HTTP 412，同步引擎最多再读一次并重试，仍冲突则交给用户确认。

```javascript
// main.cjs 第 698–717、729–748 行
async function putIcloudEvent(resourceUrl, credentials, ics, etag) {
  const headers = { /* Authorization、Content-Type、User-Agent */ };
  if (etag) headers['If-Match'] = etag;
  else headers['If-None-Match'] = '*';
  // PUT ...
  if (response.status === 412) {
    throw Object.assign(new Error('iCloud 日程已在其他设备发生变化'), { status: 412 });
  }
}

async function deleteIcloudEvent(resourceUrl, credentials, etag) {
  // DELETE，若有 etag 则带 If-Match
  if (response.ok || response.status === 404 || response.status === 410) return true;
  if (response.status === 412) {
    throw Object.assign(new Error('iCloud 日程已在其他设备发生变化，暂未删除'), { status: 412 });
  }
}
```

### 5.5 单本日历里的增删改顺序

`syncCalendar`（`main/icloud-sync.cjs`）按下面顺序工作：

1. 列出远端事项，建立 href / UID / Luma 任务 id 索引。
2. 先处理本地删除队列 `icloudDeletedItems`（见第 7 节）。
3. 再遍历本地日程：用 href、UID 或任务 id 配对；未链接且允许上传、又带日期的新日程，会 PUT 到当前这本日历（主日历允许这样做）。
4. 双方内容一致则只更新本地链接和基线；本地需要上传则 PUT；远端有新内容则合并或下载。
5. 最后把尚未被本地认领的远端日程下载下来，生成本地 id（`icloud-` + UID），并标记为 `icloudExternal`。
6. `STATUS:CANCELLED` 的事项按远端删除处理（1.9.5 新增，见第 7 节）。

配对与完成写入后，会把 href、UID、ETag、日历地址、原始 ICS 和 `lastIcloudSnapshot` 记回本地，作为下次合并的基线。

```javascript
// main/icloud-sync.cjs 第 120–137 行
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
```

日程的完成状态和待办时长等展示信息留在本地，不进入日历同步基线。1.9.5 起，日程备注在基线里。

---

## 6. 冲突怎么判定、怎样解决

两条轨道都不是「谁后改谁覆盖」，而是拿上次成功同步的基线做三路合并；合并不了就弹出冲突，让用户选择保留 Luma 还是 Apple。用户的选择必须仍对应这次看到的那一版（检测时间、双方快照、ETag 或修改时间一致），否则会作废，避免用过期决定去改已经又变了的数据。

日历同步比较的字段是标题、开始/结束日期时间、完成（仅待办语义；日程完成不进入基线）、颜色，以及 1.9.5 起的备注。一边改了、另一边没改的字段会自动采用改动方；两边都改了同一字段，标为 `both-modified`。没有基线且双方不一致，标为 `missing-baseline`。双方都改了时间，并且一个改成全天、一个改成定时，标为 `schedule-conflict`。合并后日期时间不合法，标为 `invalid-schedule`。缺少可安全写入的 ETag，则标为 `missing-etag`，先不写。

对于从旧版本带过来、基线里还没有 `notes` 字段的日程：若本地备注为空则接受远端备注，若远端为空则保留本地，避免无意义冲突。

```javascript
// main/icloud-sync.cjs 第 58–85 行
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
    if (key === 'notes' && base && !Object.hasOwn(base, 'notes')) {
      if (!lVal) { merged.notes = rVal; continue; }
      if (!rVal) { merged.notes = lVal; continue; }
    }
    const bVal = base ? snapshotValue(base, key) : undefined;
    if (base && lVal === bVal) merged[key] = rVal;
    else if (!base || rVal !== bVal) fields.push(key);
  }
  if (fields.length) return { type: 'both-modified', fields };
  // 全天 / 定时交叉改期 → schedule-conflict；合并后非法 → invalid-schedule
```

提醒事项的合并把「日期 + 时间」视为一组：只允许一方改这组字段。标题、完成状态各自独立比较。合并不了就标 `edited` 或 `schedule`。重复提醒标 `recurring`，不自动改写。

```javascript
// main/apple-reminders-sync.cjs 第 78–90 行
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
```

PUT 遇到 412 时会再 GET 一次当前版本，最多尝试两轮；仍对不上则标 `remote-changing` 或 `write-unconfirmed`。设置里可以逐条处理冲突。

---

## 7. 删除保护

删除是这条逻辑里最保守的部分。原则是：列表不完整或单条读不清楚时，不删本地；确认远端没了，也不自动丢掉本地改过的内容，除非用户明确选择跟 Apple，或满足 1.9.5 里对「未改过的外部取消事件」的窄条件。

**列表不完整不会静默删本地。** REPORT 结构不对、缺 href，或提醒事项列表缺少 id，都会中止同步。已链接事项若没出现在列表里，必须再 GET 确认。

**解析不了不当成已删除。** 读不懂的 ICS 记为 `unreadable`，本地保持原样。

**本地要删、远端却改过。** 删除队列里的条目会带上当初的 ETag 和快照。ETag 缺失或已经变化，标 `missing-etag` 或 `delete-version-changed`。远端内容相对基线已变，标 `local-deleted-remote-modified`，用户可以继续删除，也可以把 Apple 上的版本恢复回 Luma。

**远端已删或已取消。** 默认把冲突摆出来：本地相对基线没改过，类型是 `remote-deleted`（保留本地，请用户决定是留下还是去掉）；本地改过或还没有基线，类型是 `remote-deleted-local-modified`。只有用户选择「跟 Apple」才会从本地移除。

1.9.5 起，`STATUS:CANCELLED` 视为远端已删除。若这是从 Apple 拉下来的外部事件（`icloudExternal`），并且本地相对上次基线没有改过，则会自动从本地拿掉。Luma 自己建立的日程，或本地已经改过的外部事件，仍然要用户确认。已打包的 1.9.4 还没有把 CANCELLED 当成删除来处理。

```javascript
// main/icloud-sync.cjs 第 196、277–296 行
if (!remote || remote.cancelled) {
  removed = true;  // 删除队列：远端没有了或已取消，视为删除已完成
}

// 处理仍留在本地的事项时：
const remoteCancelled = Boolean(remote?.cancelled);
const activeRemote = remoteCancelled ? null : remote;
// ...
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
}
```

提醒事项侧同样：本地要删但远端已变，会标 `delete-changed`；远端已不见而本地还在，会标 `missing`，不会自动抹掉本地待办。

---

## 8. 备份

日历同步在任何网络写入之前，先在数据目录的 `backups/` 下写一份当前界面状态：`luma-before-icloud-sync-<时间戳>-<uuid>.json`。若磁盘上已有的 `luma-data.json` 与这份快照不一致，会再另存一份 `-disk.json`。任一备份写失败，本次 iCloud 同步都不会开始。

```javascript
// main/icloud-backup.cjs
function backupBeforeIcloudSync(root, state) {
  if (!state || !Array.isArray(state.tasks) || !Array.isArray(state.projects)) {
    throw new Error('Luma 同步数据无效');
  }
  const payload = JSON.stringify(state, null, 2);
  let disk;
  try { disk = fs.readFileSync(path.join(root, 'luma-data.json')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const directory = path.join(root, 'backups');
  fs.mkdirSync(directory, { recursive: true });
  const stem = 'luma-before-icloud-sync-' + new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID();
  if (disk && !disk.equals(Buffer.from(payload))) {
    fs.writeFileSync(path.join(directory, stem + '-disk.json'), disk, { flag: 'wx' });
  }
  const file = path.join(directory, stem + '.json');
  fs.writeFileSync(file, payload, { encoding: 'utf8', flag: 'wx' });
  return file;
}
```

提醒事项同步前调用 `ensureDailyBackup()`：若今天还没有日常备份，就把当前 `luma-data.json` 复制为 `backups/luma-backup-YYYY-MM-DD.json`（每个自然日一份）。

```javascript
// main.cjs 第 2372–2381 行
function ensureDailyBackup() {
  const source = dataPath();
  if (!fs.existsSync(source)) return;
  const backupDir = path.join(localData.root(), 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10);
  const target = path.join(backupDir, `luma-backup-${stamp}.json`);
  if (!fs.existsSync(target)) fs.copyFileSync(source, target);
}
```

---

## 9. 凭据怎么保存

本节只说明存放方式，不涉及任何实际密码或令牌内容。

**iCloud 日历：** 用户输入的邮箱和 App 专用密码，经 Electron `safeStorage` 加密后写入用户数据目录下的 `icloud-calendar.enc`。在 Mac 上，`safeStorage` 使用系统钥匙串加密。进程内还有一份 `macIcloudCredentials` 缓存，避免同一次运行里反复解锁。请求 CalDAV 时用邮箱和 App 专用密码做 HTTP Basic 认证。系统无法提供安全存储时，不会写入这份文件。

```javascript
// main.cjs 第 480–511 行
function icloudCredentialPath() {
  return path.join(app.getPath('userData'), 'icloud-calendar.enc');
}

let macIcloudCredentials = null;

function loadIcloudCredentials({ allowPrompt = true } = {}) {
  if (IS_MAC) {
    if (macIcloudCredentials) return macIcloudCredentials;
    if (!allowPrompt) return null;
  }
  try {
    const encrypted = fs.readFileSync(icloudCredentialPath());
    if (!safeStorage.isEncryptionAvailable()) return null;
    const parsed = JSON.parse(safeStorage.decryptString(encrypted));
    if (!parsed || !parsed.email || !parsed.password) return null;
    if (IS_MAC) macIcloudCredentials = parsed;
    return parsed;
  } catch {
    return null;
  }
}

function saveIcloudCredentials(credentials) {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('系统安全存储当前不可用，无法安全保存 iCloud 凭据');
  }
  const target = icloudCredentialPath();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, safeStorage.encryptString(JSON.stringify(credentials)));
  if (IS_MAC) macIcloudCredentials = credentials;
}
```

1.9.5 查询连接状态时，默认允许向钥匙串弹出解锁提示（`allowPrompt: unlock !== false`）。因此启动后的第一次 `icloudStatus()` 会尝试自动读取已保存的连接并在后台同步。若文件还在但解锁失败，界面显示「已保存连接」，并带 `needsUnlock: true`，需要用户在系统对话框里允许访问后再继续。已打包的 1.9.4 默认不会在启动时主动解锁，需要在设置里点一次「读取连接」。

```javascript
// main.cjs 第 3211–3218 行
trustedHandle('icloud:status', (_event, unlock) => {
  if (DEMO_MODE) return { connected: false, email: '', calendars: [], demo: true };
  const credentials = loadIcloudCredentials({ allowPrompt: unlock !== false });
  if (IS_MAC && !credentials && fs.existsSync(icloudCredentialPath())) {
    return { ...publicIcloudStatus(null), needsUnlock: true };
  }
  return publicIcloudStatus(credentials);
});
```

**Apple 提醒事项：** 不另存账号密码，只使用系统 EventKit 授权状态，以及用户选定的列表 id（保存在本地设置 `state.settings.appleReminders` 里）。

断开 iCloud 时会删除 `icloud-calendar.enc` 并清空内存缓存。私人扩展的授权码也走同一套 `safeStorage` 加密，与日历凭据分开存放。

---

## 10. 与已发布 1.9.4 的差异（对照当前 1.9.5）

当前工作区已是 1.9.5（`af00829`）。若机器上仍在运行已打包的 1.9.4 应用，同步行为与本文有以下不同：

1. **钥匙串自动解锁：** 1.9.4 启动后不会自动读取已保存的 iCloud 连接，需要在设置里点「读取连接」。1.9.5 启动时会尝试解锁并后台同步。
2. **日程备注：** 1.9.4 的同步基线不含 `notes`，回写也不会更新 `DESCRIPTION` / `LOCATION`。1.9.5 会把备注纳入比较与回写，并尽量保留原地点字段。
3. **CANCELLED 事件：** 1.9.4 不把 `STATUS:CANCELLED` 当作远端删除。1.9.5 会这样处理，并且仅对「本地未改过的外部事件」自动从本地移除。
4. **UTF-8 BOM：** 两个版本都不会在读取 `luma-data.json` 时自动剥离 BOM；文件带 BOM 或内容损坏时会进入恢复流程，而不是忽略后继续同步。

---

## 11. 主要源码位置

| 作用 | 路径 |
|---|---|
| 平台与数据目录、CalDAV 传输、IPC | `main.cjs` |
| 日历同步引擎（配对、合并、删除保护） | `main/icloud-sync.cjs` |
| ICS 解析与补丁回写、备注分解 | `main/icloud-ics.cjs` |
| 日历同步前备份 | `main/icloud-backup.cjs` |
| 提醒事项同步引擎 | `main/apple-reminders-sync.cjs` |
| 原生模块加载 | `main/apple-reminders-native.cjs` |
| EventKit 实现 | `native/apple-reminders.m` |
| 提醒事项字段与本地合并 | `src/apple-reminders-state.js` |
| 提醒事项设置与触发 | `src/apple-reminders-ui.js` |
| 保存后触发、启动与定时同步、冲突界面 | `src/app.js` |
| 本地主数据读写与修订校验 | `main/state-store.cjs`、`main/safety-bootstrap.cjs`、`preload.cjs` |
| 存储位置、Life Log 收件箱 | `main/local-data.cjs` |
