// 手动触发全部邮箱同步
import { Router } from 'express';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import { syncAllAccounts } from '../mail/sync.js';
import { getRawSettings } from '../settings.js';

const router = Router();
router.use(requireAuth);

let running = false;

router.post('/', async (req, res) => {
  if (running) return res.status(409).json({ error: '同步任务正在进行中，请稍候' });
  running = true;
  try {
    const results = await syncAllAccounts(req.user.id);
    res.json({ ok: true, results });
  } catch (err) {
    res.status(502).json({ error: String(err.message || err) });
  } finally {
    running = false;
  }
});

router.get('/status', (req, res) => {
  const accounts = db
    .prepare(
      `SELECT id, name, email, last_sync_at, sync_error FROM accounts WHERE user_id = ? ORDER BY id`
    )
    .all(req.user.id);
  const settings = getRawSettings(req.user.id).sync;
  res.json({
    running,
    settings,
    accounts: accounts.map((a) => ({
      id: a.id,
      name: a.name,
      email: a.email,
      lastSyncAt: a.last_sync_at,
      syncError: a.sync_error,
    })),
  });
});

export default router;
