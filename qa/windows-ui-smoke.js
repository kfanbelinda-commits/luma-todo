(async () => {
  const check = (value, message) => { if (!value) throw new Error(message); };
  const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const original = structuredClone(state);
  const wasExpanded = expanded;
  const tested = [];
  try {
    renderProjects();
    const edit = document.querySelector('.project-more');
    check(edit, 'Category edit button is missing');
    edit.click();
    check(document.querySelector('#projectDialog').open, 'Category editor did not open');
    const projectId = editingProjectId;
    check(document.querySelectorAll('#colorChoices button.color-choice').length === 24, 'Expected 24 preset colors');
    const picker = document.querySelector('.color-choice-native');
    picker.value = '#123abc';
    picker.dispatchEvent(new Event('input', { bubbles: true }));
    await saveProject({ preventDefault() {} });
    check(state.projects.find(item => item.id === projectId).color === '#123abc', 'Custom color was not saved');
    openProjectDialog(projectId);
    check(document.querySelector('.color-choice-custom').classList.contains('selected'), 'Saved custom color was not selected on reopen');
    document.querySelector('#projectDialog').close();
    tested.push('category edit button', '24 preset colors', 'custom color save and reopen');

    await toggleExpanded(true);
    applyLifeLogEnabled(true);
    await window.LumaLifelog.setView('lifelog');
    await frame();
    check(document.querySelector('#calendarPanel').classList.contains('is-lifelog'), 'LifeLog view did not open');
    const toggle = document.querySelector('#lifeLogEnabledToggle');
    toggle.checked = false;
    toggle.dispatchEvent(new Event('change', { bubbles: true }));
    await frame();
    check(state.settings.lifeLogEnabled === false, 'LifeLog preference was not changed');
    check(!document.querySelector('#calendarPanel').classList.contains('is-lifelog'), 'Disabling LifeLog must return to month');
    check(getComputedStyle(document.querySelector('[data-calendar-view="lifelog"]')).display === 'none', 'LifeLog tab remains visible');
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change', { bubbles: true }));
    await frame();
    check(getComputedStyle(document.querySelector('[data-calendar-view="lifelog"]')).display !== 'none', 'LifeLog tab did not return');
    tested.push('LifeLog toggle and month fallback');

    openCalendarTaskDialog(dayOffset(0), 'event');
    await frame();
    const body = document.querySelector('.calendar-editor-body');
    check(getComputedStyle(body).overflowY === 'auto', 'Calendar editor must scroll internally');
    body.scrollTop = body.scrollHeight;
    await frame();
    const save = document.querySelector('#calendarTaskForm .primary-button') || document.querySelector('.calendar-editor-actions .primary-button');
    const bounds = body.getBoundingClientRect();
    const button = save.getBoundingClientRect();
    check(button.bottom <= bounds.bottom + 2 && button.top >= bounds.top, 'Calendar save button is clipped');
    tested.push('scrollable calendar editor and reachable save action');
    closeCalendarDetail();
  } finally {
    document.querySelector('#projectDialog').close();
    state = original;
    applyLifeLogEnabled(state.settings.lifeLogEnabled);
    await toggleExpanded(wasExpanded);
    await persist();
    render();
  }
  return { ok: true, tested };
})()
