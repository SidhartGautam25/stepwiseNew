import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { runNewWorkshop } from '../commands/new-workshop.js';
import { runLogin } from '../commands/login.js';
import { runRemoteRegister, runRemoteSync, runRemotePublish } from '../commands/remote.js';
import { loadCliConfig } from '../utils/config.js';

describe('Author CLI Remote & Login Commands', () => {
  let tmpRoot: string;
  let origCwd: string;
  let origConfigDir: string | undefined;
  let origFetch: typeof globalThis.fetch;

  beforeEach(() => {
    origCwd = process.cwd();
    origConfigDir = process.env.HANDRAIL_CONFIG_DIR;
    origFetch = globalThis.fetch;
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'handrail-remote-test-'));
    process.env.HANDRAIL_CONFIG_DIR = path.join(tmpRoot, '.handrail-cfg');
  });

  afterEach(() => {
    process.chdir(origCwd);
    globalThis.fetch = origFetch;
    if (origConfigDir === undefined) {
      delete process.env.HANDRAIL_CONFIG_DIR;
    } else {
      process.env.HANDRAIL_CONFIG_DIR = origConfigDir;
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('logs in, saves config, registers multi-repo workshop, syncs, and publishes', async () => {
    const calls: Array<{ url: string; method: string; body?: any; auth?: string }> = [];

    globalThis.fetch = vi.fn(async (input: any, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method || 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      const auth = (init?.headers as Record<string, string>)?.Authorization;
      calls.push({ url, method, body, auth });

      if (url.endsWith('/v1/auth/login')) {
        return new Response(
          JSON.stringify({
            user: { id: 'admin-1', email: 'admin@handrail.dev', roles: ['admin'] },
            session: { accessToken: 'jwt-admin-token-123' },
          }),
          { status: 200 },
        );
      }

      if (url.endsWith('/v1/admin/workshops') && method === 'POST') {
        return new Response(
          JSON.stringify({ id: 'ws-dns', slug: 'build-your-own-dns' }),
          { status: 201 },
        );
      }

      if (url.endsWith('/v1/admin/workshops/build-your-own-dns/sync')) {
        return new Response(
          JSON.stringify({ status: 'enqueued', workshopSlug: 'build-your-own-dns' }),
          { status: 201 },
        );
      }

      if (url.includes('/v1/admin/workshops/build-your-own-dns/ingest-runs')) {
        const now = new Date().toISOString();
        return new Response(
          JSON.stringify([
            { id: 'run-go', language: 'go', status: 'completed', logExcerpt: 'synced go', createdAt: now },
            { id: 'run-py', language: 'python', status: 'completed', logExcerpt: 'synced py', createdAt: now },
          ]),
          { status: 200 },
        );
      }

      if (url.endsWith('/v1/admin/workshops/build-your-own-dns/versions')) {
        return new Response(
          JSON.stringify([{ id: 'ver-draft-1', version: 'draft', kind: 'draft' }]),
          { status: 200 },
        );
      }

      if (url.endsWith('/v1/admin/workshops/build-your-own-dns/versions/ver-draft-1/publish')) {
        return new Response(
          JSON.stringify({
            status: 'published',
            version: '1.0.0',
            versionId: 'ver-draft-1',
            publishedAt: new Date().toISOString(),
          }),
          { status: 201 },
        );
      }

      return new Response(JSON.stringify({ message: 'Not mocked' }), { status: 404 });
    }) as any;

    await runLogin({
      env: 'dev',
      apiUrl: 'http://127.0.0.1:4000',
      email: 'admin@handrail.dev',
      password: 'secret',
      org: 'my-org',
    });

    const saved = loadCliConfig('dev');
    expect(saved.token).toBe('jwt-admin-token-123');
    expect(saved.org).toBe('my-org');
    expect(saved.isProd).toBe(false);

    // Also store an isolated prod profile without clobbering dev
    await runLogin({
      env: 'prod',
      apiUrl: 'https://api.example.in',
      token: 'jwt-prod-token-999',
      org: 'my-org',
    });
    const prodCfg = loadCliConfig('prod');
    expect(prodCfg.isProd).toBe(true);
    expect(prodCfg.apiUrl).toBe('https://api.example.in');
    expect(loadCliConfig('dev').token).toBe('jwt-admin-token-123');

    process.chdir(tmpRoot);
    runNewWorkshop('build-your-own-dns', { languages: 'go,python', git: false });
    process.chdir(path.join(tmpRoot, 'build-your-own-dns'));

    await runRemoteRegister({ env: 'dev' });
    const regCall = calls.find((c) => c.url.endsWith('/v1/admin/workshops'));
    expect(regCall?.auth).toBe('Bearer jwt-admin-token-123');
    expect(regCall?.body.languageRepos).toEqual([
      { language: 'go', repoFullName: 'my-org/build-your-own-dns-go', isPrimary: true },
      { language: 'python', repoFullName: 'my-org/build-your-own-dns-python', isPrimary: false },
    ]);

    await runRemoteSync({ env: 'dev', force: true });
    await runRemotePublish('1.0.0', { env: 'dev', notes: 'Initial launch' });

    const pubCall = calls.find((c) => c.url.includes('/publish'));
    expect(pubCall?.body).toEqual({ version: '1.0.0', releaseNotes: 'Initial launch' });
  });
});
