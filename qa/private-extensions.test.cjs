"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { createPrivateExtensionManager, isIsoDateKey } = require("../main/private-extensions.cjs");

function encrypt(key, plaintext) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(Buffer.from(plaintext)), cipher.final()]);
  return {
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };
}

function packFor(code, entrySource = "module.exports={getPanel:()=>({ok:true}),getDayMarks:()=>({marks:[{dateKey:'2026-09-17',label:'Test'}]})};", { window = false, page } = {}) {
  const contentKey = crypto.randomBytes(32);
  const salt = crypto.randomBytes(16);
  const wrapKey = crypto.scryptSync(code.toUpperCase(), salt, 32);
  return JSON.stringify({
    format: 1,
    id: "example",
    version: "0.1.0",
    payload: encrypt(contentKey, JSON.stringify({
      manifest: {
        id: "example",
        name: "Example extension",
        version: "0.1.0",
        entry: "plugin-entry.cjs",
        apiVersion: 2,
        contributions: {panel:{label:"E", window}},
        fullUrl: "https://example.com/example",
      },
      files: { "plugin-entry.cjs": entrySource, ...(page ? { "web/index.html": page } : {}) },
    })),
    recipients: [{
      codeHash: crypto.createHash("sha256").update(code.toUpperCase()).digest("hex"),
      salt: salt.toString("base64"),
      ...encrypt(wrapKey, contentKey),
    }],
  });
}

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "luma-private-ext-"));
  const manager = createPrivateExtensionManager({
    rootPath: () => root,
    protectSecret: (value) => Buffer.from("protected:" + value),
    unprotectSecret: (buffer) => buffer.toString("utf8").replace(/^protected:/, ""),
  });
  return { root, manager };
}

