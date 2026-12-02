// 后台定时任务：自动增量同步、定时 WebDAV 备份
import { db } from './db.js';
import { getRawSettings } from './settings.js';
import { syncAccountSafe } from './mail/sync.js';
import { runBackup } from './backup/service.js';

const syncingUsers = new Set();
const backingUpUsers = new Set();
let timer = null;

async function syncTick() {
  const users = db.prepare('SELECT id FROM users WHERE disabled = 0').all();
  for (const { id } of users) {
    if (syncingUsers.has(id)) continue;
    const settings = getRawSettings(id);
    if (!settings.sync.autoEnabled) continue;

    const accounts = db.prepare('SELECT id, last_sync_at FROM accounts WHERE user_id = ?').all(id);
    if (!accounts.length) continue;

    const interval = Math.max(1, Number(settings.sync.intervalMinutes) || 15) * 60 * 1000;
    const due = accounts.filter((a) => !a.last_sync_at || Date.now() - a.last_sync_at >= interval);
    if (!due.length) continue;

    syncingUsers.add(id);
    try {
      for (const account of due) {
        try {
          await syncAccountSafe(account.id, id);
        } catch (err) {
          console.error(`[xmail] 自动同步失败 (账号 ${account.id}):`, err.message);
        }
      }
    } finally {
      syncingUsers.delete(id);
    }
  }
}

async function backupTick() {
  const users = db.prepare('SELECT id FROM users WHERE disabled = 0').all();
  for (const { id } of users) {
    if (backingUpUsers.has(id)) continue;
    const settings = getRawSettings(id).backup;
    if (!settings.autoEnabled || !settings.webdavUrl) continue;

    const interval = Math.max(1, Number(settings.intervalHours) || 24) * 60 * 60 * 1000;
    if (settings.lastBackupAt && Date.now() - settings.lastBackupAt < interval) continue;

    backingUpUsers.add(id);
    try {
      const result = await runBackup(id);
      console.log(`[xmail] 自动备份完成 (用户 ${id}): ${result.file}`);
    } catch (err) {
      console.error(`[xmail] 自动备份失败 (用户 ${id}):`, err.message);
    } finally {
      backingUpUsers.delete(id);
    }
  }
}

async function tick() {
  try {
    await syncTick();
  } catch (err) {
    console.error('[xmail] 同步任务异常:', err.message);
  }
  try {
    await backupTick();
  } catch (err) {
    console.error('[xmail] 备份任务异常:', err.message);
  }
}

export function startScheduler() {
  if (timer) return;
  // 启动 30 秒后执行一次，之后每 5 分钟检查一次
  setTimeout(tick, 30 * 1000).unref?.();
  timer = setInterval(tick, 5 * 60 * 1000);
  timer.unref?.();
  console.log('[xmail] 后台定时任务已启动（自动同步 / 自动备份）');
}
