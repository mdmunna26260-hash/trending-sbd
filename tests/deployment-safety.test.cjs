const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./load-ts.cjs');
const { assertSafeSeedEnvironment } = require('../prisma/seed-safety.js');

test('production DB initialization fails closed instead of using mock persistence', () => {
  let mockLoaded = false;
  const modules = loader({
    '@prisma/client': { PrismaClient: class { constructor() { throw new Error('engine unavailable'); } } },
    './db.mock': { get mockDb() { mockLoaded = true; return {}; } },
  }, { NODE_ENV: 'production', SESSION_SECRET: 'test-session-secret' });
  assert.throws(() => modules('lib/db.ts'), /refusing to use the mock database/);
  assert.equal(mockLoaded, false);
});

test('development may use mock persistence for local preview only', () => {
  const demoDb = { setting: {} };
  const modules = loader({
    '@prisma/client': { PrismaClient: class { constructor() { throw new Error('engine unavailable'); } } },
    './db.mock': { mockDb: demoDb },
  }, { NODE_ENV: 'development', SESSION_SECRET: 'test-session-secret' });
  assert.equal(modules('lib/db.ts').db, demoDb);
});

test('local SQLite seed remains available for isolated development', () => {
  assert.equal(assertSafeSeedEnvironment({ NODE_ENV: 'development', DATABASE_URL: 'file:./dev.db' }), false);
});

test('production and remote PostgreSQL seeds require separate long passwords', () => {
  for (const env of [
    { NODE_ENV: 'production' },
    { NODE_ENV: 'development', DATABASE_URL: 'postgresql://localhost/store' },
    { NODE_ENV: 'production', SEED_ADMIN_PASS: 'a-long-admin-password-123', SEED_MANAGER_PASS: '' },
    { NODE_ENV: 'production', SEED_ADMIN_PASS: 'a-long-admin-password-123', SEED_MANAGER_PASS: 'trendings2026' },
    { NODE_ENV: 'production', SEED_ADMIN_PASS: 'same-long-secret-value', SEED_MANAGER_PASS: 'same-long-secret-value' },
  ]) assert.throws(() => assertSafeSeedEnvironment(env));

  assert.equal(assertSafeSeedEnvironment({
    NODE_ENV: 'production',
    SEED_ADMIN_PASS: 'unique-admin-secret-at-least-16',
    SEED_MANAGER_PASS: 'a-different-manager-secret-12345',
  }), true);
});