test("private extension stays absent before provisioning", () => {
  const { root, manager } = fixture();
  try {
    assert.deepEqual(manager.status().plugins, []);
    assert.equal(manager.status().activated, false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("activation secret is stored protected rather than plaintext", () => {
  const { root, manager } = fixture();
  try {
    const code = "LD-ABCDEF-123456-789ABC-DEF012";
    manager.activate(code);
    const raw = fs.readFileSync(path.join(root, "private-extensions", "access.json"), "utf8");
    assert.equal(raw.includes(code), false);
    assert.equal(manager.status().activated, true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("only a recipient code can decrypt and install the plugin package", () => {
  const { root, manager } = fixture();
  try {
    const right = "LD-ABCDEF-123456-789ABC-DEF012";
    manager.activate("LD-WRONG1-WRONG2-WRONG3-WRONG4");
    assert.throws(() => manager.installPackage(packFor(right)), /没有此扩展版本/);

    manager.activate(right);
    const status = manager.installPackage(packFor(right));
    assert.equal(status.plugins[0].version, "0.1.0");
    assert.deepEqual(manager.call("example", "getPanel", {}), { ok: true });
    assert.deepEqual(manager.call("example", "getDayMarks", {}), { marks: [{ dateKey: "2026-09-17", label: "Test" }] });
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("unsafe plugin paths are rejected after decryption", () => {
  const { root, manager } = fixture();
  try {
    const code = "LD-ABCDEF-123456-789ABC-DEF012";
    manager.activate(code);
    const contentKey = crypto.randomBytes(32);
    const salt = crypto.randomBytes(16);
    const wrapKey = crypto.scryptSync(code, salt, 32);
    const pack = JSON.stringify({
      format: 1,
      id: "example",
      version: "0.1.0",
      payload: encrypt(contentKey, JSON.stringify({
        manifest: { id: "example", version: "0.1.0", entry: "../evil.cjs" },
        files: { "../evil.cjs": "module.exports={}" },
      })),
      recipients: [{
        codeHash: crypto.createHash("sha256").update(code).digest("hex"),
        salt: salt.toString("base64"),
        ...encrypt(wrapKey, contentKey),
      }],
    });
    assert.throws(() => manager.installPackage(pack), /不安全|入口/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});


test("Extension IPC date validator accepts ISO date keys", () => {
  assert.equal(isIsoDateKey("2026-09-08"), true);
  assert.equal(isIsoDateKey("2026-9-8"), false);
  assert.equal(isIsoDateKey("\\d{4}-09-08"), false);
});

test('upgrade refreshes cached code and uninstall removes capabilities',()=>{
  const {root,manager}=fixture();
  try {
    const code='LD-ABCDEF-123456-789ABC-DEF012';manager.activate(code);
    manager.installPackage(packFor(code));
    assert.deepEqual(manager.call('example','getPanel',{}),{ok:true});
    manager.installPackage(packFor(code,'module.exports={getPanel:()=>({upgraded:true})}'));
    assert.deepEqual(manager.call('example','getPanel',{}),{upgraded:true});
    assert.throws(()=>manager.call('example','constructor',{}),/不受支持/);
    assert.equal(manager.uninstall('example').plugins.length,0);
    assert.throws(()=>manager.call('example','getPanel',{}),/尚未安装/);
    assert.equal(manager.status().activated,true);
    assert.throws(()=>manager.uninstall('../outside'),/标识/);
  } finally {fs.rmSync(root,{recursive:true,force:true});}
});

test("an extension window requires a bundled entry and is removed on uninstall", () => {
  const { root, manager } = fixture();
  try {
    const code = "LD-ABCDEF-123456-789ABC-DEF012";
    manager.activate(code);

    manager.installPackage(packFor(code));
    assert.equal(manager.windowRoot("example"), null);
    assert.throws(() => manager.installPackage(packFor(code, undefined, { window: true })), /窗口入口不存在/);

    const page = "<title>Example extension</title>";
    const status = manager.installPackage(packFor(code, undefined, { window: true, page }));
    assert.equal(status.plugins[0].contributions.panel.window, true);
    assert.equal(fs.readFileSync(path.join(manager.windowRoot("example"), "index.html"), "utf8"), page);

    manager.uninstall("example");
    assert.equal(manager.windowRoot("example"), null);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("extensionWindowBounds aligns tightly to the right of calendar detail with zoom and edge handling", () => {
  const { extensionWindowBounds, normalizeAnchorRect } = require("../main/private-extension-window.cjs");
  assert.equal(normalizeAnchorRect(null), null);
  assert.equal(normalizeAnchorRect({ x: 10, y: 20, width: 0, height: 400 }), null);
  assert.deepEqual(normalizeAnchorRect({ x: 10, y: 20, width: 320, height: 500 }), { x: 10, y: 20, width: 320, height: 500 });

  const workArea = { x: 0, y: 25, width: 1512, height: 945 };
  const parentBounds = { x: 120, y: 80, width: 1080, height: 720 };
  const contentBounds = { x: 120, y: 80, width: 1080, height: 720 };

  const aligned = extensionWindowBounds(parentBounds, {
    anchorRect: { x: 240, y: 86, width: 340, height: 540 },
    contentBounds,
    zoomFactor: 1,
    workArea,
  });
  assert.deepEqual(aligned, {
    x: 120 + 240 + 340 + 8,
    y: 80 + 86,
    width: 460,
    height: 540,
  });

  const zoomed = extensionWindowBounds(parentBounds, {
    anchorRect: { x: 200, y: 90, width: 350, height: 560 },
    contentBounds: { x: 150, y: 100, width: 972, height: 648 },
    zoomFactor: 0.9,
    workArea,
  });
  assert.deepEqual(zoomed, {
    x: 150 + Math.round(200 * 0.9) + Math.round(350 * 0.9) + 8,
    y: 100 + Math.round(90 * 0.9),
    width: 460,
    height: Math.round(560 * 0.9),
  });

  const narrowedRight = extensionWindowBounds({ x: 600, y: 80, width: 900, height: 720 }, {
    anchorRect: { x: 180, y: 86, width: 340, height: 520 },
    contentBounds: { x: 600, y: 80, width: 900, height: 720 },
    zoomFactor: 1,
    workArea,
  });
  assert.equal(narrowedRight.x, 600 + 180 + 340 + 8);
  assert.equal(narrowedRight.width, 1512 - 8 - (600 + 180 + 340 + 8));
  assert.equal(narrowedRight.y, 80 + 86);
  assert.equal(narrowedRight.height, 520);

  const flippedLeft = extensionWindowBounds({ x: 760, y: 80, width: 740, height: 720 }, {
    anchorRect: { x: 180, y: 86, width: 340, height: 520 },
    contentBounds: { x: 760, y: 80, width: 740, height: 720 },
    zoomFactor: 1,
    workArea,
  });
  assert.equal(flippedLeft.width, 460);
  assert.equal(flippedLeft.x, 760 + 180 - 8 - 460);
  assert.equal(flippedLeft.y, 80 + 86);

  const fallback = extensionWindowBounds({ x: 100, y: 80, width: 410, height: 720 }, { workArea });
  assert.equal(fallback.x, 100 + 410 + 12);
  assert.equal(fallback.width, 460);
});

test("LuckyDay window uses frameless single-close chrome, hides on detail close, and syncs date changes live", () => {
  const vm = require("node:vm");
  const windowSrc = fs.readFileSync(path.join(__dirname, "..", "main", "private-extension-window.cjs"), "utf8");
  const luckyPreloadSrc = fs.readFileSync(path.join(__dirname, "..", "main", "luckyday-window-preload.cjs"), "utf8");
  const appSrc = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
  const mainSrc = fs.readFileSync(path.join(__dirname, "..", "main.cjs"), "utf8");
  const extRendererSrc = fs.readFileSync(path.join(__dirname, "..", "src", "private-extensions.js"), "utf8");

  assert.match(windowSrc, /frame:\s*false/);
  assert.match(windowSrc, /roundedCorners:\s*true/);
  assert.match(windowSrc, /luckyday:close-window/);
  assert.match(windowSrc, /luckyday:select-date/);
  assert.match(windowSrc, /\.luma-luckyday-close/);
  assert.match(luckyPreloadSrc, /\.luma-luckyday-close/);
  assert.match(luckyPreloadSrc, /luckyday:close-window/);
  assert.match(luckyPreloadSrc, /luckyday:select-date/);
  assert.match(luckyPreloadSrc, /installSubframeCalendarBridge/);
  assert.match(luckyPreloadSrc, /details\.cal-menu > summary/);
  assert.match(windowSrc, /frame\?\.url\.startsWith\(`\$\{scheme\}:\/\/luckyday\/`\)/);

  assert.match(appSrc, /function closeCalendarDetail\(\)[\s\S]*?LumaExtensions\?\.closeWindow\?\.\(\)/);
  assert.match(appSrc, /function openCalendarDetail\(dateKey\)[\s\S]*?scheduleExtensionWindowSync\(\{\s*syncDate:\s*true\s*\}\)/);
  assert.match(appSrc, /function openCalendarTaskDialog\([\s\S]*?scheduleExtensionWindowSync\(\{\s*syncDate:\s*true\s*\}\)/);
  assert.match(mainSrc, /private-extensions:close-window/);
  assert.match(mainSrc, /privateExtensionWindows(?:\?\.)?\.syncState\(mainWindow,\s*payload\)/);

  const sentPayloads = [];
  const closedIds = [];
  const noopEl = () => ({
    hidden: false,
    open: false,
    style: {},
    textContent: "",
    addEventListener() {},
    setAttribute() {},
    replaceChildren() {},
    showModal() { this.open = true; },
    close() { this.open = false; },
    attachShadow() { return { replaceChildren() {}, addEventListener() {}, querySelector: () => null }; },
  });
  let currentDate = "2026-11-20";
  const sandbox = {
    window: {
      luma: {
        privateExtensionSyncWindow: (payload) => sentPayloads.push(payload),
        privateExtensionCloseWindow: (id) => closedIds.push(id),
      },
    },
    document: {
      querySelector: () => noopEl(),
      createElement: () => noopEl(),
    },
  };
  vm.runInNewContext(extRendererSrc, sandbox);
  sandbox.window.LumaExtensions.configure({
    date: () => currentDate,
    anchorRect: () => ({ x: 180, y: 86, width: 340, height: 520 }),
    context: (key) => ({ firstTime: key === "2026-11-22" ? "15:00" : "" }),
  });

  sandbox.window.LumaExtensions.syncWindowAnchor({ syncDate: true });
  assert.equal(sentPayloads.length, 1);
  assert.equal(sentPayloads[0].dateKey, "2026-11-20");
  assert.equal(sentPayloads[0].syncDate, true);
  assert.equal(sentPayloads[0].firstTime, "");

  currentDate = "2026-11-22";
  sandbox.window.LumaExtensions.syncWindowAnchor({ syncDate: true });
  assert.equal(sentPayloads.length, 2);
  assert.equal(sentPayloads[1].dateKey, "2026-11-22");
  assert.equal(sentPayloads[1].firstTime, "15:00");

  currentDate = "";
  sandbox.window.LumaExtensions.syncWindowAnchor();
  assert.equal(closedIds.length, 1);

  sandbox.window.LumaExtensions.closeWindow();
  assert.equal(closedIds.length, 2);
});
