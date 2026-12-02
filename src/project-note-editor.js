(function () {
  const byId = id => document.getElementById(id);
  const allowed = new Set(['DIV', 'P', 'BR', 'STRONG', 'B', 'I', 'EM', 'U', 'S', 'H1', 'H2', 'H3', 'H4', 'UL', 'OL', 'LI', 'A', 'SPAN', 'MARK', 'BLOCKQUOTE']);
  const discard = new Set(['SCRIPT', 'STYLE', 'TITLE', 'IFRAME', 'OBJECT', 'SVG', 'VIDEO', 'AUDIO', 'IMG', 'TEMPLATE', 'FORM']);

  function cleanHtml(html) {
    const source = document.createElement('template');
    source.innerHTML = html;
    const output = document.createElement('div');
    function copy(node, into) {
      if (node.nodeType === Node.TEXT_NODE) {
        into.append(document.createTextNode(node.data));
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE || discard.has(node.tagName)) return;
      const tag = allowed.has(node.tagName) ? node.tagName : '';
      const item = tag ? document.createElement(tag) : into;
      if (tag === 'A') {
        const href = node.getAttribute('href')?.trim() || '';
        if (/^https?:\/\//i.test(href)) item.setAttribute('href', href);
      }
      if (tag === 'SPAN' || tag === 'MARK') {
        const color = node.style.backgroundColor;
        if (color && color !== 'transparent' || tag === 'MARK') item.style.backgroundColor = '#f7dd7e';
        if (node.style.fontWeight === 'bold' || Number(node.style.fontWeight) >= 600) item.style.fontWeight = 'bold';
        if (node.style.fontStyle === 'italic') item.style.fontStyle = 'italic';
      }
      for (const child of node.childNodes) copy(child, item);
      if (tag === 'SPAN' && !item.hasAttribute('style')) into.append(...item.childNodes);
      else if (tag) into.append(item);
    }
    for (const node of source.content.childNodes) copy(node, output);
    return output.textContent.trim() ? output.innerHTML : '';
  }

  function checkmark(checked) {
    const box = document.createElement('span');
    box.className = 'project-note-checkbox';
    box.contentEditable = 'false';
    box.setAttribute('role', 'checkbox');
    box.setAttribute('aria-checked', String(checked));
    box.setAttribute('aria-label', '勾选此项');
    box.tabIndex = 0;
    box.textContent = checked ? '☑' : '☐';
    return box;
  }

  function compactSpacing(host) {
    const meaningful = node => Boolean(node.textContent.replace(/[\u200b\u200c\u200d\ufeff]/g, '').trim());
    const structural = 'h1,h2,h3,h4,ul,ol';
    for (const node of host.querySelectorAll('h1,h2,h3,h4,li')) {
      if (!meaningful(node)) node.remove();
      else while (node.lastChild?.nodeName === 'BR') node.lastChild.remove();
    }
    for (const node of [...host.querySelectorAll('ul,ol')].reverse()) {
      if (!meaningful(node)) node.remove();
    }
    const isBlankLine = node => node.nodeName === 'BR' || (['P', 'DIV'].includes(node.nodeName) && !meaningful(node));
    for (const block of [host, ...host.querySelectorAll('div,p,blockquote')].reverse()) {
      const children = [...block.childNodes].filter(node => node.nodeType !== Node.TEXT_NODE || meaningful(node));
      for (let index = 0; index < children.length; index++) {
        if (!isBlankLine(children[index])) continue;
        const first = index;
        while (isBlankLine(children[index + 1] || {})) index++;
        const before = children[first - 1];
        const after = children[index + 1];
        const insideParagraph = before && after && !before.matches?.(structural) && !after.matches?.(structural);
        for (let offset = first + (insideParagraph ? 1 : 0); offset <= index; offset++) children[offset].remove();
      }
    }
  }

  const completedHighlight = 'luma-completed-note-item';
  const noteBlock = 'div,p,li,ul,ol,blockquote,h1,h2,h3,h4';

  function paintCompletedItems(host) {
    if (!CSS.highlights) return;
    const completed = new Highlight();
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let checkedBlock = null;
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.nodeType === Node.ELEMENT_NODE) {
        if (node.matches('.project-note-checkbox')) {
          checkedBlock = node.getAttribute('aria-checked') === 'true' ? node.parentElement.closest(noteBlock) : null;
        } else if (node.matches(noteBlock + ',br')) {
          checkedBlock = null;
        }
      } else if (checkedBlock && node.data.trim() && !node.parentElement.closest('.project-note-checkbox')
        && node.parentElement.closest(noteBlock) === checkedBlock) {
        const range = new Range();
        range.selectNodeContents(node);
        completed.add(range);
      }
    }
    CSS.highlights.set(completedHighlight, completed);
  }

  function showHtml(host, html, editable) {
    host.innerHTML = cleanHtml(html);
    compactSpacing(host);
    if (!editable) return;
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    const candidates = [];
    while (walker.nextNode()) {
      const text = walker.currentNode;
      if (/[☐☑](?=\s|$)/u.test(text.data)) candidates.push(text);
    }
    for (const text of candidates) {
      const nodes = document.createDocumentFragment();
      let cursor = 0;
      for (const match of text.data.matchAll(/[☐☑](?=\s|$)/gu)) {
        nodes.append(text.data.slice(cursor, match.index), checkmark(match[0] === '☑'));
        cursor = match.index + 1;
      }
      nodes.append(text.data.slice(cursor));
      text.replaceWith(nodes);
    }
    paintCompletedItems(host);
  }

  function create({ pair }) {
    const dialog = byId('projectNoteEditor');
    const content = byId('projectNoteBody');
    const status = byId('projectNoteState');
    let session = null;
    let timer;

    function paint(doc) {
      if (!session) return;
      session.doc = doc;
      byId('projectNoteSync').hidden = !doc.linked;
      byId('projectNoteSync').textContent = doc.enabled ? '同步' : '启用同步';
      byId('projectNotePairInitial').hidden = doc.linked;
      byId('projectNotePause').hidden = !doc.enabled;
      byId('projectNoteApple').hidden = !doc.linked;
      byId('projectNotePair').textContent = doc.linked ? '更换关联' : '关联 Apple 备忘录';
      const conflict = byId('projectNoteConflict');
      conflict.hidden = !doc.conflict;
      if (doc.conflict) showHtml(byId('projectNoteAppleVersion'), doc.conflict.appleHtml, false);
      else byId('projectNoteAppleVersion').replaceChildren();
      status.textContent = doc.status || (doc.enabled ? '双向同步已开启' : '保存在这台 Mac 上');
    }

    function handleError(error) {
      status.textContent = error.message.replace(/^.*?Error: /, '');
    }

    async function flush(current) {
      if (!current.dirty) return;
      const html = cleanHtml(content.innerHTML);
      await window.luma.projectNoteDocument(current.id, 'save', html);
      current.dirty = cleanHtml(content.innerHTML) !== html;
    }

    async function run(action) {
      const current = session;
      if (!current || current.busy) return;
      current.busy = true;
      clearTimeout(timer);
      try {
        await flush(current);
        const editVersion = current.editVersion;
        if (action === 'save') {
          status.textContent = '已保存在这台 Mac';
          return;
        }
        if (current.dirty || current.closing) return;
        content.contentEditable = 'false';
        status.textContent = '正在同步…';
        const doc = await window.luma.projectNoteDocument(current.id, action);
        if (session !== current) return;
        if (current.editVersion === editVersion && doc.html !== current.doc?.html
          && cleanHtml(doc.html) !== cleanHtml(content.innerHTML)) showHtml(content, doc.html, true);
        paint(doc);
      } catch (error) {
        if (session === current) handleError(error);
      } finally {
        current.busy = false;
        if (session === current) {
          if (!current.closing) content.contentEditable = 'true';
          if (current.dirty && !current.closing) scheduleSave();
        }
      }
    }

    function changed() {
      if (!session?.doc || content.contentEditable === 'false') return;
      paintCompletedItems(content);
      session.editVersion++;
      session.dirty = true;
      scheduleSave();
    }

    function scheduleSave() {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (session) void run(session.doc.enabled && !session.doc.conflict && document.activeElement !== content ? 'sync' : 'save');
      }, 500);
    }

    async function refresh(loadOnly = false) {
      const current = session;
      if (!current || current.busy) return;
      try {
        const doc = await window.luma.projectNoteDocument(current.id, 'load');
        if (session !== current) return;
        if (!current.doc) {
          showHtml(content, doc.html, true);
          content.contentEditable = 'true';
        }
        paint(doc);
        if (!loadOnly && doc.enabled) void run('sync');
      } catch (error) {
        if (session === current) handleError(error);
      }
    }

    async function close(closeWindow = true) {
      const current = session;
      if (!current) {
        if (closeWindow) await window.luma.closeProjectNotePanel();
        return true;
      }
      if (current.closing) return;
      current.closing = true;
      try {
        content.contentEditable = 'false';
        if (current.dirty) await flush(current);
        clearTimeout(timer);
        if (!current.busy && current.doc?.enabled && !current.doc.conflict) {
          void window.luma.projectNoteDocument(current.id, 'sync').catch(() => {});
        }
        session = null;
        dialog.hidden = true;
        content.replaceChildren();
        CSS.highlights?.delete(completedHighlight);
        byId('projectNoteAppleVersion').replaceChildren();
        if (closeWindow) await window.luma.closeProjectNotePanel();
        return true;
      } catch (error) {
        content.contentEditable = 'true';
        handleError(error);
        return false;
      } finally { current.closing = false; }
    }

    content.addEventListener('input', changed);
    content.addEventListener('paste', event => {
      event.preventDefault();
      document.execCommand('insertText', false, event.clipboardData?.getData('text/plain') || '');
    });
    content.addEventListener('drop', event => event.preventDefault());
    content.addEventListener('click', event => {
      if (event.target.closest('a')) event.preventDefault();
      const box = event.target.closest('.project-note-checkbox');
      if (!box || content.contentEditable === 'false') return;
      const checked = box.getAttribute('aria-checked') !== 'true';
      box.setAttribute('aria-checked', String(checked));
      box.textContent = checked ? '☑' : '☐';
      changed();
    });
    content.addEventListener('keydown', event => {
      if ((event.key === ' ' || event.key === 'Enter') && event.target.matches('.project-note-checkbox')) {
        event.preventDefault();
        event.target.click();
      }
    });

    let caret;
    document.addEventListener('selectionchange', () => {
      const selected = window.getSelection();
      if (session && selected.rangeCount && content.contains(selected.anchorNode)) {
        caret = selected.getRangeAt(0).cloneRange();
      }
    });
    for (const button of dialog.querySelectorAll('[data-note-format]')) {
      button.addEventListener('mousedown', event => event.preventDefault());
      button.addEventListener('click', () => {
        if (content.contentEditable === 'false') return;
        content.focus();
        if (caret && content.contains(caret.commonAncestorContainer)) {
          const selected = window.getSelection();
          selected.removeAllRanges();
          selected.addRange(caret);
        }
        const { noteFormat: format } = button.dataset;
        if (format === 'check') {
          const selected = window.getSelection();
          const target = selected.rangeCount ? selected.getRangeAt(0) : document.createRange();
          if (!content.contains(target.commonAncestorContainer)) {
            target.selectNodeContents(content);
            target.collapse(false);
          }
          target.collapse(true);
          const space = document.createTextNode(' ');
          const nodes = document.createDocumentFragment();
          nodes.append(checkmark(false), space);
          target.insertNode(nodes);
          target.setStartAfter(space);
          target.collapse(true);
          selected.removeAllRanges();
          selected.addRange(target);
        } else if (format === 'dash') document.execCommand('insertText', false, '- ');
        else if (format === 'heading') document.execCommand('formatBlock', false, 'h2');
        else if (format === 'highlight') document.execCommand('hiliteColor', false, '#f7dd7e');
        else document.execCommand(format);
        changed();
      });
    }
    byId('closeProjectNoteEditor').addEventListener('click', () => { void close(); });
    byId('projectNoteSync').addEventListener('click', () => { void run(session?.doc.enabled ? 'sync' : 'enable'); });
    byId('projectNotePause').addEventListener('click', () => { void run('pause'); });
    byId('projectNoteKeepLocal').addEventListener('click', () => { void run('keep-local'); });
    byId('projectNoteKeepApple').addEventListener('click', () => { void run('keep-apple'); });
    for (const id of ['projectNotePair', 'projectNotePairInitial']) {
      byId(id).addEventListener('click', () => {
        dialog.querySelector('.note-more').open = false;
        if (session?.doc && !session.busy) void pair(session.id);
      });
    }
    byId('projectNoteApple').addEventListener('click', () => {
      if (session) void window.luma.projectNotesPerform(session.id, 'open').catch(handleError);
    });
    function syncWhenIdle() {
      if (session?.doc?.enabled && !session.doc.conflict && document.activeElement !== content) void run('sync');
    }
    window.addEventListener('focus', () => {
      if (session?.doc?.enabled && !session.doc.conflict && !session.dirty) void run('sync');
    });
    content.addEventListener('blur', () => {
      if (session?.doc?.enabled && !session.doc.conflict) scheduleSave();
    });
    setInterval(syncWhenIdle, 45_000);

    return {
      async open(project) {
        if (session?.id === project.id) return true;
        if (session && !await close(false)) return false;
        session = { id: project.id, editVersion: 0, dirty: false };
        byId('projectNoteTitle').textContent = project.name;
        document.title = project.name + ' · 项目笔记';
        const color = /^#[0-9a-f]{6}$/i.test(project.color || '') ? project.color : '#688476';
        dialog.style.setProperty('--project-color', color);
        dialog.querySelector('.note-more').open = false;
        content.contentEditable = 'false';
        caret = null;
        content.replaceChildren();
        paint({ html: '', linked: false, enabled: false, status: '正在读取项目笔记…' });
        session.doc = null;
        dialog.hidden = false;
        await refresh();
        return true;
      },
      close,
      refreshLink() { if (session) void refresh(true); },
    };
  }

  window.LumaProjectNoteEditor = { create };
})();
