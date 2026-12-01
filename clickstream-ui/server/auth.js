// ==============================================================================
//  clickstream-ui/server/auth.js
//  IAM Authentication & RBAC Middleware (admin vs analyst)
// ==============================================================================

import crypto from 'crypto';
import jwt from 'jsonwebtoken';

export function safeEqual(a, b) {
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function authenticateCredentials(username, password, env = process.env) {
  const adminUser = env.ADMIN_USER || '';
  const adminPass = env.ADMIN_PASS || '';
  const analystUser = env.ANALYST_USER || '';
  const analystPass = env.ANALYST_PASS || '';

  if (!adminUser && !analystUser) {
    return { configured: false, ok: false };
  }

  if (adminUser && adminPass && safeEqual(username, adminUser) && safeEqual(password, adminPass)) {
    return { configured: true, ok: true, username: adminUser, role: 'admin' };
  }
  if (analystUser && analystPass && safeEqual(username, analystUser) && safeEqual(password, analystPass)) {
    return { configured: true, ok: true, username: analystUser, role: 'analyst' };
  }
  return { configured: true, ok: false };
}

export function createRequireAuth(jwtSecret) {
  return function requireAuth(req, res, next) {
    if (req.path === '/health' || req.path === '/login') {
      return next();
    }
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return res.status(401).json({ ok: false, error: 'Authentication required' });
    }
    try {
      req.user = jwt.verify(token, jwtSecret);
      return next();
    } catch {
      return res.status(401).json({ ok: false, error: 'Invalid or expired token' });
    }
  };
}

export function requireRole(...allowedRoles) {
  return function roleGuard(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ ok: false, error: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        ok: false,
        error: `Forbidden: requires role [${allowedRoles.join(', ')}], current role is '${req.user.role || 'unknown'}'`
      });
    }
    return next();
  };
}
