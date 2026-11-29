/* Powered by Kevin Ngo's genuine LooseleafInkCore (pen.ts variable-pressure nibs,
   blobFill misregistration, calendarGridRecipe with dry-graphite grain & overshoots,
   chisel highlight & measured soft-pencil strikeLines). */
(function () {
  const Core = window.LooseleafInkCore;
  if (!Core) return;
  const {
    Ink, box, chain, line, seg, strike, highlight,
    blobFill, wash, roundRectPoly, clamp, makeRng
  } = Core;

  const measureCanvas = document.createElement('canvas');
  const measureCtx = measureCanvas.getContext('2d');

  function isWarmActive() {
    const root = document.documentElement;
    return root.dataset.theme === 'light' && root.dataset.palette === 'warm';
  }

  function resolveVars(svgMarkup) {
    return svgMarkup
      .split('var(--ll-ink)').join('#2a241e')
      .split('var(--ll-ink-you)').join('#2c4f9e')
      .split('var(--ll-pencil)').join('#6e655a')
      .split('var(--ll-pencil-mark)').join('#8d8477')
      .split('var(--ll-marker)').join('#df6b3c')
      .split('var(--ll-hi)').join('#f6e27f')
      .split('var(--ll-red)').join('#c24734')
      .split('var(--ll-green)').join('#5c8558')
      .split('var(--ll-focus)').join('#b8623e')
      .split('var(--ll-slip)').join('#fdfaf3')
      .split('var(--ll-paper-shade)').join('#eee5d4')
      .split('var(--ll-blend)').join('multiply');
  }

  function toCssUrl(w, h, innerMarkup, pad = 0, defs = '') {
    const vw = w + pad * 2, vh = h + pad * 2;
    const doc = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${vw} ${vh}" width="${vw}" height="${vh}" fill="none">${defs}${resolveVars(innerMarkup)}</svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(doc)}")`;
  }

  function drawButton(el, w, h) {
    const isCalNav = el.matches('.month-controls .icon-button, .month-controls .soft-button');
    const isQuietIcon = el.matches('.topbar .icon-button') && !el.matches('.active, [aria-pressed="true"]');
    const isPrimary = el.matches('.primary-button, .new-project-button, .calendar-detail-add');
    const isDanger = el.matches('.danger-button');
    const isActive = el.matches('.active, .expanded, [aria-pressed="true"]');
    const isSwitchWrap = el.matches('.calendar-view-switch');
    const seed = `btn:${el.id || el.getAttribute('aria-label') || el.textContent?.trim()?.slice(0, 12) || el.className}`;
    const mode = isCalNav ? 'CN' : isQuietIcon ? 'QI' : isPrimary ? 'P' : isDanger ? 'D' : isActive ? 'A' : isSwitchWrap ? 'S' : 'O';
    const key = `${w}x${h}:${mode}`;
    if (el.dataset.llRendered === key) return;
    el.dataset.llRendered = key;

    const pad = 4;
    const r = isCalNav ? 4.4 : clamp(h * 0.11, 2.5, 4.2);
    const body = roundRectPoly(1.2, 1.2, w - 2.4, h - 2.4, r);

    const buildState = (hovered) => {
      const ink = new Ink(seed, { tier: 'lo', grain: false });
      ink.lean();
      ink.layer('rest', () => {
        if (isCalNav) {
          /* Looseleaf Calendar `<` / `>` / `今天`: whisper-thin graphite pencil rounded square */
          ink.poly('under', body, 'slip', hovered ? 0.92 : 0.62);
          if (hovered) wash(ink, body, 'hi', { alpha: 0.40 });
          box(ink, 1.0, 1.0, w - 2.0, h - 2.0, {
            pen: 'pencil.fine',
            corner: r,
            loose: 0.68,
            wobble: 0.85,
            opts: { alpha: hovered ? 0.92 : 0.72, width: 0.95 }
          });
          return;
        }
        if (isSwitchWrap) {
          ink.poly('under', body, 'paper-shade', 0.88);
          box(ink, 1, 1, w - 2, h - 2, { pen: 'pencil', corner: r });
          return;
        }
        if (isQuietIcon) {
          ink.poly('under', body, 'slip', hovered ? 0.95 : 0.76);
          if (hovered) wash(ink, body, 'hi', { alpha: 0.44 });
          box(ink, 1.0, 1.0, w - 2.0, h - 2.0, {
            pen: 'pencil.fine',
            corner: r,
            loose: 0.66,
            opts: { alpha: hovered ? 0.90 : 0.68, width: 0.96 }
          });
          return;
        }
        if (isPrimary) {
          blobFill(ink, body, 'marker', { alpha: hovered ? 0.96 : 0.88, mis: 1.4, rough: 0.13 });
        } else if (isDanger) {
          blobFill(ink, body, 'red', { alpha: 0.90, mis: 1.3, rough: 0.13 });
        } else if (isActive) {
          blobFill(ink, body, 'hi', { alpha: 0.86, mis: 1.3, rough: 0.13 });
        } else {
          ink.poly('under', body, 'slip', 0.95);
          if (hovered) wash(ink, body, 'hi', { alpha: 0.48 });
        }
        box(ink, 0.9, 0.9, w - 1.8, h - 1.8, { pen: 'ink.fine', corner: r, opts: { width: 1.05, alpha: 0.88 } });
        const d = 1.9;
        ink.lines([
          {
            pts: chain([[r + d + 1.5, h + d - 0.5], [w + d - 0.5, h + d - 0.5], [w + d - 0.5, r + d + 1.5]], [0.18, -0.14], Math.max(2.0, r), ink.next('drop')),
            o: { start: 'soft', end: 'soft', wobble: 0.24, dry: 0 }
          }
        ], 'ink.fine', { width: 0.92, alpha: 0.72 });
      });
      return toCssUrl(w, h, ink.toSvg({ w, h, pad }).svg, pad);
    };

    el.style.setProperty('--ll-btn-bg', buildState(false));
    el.style.setProperty('--ll-btn-bg-hover', buildState(true));
  }

  function drawField(el, w, h) {
    const seed = `fld:${el.id || el.name || el.placeholder || 'input'}`;
    const key = `${w}x${h}`;
    if (el.dataset.llRendered === key) return;
    el.dataset.llRendered = key;

    const pad = 2;
    const r = 3.2;
    const body = roundRectPoly(1.2, 1.2, w - 2.4, h - 2.4, r);
    const ink = new Ink(seed, { tier: 'lo', grain: false });
    ink.layer('rest', () => {
      ink.poly('under', body, 'slip', 0.95);
      box(ink, 1.0, 1.0, w - 2.0, h - 2.0, { pen: 'pencil', corner: r, loose: 0.76, opts: { alpha: 0.84, width: 0.95 } });
      line(ink, 4, h - 2.2, w - 5, h - 2.0, { pen: 'pencil.fine', opts: { alpha: 0.34, simple: true } });
    });
    let inner = ink.toSvg({ w, h, pad }).svg;
    if (el.tagName === 'SELECT') {
      inner += `<path d="M ${w - 19} ${Math.round(h / 2 - 2)} L ${w - 14.5} ${Math.round(h / 2 + 2.8)} L ${w - 10} ${Math.round(h / 2 - 2.2)}" stroke="#3a3128" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
    }
    el.style.setProperty('--ll-field-svg', toCssUrl(w, h, inner, pad));
  }

  function drawSheet(el, w, h) {
    /* Only taped/clipped popups & drawers carry sketched inner borders;
       main #calendarPanel and #todoPanel are clean-cut mulberry/ivory sheets! */
    const isAlert = el.matches('#icloudConflictDialog, #googleConflictDialog, #googleDisconnectDialog, #scheduleDialog, .calendar-detail');
    const seed = `sheet:${el.id || el.className}`;
    const key = `${w}x${h}:${isAlert ? 'A' : 'M'}`;
    if (el.dataset.llRendered === key) return;
    el.dataset.llRendered = key;

    const ink = new Ink(seed, { tier: 'lo', grain: false });
    ink.layer('rest', () => {
      box(ink, 1.0, 1.0, w - 2.0, h - 2.0, { pen: 'ink.fine', corner: 2.0, loose: 0.68, opts: { alpha: 0.82 } });
      if (isAlert) {
        box(ink, 3.8, 3.8, w - 7.6, h - 7.6, { pen: 'pencil.fine', corner: 1.5, loose: 0.52, opts: { alpha: 0.46 } });
      }
    });
    el.style.setProperty('--ll-sheet-border', toCssUrl(w, h, ink.toSvg({ w, h, pad: 0 }).svg, 0));
  }

  function drawCalendarGrid(el, w, h) {
    const cells = el.querySelectorAll(':scope > .calendar-day').length;
    const rows = Math.max(5, Math.round(cells / 7) || 6);
    const key = `${w}x${h}:${rows}:hand`;
    if (el.dataset.llRendered === key) return;
    el.dataset.llRendered = key;

    const pad = 8;
    const rowH = h / rows;
    const colW = w / 7;
    const rng = makeRng('looseleaf-cal-grid-v2');

    /* Hand-pulled ink top rule + dry-graphite pencil row & column rules with authentic overshoots */
    const topInk = new Ink('cal-top-rule', { tier: 'hi', grain: false });
    topInk.layer('rest', () => {
      topInk.stroke(
        seg(-5.5, 0.6, w + 6.0, 0.7, -0.28, 16),
        'ink.fine',
        { width: 1.12, alpha: 0.86, wobble: 0.34, start: 'pool', end: 'flick' }
      );
    });

    const pencilInk = new Ink('cal-pencil-rules', { tier: 'hi', grain: false });
    pencilInk.layer('rest', () => {
      for (let r = 1; r <= rows; r++) {
        const y = r * rowH;
        const ovL = rng.range(3.2, 5.0);
        const ovR = rng.range(3.4, 5.2);
        const bow = rng.gauss(0, 0.28);
        const dy = rng.gauss(0, 0.22);
        pencilInk.stroke(
          seg(-ovL, y - dy, w + ovR, y + dy, bow, 14),
          'pencil',
          {
            width: r === rows ? 0.94 : 0.86,
            alpha: r === rows ? 0.72 : 0.58,
            wobble: 0.38,
            start: 'soft',
            end: 'soft'
          }
        );
      }
      for (let c = 0; c <= 7; c++) {
        const x = c * colW;
        const edge = c === 0 || c === 7;
        const ovB = rng.range(2.4, 4.0);
        const bow = rng.gauss(0, 0.24);
        const dx = rng.gauss(0, 0.20);
        pencilInk.stroke(
          seg(x - dx, 0.8, x + dx, h + ovB, bow, 12),
          'pencil.fine',
          {
            width: edge ? 0.96 : 0.88,
            alpha: edge ? 0.62 : 0.48,
            wobble: 0.36,
            start: 'soft',
            end: 'flick'
          }
        );
      }
    });

    const defs = `<defs><filter id="llg" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.95" numOctaves="2" seed="19" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.52 0.64" result="m"/><feComposite in="SourceGraphic" in2="m" operator="in"/></filter></defs>`;
    const combined = `${topInk.toSvg({ w, h, pad }).svg}<g filter="url(#llg)">${pencilInk.toSvg({ w, h, pad }).svg}</g>`;
    el.style.setProperty('--ll-calgrid-svg', toCssUrl(w, h, combined, pad, defs));
  }

  function drawCategoryHighlight(el, w, h) {
    if (el.closest('.project-group.collapsed')) {
      el.style.removeProperty('--ll-hl-svg');
      el.dataset.llRendered = 'collapsed';
      return;
    }
    const key = `${w}x${h}:open`;
    if (el.dataset.llRendered === key) return;
    el.dataset.llRendered = key;

    const ink = new Ink(`cat-hl:${el.textContent?.trim()}`, { tier: 'lo', grain: false });
    ink.layer('rest', () => {
      highlight(ink, 2, 3, Math.max(20, w - 4), Math.max(13, h - 5), { k: 0.78, opts: { alpha: 0.78 } });
    });
    el.style.setProperty('--ll-hl-svg', toCssUrl(w, h, ink.toSvg({ w, h, pad: 2 }).svg, 2));
  }

  function measureInputTextWidth(input) {
    if (!input || !input.value) return 0;
    if (!measureCtx) return input.value.length * 13;
    const cs = window.getComputedStyle(input);
    measureCtx.font = `${cs.fontWeight || '400'} ${cs.fontSize || '13.5px'} ${cs.fontFamily || 'sans-serif'}`;
    return measureCtx.measureText(input.value).width;
  }

  function drawCompletedStrike(copyEl, w, h) {
    const row = copyEl.closest('.task-item');
    const done = row && (row.classList.contains('completed') || row.classList.contains('pending-completion'));
    if (!done) {
      if (!copyEl.dataset.llRendered) return;
      copyEl.style.removeProperty('--ll-strike-svg');
      delete copyEl.dataset.llRendered;
      return;
    }
    const input = copyEl.querySelector('.task-title');
    const measured = measureInputTextWidth(input);
    const strikeW = clamp(Math.round(measured + 2), 20, Math.max(20, w - 4));
    const key = `${strikeW}x${h}:soft`;
    if (copyEl.dataset.llRendered === key) return;
    copyEl.dataset.llRendered = key;

    const ink = new Ink(`strike:${input?.value || 'done'}`, { tier: 'lo', grain: false });
    ink.layer('rest', () => {
      strike(ink, 0, h * 0.54, strikeW, {
        pen: 'pencil.fine',
        opts: { alpha: 0.42, width: 0.78, wobble: 0.34 }
      });
    });
    copyEl.style.setProperty('--ll-strike-svg', toCssUrl(w, h, ink.toSvg({ w, h, pad: 0 }).svg, 0));
  }

  function mkProp(cls) {
    const el = document.createElement('span');
    el.className = `ll-prop ${cls}`;
    el.setAttribute('aria-hidden', 'true');
    return el;
  }

  function ensureStationeryProps() {
    if (!isWarmActive()) return;

    const shell = document.getElementById('app');
    if (shell && !shell.querySelector(':scope > .ll-prop-desk-coffee')) {
      shell.appendChild(mkProp('ll-prop-desk-coffee'));
    }

    const cal = document.getElementById('calendarPanel');
    if (cal) {
      if (!cal.querySelector(':scope > .ll-prop-cal-stubby')) {
        cal.append(
          mkProp('ll-prop-cal-tape'),
          mkProp('ll-boil ll-prop-cal-stubby'),
          mkProp('ll-boil ll-prop-cal-acorns')
        );
      }
    }

    const todo = document.getElementById('todoPanel');
    if (todo) {
      if (!todo.querySelector(':scope > .ll-prop-todo-sun')) {
        todo.append(
          mkProp('ll-prop-todo-tape'),
          mkProp('ll-boil ll-prop-todo-sun'),
          mkProp('ll-prop-ribbon')
        );
      }
      const scroll = todo.querySelector('.task-scroll');
      const groups = document.getElementById('projectGroups');
      const addProject = document.getElementById('newProjectButton');
      if (scroll && groups && addProject && !todo.querySelector(':scope > .ll-notepad-filler')) {
        const filler = document.createElement('div');
        filler.className = 'll-prop ll-notepad-filler';
        filler.setAttribute('aria-hidden', 'true');
        filler.append(mkProp('ll-boil ll-prop-todo-stubby'), mkProp('ll-boil ll-prop-garden'));
        todo.appendChild(filler);
        const positionFiller = () => {
          const panel = todo.getBoundingClientRect();
          const listEnd = addProject.getBoundingClientRect().bottom;
          const start = listEnd - panel.top + 8;
          filler.hidden = panel.height - start < 68;
          filler.style.setProperty('--ll-notepad-start', `${start}px`);
        };
        const notepadObserver = new ResizeObserver(positionFiller);
        [todo, groups, addProject].forEach(element => notepadObserver.observe(element));
        scroll.addEventListener('scroll', positionFiller, { passive: true });
        positionFiller();
      }
    }

    document.querySelectorAll('#icloudConflictDialog, #googleConflictDialog, #googleDisconnectDialog, #scheduleDialog, #calendarDetail').forEach((dlg) => {
      if (!dlg.querySelector(':scope > .ll-prop-modal-sparkles-l')) {
        dlg.append(
          mkProp('ll-prop-tape ll-prop-tape-l'),
          mkProp('ll-prop-tape ll-prop-tape-r'),
          mkProp('ll-boil ll-prop-modal-sparkles-l')
        );
      }
    });

    document.querySelectorAll('#projectDialog, #settingsDialog').forEach((dlg) => {
      if (!dlg.querySelector(':scope > .ll-prop-modal-sparkles-r')) {
        dlg.append(
          mkProp('ll-prop-modal-binder'),
          mkProp('ll-boil ll-prop-modal-sparkles-r')
        );
      }
    });
  }

  function renderElement(el) {
    if (!isWarmActive()) return;
    const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight);
    if (w < 6 || h < 6) return;

    if (el.id === 'calendarGrid') return drawCalendarGrid(el, w, h);
    if (el.classList.contains('project-name')) return drawCategoryHighlight(el, w, h);
    if (el.classList.contains('task-copy')) return drawCompletedStrike(el, w, h);
    if (el.matches('.modal, .calendar-detail')) return drawSheet(el, w, h);
    if (el.matches('.quick-input-wrap, .project-quick-input, .modal label > input, .modal textarea, .modal select, .calendar-editor-body input, .calendar-editor-body select, .calendar-editor-body textarea')) {
      return drawField(el, w, h);
    }
    return drawButton(el, w, h);
  }

  const observed = new WeakSet();
  const ro = new ResizeObserver((entries) => {
    if (!isWarmActive()) return;
    for (const entry of entries) renderElement(entry.target);
  });

  const ALL_TARGETS = [
    '#calendarGrid',
    '.modal',
    '.calendar-detail',
    '.quick-input-wrap',
    '.date-summary',
    '.topbar .icon-button',
    '.month-controls .icon-button',
    '.month-controls .soft-button',
    '.calendar-view-switch',
    '.primary-button',
    '.secondary-button',
    '.soft-button',
    '.danger-button',
    '.new-project-button',
    '.calendar-detail-add',
    '.project-group .project-name',
    '.task-item .task-copy',
    '.modal label > input',
    '.modal textarea',
    '.modal select',
    '.calendar-editor-body input',
    '.calendar-editor-body select',
    '.calendar-editor-body textarea',
    '.project-quick-input',
  ].join(', ');

  function scanAll() {
    if (!isWarmActive()) return;
    ensureStationeryProps();
    document.querySelectorAll(ALL_TARGETS).forEach((el) => {
      if (!observed.has(el)) {
        observed.add(el);
        ro.observe(el);
      }
      renderElement(el);
    });
  }

  let raf = 0;
  function scheduleScan() {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      scanAll();
    });
  }

  window.addEventListener('DOMContentLoaded', () => {
    scanAll();
    new MutationObserver(scheduleScan).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-palette', 'open', 'class', 'aria-pressed', 'aria-expanded'],
      childList: true,
      subtree: true,
    });
  });
})();
