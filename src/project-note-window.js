'use strict';

const $ = selector => document.querySelector(selector);
let projectNotesPicker = null;
let selection;
let nextSelection = Promise.resolve();
const editor = LumaProjectNoteEditor.create({ pair: openPair });

function renderProjectNoteChoices(picker, preferredId) {
  const choices = $('#projectNotesChoices');
  const searchText = value => value.normalize('NFKC').toLocaleLowerCase();
  const query = searchText($('#projectNotesSearch').value.trim());
  const selected = preferredId || choices.value;
  const visible = picker.items.filter(note => searchText(note.title + ' ' + note.folder).includes(query));
  const options = visible.map(note => new Option(
    [note.title, note.folder, note.id === picker.currentId ? '当前关联' : ''].filter(Boolean).join(' · '),
    note.id,
  ));
  choices.replaceChildren(...options);
  choices.value = selected;
  $('#projectNotesSubmit').disabled = picker.busy || !choices.value;
  if (picker.loaded) {
    $('#projectNotesStatus').textContent = visible.length ? '' : query ? '没有符合搜索条件的备忘录。' : '没有可关联的备忘录。';
  }
}

function setProjectNotesBusy(picker, busy) {
  picker.busy = busy;
  for (const id of ['projectNotesSearch', 'projectNotesChoices', 'projectNotesRefresh', 'projectNotesCreate', 'projectNotesUnlink']) {
    $('#' + id).disabled = busy;
  }
  $('#projectNotesSubmit').disabled = busy || !$('#projectNotesChoices').value;
  $('#closeProjectNotes').disabled = picker.saving;
}

async function loadProjectNoteChoices(picker) {
  if (picker.busy) return;
  setProjectNotesBusy(picker, true);
  $('#projectNotesStatus').textContent = '正在读取备忘录标题…';
  $('#projectNotesRefresh').hidden = true;
  try {
    const result = await window.luma.projectNotesPerform(picker.projectId, 'list');
    if (projectNotesPicker !== picker) return;
    Object.assign(picker, result, { loaded: true });
    $('#projectNotesUnlink').hidden = !picker.currentId;
    renderProjectNoteChoices(picker, picker.currentId);
  } catch (error) {
    if (projectNotesPicker !== picker) return;
    $('#projectNotesStatus').textContent = error.message.replace(/^.*?Error: /, '');
    $('#projectNotesRefresh').hidden = false;
  } finally {
    if (projectNotesPicker === picker) setProjectNotesBusy(picker, false);
  }
}

async function changeProjectNote(action) {
  const picker = projectNotesPicker;
  if (!picker || picker.busy) return;
  const noteId = $('#projectNotesChoices').value;
  if (action === 'link' && !noteId) return;
  picker.saving = true;
  setProjectNotesBusy(picker, true);
  try {
    await window.luma.projectNotesPerform(picker.projectId, action, noteId);
    $('#projectNotesDialog').close();
    editor.refreshLink();
  } catch (error) {
    if (projectNotesPicker === picker) {
      $('#projectNotesStatus').textContent = error.message.replace(/^.*?Error: /, '');
      $('#projectNotesRefresh').hidden = false;
    }
  } finally {
    picker.saving = false;
    if (projectNotesPicker === picker) setProjectNotesBusy(picker, false);
  }
}

async function openPair(projectId) {
  const project = selection?.projects.find(item => item.id === projectId);
  if (!project) return;
  const dialog = $('#projectNotesDialog');
  if (dialog.open) return;
  const picker = { projectId, items: [], currentId: '', loaded: false, busy: false, saving: false };
  projectNotesPicker = picker;
  $('#projectNotesTitle').textContent = project.name + '的备忘录';
  $('#projectNotesUnlink').hidden = true;
  $('#projectNotesSearch').value = '';
  $('#projectNotesChoices').replaceChildren();
  dialog.showModal();
  await loadProjectNoteChoices(picker);
  if (projectNotesPicker === picker) $('#projectNotesSearch').focus();
}

