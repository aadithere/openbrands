import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { useTestDb } from '../../server/context.js';
import { createApp } from '../../server/app.js';
import { createWorkspace } from '../../server/workspaces/service.js';
import { createSession, upsertUser } from '../../server/auth.js';

export interface TestIdentity {
  userId: string;
  token: string;
  workspace: ReturnType<typeof createWorkspace>;
}

export interface TestServer {
  server: Server;
  base: string;
}

export function createUserWithWorkspace(name: string, mode: 'brand' | 'freelance' = 'brand', entryPath = 'start-brand'): TestIdentity {
  const userId = randomUUID();
  upsertUser(userId, `${userId}@test.local`, name);
  const token = createSession(userId).token;
  const workspace = createWorkspace({ ownerId: userId, name, mode, entryPath });
  return { userId, token, workspace };
}

export async function startServer(): Promise<TestServer> {
  useTestDb();
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address() as AddressInfo;
  return { server, base: `http://127.0.0.1:${address.port}` };
}

export async function stopServer(server: Server): Promise<void> {
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

export function call(
  base: string,
  path: string,
  token?: string,
  init: { method?: string; body?: unknown } = {},
): Promise<Response> {
  return fetch(`${base}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}
