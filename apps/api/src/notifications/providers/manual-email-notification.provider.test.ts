import { mkdtemp, readdir, readFile, stat, rm, mkdir, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { ManualEmailNotificationProvider } from './manual-email-notification.provider.js';

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'acceso-mail-test-'));
  directories.push(dir);
  return dir;
}
const message = {
  to: 'recipient@example.test',
  templateKey: 'password_reset',
  payload: { resetUrl: 'https://app.example.test/reset-password?token=test-only-token' },
};
describe('ManualEmailNotificationProvider', () => {
  it('persists complete messages in owner-only files without using recipient-controlled filenames', async () => {
    const root = await fixture(),
      dir = join(root, 'mail');
    const provider = new ManualEmailNotificationProvider(dir);
    await Promise.all([provider.send(message), provider.send({ ...message, to: '../../outside' })]);
    const names = await readdir(dir);
    expect(names).toHaveLength(2);
    expect((await stat(dir)).mode & 0o777).toBe(0o700);
    for (const name of names) {
      expect(name).toMatch(/^[\da-f-]+\.json$/);
      const path = join(dir, name);
      expect((await stat(path)).mode & 0o777).toBe(0o600);
      expect(JSON.parse(await readFile(path, 'utf8'))).toMatchObject({ payload: message.payload });
    }
  });
  it('rejects an outbox with shared permissions or a symlink, without exposing message content', async () => {
    const root = await fixture(),
      shared = join(root, 'shared'),
      linked = join(root, 'linked');
    await mkdir(shared, { mode: 0o755 });
    await symlink(shared, linked);
    for (const dir of [shared, linked]) {
      await expect(new ManualEmailNotificationProvider(dir).send(message)).rejects.toThrow(
        'MANUAL_OUTBOX_UNAVAILABLE',
      );
    }
    expect(await readdir(shared)).toEqual([]);
  });
});
