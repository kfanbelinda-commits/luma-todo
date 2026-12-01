'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { include_dir: includeDir } = require('node-api-headers');

function build(arch) {
  const architectures = { arm64: 'arm64', x64: 'x86_64' };
  if (!Object.hasOwn(architectures, arch)) {
    throw new Error(`Apple Reminders is unavailable for architecture ${arch}`);
  }
  const source = path.join(__dirname, '..', 'native');
  const destination = path.join(source, 'build', arch);
  fs.mkdirSync(destination, { recursive: true });
  const result = spawnSync(process.env.CC || 'clang', [
    '-arch', architectures[arch], '-mmacosx-version-min=14.0', '-O2',
    '-fobjc-arc', '-fblocks', '-bundle', '-Wl,-undefined,dynamic_lookup',
    '-I', includeDir, '-framework', 'Foundation', '-framework', 'EventKit', '-framework', 'CoreGraphics',
    path.join(source, 'apple-reminders.m'), path.join(source, 'apple-events.m'), '-o', path.join(destination, 'apple-reminders.node'),
  ], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Unable to compile Apple Reminders. Install the Xcode Command Line Tools.');
}

module.exports = function beforePack(context) {
  if (context.electronPlatformName === 'darwin') build(require('builder-util').Arch[context.arch]);
};

if (require.main === module && process.platform === 'darwin') build(process.arch);
