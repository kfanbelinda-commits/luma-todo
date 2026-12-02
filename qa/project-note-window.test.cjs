'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { anchoredBounds, resizeWidth } = require('../main/project-note-window.cjs');

test('a project note sits ten pixels to the left with the exact todo panel dimensions', () => {
  const area = { x: 0, y: 25, width: 1440, height: 800 };
  const anchor = { x: 745, y: 92, width: 330, height: 590 };
  assert.deepEqual(anchoredBounds(anchor, area), { x: 405, y: 92, width: 330, height: 590 });
});

test('near the left edge the window fits on the right, including negative-coordinate monitors', () => {
  const area = { x: -1440, y: 40, width: 1440, height: 800 };
  const anchor = { x: -1420, y: 90, width: 350, height: 620 };
  assert.deepEqual(anchoredBounds(anchor, area), { x: -1060, y: 90, width: 350, height: 620 });
});

test('a smaller display scales both dimensions and keeps the window visible', () => {
  const area = { x: 0, y: 35, width: 420, height: 460 };
  const anchor = { x: 60, y: 80, width: 400, height: 800 };
  const bounds = anchoredBounds(anchor, area);
  assert.equal(bounds.width, 230);
  assert.equal(bounds.height, 460);
  assert.equal(bounds.y, 35);
  assert(bounds.x >= 0 && bounds.x + bounds.width <= area.width);
});

test('dragging the outside edge grows on either side without crossing the screen margin', () => {
  assert.equal(resizeWidth(330, 420, 342, 'left', 510), 408);
  assert.equal(resizeWidth(330, 420, 660, 'left', 510), 240);
  assert.equal(resizeWidth(330, 420, 0, 'left', 510), 510);
  assert.equal(resizeWidth(330, 420, 510, 'right', 760), 420);
});

test('custom width keeps the edge beside the todo panel fixed', () => {
  const area = { x: 0, y: 25, width: 1440, height: 800 };
  const anchor = { x: 745, y: 92, width: 330, height: 590 };
  const wide = anchoredBounds(anchor, area, 490, 'left');
  assert.deepEqual(wide, { x: 245, y: 92, width: 490, height: 590 });
  assert.deepEqual(anchoredBounds(anchor, area, 290, 'right'), { x: 1085, y: 92, width: 290, height: 590 });
});
