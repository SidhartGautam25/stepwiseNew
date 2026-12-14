import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import YAML from 'yaml';
import { runNewWorkshop } from '../commands/new-workshop.js';
import { runAddLanguage } from '../commands/add-language.js';
import { runNewChapter } from '../commands/new-chapter.js';
import { runSyncContent } from '../commands/sync-content.js';
import { runCascade } from '../commands/cascade.js';
import { runSnapshot } from '../commands/snapshot.js';
import { runLint } from '../commands/lint.js';

describe('Author CLI (External Multi-Repo Workspace)', () => {
  let tmpRoot: string;
  let origCwd: string;

  beforeEach(() => {
    origCwd = process.cwd();
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'handrail-author-test-'));
  });

  afterEach(() => {
    process.chdir(origCwd);
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('scaffolds multi-repo workspace, chapters, sync-content, lint, cascade, and snapshot', async () => {
    const wsDir = path.join(tmpRoot, 'build-your-own-dns');
    process.chdir(tmpRoot);

    // 1. Scaffold outside monorepo with go,python,rust
    runNewWorkshop('build-your-own-dns', {
      languages: 'go,python,rust',
      org: 'test-org',
    });

    expect(fs.existsSync(path.join(wsDir, '.handrail-workspace.yaml'))).toBe(true);
    expect(fs.existsSync(path.join(wsDir, '_curriculum', 'main', 'workshop.yaml'))).toBe(true);
    expect(fs.existsSync(path.join(wsDir, '_curriculum', 'main', 'overview.md'))).toBe(true);

    for (const lang of ['go', 'python', 'rust']) {
      const repoDir = path.join(wsDir, `build-your-own-dns-${lang}`);
      expect(fs.existsSync(path.join(repoDir, '.git'))).toBe(true);
      expect(fs.existsSync(path.join(repoDir, 'workshop.yaml'))).toBe(true);
      expect(fs.existsSync(path.join(repoDir, 'starter', 'handrail.yaml'))).toBe(true);
      expect(fs.existsSync(path.join(repoDir, 'starter', '.github', 'workflows', 'verify.yml'))).toBe(true);

      const repoYaml = YAML.parse(fs.readFileSync(path.join(repoDir, 'workshop.yaml'), 'utf-8'));
      expect(repoYaml.language).toBe(lang);
      expect(repoYaml.repo_layout).toBe('single-language');
    }

    // 2. Work inside umbrella workspace outside monorepo
    process.chdir(wsDir);

    // Create first chapter 'bind-port' and second chapter 'parse-header'
    runNewChapter('bind-port');
    runNewChapter('parse-header');

    expect(fs.existsSync(path.join(wsDir, '_curriculum', 'chapters', 'bind-port', 'handrail', 'chapter.yaml'))).toBe(true);
    expect(fs.existsSync(path.join(wsDir, '_curriculum', 'chapters', 'parse-header', 'handrail', 'chapter.yaml'))).toBe(true);

    // 3. Add a 4th language ('javascript') dynamically
    runAddLanguage('javascript');
    const jsRepo = path.join(wsDir, 'build-your-own-dns-javascript');
    expect(fs.existsSync(path.join(jsRepo, 'starter', 'package.json'))).toBe(true);
    expect(fs.existsSync(path.join(jsRepo, 'starter', 'handrail.yaml'))).toBe(true);

    // 4. Sync canonical curriculum change across all 4 repos
    const overviewPath = path.join(wsDir, '_curriculum', 'main', 'overview.md');
    fs.appendFileSync(overviewPath, '\nSynced canonical note.\n', 'utf-8');
    const chBeginnerPath = path.join(wsDir, '_curriculum', 'chapters', 'bind-port', 'handrail', 'content', 'beginner.md');
    fs.appendFileSync(chBeginnerPath, '\nSynced chapter hint.\n', 'utf-8');
    runSyncContent({ commit: true });

    const { execFileSync } = await import('node:child_process');
    const goRepo = path.join(wsDir, 'build-your-own-dns-go');
    const syncedMainOverview = execFileSync('git', ['show', 'main:overview.md'], { cwd: goRepo, encoding: 'utf-8' });
    expect(syncedMainOverview).toContain('Synced canonical note.');
    const syncedChapterBeginner = execFileSync('git', ['show', 'chapter/bind-port:handrail/content/beginner.md'], { cwd: goRepo, encoding: 'utf-8' });
    expect(syncedChapterBeginner).toContain('Synced chapter hint.');

    // 5. Lint all 4 repos in workspace
    await expect(runLint()).resolves.toBeUndefined();

    // 6. Cascade across chapters
    expect(() => runCascade()).not.toThrow();

    // 7. Build multi-repo snapshot artifacts
    await runSnapshot();
    const artifactsDir = path.join(wsDir, '.artifacts');
    expect(fs.existsSync(path.join(artifactsDir, 'snapshot.json'))).toBe(true);
    for (const lang of ['go', 'python', 'rust', 'javascript']) {
      expect(fs.existsSync(path.join(artifactsDir, 'starters', `${lang}.zip`))).toBe(true);
    }
    expect(fs.existsSync(path.join(artifactsDir, 'chapters', 'bind-port', 'tests.tar.gz'))).toBe(true);
    expect(fs.existsSync(path.join(artifactsDir, 'chapters', 'parse-header', 'tests.tar.gz'))).toBe(true);
  }, 60_000);
});
