// qr-scanner (the camera QR-decoding library used by /security) runs its
// WASM decoder in a Web Worker, which the browser must be able to fetch
// as a static asset — it cannot be bundled inline. This copies the
// worker file from node_modules into public/ on every dev/build so it's
// always in sync with whatever qr-scanner version is actually installed,
// rather than a manually-copied file that silently goes stale on
// upgrade. See docs/architecture.md "Camera QR scanner."
import { copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = path.resolve(here, '../node_modules/qr-scanner/qr-scanner-worker.min.js');
const destination = path.resolve(here, '../public/qr-scanner-worker.min.js');

copyFileSync(source, destination);
