'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile, spawn } = require('node:child_process');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const GITHUB_WEB_ORIGIN = 'https://github.com';
const GITHUB_API_ORIGIN = 'https://api.github.com';

function normalizeVersion(raw) {
  return String(raw || '').trim().replace(/^[vV]+/, '');
}

function parseVersion(raw) {
  const cleaned = normalizeVersion(raw);
  const [mainPart, prePart = ''] = cleaned.split('-', 2);
  const nums = mainPart.split('.').map((part) => {
    const n = Number.parseInt(part, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  });
  while (nums.length < 3) nums.push(0);
  return { nums, pre: prePart };
}

function compareVersions(a, b) {
  const va = parseVersion(a);
  const vb = parseVersion(b);
  const len = Math.max(va.nums.length, vb.nums.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (va.nums[i] || 0) - (vb.nums[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  if (va.pre === vb.pre) return 0;
  if (!va.pre) return 1;
  if (!vb.pre) return -1;
  return va.pre.localeCompare(vb.pre);
}

function selectMacZipAsset(assets, arch = process.arch) {
  if (!Array.isArray(assets)) return null;
  const zips = assets.filter((asset) => {
    const name = String(asset?.name || '');
    const url = String(asset?.browser_download_url || '');
    return /\.zip$/i.test(name) && !/rollback/i.test(name) && /^https:\/\//i.test(url);
  });
  const archPattern = new RegExp(`mac[-_.]?${arch}\\.zip$`, 'i');
  return zips.find((asset) => archPattern.test(asset.name))
    || zips.find((asset) => /mac[-_.]?universal\.zip$/i.test(asset.name))
    || (arch === 'arm64' ? zips.find((asset) => /arm64\.zip$/i.test(asset.name)) : null)
    || zips.find((asset) => /mac/i.test(asset.name))
    || null;
}

function resolveTargetAppPath(execPath = process.execPath) {
  const normalized = String(execPath || '');
  const marker = '.app/Contents/MacOS/';
  const index = normalized.indexOf(marker);
  if (index > 0) return normalized.slice(0, index + 4);
  return '/Applications/Luma Todo.app';
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function runExecFile(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr?.trim() || error.message));
      else resolve(stdout);
    });
  });
}

function findAppBundleInDir(dir) {
  const direct = path.join(dir, 'Luma Todo.app');
  if (fs.existsSync(path.join(direct, 'Contents', 'Info.plist'))) return direct;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.endsWith('.app')) continue;
    const candidate = path.join(dir, entry.name);
    if (fs.existsSync(path.join(candidate, 'Contents', 'Info.plist'))) return candidate;
  }
  return '';
}

function readPublishRepo(pkgPath) {
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const entry = Array.isArray(pkg.build?.publish) ? pkg.build.publish.find((p) => p?.provider === 'github') : null;
    if (entry?.owner && entry?.repo) return { owner: String(entry.owner), repo: String(entry.repo) };
  } catch {}
  return { owner: 'kfanbelinda-commits', repo: 'luma-todo' };
}

