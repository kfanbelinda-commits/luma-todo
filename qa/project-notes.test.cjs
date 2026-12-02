'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createProjectNotes } = require('../main/project-notes.cjs');

const noteId = 'x-coredata://note-store/ICNote/p48';
function fixture() {
  let links = {};
  let choice = 'selection';
  let projectName = '测试<&>分类';
  let fail = false;
  const calls = [];
  const errors = [];
  const notes = createProjectNotes({
    getLinks: () => links, saveLinks: value => { links = value; },
    lookupProject: id => id === 'project' ? { name: projectName } : null,
    prompt: async () => choice,
    showError: error => errors.push(error),
    send: async (...args) => {
      calls.push(args);
      if (fail) throw new Error('Notes unavailable');
      return noteId;
    },
  });
  return { notes, calls, errors, choose: action => { choice = action; }, rename: name => { projectName = name; }, disconnect: () => { fail = true; } };
}

test('project links open exactly the chosen note after project rename and can be removed locally', async () => {
  const { notes, calls, choose, rename } = fixture();
  assert.deepEqual(notes.linked(), []);
  assert.deepEqual(await notes.perform('project'), ['project']);
  rename('新分类名');
  await notes.perform('project');
  choose('unlink');
  assert.deepEqual(await notes.perform('project', true), []);
  assert.deepEqual(calls, [['selection'], ['reveal', noteId]]);
});

test('new notes escape HTML and a failed replacement preserves the saved link', async () => {
  const { notes, calls, choose, disconnect, errors } = fixture();
  choose('create');
  await notes.perform('project');
  assert.deepEqual(calls, [['create', '<div>测试&lt;&amp;&gt;分类</div><div><br></div>'], ['reveal', noteId]]);
  choose('selection');
  disconnect();
  assert.deepEqual(await notes.perform('project', true), ['project']);
  assert.deepEqual(errors, ['Notes unavailable']);
});
