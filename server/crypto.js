// AES-256-GCM 加解密工具：用于邮箱密码、WebDAV 密码等敏感字段
import crypto from 'node:crypto';
import { APP_SECRET } from './config.js';

// 使用 scrypt 从主密钥派生出固定的 32 字节密钥
const KEY = crypto.scryptSync(APP_SECRET, 'xmail-encryption-v1', 32);

/**
 * 加密字符串，返回 v1:iv:tag:cipher 格式
 */
export function encrypt(plain) {
  if (plain === undefined || plain === null) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

/**
 * 解密字符串，失败时返回空字符串（避免因密钥变更导致整个服务不可用）
 */
export function decrypt(payload) {
  if (!payload || typeof payload !== 'string') return '';
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') return '';
  try {
    const iv = Buffer.from(parts[1], 'base64');
    const tag = Buffer.from(parts[2], 'base64');
    const data = Buffer.from(parts[3], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    console.error('[xmail] 敏感数据解密失败，请检查 APP_SECRET 是否与备份时一致');
    return '';
  }
}

/** 生成随机 Token */
export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}
