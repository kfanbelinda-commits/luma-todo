'use strict';

const path = require('node:path');
const { app } = require('electron');

function binding() {
  if (process.platform !== 'darwin' || Number(process.getSystemVersion().split('.')[0]) < 14) return null;
  const root = app.isPackaged
    ? path.join(process.resourcesPath, 'native')
    : path.join(__dirname, '..', 'native', 'build', process.arch);
  try {
    return require(path.join(root, 'apple-reminders.node'));
  } catch (error) {
    if (error.code === 'MODULE_NOT_FOUND') return null;
    throw error;
  }
}

async function exchange(action, options) {
  const native = binding();
  if (!native) throw new Error('此版本没有可用的 macOS 提醒事项组件');
  const result = JSON.parse(await native.exchange(JSON.stringify({ action, ...options })));
  if (result.error) throw new Error(result.error);
  return result;
}

async function status({ authorize = false } = {}) {
  if (!binding()) return { supported: false };
  return { supported: true, ...await exchange(authorize ? 'authorize' : 'lists') };
}

async function select(id) {
  if (typeof id !== 'string' || !id || id.length > 1024) throw new Error('无效的提醒事项列表');
  const { lists } = await exchange('lists');
  const list = lists.find((candidate) => candidate.id === id);
  if (!list) throw new Error('请选择一个可写的 iCloud 提醒事项列表');
  return list;
}

const read = (list) => exchange('read', { list });
const write = async (list, changes) => (await exchange('write', { list, changes })).results;

module.exports = { status, select, read, write, exchange, supported: () => Boolean(binding()) };
