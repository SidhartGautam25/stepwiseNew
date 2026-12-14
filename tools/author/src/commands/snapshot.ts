import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  LocalGitSource,
  lintWorkshop,
  buildWorkshopSnapshot,
  buildDeterministicZip,
  buildDeterministicTarGz,
  type StarterSnapshot,
  type WorkshopSnapshot,
} from '@app/content-core';
import { success, error, info, bold } from '../utils/format.js';
import { findWorkspaceRoot } from '../utils/workspace.js';

const sha256 = (buf: Buffer) => crypto.createHash('sha256').update(buf).digest('hex');

async function buildRepoSnapshot(repoDir: string) {
  if (!fs.existsSync(path.join(repoDir, '.git'))) {
    throw new Error(`'${repoDir}' is not a Git repository.`);
  }

  const gitSource = new LocalGitSource(repoDir);
  const tips = await gitSource.listBranchTips();

  const mainSha = tips.get('main') || tips.get('master');
  if (!mainSha) {
    throw new Error(`Could not find 'main' or 'master' branch tip in ${repoDir}`);
  }

  const mainTree = await gitSource.readTree(mainSha);
  const chapterTrees = new Map<string, Map<string, Buffer>>();

  for (const [branch, sha] of tips.entries()) {
    if (branch.startsWith('chapter/')) {
      const tree = await gitSource.readTree(sha);
      chapterTrees.set(branch, tree);
    }
  }

  const report = lintWorkshop({
    mainTree,
    chapterTrees,
    availableBranches: Array.from(tips.keys()),
  });

  if (!report.valid) {
    throw new Error(`Content has ${report.errorCount} lint error(s) in ${repoDir}. Run 'handrail-author lint --all'.`);
  }

  const snapshot = buildWorkshopSnapshot({
    mainTree,
    chapterTrees,
    mainSha,
    chapterShas: tips,
  });

  return { snapshot, mainTree, chapterTrees };
}

function collectStarterEntries(mainTree: Map<string, Buffer>, lang: string): Array<{ path: string; content: Buffer }> {
  const prefix = mainTree.has('starter/handrail.yaml') ? 'starter/' : `starters/${lang}/`;
  const entries: Array<{ path: string; content: Buffer }> = [];

  for (const [filePath, buf] of mainTree.entries()) {
    if (filePath.startsWith(prefix)) {
      const rel = filePath.substring(prefix.length);
      if (!rel || rel.startsWith('.git/') || rel.includes('.DS_Store') || rel.includes('Thumbs.db')) {
        continue;
      }
      const lower = rel.toLowerCase();
      if (lower.includes('solution') || lower.startsWith('tests/') || lower.includes('/tests/')) {
        continue;
      }
      entries.push({ path: rel, content: buf });
    }
  }

  return entries;
}

function writeTestBundles(
  chaptersDir: string,
  snapshot: WorkshopSnapshot,
  chapterTrees: Map<string, Map<string, Buffer>>,
) {
  for (const chapter of snapshot.chapters) {
    const chapterTree = chapterTrees.get(chapter.branch)!;
    const testEntries: Array<{ path: string; content: Buffer | string }> = [];

    for (const [filePath, buf] of chapterTree.entries()) {
      if (filePath.startsWith('handrail/tests/')) {
        const rel = filePath.substring('handrail/tests/'.length);
        testEntries.push({ path: rel, content: buf });
      }
    }

    const manifest = {
      chapterId: chapter.id,
      steps: chapter.steps.map((s) => ({
        stepId: s.id,
        tests: s.tests.map((tId) => ({
          id: tId,
          hidden: chapter.tests[tId]?.hidden ?? false,
          timeoutSeconds: chapter.tests[tId]?.timeout_seconds ?? 30,
        })),
      })),
    };
    testEntries.push({ path: 'manifest.json', content: JSON.stringify(manifest, null, 2) });

    const tarBuffer = buildDeterministicTarGz(testEntries);
    const chapterOutDir = path.join(chaptersDir, chapter.id);
    fs.mkdirSync(chapterOutDir, { recursive: true });
    const tarPath = path.join(chapterOutDir, 'tests.tar.gz');
    fs.writeFileSync(tarPath, tarBuffer);
    console.log(`  ${success(`tests [${chapter.id}]`)} -> ${tarPath} (${tarBuffer.length} bytes, sha256: ${sha256(tarBuffer).slice(0, 16)}...)`);
  }
}

