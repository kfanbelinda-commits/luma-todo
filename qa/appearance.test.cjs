'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalize } = require('../src/appearance.js');

test('legacy settings and old backups retain their light/dark appearance', () => {
  assert.deepEqual(normalize(), { palette: 'graphite', lightMode: false });
  assert.deepEqual(normalize({ lightMode: true }), { palette: 'paper', lightMode: true });
  assert.deepEqual(normalize({ lightMode: false }), { palette: 'graphite', lightMode: false });
});

test('saved palette is authoritative and keeps the compatibility flag aligned', () => {
  for (const [palette, lightMode] of [['graphite', false], ['paper', true], ['warm', true], ['dusk', false]]) {
    assert.deepEqual(normalize({ palette, lightMode: !lightMode }), { palette, lightMode });
    assert.deepEqual(normalize(JSON.parse(JSON.stringify({ palette, lightMode }))), { palette, lightMode });
  }
});

test('unknown and inherited palette names fall back safely', () => {
  for (const palette of ['unknown', '__proto__', 'constructor', null]) {
    assert.deepEqual(normalize({ palette, lightMode: true }), { palette: 'paper', lightMode: true });
    assert.deepEqual(normalize({ palette, lightMode: false }), { palette: 'graphite', lightMode: false });
  }
});

