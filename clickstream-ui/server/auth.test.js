import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { authenticateCredentials, createRequireAuth, requireRole } from './auth.js';

const SECRET = 'test-secret-key-for-rbac-unit-tests';
const requireAuth = createRequireAuth(SECRET);

function mockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
  return res;
}

test('authenticateCredentials resolves admin and analyst roles from env', () => {
  const env = {
    ADMIN_USER: 'cloud_arch',
    ADMIN_PASS: 'adm1nSecret!',
    ANALYST_USER: 'biz_user',
    ANALYST_PASS: 'ana1ystSecret!'
  };
  const adm = authenticateCredentials('cloud_arch', 'adm1nSecret!', env);
  assert.equal(adm.ok, true);
  assert.equal(adm.role, 'admin');

  const ana = authenticateCredentials('biz_user', 'ana1ystSecret!', env);
  assert.equal(ana.ok, true);
  assert.equal(ana.role, 'analyst');

  const bad = authenticateCredentials('cloud_arch', 'wrong', env);
  assert.equal(bad.ok, false);
});

test('requireAuth returns 401 when token missing or invalid and passes valid token', () => {
  const resNoTok = mockRes();
  let nextCalled = false;
  requireAuth({ path: '/summary', headers: {} }, resNoTok, () => { nextCalled = true; });
  assert.equal(resNoTok.statusCode, 401);
  assert.equal(nextCalled, false);

  const resBadTok = mockRes();
  requireAuth({ path: '/summary', headers: { authorization: 'Bearer invalid.jwt.token' } }, resBadTok, () => { nextCalled = true; });
  assert.equal(resBadTok.statusCode, 401);
  assert.equal(nextCalled, false);

  const token = jwt.sign({ sub: 'biz_user', role: 'analyst' }, SECRET);
  const reqOk = { path: '/summary', headers: { authorization: `Bearer ${token}` } };
  const resOk = mockRes();
  requireAuth(reqOk, resOk, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
  assert.equal(reqOk.user.role, 'analyst');
});

test('requireRole enforces 403 for analyst on admin endpoints and allows admin', () => {
  const guard = requireRole('admin');

  const resAnalyst = mockRes();
  let nextAnalyst = false;
  guard({ user: { sub: 'biz_user', role: 'analyst' } }, resAnalyst, () => { nextAnalyst = true; });
  assert.equal(resAnalyst.statusCode, 403);
  assert.equal(nextAnalyst, false);

  const resAdmin = mockRes();
  let nextAdmin = false;
  guard({ user: { sub: 'cloud_arch', role: 'admin' } }, resAdmin, () => { nextAdmin = true; });
  assert.equal(resAdmin.statusCode, 200);
  assert.equal(nextAdmin, true);
});
