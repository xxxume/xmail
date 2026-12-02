// 管理员：账号创建、停用/启用、重置密码、角色调整
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../db.js';
import { requireAuth, requireAdmin, publicUser } from '../auth.js';

const router = Router();
router.use(requireAuth, requireAdmin);

function listUsers() {
  return db
    .prepare('SELECT id, username, role, disabled, created_at FROM users ORDER BY id ASC')
    .all()
    .map(publicUser);
}

router.get('/users', (req, res) => {
  res.json(listUsers());
});

router.post('/users', (req, res) => {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  const role = req.body?.role === 'admin' ? 'admin' : 'user';

  if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) {
    return res.status(400).json({ error: '用户名需为 3-32 位字母、数字、下划线、点或短横线' });
  }
  if (password.length < 6) return res.status(400).json({ error: '初始密码至少 6 位' });

  const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (exists) return res.status(409).json({ error: '用户名已存在' });

  db.prepare(
    'INSERT INTO users (username, password_hash, role, disabled, created_at) VALUES (?, ?, ?, 0, ?)'
  ).run(username, bcrypt.hashSync(password, 10), role, Date.now());

  res.status(201).json(listUsers());
});

router.patch('/users/:id', (req, res) => {
  const id = Number(req.params.id);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: '用户不存在' });

  const updates = [];
  const params = [];

  if (typeof req.body?.disabled === 'boolean') {
    if (id === req.user.id && req.body.disabled) {
      return res.status(400).json({ error: '不能停用当前登录的管理员账号' });
    }
    updates.push('disabled = ?');
    params.push(req.body.disabled ? 1 : 0);
    if (req.body.disabled) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
  }

  if (req.body?.role === 'admin' || req.body?.role === 'user') {
    if (id === req.user.id && req.body.role !== 'admin') {
      return res.status(400).json({ error: '不能取消自己的管理员权限' });
    }
    if (user.role === 'admin' && req.body.role === 'user') {
      const admins = db
        .prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled = 0")
        .get().n;
      if (admins <= 1) return res.status(400).json({ error: '至少需要保留一个启用的管理员' });
    }
    updates.push('role = ?');
    params.push(req.body.role);
  }

  if (!updates.length) return res.json(listUsers());
  params.push(id);
  db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  res.json(listUsers());
});

router.post('/users/:id/password', (req, res) => {
  const id = Number(req.params.id);
  const password = String(req.body?.password || '');
  if (password.length < 6) return res.status(400).json({ error: '新密码至少 6 位' });
  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: '用户不存在' });

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(password, 10), id);
  // 重置密码后强制该用户所有会话失效
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  res.json({ ok: true });
});

export default router;
