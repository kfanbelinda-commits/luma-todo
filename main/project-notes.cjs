'use strict';

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const runFile = promisify(execFile);
const notesApp = 'com.apple.Notes';
const scripts = {
  list: `function run() {
    const notes = Application("${notesApp}");
    const folders = new Map();
    const items = [];
    for (const note of notes.notes()) {
      const id = note.id();
      const title = note.name();
      let folderName = '';
      try {
        const folder = note.container();
        const folderId = folder.id();
        if (!folders.has(folderId)) folders.set(folderId, folder.name());
        folderName = folders.get(folderId);
      } catch {
        // Some accounts do not expose a folder for every note.
      }
      items.push({ id, title, folder: folderName });
    }
    return JSON.stringify(items);
  }`,
  exists: `on run argv
    set noteID to item 1 of argv
    tell application id "${notesApp}"
      return exists note id noteID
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
    const args = ['-l', action === 'list' ? 'JavaScript' : 'AppleScript', '-e', scripts[action], '--'];
    if (value !== undefined) args.push(value);
    const { stdout } = await runFile('/usr/bin/osascript', args, { timeout: 120_000, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' });
    return stdout.trim();
  } catch (error) {
    const stderr = String(error.stderr || '');
    if (/(?:^|[^\d])-1743(?:\D|$)/.test(stderr)) throw new Error('请在「系统设置 → 隐私与安全性 → 自动化」中，允许 Luma Todo 控制备忘录。');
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

function createProjectNotes({ getLinks, saveLinks, lookupProject, send = callNotes }) {
  let busy = false;
  const linked = () => Object.entries(getLinks()).filter(([, noteId]) => validNoteId(noteId)).map(([projectId]) => projectId);
  async function perform(projectId, action, noteId) {
    if (busy) throw new Error('备忘录正在响应上一项操作，请稍后重试。');
    const project = typeof projectId === 'string' && projectId.length <= 200 ? lookupProject(projectId) : null;
    if (!project) throw new Error('找不到这个分类。');
    busy = true;
    try {
      const links = getLinks();
      const currentId = Object.hasOwn(links, projectId) && validNoteId(links[projectId]) ? links[projectId] : '';
      if (action === 'open') {
        if (!currentId) throw new Error('请先关联一篇备忘录。');
        await send('reveal', currentId);
        return;
      }
      if (action === 'list') {
        const seen = new Set();
        const items = JSON.parse(await send('list')).flatMap(item => {
          if (!validNoteId(item?.id) || seen.has(item.id)) return [];
          seen.add(item.id);
          return [{ id: item.id, title: String(item.title || '无标题'), folder: String(item.folder || '') }];
        });
        items.sort((a, b) => a.title.localeCompare(b.title) || a.folder.localeCompare(b.folder));
        return { items, currentId };
      }
      if (action === 'unlink') {
        const next = { ...links };
        delete next[projectId];
        saveLinks(next);
        return linked();
      }
      if (action === 'create') {
        const id = await send('create', noteBody(project.name));
        if (!validNoteId(id)) throw new Error('备忘录未返回可关联的笔记。');
        saveLinks({ ...links, [projectId]: id });
        return linked();
      }
      if (action === 'link') {
        if (!validNoteId(noteId) || await send('exists', noteId) !== 'true') {
          throw new Error('这篇备忘录已不可用，请刷新列表后重新选择。');
        }
        saveLinks({ ...links, [projectId]: noteId });
        return linked();
      }
      throw new Error('无效的备忘录操作。');
    } finally {
      busy = false;
    }
  }
  return { linked, perform };
}

module.exports = { createProjectNotes, scripts, validNoteId };
