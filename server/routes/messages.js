// 本地邮件库：列表、搜索、详情、已读/删除/恢复
import { Router } from 'express';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import { removeAttachmentDir } from '../mail/attachments.js';

const router = Router();
router.use(requireAuth);

const FOLDERS = ['inbox', 'sent', 'drafts', 'trash'];

function listItem(row) {
  return {
    id: row.id,
    accountId: row.account_id,
    folder: row.folder,
    subject: row.subject || '(无主题)',
    fromName: row.from_name,
    fromAddr: row.from_addr,
    toAddrs: row.to_addrs,
    date: row.date,
    snippet: row.snippet,
    seen: Boolean(row.seen),
    hasAttachments: Boolean(row.has_attachments),
    size: row.size,
  };
}

function attachmentView(row) {
  return {
    id: row.id,
    filename: row.filename,
    mime: row.mime,
    size: row.size,
  };
}

function detail(row) {
  const attachments = db
    .prepare('SELECT id, filename, mime, size FROM attachments WHERE message_id = ? ORDER BY id')
    .all(row.id)
    .map(attachmentView);
  return {
    ...listItem(row),
    prevFolder: row.prev_folder,
    messageId: row.message_id,
    ccAddrs: row.cc_addrs,
    bccAddrs: row.bcc_addrs,
    bodyText: row.body_text,
    bodyHtml: row.body_html,
    attachments,
  };
}

// 各文件夹计数（必须在 /:id 之前注册）
router.get('/counts', (req, res) => {
  const rows = db
    .prepare(
      `SELECT folder, COUNT(*) AS total,
        SUM(CASE WHEN seen = 0 THEN 1 ELSE 0 END) AS unread
       FROM messages WHERE user_id = ? GROUP BY folder`
    )
    .all(req.user.id);
  const counts = {
    inbox: { total: 0, unread: 0 },
    sent: { total: 0, unread: 0 },
    drafts: { total: 0, unread: 0 },
    trash: { total: 0, unread: 0 },
  };
  for (const row of rows) {
    if (counts[row.folder]) {
      counts[row.folder] = { total: row.total, unread: row.unread || 0 };
    }
  }
  res.json(counts);
});

router.get('/', (req, res) => {
  const folder = FOLDERS.includes(req.query.folder) ? req.query.folder : null;
  const accountId = Number(req.query.accountId) || 0;
  const unreadOnly = req.query.unread === '1' || req.query.unread === 'true';
  const q = String(req.query.q || '').trim();
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(req.query.pageSize) || 30));

  const where = ['user_id = ?'];
  const params = [req.user.id];
  if (folder) {
    where.push('folder = ?');
    params.push(folder);
  }
  if (accountId) {
    where.push('account_id = ?');
    params.push(accountId);
  }
  if (unreadOnly) {
    where.push('seen = 0');
  }
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, (m) => '\\' + m)}%`;
    where.push(
      `(subject LIKE ? ESCAPE '\\' OR from_addr LIKE ? ESCAPE '\\' OR from_name LIKE ? ESCAPE '\\'
        OR to_addrs LIKE ? ESCAPE '\\' OR cc_addrs LIKE ? ESCAPE '\\' OR snippet LIKE ? ESCAPE '\\'
        OR body_text LIKE ? ESCAPE '\\')`
    );
    params.push(like, like, like, like, like, like, like);
  }

  const whereSql = where.join(' AND ');
  const total = db
    .prepare(`SELECT COUNT(*) AS n FROM messages WHERE ${whereSql}`)
    .get(...params).n;
  const rows = db
    .prepare(
      `SELECT id, account_id, folder, subject, from_name, from_addr, to_addrs, date, snippet,
              seen, has_attachments, size
       FROM messages WHERE ${whereSql}
       ORDER BY date DESC, id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, (page - 1) * pageSize);

  res.json({ items: rows.map(listItem), total, page, pageSize });
});

router.get('/:id', (req, res) => {
  const row = db
    .prepare('SELECT * FROM messages WHERE id = ? AND user_id = ?')
    .get(Number(req.params.id), req.user.id);
  if (!row) return res.status(404).json({ error: '邮件不存在' });

  if (!row.seen) {
    db.prepare('UPDATE messages SET seen = 1 WHERE id = ?').run(row.id);
    row.seen = 1;
  }
  res.json(detail(row));
});

// 批量标记已读/未读（必须在 /:id 之前注册）
router.patch('/batch', (req, res) => {
  const ids = Array.isArray(req.body?.ids)
    ? [...new Set(req.body.ids.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))].slice(0, 500)
    : [];
  if (!ids.length) return res.status(400).json({ error: '请选择要操作的邮件' });
  if (typeof req.body?.seen !== 'boolean') return res.status(400).json({ error: '缺少已读状态' });

  const placeholders = ids.map(() => '?').join(',');
  const info = db
    .prepare(`UPDATE messages SET seen = ? WHERE user_id = ? AND id IN (${placeholders})`)
    .run(req.body.seen ? 1 : 0, req.user.id, ...ids);
  res.json({ ok: true, updated: info.changes });
});

router.patch('/:id', (req, res) => {
  const row = db
    .prepare('SELECT * FROM messages WHERE id = ? AND user_id = ?')
    .get(Number(req.params.id), req.user.id);
  if (!row) return res.status(404).json({ error: '邮件不存在' });

  if (typeof req.body?.seen === 'boolean') {
    db.prepare('UPDATE messages SET seen = ? WHERE id = ?').run(req.body.seen ? 1 : 0, row.id);
  }

  const action = req.body?.action;
  if (action === 'trash' && row.folder !== 'trash') {
    db.prepare('UPDATE messages SET prev_folder = ?, folder = ? WHERE id = ?').run(
      row.folder,
      'trash',
      row.id
    );
  } else if (action === 'restore' && row.folder === 'trash') {
    const target = FOLDERS.includes(row.prev_folder) && row.prev_folder !== 'trash' ? row.prev_folder : 'inbox';
    db.prepare('UPDATE messages SET folder = ?, prev_folder = NULL WHERE id = ?').run(target, row.id);
  }

  const updated = db.prepare('SELECT * FROM messages WHERE id = ?').get(row.id);
  res.json(detail(updated));
});

router.delete('/:id', (req, res) => {
  const row = db
    .prepare('SELECT * FROM messages WHERE id = ? AND user_id = ?')
    .get(Number(req.params.id), req.user.id);
  if (!row) return res.status(404).json({ error: '邮件不存在' });

  removeAttachmentDir(req.user.id, row.id);
  db.prepare('DELETE FROM messages WHERE id = ?').run(row.id);
  res.json({ ok: true });
});

export default router;
