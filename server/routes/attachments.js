// 附件下载
import { Router } from 'express';
import fs from 'node:fs';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import { resolveStoragePath } from '../mail/attachments.js';

const router = Router();

router.get('/:id', requireAuth, (req, res) => {
  const row = db
    .prepare(
      `SELECT a.* FROM attachments a JOIN messages m ON m.id = a.message_id
       WHERE a.id = ? AND m.user_id = ?`
    )
    .get(Number(req.params.id), req.user.id);
  if (!row) return res.status(404).json({ error: '附件不存在' });

  const abs = resolveStoragePath(row.storage_path);
  if (!abs || !fs.existsSync(abs)) return res.status(404).json({ error: '附件文件已丢失' });

  res.setHeader('Content-Type', row.mime || 'application/octet-stream');
  res.download(abs, row.filename || 'attachment');
});

export default router;
