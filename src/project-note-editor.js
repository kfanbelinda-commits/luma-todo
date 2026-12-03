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
    let conflictExpanded = false;

    function paint(doc) {
      if (!session) return;
      session.doc = doc;
      if (!doc.conflict) conflictExpanded = false;
      byId('projectNoteSync').hidden = !doc.linked;
      byId('projectNoteSync').textContent = doc.enabled ? '同步' : '启用同步';
      byId('projectNotePairInitial').hidden = doc.linked;
      byId('projectNotePause').hidden = !doc.enabled;
      byId('projectNoteApple').hidden = !doc.linked;
      byId('projectNotePair').textContent = doc.linked ? '更换关联' : '关联 Apple 备忘录';
      const conflictToggle = byId('projectNoteConflictToggle');
      if (conflictToggle) {
        conflictToggle.hidden = !doc.conflict;
        conflictToggle.textContent = conflictExpanded ? '收起冲突' : '查看冲突';
      }
      const conflict = byId('projectNoteConflict');
      const showConflict = Boolean(doc.conflict && conflictExpanded);
      conflict.hidden = !showConflict;
      if (showConflict) showHtml(byId('projectNoteAppleVersion'), doc.conflict.appleHtml, false);
      else byId('projectNoteAppleVersion').replaceChildren();
      status.textContent = doc.conflict
        ? 'Apple 备忘录也有修改（可点右侧查看）'
        : (doc.status || (doc.enabled ? '双向同步已开启' : '保存在这台 Mac 上'));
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
        return;
      }
      if (content.contentEditable === 'false' || event.isComposing) return;
      const selected = window.getSelection();
      if (!selected.rangeCount || !content.contains(selected.anchorNode)) return;
      const range = selected.getRangeAt(0);
      if (!range.collapsed) return;
      const block = findLineBlock(range.startContainer);
      if (!block) return;

      const beforeRange = document.createRange();
      beforeRange.setStart(block, 0);
      beforeRange.setEnd(range.startContainer, range.startOffset);
      const beforeText = beforeRange.toString().replace(/[\u200b\u200c\u200d\ufeff]/g, '');
      const first = firstMeaningfulNode(block);
      const hasCheckbox = Boolean(
        (first?.nodeType === Node.ELEMENT_NODE && first.matches('.project-note-checkbox'))
        || (first?.nodeType === Node.TEXT_NODE && /^[☐☑]/.test(first.data))
      );
      const hasDash = Boolean(first?.nodeType === Node.TEXT_NODE && /^\s*[-–—][\u00a0 ]+/.test(first.data));

      if (event.key === 'Backspace') {
        if (hasCheckbox && /^[☐☑][\u00a0 ]?$/.test(beforeText)) {
          event.preventDefault();
          removeLeadingCheckbox(block);
          if (block.tagName === 'LI') exitListIfNeeded(block);
          else {
            if (!block.textContent.replace(/[\u200b\u200c\u200d\ufeff]/g, '').trim() && !block.querySelector('br')) {
              block.append(document.createElement('br'));
            }
            const nextRange = document.createRange();
            nextRange.setStart(block, 0);
            nextRange.collapse(true);
            selected.removeAllRanges();
            selected.addRange(nextRange);
          }
          changed();
          return;
        }
        if (hasDash && /^\s*[-–—][\u00a0 ]$/.test(beforeText)) {
          event.preventDefault();
          removeLeadingDash(block);
          if (!block.textContent.replace(/[\u200b\u200c\u200d\ufeff]/g, '').trim() && !block.querySelector('br')) {
            block.append(document.createElement('br'));
          }
          const nextRange = document.createRange();
          nextRange.setStart(block, 0);
          nextRange.collapse(true);
          selected.removeAllRanges();
          selected.addRange(nextRange);
          changed();
          return;
        }
        if (block.tagName === 'LI' && beforeText === '') {
          event.preventDefault();
          exitListIfNeeded(block);
          changed();
          return;
        }
      }

      if (event.key === 'Enter' && !event.shiftKey && (hasCheckbox || hasDash)) {
        const fullText = block.textContent.replace(/[\u200b\u200c\u200d\ufeff]/g, '');
        const bodyText = hasCheckbox
          ? fullText.replace(/^[☐☑][\u00a0 ]?/, '').trim()
          : fullText.replace(/^\s*[-–—][\u00a0 ]+/, '').trim();
        event.preventDefault();
        if (!bodyText) {
          if (hasCheckbox) removeLeadingCheckbox(block);
          else removeLeadingDash(block);
          if (!block.querySelector('br')) block.append(document.createElement('br'));
          const nextRange = document.createRange();
          nextRange.setStart(block, 0);
          nextRange.collapse(true);
          selected.removeAllRanges();
          selected.addRange(nextRange);
          changed();
          return;
        }
        const tailRange = document.createRange();
        tailRange.setStart(range.endContainer, range.endOffset);
        tailRange.setEnd(block, block.childNodes.length);
        const tailFragment = tailRange.extractContents();
        const nextLine = document.createElement('div');
        if (hasCheckbox) {
          const box = checkmark(false);
          const space = document.createTextNode('\u00a0');
          nextLine.append(box, space, tailFragment);
          block.after(nextLine);
          placeCaretAfter(space);
        } else {
          const dashNode = document.createTextNode('- ');
          nextLine.append(dashNode, tailFragment);
          block.after(nextLine);
          placeCaretAfter(dashNode);
        }
        changed();
      }
    });

    let caret;
    document.addEventListener('selectionchange', () => {
      const selected = window.getSelection();
      if (session && selected.rangeCount && content.contains(selected.anchorNode)) {
        caret = selected.getRangeAt(0).cloneRange();
      }
    });
    function findLineBlock(node) {
      const startEl = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
      if (!startEl || !content.contains(startEl)) return null;
      let cur = startEl;
      while (cur && cur !== content) {
        if (/^(LI|P|DIV|H1|H2|H3|H4|BLOCKQUOTE)$/.test(cur.tagName)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }

    function ensureCurrentLineBlock() {
      const selected = window.getSelection();
      if (!selected.rangeCount || !content.contains(selected.anchorNode)) {
        const div = document.createElement('div');
        div.append(document.createElement('br'));
        content.append(div);
        const range = document.createRange();
        range.setStart(div, 0);
        range.collapse(true);
        selected.removeAllRanges();
        selected.addRange(range);
        return div;
      }
      let block = findLineBlock(selected.anchorNode);
      if (block) return block;
      const anchor = selected.anchorNode;
      let direct = anchor;
      while (direct && direct.parentNode !== content) direct = direct.parentNode;
      if (!direct) return null;
      const isBreak = n => n && (n.nodeName === 'BR' || (n.nodeType === Node.ELEMENT_NODE && /^(LI|P|DIV|UL|OL|H1|H2|H3|H4|BLOCKQUOTE)$/.test(n.tagName)));
      let first = direct;
      while (first.previousSibling && !isBreak(first.previousSibling)) first = first.previousSibling;
      let last = direct;
      while (last.nextSibling && !isBreak(last.nextSibling)) last = last.nextSibling;
      const div = document.createElement('div');
      content.insertBefore(div, first);
      let cur = first;
      while (cur) {
        const next = cur === last ? null : cur.nextSibling;
        div.append(cur);
        cur = next;
      }
      if (div.nextSibling?.nodeName === 'BR') div.nextSibling.remove();
      const range = document.createRange();
      range.selectNodeContents(div);
      range.collapse(false);
      selected.removeAllRanges();
      selected.addRange(range);
      return div;
    }

    function firstMeaningfulNode(block) {
      for (const child of block.childNodes) {
        if (child.nodeType === Node.TEXT_NODE && !child.data.replace(/[\u200b\u200c\u200d\ufeff]/g, '')) continue;
        return child;
      }
      return null;
    }

    function removeLeadingCheckbox(block) {
      if (!block) return false;
      const first = firstMeaningfulNode(block);
      if (!first) return false;
      if (first.nodeType === Node.ELEMENT_NODE && first.matches('.project-note-checkbox')) {
        const next = first.nextSibling;
        first.remove();
        if (next?.nodeType === Node.TEXT_NODE) {
          next.data = next.data.replace(/^[\u00a0 ]/, '');
          if (!next.data) next.remove();
        }
        return true;
      }
      if (first.nodeType === Node.TEXT_NODE && /^[☐☑][\u00a0 ]?/.test(first.data)) {
        first.data = first.data.replace(/^[☐☑][\u00a0 ]?/, '');
        if (!first.data) first.remove();
        return true;
      }
      return false;
    }

    function removeLeadingDash(block) {
      if (!block) return false;
      const first = firstMeaningfulNode(block);
      if (first?.nodeType === Node.TEXT_NODE && /^\s*[-–—][\u00a0 ]+/.test(first.data)) {
        first.data = first.data.replace(/^\s*[-–—][\u00a0 ]+/, '');
        if (!first.data) first.remove();
        return true;
      }
      return false;
    }

    function exitListIfNeeded(block) {
      if (!block || block.tagName !== 'LI') return block;
      const listCmd = block.parentElement?.tagName === 'OL' ? 'insertOrderedList' : 'insertUnorderedList';
      document.execCommand(listCmd);
      return ensureCurrentLineBlock();
    }

    function placeCaretAfter(node) {
      const selected = window.getSelection();
      const range = document.createRange();
      range.setStartAfter(node);
      range.collapse(true);
      selected.removeAllRanges();
      selected.addRange(range);
    }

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
          let block = ensureCurrentLineBlock();
          if (block) {
            const hadCheckbox = removeLeadingCheckbox(block);
            if (hadCheckbox) {
              if (block.tagName === 'LI') exitListIfNeeded(block);
            } else {
              block = exitListIfNeeded(block) || block;
              removeLeadingDash(block);
              const space = document.createTextNode('\u00a0');
              const box = checkmark(false);
              block.prepend(box, space);
              placeCaretAfter(space);
            }
          }
        } else if (format === 'insertUnorderedList') {
          const block = ensureCurrentLineBlock();
          if (block) {
            removeLeadingCheckbox(block);
            removeLeadingDash(block);
          }
          document.execCommand('insertUnorderedList');
        } else if (format === 'dash') {
          let block = ensureCurrentLineBlock();
          if (block) {
            const hadDash = removeLeadingDash(block);
            if (!hadDash) {
              block = exitListIfNeeded(block) || block;
              removeLeadingCheckbox(block);
              const dashNode = document.createTextNode('- ');
              block.prepend(dashNode);
              placeCaretAfter(dashNode);
            }
          }
        } else if (format === 'heading') {
          let block = ensureCurrentLineBlock();
          if (block) {
            if (/^H[1-4]$/.test(block.tagName)) {
              const div = document.createElement('div');
              div.append(...block.childNodes);
              if (!div.childNodes.length) div.append(document.createElement('br'));
              block.replaceWith(div);
              const selected = window.getSelection();
              const range = document.createRange();
              range.selectNodeContents(div);
              range.collapse(false);
              selected.removeAllRanges();
              selected.addRange(range);
            } else {
              block = exitListIfNeeded(block) || block;
              removeLeadingCheckbox(block);
              removeLeadingDash(block);
              const h2 = document.createElement('h2');
              h2.append(...block.childNodes);
              if (!h2.childNodes.length) h2.append(document.createElement('br'));
              block.replaceWith(h2);
              const selected = window.getSelection();
              const range = document.createRange();
              range.selectNodeContents(h2);
              range.collapse(false);
              selected.removeAllRanges();
              selected.addRange(range);
            }
          }
        } else if (format === 'highlight') document.execCommand('hiliteColor', false, '#f7dd7e');
        else document.execCommand(format);
        changed();
      });
    }
    byId('closeProjectNoteEditor').addEventListener('click', () => { void close(); });
    byId('projectNoteSync').addEventListener('click', () => { void run(session?.doc.enabled ? 'sync' : 'enable'); });
    byId('projectNotePause').addEventListener('click', () => { void run('pause'); });
    byId('projectNoteConflictToggle')?.addEventListener('click', () => {
      if (!session?.doc?.conflict) return;
      conflictExpanded = !conflictExpanded;
      paint(session.doc);
      if (conflictExpanded) byId('projectNoteConflict')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    byId('projectNoteKeepLocal').addEventListener('click', () => { conflictExpanded = false; void run('keep-local'); });
    byId('projectNoteKeepApple').addEventListener('click', () => { conflictExpanded = false; void run('keep-apple'); });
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
      if (session?.doc?.enabled && !session.doc.conflict && !session.dirty && document.activeElement !== content) void run('sync');
    });
    content.addEventListener('blur', () => {
      if (session?.doc?.enabled && !session.doc.conflict) scheduleSave();
    });
    setInterval(syncWhenIdle, 45_000);

    return {
      async open(project) {
        if (session?.id === project.id) return true;
        if (session && !await close(false)) return false;
        conflictExpanded = false;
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
