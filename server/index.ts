import 'dotenv/config';
import { createApp } from './app.js';
import { env, resolvedDbPath } from './env.js';
import { db } from './context.js';
import { startRunner, stopRunner } from './orchestrator/runner.js';
import { connectLocalRuntimes } from './integrations/autodetect.js';

const app = createApp();

// Fail fast if the database cannot be opened or migrated.
db();

const server = app.listen(env.port, env.host, () => {
  console.log(`OpenBrands API listening on http://${env.host}:${env.port}`);
  console.log(`Database: ${resolvedDbPath()}`);
  console.log(`Local mode: ${env.localMode ? 'enabled (loopback owner session)' : 'disabled'}`);
  startRunner();

  // Attach a running Ollama daemon automatically; a miss is logged, not treated
  // as a provider.
  void connectLocalRuntimes()
    .then((scan) => {
      if (scan.connected) {
        console.log(`Ollama detected at ${scan.ollama.baseUrl} with ${scan.ollama.models.length} model(s); attached to ${scan.workspaces.length} workspace(s).`);
      } else {
        console.log(scan.ollama.message);
      }
    })
    .catch((error: unknown) => console.warn('Local runtime scan failed:', (error as Error).message));
});

function shutdown(signal: string) {
  console.log(`${signal} received; shutting down.`);
  stopRunner();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
