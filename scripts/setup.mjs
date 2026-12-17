import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { root, readLocalEnv, run } from './local-env.mjs';

export function prepareLocalEnvironment(directory = root, baseEnv = process.env) {
  const envPath = resolve(directory, '.env');
  const privateDir = resolve(directory, '.local');
  if (!existsSync(envPath)) {
    mkdirSync(privateDir, { recursive: true, mode: 0o700 });
    const password = randomBytes(24).toString('hex');
    const values = {
      NODE_ENV: 'development',
      LOG_LEVEL: 'info',
      POSTGRES_PASSWORD: password,
      DATABASE_URL: `postgresql://acceso:${password}@localhost:5432/acceso`,
      TEST_DATABASE_URL: `postgresql://acceso:${password}@localhost:5432/acceso_test`,
      REDIS_URL: 'redis://localhost:6379',
      API_PORT: '4000',
      APP_URL: 'http://localhost:3000',
      API_URL: 'http://localhost:4000',
      NEXT_PUBLIC_API_URL: 'http://localhost:4000',
      SESSION_SECRET: randomBytes(32).toString('hex'),
      IDENTITY_HASH_SECRET: randomBytes(32).toString('hex'),
      EMAIL_PROVIDER: 'manual',
      EMAIL_OUTBOX_DIR: resolve(privateDir, 'mail'),
    };
    writeFileSync(
      envPath,
      Object.entries(values)
        .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
        .join('\n') + '\n',
      { flag: 'wx', mode: 0o600 },
    );
    console.log(
      'Created private .env with unique local secrets. Existing files are never overwritten.',
    );
  }
  const env = { ...baseEnv, ...readLocalEnv(directory) };
  if (env.NODE_ENV !== 'development') throw new Error('Setup only runs in development.');
  for (const key of [
    'DATABASE_URL',
    'TEST_DATABASE_URL',
    'SESSION_SECRET',
    'IDENTITY_HASH_SECRET',
    'POSTGRES_PASSWORD',
  ]) {
    if (!env[key])
      throw new Error(
        `Your existing .env is missing ${key}. See .env.example; it was not overwritten.`,
      );
  }
  for (const key of ['DATABASE_URL', 'TEST_DATABASE_URL']) {
    if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(env[key]).hostname))
      throw new Error('Local setup refuses remote databases.');
  }

  return env;
}

export function setup(execute = run, directory = root, baseEnv = process.env) {
  const env = prepareLocalEnvironment(directory, baseEnv);
  execute('docker', ['compose', 'up', '-d', '--wait', 'postgres', 'redis'], env);
  execute('pnpm', ['db:generate'], env);
  execute('pnpm', ['exec', 'turbo', 'run', 'build', '--filter=@acceso/database...'], env);
  execute('pnpm', ['db:migrate'], env);
  execute('pnpm', ['db:seed'], env);
  console.log('Ready. Run pnpm dev. Local sign-in details are in .local/demo-credentials.json.');
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    setup();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
