import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { success, error, info, warn } from '../utils/format.js';
import {
  CURRICULUM_DIR_NAME,
  copyDirRecursive,
  findWorkspaceRoot,
} from '../utils/workspace.js';
import {
  branchExists,
  checkoutBranch,
  commitAll,
  getCurrentBranch,
  isWorkingTreeClean,
} from '../utils/git.js';

export function runSyncContent(options: { commit?: boolean } = {}): void {
  const ws = findWorkspaceRoot();
  if (!ws) {
    console.error(error('sync-content must be run inside a workshop workspace containing .handrail-workspace.yaml'));
    process.exit(1);
  }

  const curriculumMain = path.join(ws.rootDir, CURRICULUM_DIR_NAME, 'main');
  const canonicalYamlPath = path.join(curriculumMain, 'workshop.yaml');
  const canonicalOverviewPath = path.join(curriculumMain, 'overview.md');

  if (!fs.existsSync(canonicalYamlPath) || !fs.existsSync(canonicalOverviewPath)) {
    console.error(error(`Canonical main content not found under ${curriculumMain}`));
    process.exit(1);
  }

  const canonicalYaml = YAML.parse(fs.readFileSync(canonicalYamlPath, 'utf-8')) as Record<string, any>;
  const canonicalOverview = fs.readFileSync(canonicalOverviewPath, 'utf-8');

  const chaptersBaseDir = path.join(ws.rootDir, CURRICULUM_DIR_NAME, 'chapters');
  const chapterIds = fs.existsSync(chaptersBaseDir)
    ? fs
        .readdirSync(chaptersBaseDir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
    : [];

  // Ensure every repo has a clean working tree before syncing across branches
  for (const repo of ws.manifest.repos) {
    const repoDir = path.join(ws.rootDir, repo.dir);
    if (!fs.existsSync(path.join(repoDir, '.git'))) {
      console.error(error(`Repo '${repo.dir}' is not a git repository.`));
      process.exit(1);
    }
    if (!isWorkingTreeClean(repoDir)) {
      console.error(
        error(
          `Repo '${repo.dir}' has uncommitted changes. Commit or stash before running sync-content.`,
        ),
      );
      process.exit(1);
    }
  }

  console.log(info(`Syncing canonical curriculum to ${ws.manifest.repos.length} language repository(s)...`));

  for (const repo of ws.manifest.repos) {
    const repoDir = path.join(ws.rootDir, repo.dir);
    const originalBranch = getCurrentBranch(repoDir) || 'main';

    // 1. Sync main branch (workshop.yaml + overview.md)
    checkoutBranch(repoDir, 'main');
    const repoYaml = {
      ...canonicalYaml,
      language: repo.language,
      repo_layout: 'single-language',
    };
    fs.writeFileSync(path.join(repoDir, 'workshop.yaml'), YAML.stringify(repoYaml), 'utf-8');
    fs.writeFileSync(path.join(repoDir, 'overview.md'), canonicalOverview, 'utf-8');

    let syncedBranches = 0;
    if (options.commit) {
      if (commitAll(repoDir, 'chore: sync canonical workshop metadata and overview')) {
        syncedBranches++;
      }
    }

    // 2. Sync each chapter/<id> branch handrail/ directory (never touches solution/)
    for (const chId of chapterIds) {
      const chHandrailSrc = path.join(chaptersBaseDir, chId, 'handrail');
      if (!fs.existsSync(chHandrailSrc)) continue;

      const branchName = `chapter/${chId}`;
      if (!branchExists(repoDir, branchName)) {
        console.log(warn(`  [${repo.dir}] branch '${branchName}' missing; skipped.`));
        continue;
      }

      checkoutBranch(repoDir, branchName);
      const destHandrailDir = path.join(repoDir, 'handrail');
      fs.rmSync(destHandrailDir, { recursive: true, force: true });
      copyDirRecursive(chHandrailSrc, destHandrailDir);

      if (options.commit) {
        if (commitAll(repoDir, `chore: sync canonical content for chapter/${chId}`)) {
          syncedBranches++;
        }
      }
    }

    if (branchExists(repoDir, originalBranch)) {
      checkoutBranch(repoDir, originalBranch);
    } else {
      checkoutBranch(repoDir, 'main');
    }

    console.log(
      `  ${success(repo.dir)} (${repo.language}) synced${options.commit ? ` (${syncedBranches} branch commit(s))` : ''}`,
    );
  }

  if (!options.commit) {
    console.log(info(`Files updated in place. Pass '--commit' to auto-commit synced changes across branches.`));
  } else {
    console.log(success('Canonical curriculum synced and committed across all repositories!'));
  }
}