test('macOS top-left close buttons, unified UI/date font stack, and category progress cleanup stay wired', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.resolve(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  const stylesCss = fs.readFileSync(path.join(root, 'src/styles.css'), 'utf8');
  const graphiteCss = fs.readFileSync(path.join(root, 'src/theme-graphite.css'), 'utf8');
  const palettesCss = fs.readFileSync(path.join(root, 'src/palettes.css'), 'utf8');

  assert.match(html, /<header class="topbar drag-region">\s*<button id="macHideButton"/);
  assert.match(html, /<header class="calendar-header drag-region">\s*<button id="calendarHideButton"/);
  assert.equal(appJs.includes('class="project-progress"'), false);
  assert.equal(appJs.includes('openProjectMenu('), true);
  assert.equal(html.includes('id="projectCompletedAction"'), true);
  assert.match(stylesCss, /--ui-font:[^;]*-apple-system[^;]*PingFang SC/);
  assert.match(graphiteCss, /font-family:\s*var\(--ui-font\)/);
  assert.match(graphiteCss, /html\[data-platform="darwin"\]\s+#hideButton\s*\{\s*display:\s*none\s*!important;/);
  assert.match(graphiteCss, /input\[type="date"\][\s\S]*font-family:\s*var\(--ui-font\)/);
  assert.match(palettesCss, /\.task-date-label[\s\S]*font-weight:\s*500/);
});

test('LifeLog toggle, editor overflow containment, and LuckyDay compact header stay wired', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.resolve(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  const lifelogJs = fs.readFileSync(path.join(root, 'src/lifelog.js'), 'utf8');
  const lifelogCss = fs.readFileSync(path.join(root, 'src/lifelog.css'), 'utf8');
  const graphiteCss = fs.readFileSync(path.join(root, 'src/theme-graphite.css'), 'utf8');
  const extWindowCjs = fs.readFileSync(path.join(root, 'main/private-extension-window.cjs'), 'utf8');

  assert.match(html, /id="lifeLogEnabledToggle"/);
  assert.match(appJs, /function applyLifeLogEnabled\(/);
  assert.match(lifelogJs, /function setEnabled\(/);
  assert.match(lifelogCss, /html\[data-lifelog="off"\]\s+\[data-calendar-view="lifelog"\]/);
  assert.match(graphiteCss, /\.calendar-detail\s*\{[\s\S]*?overflow:\s*hidden;/);
  assert.match(graphiteCss, /\.calendar-editor-body\s*\{[\s\S]*?overflow-y:\s*auto;/);
  assert.match(extWindowCjs, /\.hd > h1, \.hd > p \{ display: none !important; \}/);
});

test('completed-count toggles align vertically across digit lengths and Jianchu marks default to bronze-gold', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const root = path.resolve(__dirname, '..');
  const palettesCss = fs.readFileSync(path.join(root, 'src/palettes.css'), 'utf8');
  const holidaysCss = fs.readFileSync(path.join(root, 'src/cn-holidays.css'), 'utf8');
  const weekCss = fs.readFileSync(path.join(root, 'src/week-view.css'), 'utf8');
  const extJs = fs.readFileSync(path.join(root, 'src/private-extensions.js'), 'utf8');

  assert.match(palettesCss, /\.project-group > \.completed-toggle\s*\{[^}]*min-width:\s*80px;[^}]*margin:\s*2px 8px 2px auto;[^}]*font-variant-numeric:\s*tabular-nums;/);
  assert.match(holidaysCss, /\.day-extension-mark\s*\{color:var\(--extension-color,\s*#d4a853\)/);
  assert.match(holidaysCss, /html\[data-theme="light"\]\s+\.day-extension-mark\s*\{color:var\(--extension-light-color,\s*#94681d\)/);
  assert.match(weekCss, /\.week-extension-mark\s*\{color:var\(--extension-color,\s*#d4a853\)/);
  assert.match(weekCss, /html\[data-theme="light"\]\s+\.week-extension-mark\s*\{color:var\(--extension-light-color,\s*#94681d\)/);

  const noop = () => ({
    hidden: false, open: false, style: {}, textContent: '',
    append() {}, addEventListener() {}, setAttribute() {}, replaceChildren() {},
    attachShadow() { return { append() {}, replaceChildren() {}, addEventListener() {}, querySelector: () => null }; },
  });
  const sandbox = {
    window: {
      luma: {
        privateExtensionMarks: async () => ({
          marks: [{ dateKey: '2026-11-24', label: '成日', short: '成' }],
        }),
      },
    },
    document: { querySelector: () => noop(), createElement: () => noop() },
  };
  vm.runInNewContext(extJs, sandbox);
  sandbox.window.LumaExtensions.setStatus({
    activated: true,
    plugins: [{ id: 'luckyday', name: '吉课通书', version: '0.5.1', apiVersion: 2, contributions: { dayMarks: true } }],
  });
  return sandbox.window.LumaExtensions.ensureRange('2026-11-01', '2026-11-30').then(() => {
    const html = sandbox.window.LumaExtensions.badges('2026-11-24', 'day-extension-mark', true);
    assert.match(html, /class="day-extension-mark"/);
    assert.equal(html.includes('inherit'), false);
    assert.match(html, />成<\/span>/);
  });
});

test('Unslop UI refinements remove decorative clutter and preserve LuckyDay header/tab constraints', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.resolve(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const graphiteCss = fs.readFileSync(path.join(root, 'src/theme-graphite.css'), 'utf8');
  const extWindowCjs = fs.readFileSync(path.join(root, 'main/private-extension-window.cjs'), 'utf8');
  const preloadCjs = fs.readFileSync(path.join(root, 'main/luckyday-window-preload.cjs'), 'utf8');

  assert.equal(html.includes('class="spark"'), false);
  assert.equal(html.includes('id="addTask"'), false);
  assert.equal(html.includes('class="eyebrow"'), false);
  assert.equal(html.includes('class="experimental-badge"'), false);
  assert.equal(html.includes('id="calendarItemTypeHint"'), false);
  assert.match(html, /<div class="modal-title"><h3>偏好设置<\/h3>/);
  assert.match(graphiteCss, /\.new-project-button\s*\{[\s\S]*?display:\s*inline-flex;[\s\S]*?width:\s*auto;[\s\S]*?border-radius:\s*8px;/);
  assert.match(extWindowCjs, /\.hd > h1, \.hd > p \{ display: none !important; \}/);
  assert.match(extWindowCjs, /\.hd \.tabs \{[\s\S]*?border-radius: 10px !important;/);
  assert.match(extWindowCjs, /\.card, \.calendar \{ border-radius: 12px !important; \}/);
  assert.match(preloadCjs, /\.cal-menu summary \{[\s\S]*?border-radius: 8px !important;/);

  const luckyIndexHtml = path.resolve(root, '../luckyday-luma/web/index.html');
  if (fs.existsSync(luckyIndexHtml)) {
    const luckyHtml = fs.readFileSync(luckyIndexHtml, 'utf8');
    assert.match(luckyHtml, /id="tabHome"[^>]*>今日tips<\/button>/);
  }

  const palettesCss = fs.readFileSync(path.join(root, 'src/palettes.css'), 'utf8');
  assert.match(palettesCss, /--ll-marker:\s*#f3df7d/);
  assert.match(palettesCss, /--ll-today-circle:\s*url\("data:image\/svg\+xml/);
  assert.match(palettesCss, /html\[data-theme="light"\]\[data-palette="warm"\]\s+\.calendar-panel\s+\.today\s+\.day-number\s*\{[\s\S]*?var\(--ll-today-circle\)/);
});