function createMacGithubUpdater({
  owner,
  repo,
  currentVersion,
  userDataDir,
  execPath = process.execPath,
  arch = process.arch,
  fetchImpl = globalThis.fetch,
  onDownloaded = () => {},
  quitApp = () => {},
}) {
  let checkPromise = null;
  let downloaded = null;

  async function fetchLatestRelease() {
    const repoPath = `${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    // Primary: use github.com latest release redirect to avoid api.github.com 403 rate limits on shared IPs.
    const webUrl = `${GITHUB_WEB_ORIGIN}/${repoPath}/releases/latest`;
    try {
      const webRes = await fetchImpl(webUrl, {
        method: 'GET',
        redirect: 'follow',
        headers: {
          Accept: 'text/html',
          'User-Agent': `Luma-Todo/${currentVersion}`,
        },
      });
      if (webRes.status === 404) return { notFound: true };
      const finalUrl = String(webRes.url || '');
      const tagMatch = /\/releases\/tag\/([^/?#]+)/i.exec(finalUrl);
      if (webRes.ok && tagMatch) {
        const tag = decodeURIComponent(tagMatch[1]);
        const ver = normalizeVersion(tag);
        const assetName = `Luma-Todo-${ver}-mac-${arch}.zip`;
        return {
          tag_name: tag,
          assets: [
            {
              name: assetName,
              size: 0,
              browser_download_url: `${GITHUB_WEB_ORIGIN}/${repoPath}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(assetName)}`,
            },
          ],
        };
      }
      if (webRes.ok && /\/releases\/?$/i.test(finalUrl)) {
        return { notFound: true };
      }
    } catch {
      // Fall back to REST API below.
    }

    const apiUrl = `${GITHUB_API_ORIGIN}/repos/${repoPath}/releases/latest`;
    const response = await fetchImpl(apiUrl, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `Luma-Todo/${currentVersion}`,
      },
    });
    if (response.status === 404) {
      return { notFound: true };
    }
    if (!response.ok) {
      throw new Error(`GitHub 返回 HTTP ${response.status}`);
    }
    return response.json();
  }

  async function downloadAndStage(asset, version) {
    const updatesDir = path.join(userDataDir, 'updates');
    fs.mkdirSync(updatesDir, { recursive: true });
    const safeName = path.basename(String(asset.name || `Luma-Todo-${version}-mac-${arch}.zip`));
    const zipPath = path.join(updatesDir, safeName);
    const partPath = `${zipPath}.part`;

    const existingSize = fs.existsSync(zipPath) ? fs.statSync(zipPath).size : -1;
    const expectedSize = Number(asset.size || 0);
    if (expectedSize <= 0 || existingSize !== expectedSize) {
      const response = await fetchImpl(asset.browser_download_url, {
        redirect: 'follow',
        headers: { 'User-Agent': `Luma-Todo/${currentVersion}` },
      });
      if (!response.ok || !response.body) {
        throw new Error(`下载更新包失败（HTTP ${response.status}）`);
      }
      await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(partPath));
      if (expectedSize > 0 && fs.statSync(partPath).size !== expectedSize) {
        fs.rmSync(partPath, { force: true });
        throw new Error('下载的更新包大小不完整，请重试');
      }
      fs.renameSync(partPath, zipPath);
    }

    const stageDir = path.join(updatesDir, `staged-${normalizeVersion(version)}`);
    fs.rmSync(stageDir, { recursive: true, force: true });
    fs.mkdirSync(stageDir, { recursive: true });
    await runExecFile('/usr/bin/ditto', ['-x', '-k', zipPath, stageDir]);

    const stagedAppPath = findAppBundleInDir(stageDir);
    if (!stagedAppPath) {
      fs.rmSync(stageDir, { recursive: true, force: true });
      throw new Error('更新包内未找到有效的 Luma Todo.app');
    }

    return {
      version: normalizeVersion(version),
      assetName: safeName,
      zipPath,
      stageDir,
      stagedAppPath,
    };
  }

  async function checkForUpdates({ fromUser = false } = {}) {
    if (downloaded && fs.existsSync(downloaded.stagedAppPath)) {
      if (fromUser) onDownloaded(downloaded);
      return {
        status: 'ready',
        currentVersion,
        version: downloaded.version,
        message: `新版本 ${downloaded.version} 已下载，可立即重启安装`,
      };
    }

    if (!checkPromise) {
      checkPromise = (async () => {
        const release = await fetchLatestRelease();
        if (release?.notFound) {
          return {
            status: 'current',
            currentVersion,
            message: `当前 ${currentVersion}（GitHub 暂无公开发布版）`,
          };
        }
        const latestVersion = normalizeVersion(release?.tag_name || release?.name || '');
        if (!latestVersion || compareVersions(latestVersion, currentVersion) <= 0) {
          return {
            status: 'current',
            currentVersion,
            message: `已是最新版本 ${currentVersion}`,
          };
        }
        const asset = selectMacZipAsset(release?.assets, arch);
        if (!asset) {
          return {
            status: 'current',
            currentVersion,
            message: `发现 ${latestVersion}，但未找到 macOS (${arch}) 更新包`,
          };
        }
        downloaded = await downloadAndStage(asset, latestVersion);
        onDownloaded(downloaded);
        return {
          status: 'ready',
          currentVersion,
          version: downloaded.version,
          message: `新版本 ${downloaded.version} 已下载完成，可立即重启安装`,
        };
      })().finally(() => {
        checkPromise = null;
      });
    }

    try {
      return await checkPromise;
    } catch (error) {
      const detail = error?.message || String(error);
      return {
        status: 'error',
        currentVersion,
        message: fromUser ? `检查更新失败：${detail}` : detail,
      };
    }
  }

  function installAndRelaunch() {
    if (!downloaded || !fs.existsSync(downloaded.stagedAppPath)) {
      throw new Error('未找到已准备好的更新包，请重新检查更新');
    }
    const targetAppPath = resolveTargetAppPath(execPath);
    if (!targetAppPath.endsWith('.app') || targetAppPath.startsWith('/Volumes/')) {
      throw new Error('请先将 Luma Todo 拖入「应用程序」文件夹后再自动更新');
    }

    const scriptPath = path.join(os.tmpdir(), `luma-mac-update-${process.pid}.sh`);
    const backupAppPath = `${targetAppPath}.luma-prev`;
    const script = [
      '#!/bin/bash',
      'set -u',
      `OLD_PID=${process.pid}`,
      `STAGED_APP=${shellQuote(downloaded.stagedAppPath)}`,
      `TARGET_APP=${shellQuote(targetAppPath)}`,
      `BACKUP_APP=${shellQuote(backupAppPath)}`,
      `STAGE_DIR=${shellQuote(downloaded.stageDir)}`,
      `ZIP_FILE=${shellQuote(downloaded.zipPath)}`,
      'for i in $(seq 1 40); do',
      '  if ! kill -0 "$OLD_PID" 2>/dev/null; then break; fi',
      '  sleep 0.5',
      'done',
      'rm -rf "$BACKUP_APP"',
      'if [ -d "$TARGET_APP" ]; then',
      '  mv "$TARGET_APP" "$BACKUP_APP" || exit 1',
      'fi',
      'if /usr/bin/ditto "$STAGED_APP" "$TARGET_APP"; then',
      '  /usr/bin/xattr -cr "$TARGET_APP" 2>/dev/null || true',
      '  rm -rf "$BACKUP_APP" "$STAGE_DIR" "$ZIP_FILE"',
      '  /usr/bin/open "$TARGET_APP"',
      'else',
      '  rm -rf "$TARGET_APP"',
      '  if [ -d "$BACKUP_APP" ]; then mv "$BACKUP_APP" "$TARGET_APP"; fi',
      '  /usr/bin/open "$TARGET_APP"',
      'fi',
      'rm -f "$0"',
      '',
    ].join('\n');

    fs.writeFileSync(scriptPath, script, { mode: 0o700 });
    const child = spawn('/bin/bash', [scriptPath], {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
    quitApp();
    return true;
  }

  return {
    checkForUpdates,
    installAndRelaunch,
    getDownloaded: () => downloaded,
  };
}

module.exports = {
  normalizeVersion,
  compareVersions,
  selectMacZipAsset,
  resolveTargetAppPath,
  readPublishRepo,
  createMacGithubUpdater,
};
