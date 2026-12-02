// 全局配置：数据目录、端口、加密密钥等
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
export const PORT = Number(process.env.PORT || 8787);
export const DIST_DIR = path.join(ROOT, 'dist');
export const ATTACH_DIR = path.join(DATA_DIR, 'attachments');
export const LOCAL_BACKUP_DIR = path.join(DATA_DIR, 'local-backups');

for (const dir of [DATA_DIR, ATTACH_DIR, LOCAL_BACKUP_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

/**
 * 读取加密主密钥：
 * 1. 优先使用环境变量 APP_SECRET（Docker 部署时由 install.sh 生成并持久化在宿主机数据目录）
 * 2. 否则从数据目录的 secret.key 读取，不存在则生成
 * 注意：该密钥用于加密邮箱/WebDAV 密码，一旦丢失已存密码将无法解密。
 */
function loadSecret() {
  if (process.env.APP_SECRET && process.env.APP_SECRET.length >= 16) {
    return process.env.APP_SECRET;
  }
  const file = path.join(DATA_DIR, 'secret.key');
  if (fs.existsSync(file)) {
    return fs.readFileSync(file, 'utf8').trim();
  }
  const secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(file, secret, { mode: 0o600 });
  console.log('[xmail] 已自动生成数据加密密钥:', file);
  return secret;
}

export const APP_SECRET = loadSecret();
