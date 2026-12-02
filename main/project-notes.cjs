'use strict';

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const runFile = promisify(execFile);
const notesApp = 'com.apple.Notes';
const scripts = {
  selection: `on run
    tell application id "${notesApp}"
      set selectedNotes to selection
      if (count of selectedNotes) is not 1 then error "Select one note" number 17001
      return id of item 1 of selectedNotes
    end tell
  end run`,
  create: `on run argv
    set noteBody to item 1 of argv
    tell application id "${notesApp}"
      set targetFolder to default folder of default account
      set newNote to make new note at targetFolder with properties {body:noteBody}
      return id of newNote
    end tell
  end run`,
  reveal: `on run argv
    set noteID to item 1 of argv
    tell application id "${notesApp}"
      set targetNote to note id noteID
      if not (exists targetNote) then error "Note no longer exists" number 17002
      show targetNote
      activate
    end tell
    return ""
  end run`,
};

function validNoteId(id) {
  return typeof id === 'string' && id.length <= 1024 && /^x-coredata:\/\/[^\s\u0000-\u001f]+\/ICNote\/[^/\s]+$/.test(id);
}

async function callNotes(action, value) {
  try {
    const args = ['-e', scripts[action], '--'];
    if (value !== undefined) args.push(value);
    const { stdout } = await runFile('/usr/bin/osascript', args, { timeout: 120_000, encoding: 'utf8' });
    return stdout.trim();
  } catch (error) {
    const stderr = String(error.stderr || '');
    if (/\(-1743\)/.test(stderr)) throw new Error('请在「系统设置 → 隐私与安全性 → 自动化」中，允许 Luma Todo 控制备忘录。');
    if (/\(17001\)/.test(stderr)) throw new Error('请先在 Apple 备忘录里选中一篇笔记，再回到 Luma 关联。');
    if (/\((17002|-1728)\)/.test(stderr) && action === 'reveal') {
      throw new Error('原备忘录找不到了。可从分类的「…」菜单重新关联。');
    }
    if (error.killed) throw new Error('备忘录等待超时。请检查是否有系统授权提示，再试一次。');
    throw new Error('Apple 备忘录暂时无法完成该操作。请在备忘录中确认账户和笔记可用后再试。');
  }
}

function noteBody(title) {
  const name = title.replace(/\s+/g, ' ').trim();
  return '<div>' + (name || '项目备忘录').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') + '</div><div><br></div>';
}

function createProjectNotes({ getLinks, saveLinks, lookupProject, prompt, showError, send = callNotes }) {
  let busy = false;
  const linked = () => Object.entries(getLinks()).filter(([, noteId]) => validNoteId(noteId)).map(([projectId]) => projectId);
  async function perform(projectId, manage) {
    if (busy) return linked();
    busy = true;
    try {
      const project = typeof projectId === 'string' && projectId.length <= 200 ? lookupProject(projectId) : null;
      if (!project) throw new Error('找不到这个分类。');
      const links = getLinks();
      const noteId = Object.hasOwn(links, projectId) && validNoteId(links[projectId]) ? links[projectId] : '';
      if (noteId && !manage) {
        await send('reveal', noteId);
        return linked();
      }
      const action = await prompt(project.name, Boolean(noteId));
      if (action === 'unlink') {
        const next = { ...links };
        delete next[projectId];
        saveLinks(next);
      } else if (action === 'selection' || action === 'create') {
        const id = action === 'create' ? await send('create', noteBody(project.name)) : await send('selection');
        if (!validNoteId(id)) throw new Error('备忘录未返回可关联的笔记。');
        saveLinks({ ...links, [projectId]: id });
        if (action === 'create') await send('reveal', id);
      }
    } catch (error) {
      await showError(error.message);
    } finally {
      busy = false;
    }
    return linked();
  }
  return { linked, perform };
}

module.exports = { createProjectNotes, scripts };
