// 发送邮件
import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { sendMail } from '../mail/send.js';

const router = Router();
router.use(requireAuth);

router.post('/', async (req, res) => {
  const payload = req.body || {};
  if (!payload.accountId) return res.status(400).json({ error: '请选择发件账号' });
  if (!String(payload.to || '').trim()) return res.status(400).json({ error: '请填写收件人' });

  // 限制附件总大小（base64 后约 4/3 倍）
  const attachments = Array.isArray(payload.attachments) ? payload.attachments : [];
  const totalBytes = attachments.reduce(
    (sum, att) => sum + Math.floor(String(att?.data || '').length * 0.75),
    0
  );
  if (totalBytes > 25 * 1024 * 1024) {
    return res.status(413).json({ error: '附件总大小不能超过 25MB' });
  }

  try {
    const result = await sendMail(req.user.id, payload);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(502).json({ error: String(err.message || err) });
  }
});

export default router;
