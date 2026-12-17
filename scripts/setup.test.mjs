import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareLocalEnvironment, setup } from './setup.mjs';

function directory(t) {
  const dir = mkdtempSync(join(tmpdir(), 'acceso-setup-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test('generates unique private secrets and matching database credentials without shell evaluation', (t) => {
  const dir = directory(t);
  const first = prepareLocalEnvironment(dir, {});
  assert.equal(statSync(join(dir, '.env')).mode & 0o777, 0o600);
  assert.equal(new URL(first.DATABASE_URL).password, first.POSTGRES_PASSWORD);
  assert.notEqual(first.SESSION_SECRET, first.IDENTITY_HASH_SECRET);
  assert.ok(first.SESSION_SECRET.length >= 64);
  const before = readFileSync(join(dir, '.env'), 'utf8');
  assert.deepEqual(prepareLocalEnvironment(dir, {}), first);
  assert.equal(readFileSync(join(dir, '.env'), 'utf8'), before);
  assert.notEqual(prepareLocalEnvironment(directory(t), {}).SESSION_SECRET, first.SESSION_SECRET);
});
test('rejects a remote target or deployed environment before running any command', (t) => {
  for (const replacement of [
    'NODE_ENV="production"',
    'DATABASE_URL="postgresql://user:placeholder@example.com/app"',
  ]) {
    const dir = directory(t);
    prepareLocalEnvironment(dir, {});
    const path = join(dir, '.env');
    const key = replacement.split('=')[0];
    writeFileSync(
      path,
      readFileSync(path, 'utf8').replace(new RegExp(`^${key}=.*$`, 'm'), replacement),
    );
    let calls = 0;
    assert.throws(() => setup(() => calls++, dir, {}));
    assert.equal(calls, 0);
  }
});
test('keeps an incomplete existing environment unchanged and stops', (t) => {
  const dir = directory(t),
    path = join(dir, '.env');
  writeFileSync(path, 'NODE_ENV=development\n');
  assert.throws(() => prepareLocalEnvironment(dir, {}), /missing/);
  assert.equal(readFileSync(path, 'utf8'), 'NODE_ENV=development\n');
});
test('waits for infrastructure and builds dependencies before migrations and demo seed', (t) => {
  const calls = [];
  setup((command, args) => calls.push([command, ...args]), directory(t), {});
  assert.deepEqual(
    calls.map((c) => c[1]),
    ['compose', 'db:generate', 'exec', 'db:migrate', 'db:seed'],
  );
  assert.ok(calls[0].includes('--wait'));
});
