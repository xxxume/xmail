// 登录会话与权限中间件
import { db } from './db.js';
import { randomToken } from './crypto.js';

export const SESSION_COOKIE = 'xmail_session';
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000; // 30 天

export function createSession(res, userId) {
  const token = randomToken(32);
  const now = Date.now();
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    token,
    userId,
    now,
    now + SESSION_TTL
  );
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: SESSION_TTL,
    path: '/',
  });
  return token;
}

export function destroySession(req, res) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

/** 登录校验中间件：挂载 req.user */
export function requireAuth(req, res, next) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return res.status(401).json({ error: '未登录' });
  const row = db
    .prepare(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > ?`
    )
    .get(token, Date.now());
  if (!row) return res.status(401).json({ error: '登录已过期' });
  if (row.disabled) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return res.status(403).json({ error: '账号已被停用' });
  }
  req.user = row;
  req.sessionToken = token;
  next();
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: '需要管理员权限' });
  next();
}

/** 输出给前端的用户信息（不含密码） */
export function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    disabled: Boolean(user.disabled),
    createdAt: user.created_at,
  };
}