function bindProjectNotesPicker() {
  const dialog = $('#projectNotesDialog');
  $('#projectNotesSearch').addEventListener('input', () => {
    if (projectNotesPicker) renderProjectNoteChoices(projectNotesPicker);
  });
  $('#projectNotesChoices').addEventListener('change', event => {
    $('#projectNotesSubmit').disabled = projectNotesPicker?.busy || !event.target.value;
  });
  $('#projectNotesForm').addEventListener('submit', event => {
    event.preventDefault();
    void changeProjectNote('link');
  });
  for (const [id, action] of [['projectNotesCreate', 'create'], ['projectNotesUnlink', 'unlink']]) {
    $('#' + id).addEventListener('click', () => { void changeProjectNote(action); });
  }
  $('#projectNotesRefresh').addEventListener('click', () => {
    if (projectNotesPicker) void loadProjectNoteChoices(projectNotesPicker);
  });
  $('#closeProjectNotes').addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => {
    if (projectNotesPicker?.saving) event.preventDefault();
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    projectNotesPicker = null;
    $('#projectNotesChoices').replaceChildren();
    $('#projectNotesSearch').value = '';
  });
}


const browse = $('#projectNoteBrowse');
const navigatorPanel = $('#projectNoteNavigator');
const search = $('#projectNoteSearch');

function closeNavigator() {
  navigatorPanel.hidden = true;
  browse.setAttribute('aria-expanded', 'false');
}

function renderNavigator() {
  const query = search.value.trim().normalize('NFKC').toLocaleLowerCase();
  const list = $('#projectNoteEntries');
  list.replaceChildren();
  for (const project of selection.projects) {
    if (!project.name.normalize('NFKC').toLocaleLowerCase().includes(query)) continue;
    const item = document.createElement('button');
    item.type = 'button';
    const dot = document.createElement('i');
    dot.style.backgroundColor = project.color || '';
    item.append(dot, document.createTextNode(project.name));
    if (project.id === selection.project.id) item.setAttribute('aria-current', 'true');
    item.addEventListener('click', () => {
      closeNavigator();
      if (project.id !== selection.project.id) void window.luma.selectProjectNote(project.id);
    });
    list.append(item);
  }
  if (!list.childElementCount) list.textContent = '没有符合的项目。';
}

browse.addEventListener('click', () => {
  if (!navigatorPanel.hidden) return closeNavigator();
  search.value = '';
  renderNavigator();
  navigatorPanel.hidden = false;
  browse.setAttribute('aria-expanded', 'true');
  search.focus();
});
search.addEventListener('input', renderNavigator);
document.addEventListener('pointerdown', event => {
  if (!navigatorPanel.hidden && !event.target.closest('#projectNoteNavigator, #projectNoteBrowse')) closeNavigator();
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || $('#projectNotesDialog').open) return;
  if (!navigatorPanel.hidden) {
    event.preventDefault();
    closeNavigator();
    browse.focus();
  } else {
    event.preventDefault();
    void editor.close();
  }
});

function updateSelection(context) {
  if (!context) return;
  nextSelection = nextSelection.then(async () => {
    if (projectNotesPicker?.saving) return;
    if ($('#projectNotesDialog').open && context.project.id !== selection?.project.id) $('#projectNotesDialog').close();
    closeNavigator();
    document.documentElement.dataset.theme = context.appearance.light ? 'light' : 'dark';
    document.documentElement.dataset.palette = context.appearance.palette;
    if (!await editor.open(context.project)) return;
    selection = context;
    if (context.manage) void openPair(context.project.id);
  }).catch(error => {
    $('#projectNoteState').textContent = error.message;
  });
}
bindProjectNotesPicker();
window.luma.onProjectNoteSelection(updateSelection);
window.luma.onProjectNoteClose(() => { void editor.close(); });
window.luma.projectNoteSelection().then(updateSelection).catch(console.warn);
