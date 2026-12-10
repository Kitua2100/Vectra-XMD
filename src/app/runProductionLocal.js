/** Production-mode management process. Container binding is opt-in and must be
 * paired with loopback-only host port publication or a reviewed private network. */
import path from 'node:path';
import { createMultiUserApp } from './createMultiUserApp.js';

const containerMode = process.env.VECTRA_CONTAINER_MODE === '1';
const app = await createMultiUserApp({
  privateDir: path.resolve(process.env.VECTRA_PRIVATE_DIR || 'private'),
  authDir: path.resolve(process.env.VECTRA_AUTH_DIR || 'auth'),
  maxSessions: Number(process.env.VECTRA_MAX_SESSIONS || 3),
  enableHostedPairing: process.env.VECTRA_HOSTED_PAIRING === '1'
});

await app.listen({
  host: containerMode ? '0.0.0.0' : '127.0.0.1',
  port: Number(process.env.VECTRA_PORT || 8787),
  allowContainerBind: containerMode
});
console.log('Vectra-XMD management service listening on ' + (containerMode ? 'container network' : 'loopback'));

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await app.shutdown();
  process.exit(0);
}
process.on('SIGTERM', () => void stop());
process.on('SIGINT', () => void stop());
