import { readLocalEnv, run } from './local-env.mjs';
const [command, ...args] = process.argv.slice(2);
if (!command) throw new Error('Supply a command to run with the local environment.');
// Explicit shell settings win; the ignored local file supplies missing values.
try {
  run(command, args, { ...readLocalEnv(), ...process.env });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
