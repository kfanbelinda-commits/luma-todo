'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const base = 'be07d69abc40af0f7b5acf905a69ff730978b374';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
const files = git('ls-tree', '-r', '--name-only', base, '--', 'main.cjs', 'main', 'preload.cjs',
  'src/google-state.js', 'src/icloud-state.js', 'src/calendar-context-menu.js',
  'src/calendar-detail-enhance.js', 'src/week-view.js', 'src/local-settings.js').trim().split('\n');
for (const file of files) assert.equal(fs.readFileSync(file, 'utf8'), git('show', `${base}:${file}`), `${file} must match Windows 1.7.9`);
const functions = text => new Map([...text.matchAll(/^(?:async )?function (\w+)\([^\n]*\) \{\n.*?^\}/gms)].map(match => [match[1], match[0]]));
const before = functions(git('show', `${base}:src/app.js`));
const after = functions(fs.readFileSync('src/app.js', 'utf8'));
const allowed = new Set(['normalizeState', 'renderHeader', 'renderProjects', 'applyCalendarDetailHeight',
  'positionCalendarDetail', 'renderColorChoices', 'saveProject', 'bindEvents', 'init']);
let unchanged = 0;
for (const [name, body] of before) {
  if (allowed.has(name)) continue;
  assert.equal(after.get(name), body, `${name} must match Windows 1.7.9`);
  unchanged++;
}
assert.equal(after.get('normalizeState').replace('  input.settings.lifeLogEnabled = input.settings.lifeLogEnabled !== false;\n', ''), before.get('normalizeState'));
assert.equal(after.get('init').replace('  applyLifeLogEnabled(state.settings.lifeLogEnabled);\n', ''), before.get('init'));
const events = after.get('bindEvents')
  .replace('    $(\'#lifeLogEnabledToggle\').checked = state.settings.lifeLogEnabled !== false;\n', '')
  .replace(/  \$\('#lifeLogEnabledToggle'\)\.addEventListener\('change', async \(event\) => \{\n.*?\n  \}\);\n/s, '');
assert.equal(events, before.get('bindEvents'), 'Only the LifeLog UI preference wiring may change');
console.log(`Windows UI boundary: ${files.length} protected files and ${unchanged} renderer functions match v1.7.9`);
