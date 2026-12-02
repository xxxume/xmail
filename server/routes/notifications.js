// Telegram 通知：发送测试消息
import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { sendTestTelegram } from '../notifications/telegram.js';

const router = Router();
router.use(requireAuth);

router.post('/test', async (req, res) => {
  try {
    await sendTestTelegram(req.user.id, {
      botToken: req.body?.botToken,
      chatId: req.body?.chatId,
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(502).json({ error: String(err.message || err) });
  }
});

export default router;
