'use strict';

const { execFile } = require('node:child_process');
const { mkdtemp, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { promisify } = require('node:util');

const run = promisify(execFile);
const script = `
function run(argv) {
  const note = Application('com.apple.Notes').notes.byId(argv[0]);
  function snapshot() {
    if (note.passwordProtected() || note.shared() || note.attachments().length) return { blocked: true };
    const html = note.body();
    const richObjects = /<(?:table|img|picture|svg|video|audio|object|canvas|attachment|iframe|input)\\b|(?:x-apple|apple)-(?:checklist|attachment)/i;
    return richObjects.test(html) ? { blocked: true } : { html };
  }
  const before = snapshot();
  if (!argv[1] || before.blocked) return JSON.stringify(before);
  ObjC.import('Foundation');
  const text = ObjC.unwrap($.NSString.stringWithContentsOfFileEncodingError(argv[1], $.NSUTF8StringEncoding, null));
  const request = JSON.parse(text);
  if (request.expected !== before.html) return JSON.stringify({ changed: true, html: before.html });
  note.body = request.html || '<div><br></div>';
  return JSON.stringify(snapshot());
}
`;

async function appleNoteContent(action, noteId, request) {
  const args = ['-l', 'JavaScript', '-e', script, '--', noteId];
  let temp;
  try {
    if (action === 'write') {
      temp = await mkdtemp(join(tmpdir(), 'luma-note-'));
      const target = join(temp, 'change.json');
      await writeFile(target, JSON.stringify(request), { mode: 0o600 });
      args.push(target);
    }
    const { stdout } = await run('/usr/bin/osascript', args, { timeout: 30_000, maxBuffer: 3_000_000 });
    const result = JSON.parse(stdout);
    if (result?.blocked || typeof result?.html === 'string') return result;
    throw new Error('Invalid Notes response');
  } catch (error) {
    const stderr = String(error.stderr || '');
    if (stderr.includes('-1743')) throw new Error('请在「系统设置 → 隐私与安全性 → 自动化」中，允许 Luma Todo 控制备忘录。');
    if (stderr.includes('-1728')) throw new Error('找不到绑定的 Apple 备忘录，可以重新关联。');
    throw new Error('暂时无法与 Apple 备忘录同步，本地笔记已保留。');
  } finally {
    if (temp) await rm(temp, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = { appleNoteContent, script };
