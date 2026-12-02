// 备份服务：读取 WebDAV 配置并执行上传
import { db } from '../db.js';
import { decrypt } from '../crypto.js';
import { getRawSettings, saveSettings } from '../settings.js';
import { buildSnapshot, packSnapshot } from './snapshot.js';
import { WebDavClient } from './webdav.js';

function safeName(username) {
  return String(username || 'user').replace(/[^\w.-]/g, '_').slice(0, 32);
}

/** 根据用户设置构建 WebDAV 客户端 */
export function getBackupClient(userId) {
  const settings = getRawSettings(userId).backup;
  if (!settings.webdavUrl) throw new Error('请先在「备份设置」中填写 WebDAV 地址');
  const password = settings.webdavPasswordEnc ? decrypt(settings.webdavPasswordEnc) : '';
  if (settings.webdavUsername && !password) {
    throw new Error('WebDAV 密码解密失败，请重新填写密码');
  }
  return {
    settings,
    client: new WebDavClient(settings.webdavUrl, settings.webdavUsername, password),
  };
}

/** 生成远程备份文件名 */
export function backupFileName(username) {
  const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  return `xmail-backup-${safeName(username)}-${ts}.json.gz`;
}

/**
 * 执行一次备份（使用已保存的备份设置）
 */
export async function runBackup(userId) {
  const { settings, client } = getBackupClient(userId);
  const user = db.prepare('SELECT username FROM users WHERE id = ?').get(userId);

  const snapshot = buildSnapshot(userId, {
    includeBodies: Boolean(settings.includeBodies),
    includeAttachments: Boolean(settings.includeAttachments),
    accountIds: settings.accountIds,
    days: Number(settings.days) || 0,
  });
  const buffer = packSnapshot(snapshot);
  const remoteDir = settings.remotePath || 'xmail';
  await client.ensureDir(remoteDir);
  const fileName = backupFileName(user?.username);
  await client.put(`${remoteDir}/${fileName}`, buffer, 'application/gzip');

  const raw = getRawSettings(userId);
  raw.backup.lastBackupAt = Date.now();
  saveSettings(userId, raw);

  return {
    file: fileName,
    size: buffer.length,
    accounts: snapshot.accounts.length,
    messages: snapshot.messages.length,
    createdAt: snapshot.createdAt,
  };
}
