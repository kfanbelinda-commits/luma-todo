'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { bind } = require('../src/project-list-drag.js');

function target() {
  const handlers = new Map();
  return {
    addEventListener(type, handler) { handlers.set(type, handler); },
    dispatch(type, options = {}) {
      const event = { pointerId: 1, button: 0, cancelable: true, preventDefault() {},
        stopPropagation() {}, clientX: 10, clientY: 10, ...options };
      handlers.get(type)?.(event);
    },
  };
}
function element(dataset = {}, top = 0) {
  const classes = new Set();
  return {
    dataset, isConnected: true,
    classList: { add: (name) => classes.add(name), remove: (name) => classes.delete(name), contains: (name) => classes.has(name) },
    getBoundingClientRect: () => ({ top, height: 20 }),
  };
}
function fixture(type = 'task') {
  const selectors = { group: '.project-group[data-project-id]', row: '.task-list > .task-item[data-task-id]:not(.completed)', day: '.calendar-day[data-date]' };
  const from = element({ projectId: 'p1' });
  const source = type === 'task' ? element({ taskId: 't1' }) : from;
  const destination = element({ projectId: 'p2' }, 40);
  destination.querySelector = () => destination;
  const row = element({ taskId: 't2' }, 80);
  const day = element({ date: '2026-11-30' });
  const handle = { dataset: { listDrag: type }, closest: (selector) => ({ [selectors.group]: from, [selectors.row]: source })[selector] };
  const hit = { row: { closest: (selector) => ({ [selectors.group]: destination, [selectors.row]: row })[selector] },
    same: { closest: (selector) => ({ [selectors.group]: from, [selectors.row]: source })[selector] },
    group: { closest: (selector) => selector === selectors.group ? destination : null },
    day: { closest: (selector) => selector === selectors.day ? day : null },
  };
  let point = hit.same;
  let pointer = null;
  const calls = [];
  const host = Object.assign(target(), {
    closest: () => null, contains: () => true,
    setPointerCapture: (id) => { pointer = id; },
    hasPointerCapture: (id) => pointer === id,
    releasePointerCapture: () => { pointer = null; },
  });
  const surface = Object.assign(target(), { requestAnimationFrame: () => 1, cancelAnimationFrame() {} });
  const actions = Object.fromEntries(['reorderProject', 'reorderTask', 'moveTaskToProject', 'moveTaskToDate']
    .map((name) => [name, (...args) => { calls.push([name, ...args]); }]));
  bind(host, actions, { surface, page: { elementFromPoint: () => point } });
  return {
    calls, source, row, day, destination, surface,
    grab: () => host.dispatch('pointerdown', { target: { closest: () => handle } }),
    point: (place) => { point = hit[place] || null; },
    captured: () => pointer,
  };
}

test('task grip previews and commits once using the position at release', async () => {
  const f = fixture();
  f.grab();
  assert.equal(f.captured(), 1);
  f.point('row');
  f.surface.dispatch('pointermove', { clientY: 84 });
  assert.ok(f.row.classList.contains('drop-before'));
  f.surface.dispatch('pointerup', { clientY: 97 });
  f.surface.dispatch('pointerup', { clientY: 97 });
  await Promise.resolve();
  assert.deepEqual(f.calls, [['reorderTask', 't1', 't2', true, 'p2']]);
  assert.equal(f.captured(), null);
  assert.equal(f.row.classList.contains('drop-before'), false);
});

test('a category grip moves the category, and a task grip can drop into an empty category', async () => {
  for (const [type, expected] of [['project', ['reorderProject', 'p1', 'p2', false]],
    ['task', ['moveTaskToProject', 't1', 'p2']]]) {
    const f = fixture(type);
    f.grab();
    f.point('group');
    f.surface.dispatch('pointermove', { clientY: 42 });
    f.surface.dispatch('pointerup', { clientY: 42 });
    await Promise.resolve();
    assert.deepEqual(f.calls, [expected]);
  }
});

test('a task can drop on a month date, but cancelling or releasing outside changes nothing', async () => {
  const f = fixture();
  f.grab();
  f.point('day');
  f.surface.dispatch('pointermove', { clientY: 42 });
  assert.ok(f.day.classList.contains('drag-over'));
  f.surface.dispatch('pointerup', { pointerId: 2, clientY: 42 });
  assert.equal(f.captured(), 1);
  f.surface.dispatch('pointerup', { clientY: 42 });
  await Promise.resolve();
  assert.deepEqual(f.calls, [['moveTaskToDate', 't1', '2026-11-30']]);
  for (const outcome of ['pointercancel', 'blur', 'outside', 'click']) {
    const next = fixture();
    next.grab();
    next.point('row');
    if (outcome !== 'click') next.surface.dispatch('pointermove', { clientY: 42 });
    if (outcome === 'outside') next.point('outside');
    next.surface.dispatch(outcome === 'outside' || outcome === 'click' ? 'pointerup' : outcome);
    await Promise.resolve();
    assert.deepEqual(next.calls, [], outcome);
    assert.equal(next.captured(), null);
  }
});
