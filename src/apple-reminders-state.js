(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LumaAppleReminders = api;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const fields = ['title', 'dueDate', 'time', 'completed'];
  const syncFields = ['appleReminder', 'appleReminderConflict', 'appleReminderResolution', 'appleReminderError'];
  const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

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

  function deletionFor(task) {
    return { id: task.id, task: structuredClone(task), deletedAt: Date.now() };
  }

  function mergeResult(before, current, returned) {
    const old = new Map(before.tasks.map((task) => [task.id, task]));
    const synced = new Map(returned.tasks.map((task) => [task.id, task]));
    const currentIds = new Set(current.tasks.map((task) => task.id));
    const tasks = current.tasks.flatMap((task) => {
      const original = old.get(task.id);
      const fromApple = synced.get(task.id);
      if (!original) return [task];
      if (!fromApple) return equal(task, original) ? [] : [task];

      const merged = { ...task };
      for (const key of [...fields, 'completedDate', 'updatedAt', ...syncFields]) {
        if (key === 'completedDate' && !equal(task.completed, original.completed)) continue;
        if (!syncFields.includes(key) && !equal(task[key], original[key])) continue;
        if (Object.hasOwn(fromApple, key)) merged[key] = fromApple[key];
        else delete merged[key];
      }
      return [merged];
    });
    for (const task of synced.values()) {
      if (!currentIds.has(task.id) && !old.has(task.id)) tasks.push(task);
    }

    const queueBefore = new Map((before.appleReminderDeletedItems || []).map((entry) => [entry.id, entry]));
    const queueReturned = new Map((returned.appleReminderDeletedItems || []).map((entry) => [entry.id, entry]));
    const queue = new Map();
    for (const entry of current.appleReminderDeletedItems || []) {
      if (!equal(entry, queueBefore.get(entry.id))) queue.set(entry.id, entry);
      else if (queueReturned.has(entry.id)) queue.set(entry.id, queueReturned.get(entry.id));
    }

    for (const [id, task] of old) {
      if (currentIds.has(id) || task.appleReminder || queue.has(id)) continue;
      const linked = synced.get(id);
      if (linked?.appleReminder) queue.set(id, deletionFor(linked));
    }

    return { ...current, tasks, appleReminderDeletedItems: [...queue.values()] };
  }

  return { equal, snapshot, ownsTask, deletionFor, mergeResult };
});
