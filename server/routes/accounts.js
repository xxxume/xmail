// 邮箱账号管理：增删改查、连接测试、单账号同步
import { Router } from 'express';
import { db } from '../db.js';
import { encrypt, decrypt } from '../crypto.js';
import { requireAuth } from '../auth.js';
import { testImap, syncAccountSafe, isSyncing } from '../mail/sync.js';
import { testSmtp } from '../mail/send.js';
import { removeAttachmentDir } from '../mail/attachments.js';

const router = Router();
router.use(requireAuth);

function accountView(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    imapHost: row.imap_host,
    imapPort: row.imap_port,
    imapSecure: Boolean(row.imap_secure),
    smtpHost: row.smtp_host,
    smtpPort: row.smtp_port,
    smtpSecure: Boolean(row.smtp_secure),
    username: row.username,
    color: row.color,
    createdAt: row.created_at,
    lastSyncAt: row.last_sync_at,
    syncError: row.sync_error,
    syncing: isSyncing(row.id),
    hasPassword: Boolean(row.password_enc),
    unread: row.unread || 0,
  };
}

function cleanPort(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 && n < 65536 ? n : fallback;
}

function readPayload(body) {
  return {
    name: String(body?.name || '').trim(),
    email: String(body?.email || '').trim(),
    imapHost: String(body?.imapHost || '').trim(),
    imapPort: cleanPort(body?.imapPort, 993),
    imapSecure: body?.imapSecure === false ? 0 : 1,
    smtpHost: String(body?.smtpHost || '').trim(),
    smtpPort: cleanPort(body?.smtpPort, 465),
    smtpSecure: body?.smtpSecure === false ? 0 : 1,
    username: String(body?.username || '').trim(),
    password: typeof body?.password === 'string' ? body.password : '',
    color: String(body?.color || 'blue'),
  };
}

router.get('/', (req, res) => {
  const rows = db
    .prepare(
      `SELECT a.*,
        (SELECT COUNT(*) FROM messages m WHERE m.account_id = a.id AND m.folder = 'inbox' AND m.seen = 0) AS unread
       FROM accounts a WHERE a.user_id = ? ORDER BY a.id ASC`
    )
    .all(req.user.id);
  res.json(rows.map(accountView));
});

// 测试连接（支持尚未保存的配置；编辑时密码留空则使用已保存密码）
router.post('/test', async (req, res) => {
  const payload = readPayload(req.body);
  const id = Number(req.body?.id) || 0;
  let password = payload.password;
  if (!password && id) {
    const saved = db.prepare('SELECT password_enc FROM accounts WHERE id = ? AND user_id = ?').get(id, req.user.id);
    if (saved) password = decrypt(saved.password_enc);
  }
  if (!payload.imapHost || !payload.username || !password) {
    return res.status(400).json({ error: '请填写完整的主机、用户名和密码' });
  }

  const fake = {
    imap_host: payload.imapHost,
    imap_port: payload.imapPort,
    imap_secure: payload.imapSecure,
    smtp_host: payload.smtpHost,
    smtp_port: payload.smtpPort,
    smtp_secure: payload.smtpSecure,
    username: payload.username,
    password_enc: encrypt(password),
  };

  const result = { imap: { ok: false, error: '' }, smtp: { ok: false, error: '' } };
  try {
    await testImap(fake);
    result.imap.ok = true;
  } catch (err) {
    result.imap.error = String(err.message || err);
  }
  if (payload.smtpHost) {
    try {
      await testSmtp(fake, password);
      result.smtp.ok = true;
    } catch (err) {
      result.smtp.error = String(err.message || err);
    }
  }
  res.json(result);
});

router.post('/', (req, res) => {
  const payload = readPayload(req.body);
  if (!payload.name || !payload.email || !payload.imapHost || !payload.smtpHost || !payload.username) {
    return res.status(400).json({ error: '请填写账号名称、邮箱地址、收发件服务器和用户名' });
  }
  if (!payload.password) return res.status(400).json({ error: '请填写邮箱密码或授权码' });

  const info = db
    .prepare(
      `INSERT INTO accounts
        (user_id, name, email, imap_host, imap_port, imap_secure, smtp_host, smtp_port, smtp_secure,
         username, password_enc, color, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      req.user.id,
      payload.name,
      payload.email,
      payload.imapHost,
      payload.imapPort,
      payload.imapSecure,
      payload.smtpHost,
      payload.smtpPort,
      payload.smtpSecure,
      payload.username,
      encrypt(payload.password),
      payload.color,
      Date.now()
    );

  const row = db.prepare('SELECT * FROM accounts WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json(accountView(row));
});

router.put('/:id', (req, res) => {
  const id = Number(req.params.id);
  const saved = db.prepare('SELECT * FROM accounts WHERE id = ? AND user_id = ?').get(id, req.user.id);
  if (!saved) return res.status(404).json({ error: '邮箱账号不存在' });

  const payload = readPayload(req.body);
  if (!payload.name || !payload.email || !payload.imapHost || !payload.smtpHost || !payload.username) {
    return res.status(400).json({ error: '请填写账号名称、邮箱地址、收发件服务器和用户名' });
  }

  const passwordEnc = payload.password ? encrypt(payload.password) : saved.password_enc;
  db.prepare(
    `UPDATE accounts SET name = ?, email = ?, imap_host = ?, imap_port = ?, imap_secure = ?,
       smtp_host = ?, smtp_port = ?, smtp_secure = ?, username = ?, password_enc = ?, color = ?
     WHERE id = ? AND user_id = ?`
  ).run(
    payload.name,
    payload.email,
    payload.imapHost,
    payload.imapPort,
    payload.imapSecure,
    payload.smtpHost,
    payload.smtpPort,
    payload.smtpSecure,
    payload.username,
    passwordEnc,
    payload.color,
    id,
    req.user.id
  );

  const row = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
  res.json(accountView(row));
});

router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const saved = db.prepare('SELECT * FROM accounts WHERE id = ? AND user_id = ?').get(id, req.user.id);
  if (!saved) return res.status(404).json({ error: '邮箱账号不存在' });

  const messages = db
    .prepare('SELECT id FROM messages WHERE account_id = ? AND user_id = ?')
    .all(id, req.user.id);
  for (const msg of messages) removeAttachmentDir(req.user.id, msg.id);

  const tx = db.transaction(() => {
    db.prepare('DELETE FROM messages WHERE account_id = ? AND user_id = ?').run(id, req.user.id);
    db.prepare('DELETE FROM sync_state WHERE account_id = ?').run(id);
    db.prepare('DELETE FROM accounts WHERE id = ? AND user_id = ?').run(id, req.user.id);
  });
  tx();
  res.json({ ok: true });
});

router.post('/:id/sync', async (req, res) => {
  const id = Number(req.params.id);
  const saved = db.prepare('SELECT id FROM accounts WHERE id = ? AND user_id = ?').get(id, req.user.id);
  if (!saved) return res.status(404).json({ error: '邮箱账号不存在' });
  try {
    const result = await syncAccountSafe(id, req.user.id);
    res.json({ ok: true, count: result.count });
  } catch (err) {
    res.status(502).json({ error: String(err.message || err) });
  }
});

export default router;
