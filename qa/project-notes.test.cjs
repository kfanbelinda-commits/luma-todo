'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { createProjectNotes, scripts } = require('../main/project-notes.cjs');

const noteId = 'x-coredata://note-store/ICNote/p48';
const otherId = 'x-coredata://note-store/ICNote/p49';

function fixture() {
  let links = {};
  let projectName = '测试<&>分类';
  let exists = ['true', 'false'];
  const calls = [];
  const notes = createProjectNotes({
    getLinks: () => links, saveLinks: value => { links = value; },
    lookupProject: id => id === 'project' ? { name: projectName } : null,
    send: async (action, data) => {
      calls.push([action, data]);
      if (action === 'list') return JSON.stringify([
        { id: noteId, title: '交付方案', folder: '工作' },
        { id: otherId, title: '交付方案', folder: '归档' },
      ]);
      if (action === 'exists') return exists.shift();
      return noteId;
    },
  });
  return { notes, calls, rename: name => { projectName = name; } };
}

test('the list distinguishes same-title notes and opens only the selected ID after project rename', async () => {
  const { notes, calls, rename } = fixture();
  const list = await notes.perform('project', 'list');
  assert.deepEqual(new Set(list.items.map(note => note.id)), new Set([noteId, otherId]));
  assert.equal(list.items.find(note => note.id === otherId).folder, '归档');
  assert.equal(list.currentId, '');
  assert.deepEqual(await notes.perform('project', 'link', otherId), ['project']);
  assert.equal((await notes.perform('project', 'list')).currentId, otherId);
  rename('新分类名');
  await notes.perform('project', 'open');
  assert.deepEqual(await notes.perform('project', 'unlink'), []);
  assert.deepEqual(calls, [['list', undefined], ['exists', otherId], ['list', undefined], ['reveal', otherId]]);
});

test('new notes escape HTML and a stale replacement preserves the saved link', async () => {
  const { notes, calls } = fixture();
  await notes.perform('project', 'create');
  assert.deepEqual(calls, [['create', '<div>测试&lt;&amp;&gt;分类</div><div><br></div>']]);
  await notes.perform('project', 'link', noteId);
  await assert.rejects(notes.perform('project', 'link', otherId), /已不可用/);
  assert.equal((await notes.perform('project', 'list')).currentId, noteId);
  await assert.rejects(notes.perform('project', 'link', 'https://example.test'), /已不可用/);
  assert.deepEqual(calls.at(-1), ['list', undefined]);
});

test('Notes automation serializes only ID, title and folder, even for multiline titles', () => {
  const folder = { id: () => 'work', name: () => '工作' };
  const note = { id: () => noteId, name: () => '测试\n第二行', container: () => folder };
  const text = vm.runInNewContext(scripts.list + '\nrun();', { Application: () => ({ notes: () => [note] }) });
  assert.deepEqual(JSON.parse(text), [{ id: noteId, title: '测试\n第二行', folder: '工作' }]);
});
