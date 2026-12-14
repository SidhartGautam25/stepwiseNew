import { describe, it, expect, beforeEach } from 'vitest';
import * as path from 'node:path';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { IngestService } from './ingest.service.js';
import { PackagingService } from './packaging.service.js';
import { ContentSourceFactory } from '../content-source/content-source.factory.js';

describe('Ingest Pipeline Integration Test (LocalGitSource + sample-workshop-repo)', () => {
  let ingestService: IngestService;
  let mockPrisma: any;
  let uploadedArtifacts: Map<string, { buffer: Buffer; sha256: string; size: number }>;

  const db = {
    workshops: new Map<string, any>(),
    versions: new Map<string, any>(),
    overviews: new Map<string, any>(),
    chapters: new Map<string, any>(),
    intros: new Map<string, any>(),
    steps: new Map<string, any>(),
    contents: new Map<string, any>(),
    artifacts: new Map<string, any>(),
    ingestRuns: new Map<string, any>(),
  };

  beforeEach(() => {
    db.workshops.clear();
    db.versions.clear();
    db.overviews.clear();
    db.chapters.clear();
    db.intros.clear();
    db.steps.clear();
    db.contents.clear();
    db.artifacts.clear();
    db.ingestRuns.clear();
    uploadedArtifacts = new Map();

    // Find workspace root
    let root = process.cwd();
    while (root !== path.dirname(root)) {
      if (fs.existsSync(path.join(root, 'pnpm-workspace.yaml'))) break;
      root = path.dirname(root);
    }
    const sampleRepoPath = path.resolve(root, 'content', 'sample-workshop-repo');
    db.workshops.set('build-your-own-http-server', {
      id: 'ws-http-1',
      slug: 'build-your-own-http-server',
      repoFullName: sampleRepoPath,
      installationId: null,
      access: 'public',
      status: 'active',
      latestPublishedId: null,
    });

    mockPrisma = {
      workshop: {
        findUnique: async ({ where }: any) => db.workshops.get(where.slug) || null,
        update: async ({ where, data }: any) => {
          const ws = Array.from(db.workshops.values()).find((w) => w.id === where.id);
          Object.assign(ws, data);
          return ws;
        },
      },
      workshopVersion: {
        findFirst: async ({ where, include }: any) => {
          const ver = Array.from(db.versions.values()).find(
            (v) => v.workshopId === where.workshopId && (!where.kind || v.kind === where.kind),
          );
          if (!ver) return null;
          return {
            ...ver,
            ...(include?.chapters
              ? { chapters: Array.from(db.chapters.values()).filter((c) => c.versionId === ver.id) }
              : {}),
            ...(include?.artifacts
              ? { artifacts: Array.from(db.artifacts.values()).filter((a) => a.versionId === ver.id) }
              : {}),
          };
        },
        create: async ({ data }: any) => {
          const id = `ver-${crypto.randomUUID()}`;
          const ver = { id, ...data };
          db.versions.set(id, ver);
          return ver;
        },
        update: async ({ where, data }: any) => {
          const ver = db.versions.get(where.id);
          Object.assign(ver, data);
          return ver;
        },
      },
      workshopOverview: {
        deleteMany: async () => {},
        create: async ({ data }: any) => {
          const id = `ov-${crypto.randomUUID()}`;
          const ov = { id, ...data };
          db.overviews.set(id, ov);
          return ov;
        },
      },
      chapter: {
        deleteMany: async () => {
          db.chapters.clear();
        },
        create: async ({ data }: any) => {
          const id = `ch-${crypto.randomUUID()}`;
          const ch = { id, ...data };
          db.chapters.set(id, ch);
          return ch;
        },
      },
      chapterIntro: {
        create: async ({ data }: any) => {
          const id = `intro-${crypto.randomUUID()}`;
          db.intros.set(id, { id, ...data });
          return { id, ...data };
        },
      },
      step: {
        create: async ({ data }: any) => {
          const id = `step-${crypto.randomUUID()}`;
          const st = { id, ...data };
          db.steps.set(id, st);
          return st;
        },
      },
      stepContent: {
        create: async ({ data }: any) => {
          const id = `sc-${crypto.randomUUID()}`;
          db.contents.set(id, { id, ...data });
          return { id, ...data };
        },
      },
      artifact: {
        deleteMany: async ({ where }: any = {}) => {
          if (!where) {
            db.artifacts.clear();
            return;
          }
          for (const [id, art] of db.artifacts.entries()) {
            if (where.versionId && art.versionId !== where.versionId) continue;
            if (where.OR) {
              const matched = where.OR.some(
                (cond: any) =>
                  (cond.kind !== undefined && art.kind === cond.kind) ||
                  (cond.language !== undefined && art.language === cond.language),
              );
              if (matched) db.artifacts.delete(id);
            } else {
              const kindOk = where.kind === undefined || art.kind === where.kind;
              const langOk = where.language === undefined || art.language === where.language;
              if (kindOk && langOk) db.artifacts.delete(id);
            }
          }
        },
        create: async ({ data }: any) => {
          const id = `art-${crypto.randomUUID()}`;
          const art = { id, ...data };
          db.artifacts.set(id, art);
          return art;
        },
      },
      workshopLanguageRepo: {
        update: async ({ where, data }: any) => {
          for (const ws of db.workshops.values()) {
            const match = (ws.languageRepos || []).find((r: any) => r.id === where.id);
            if (match) {
              Object.assign(match, data);
              return match;
            }
          }
          return null;
        },
      },
      ingestRun: {
        create: async ({ data }: any) => {
          const id = `run-${crypto.randomUUID()}`;
          const run = { id, ...data };
          db.ingestRuns.set(id, run);
          return run;
        },
        update: async ({ where, data }: any) => {
          const run = db.ingestRuns.get(where.id);
          Object.assign(run, data);
          return run;
        },
      },
      $transaction: async (fn: any) => fn(mockPrisma),
    };

    const mockStorage: any = {
      putObject: async (key: string, body: Buffer) => {
        const sha256 = crypto.createHash('sha256').update(body).digest('hex');
        uploadedArtifacts.set(key, { buffer: body, sha256, size: body.length });
        return { key, sha256, size: body.length };
      },
    };

    const mockConfig: any = {
      contentSource: 'local',
      contentLocalRepos: './content',
    };
    const mockGitHubAuth: any = {};
    const contentSourceFactory = new ContentSourceFactory(mockConfig, mockGitHubAuth);
    const packagingService = new PackagingService();

    ingestService = new IngestService(
      mockPrisma,
      mockStorage,
      contentSourceFactory,
      packagingService,
    );
  });

  it('performs full ingest of sample repo: parses, lints, packages, uploads, and persists to DB', async () => {
    const result = await ingestService.processJob({
      workshopSlug: 'build-your-own-http-server',
      trigger: 'manual',
    });

    expect(result.success).toBe(true);
    expect(result.versionId).toBeDefined();

    // Verify Chapters
    expect(db.chapters.size).toBe(3);
    const chapterKeys = Array.from(db.chapters.values()).map((c) => c.chapterKey);
    expect(chapterKeys).toContain('bind-port');
    expect(chapterKeys).toContain('parse-request');
    expect(chapterKeys).toContain('concurrent-connections');

    // Verify Steps
    expect(db.steps.size).toBe(6); // 2 steps per chapter * 3 chapters

    // Verify Step Content
    expect(db.contents.size).toBeGreaterThan(0);

    // Verify Artifacts in S3
    expect(uploadedArtifacts.size).toBe(5); // 2 starters (go, python) + 3 test bundles

    const starterKeys = Array.from(uploadedArtifacts.keys()).filter((k) => k.includes('/starters/'));
    expect(starterKeys).toHaveLength(2);
    expect(starterKeys.some((k) => k.endsWith('go.zip'))).toBe(true);
    expect(starterKeys.some((k) => k.endsWith('python.zip'))).toBe(true);

    const testBundleKeys = Array.from(uploadedArtifacts.keys()).filter((k) => k.includes('/tests.tar.gz'));
    expect(testBundleKeys).toHaveLength(3);

    // Verify IngestRun completed
    const runs = Array.from(db.ingestRuns.values());
    expect(runs[0].status).toBe('completed');
  });

  it('idempotently reuses existing draft when branch tips have not changed', async () => {
    // 1st run
    const res1 = await ingestService.processJob({
      workshopSlug: 'build-your-own-http-server',
      trigger: 'manual',
    });
    expect(res1.success).toBe(true);

    const artifactsCountBefore = uploadedArtifacts.size;

    // 2nd run without force
    const res2 = await ingestService.processJob({
      workshopSlug: 'build-your-own-http-server',
      trigger: 'manual',
    });

    expect(res2.success).toBe(true);
    expect(res2.versionId).toBe(res1.versionId);
    // Artifacts were not re-uploaded because draft was reused
    expect(uploadedArtifacts.size).toBe(artifactsCountBefore);

    const runs = Array.from(db.ingestRuns.values());
    expect(runs[1].status).toBe('completed');
    expect(runs[1].logExcerpt).toContain('Idempotent');
  });

  it('ingests multi-repo external language repos into unified WorkshopVersion without clobbering sibling starters', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-multirepo-'));

    const initSingleLangRepo = (lang: string, starterFile: string, starterBody: string) => {
      const dir = path.join(tmpRoot, `build-your-own-dns-${lang}`);
      fs.mkdirSync(path.join(dir, 'starter', '.github', 'workflows'), { recursive: true });
      fs.writeFileSync(
        path.join(dir, 'workshop.yaml'),
        `slug: build-your-own-dns\ntitle: Build your own DNS\nsummary: Build a DNS server\ndifficulty: intermediate\nestimated_hours: 8\naccess: free\nlanguage: ${lang}\nrepo_layout: single-language\nlanguages: [go, python]\nprerequisites: [Sockets]\nchapters: [bind-port]\n`,
      );
      fs.writeFileSync(
        path.join(dir, 'overview.md'),
        `## What we build\nDNS\n\n## What you will learn\nUDP\n\n## Prerequisites\n${lang}\n\n## Limitations and scope\nNone\n\n## How this workshop works\nGit push\n`,
      );
      fs.writeFileSync(
        path.join(dir, 'starter', 'handrail.yaml'),
        `build: ["echo", "build"]\nrun:\n  default: ["echo", "run"]\n`,
      );
      fs.writeFileSync(
        path.join(dir, 'starter', '.github', 'workflows', 'verify.yml'),
        `name: Verify\non: [push]\njobs:\n  verify:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ok\n`,
      );
      fs.writeFileSync(path.join(dir, 'starter', starterFile), starterBody);

      execFileSync('git', ['init', '-b', 'main'], { cwd: dir, stdio: 'ignore' });
      execFileSync('git', ['add', '-A'], { cwd: dir, stdio: 'ignore' });
      execFileSync(
        'git',
        ['-c', 'user.name=Test', '-c', 'user.email=test@handrail.dev', 'commit', '-m', 'init main'],
        { cwd: dir, stdio: 'ignore' },
      );

      execFileSync('git', ['checkout', '-b', 'chapter/bind-port'], { cwd: dir, stdio: 'ignore' });
      fs.mkdirSync(path.join(dir, 'handrail', 'content'), { recursive: true });
      fs.mkdirSync(path.join(dir, 'handrail', 'tests', 't1'), { recursive: true });
      fs.mkdirSync(path.join(dir, 'solution'), { recursive: true });
      fs.writeFileSync(
        path.join(dir, 'handrail', 'chapter.yaml'),
        `id: bind-port\ntitle: Bind Port\nsummary: Bind UDP\nest_minutes: 30\nsteps:\n  - id: s1\n    title: Step 1\n    tests: [t1]\n`,
      );
      fs.writeFileSync(
        path.join(dir, 'handrail', 'tests', 't1', 'test.yaml'),
        `id: t1\ndescription: Test 1\nhidden: false\ntimeout_seconds: 30\n`,
      );
      const md = `# Bind Port\nIntro\n\n## Step 1 {#s1}\n### Task\nDo it\n### Theory\nWhy\n`;
      fs.writeFileSync(path.join(dir, 'handrail', 'content', 'beginner.md'), md);
      fs.writeFileSync(path.join(dir, 'handrail', 'content', 'intermediate.md'), md);
      fs.writeFileSync(path.join(dir, 'handrail', 'content', 'expert.md'), md);
      fs.writeFileSync(path.join(dir, 'solution', starterFile), `${starterBody}\n// sol`);

      execFileSync('git', ['add', '-A'], { cwd: dir, stdio: 'ignore' });
      execFileSync(
        'git',
        ['-c', 'user.name=Test', '-c', 'user.email=test@handrail.dev', 'commit', '-m', 'add ch1'],
        { cwd: dir, stdio: 'ignore' },
      );
      return dir;
    };

    try {
      const goDir = initSingleLangRepo('go', 'main.go', 'package main');
      const pyDir = initSingleLangRepo('python', 'server.py', 'print("hi")');

      db.workshops.set('build-your-own-dns', {
        id: 'ws-dns-1',
        slug: 'build-your-own-dns',
        repoFullName: goDir,
        access: 'public',
        status: 'active',
        latestPublishedId: null,
        languageRepos: [
          { id: 'lr-go', language: 'go', repoFullName: goDir, isPrimary: true, lastMainSha: null },
          { id: 'lr-py', language: 'python', repoFullName: pyDir, isPrimary: false, lastMainSha: null },
        ],
      });

      const res = await ingestService.processJob({
        workshopSlug: 'build-your-own-dns',
        trigger: 'manual',
      });

      expect(res.success).toBe(true);
      const arts = Array.from(db.artifacts.values());
      const starterLangs = arts.filter((a) => a.kind === 'starter_zip').map((a) => a.language);
      expect(starterLangs).toContain('go');
      expect(starterLangs).toContain('python');
      expect(arts.filter((a) => a.kind === 'test_bundle')).toHaveLength(1);

      // Now push an update to python only -> go.zip and chapters must remain intact
      const pyRes = await ingestService.processJob({
        workshopSlug: 'build-your-own-dns',
        language: 'python',
        repoFullName: pyDir,
        trigger: 'webhook',
        force: true,
      });
      expect(pyRes.success).toBe(true);
      const artsAfter = Array.from(db.artifacts.values());
      expect(artsAfter.filter((a) => a.kind === 'starter_zip').map((a) => a.language).sort()).toEqual(['go', 'python']);
      expect(db.chapters.size).toBe(1);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  }, 30_000);
});