export async function runSnapshot(options: { outputDir?: string } = {}): Promise<void> {
  const cwd = process.cwd();
  const ws = findWorkspaceRoot(cwd);

  if (ws && !ws.activeRepo) {
    const outDir = path.resolve(ws.rootDir, options.outputDir || '.artifacts');
    const startersDir = path.join(outDir, 'starters');
    const chaptersDir = path.join(outDir, 'chapters');
    fs.mkdirSync(startersDir, { recursive: true });
    fs.mkdirSync(chaptersDir, { recursive: true });

    console.log(info(`Building multi-repo snapshot for workshop '${ws.manifest.slug}'...`));

    let primarySnapshot: WorkshopSnapshot | null = null;
    let primaryChapterTrees: Map<string, Map<string, Buffer>> | null = null;
    const combinedStarters: StarterSnapshot[] = [];

    for (const repo of ws.manifest.repos) {
      const repoDir = path.join(ws.rootDir, repo.dir);
      try {
        const { snapshot, mainTree, chapterTrees } = await buildRepoSnapshot(repoDir);
        const entries = collectStarterEntries(mainTree, repo.language);
        const zipBuffer = buildDeterministicZip(entries);
        const zipPath = path.join(startersDir, `${repo.language}.zip`);
        fs.writeFileSync(zipPath, zipBuffer);
        console.log(`  ${success(`starter [${repo.language}]`)} -> ${zipPath} (${zipBuffer.length} bytes, sha256: ${sha256(zipBuffer).slice(0, 16)}...)`);

        combinedStarters.push(...snapshot.starters);
        if (repo.isPrimary || !primarySnapshot) {
          primarySnapshot = snapshot;
          primaryChapterTrees = chapterTrees;
        }
      } catch (err: any) {
        console.error(error(`[${repo.dir}] ${err.message}`));
        process.exit(1);
      }
    }

    if (primarySnapshot && primaryChapterTrees) {
      console.log(info('Packaging deterministic chapter test bundles...'));
      writeTestBundles(chaptersDir, primarySnapshot, primaryChapterTrees);

      const mergedSnapshot: WorkshopSnapshot = {
        ...primarySnapshot,
        starters: combinedStarters,
      };
      fs.writeFileSync(path.join(outDir, 'snapshot.json'), JSON.stringify(mergedSnapshot, null, 2), 'utf-8');
      console.log('');
      console.log(success(`Snapshot successfully written to ${bold(outDir)}`));
      console.log(info(`Artifacts generated: snapshot.json, ${combinedStarters.length} starter zip(s), ${primarySnapshot.chapters.length} test bundle(s).`));
    }
    return;
  }

  const outDir = path.resolve(cwd, options.outputDir || '.artifacts');
  console.log(info('Building workshop snapshot from Git repository...'));

  let built;
  try {
    built = await buildRepoSnapshot(cwd);
  } catch (err: any) {
    console.error(error(err.message));
    process.exit(1);
  }

  const { snapshot, mainTree, chapterTrees } = built;
  fs.mkdirSync(outDir, { recursive: true });

  const startersDir = path.join(outDir, 'starters');
  fs.mkdirSync(startersDir, { recursive: true });

  console.log(info('Packaging deterministic starter zips...'));
  for (const starter of snapshot.starters) {
    const entries = collectStarterEntries(mainTree, starter.language);
    const zipBuffer = buildDeterministicZip(entries);
    const zipPath = path.join(startersDir, `${starter.language}.zip`);
    fs.writeFileSync(zipPath, zipBuffer);
    console.log(`  ${success(`starter [${starter.language}]`)} -> ${zipPath} (${zipBuffer.length} bytes, sha256: ${sha256(zipBuffer).slice(0, 16)}...)`);
  }

  const chaptersDir = path.join(outDir, 'chapters');
  fs.mkdirSync(chaptersDir, { recursive: true });

  console.log(info('Packaging deterministic chapter test bundles...'));
  writeTestBundles(chaptersDir, snapshot, chapterTrees);

  fs.writeFileSync(path.join(outDir, 'snapshot.json'), JSON.stringify(snapshot, null, 2), 'utf-8');
  console.log('');
  console.log(success(`Snapshot successfully written to ${bold(outDir)}`));
  console.log(info(`Artifacts generated: snapshot.json, ${snapshot.starters.length} starter zip(s), ${snapshot.chapters.length} test bundle(s).`));
}
