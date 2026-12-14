import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, execSync } from 'node:child_process';
import YAML from 'yaml';
import { WorkshopSchema } from '@app/content-core';
import { success, error, warn, info, bold } from '../utils/format.js';
import { findWorkspaceRoot } from '../utils/workspace.js';
import { checkoutBranch, getCurrentBranch, isWorkingTreeClean, readFileFromBranch } from '../utils/git.js';

function cascadeSingleRepo(repoDir: string, label?: string): void {
  if (!fs.existsSync(path.join(repoDir, '.git'))) {
    console.error(error(`${label ? `[${label}] ` : ''}handrail-author cascade requires running inside a Git repository.`));
    process.exit(1);
  }

  if (!isWorkingTreeClean(repoDir)) {
    console.error(
      error(
        `${label ? `[${label}] ` : ''}Git working tree has uncommitted changes. Please commit or stash before running cascade.`,
      ),
    );
    process.exit(1);
  }

  let workshopConfig;
  const mainYamlRaw = readFileFromBranch(repoDir, 'main', 'workshop.yaml');
  if (mainYamlRaw) {
    workshopConfig = WorkshopSchema.parse(YAML.parse(mainYamlRaw));
  } else if (fs.existsSync(path.join(repoDir, 'workshop.yaml'))) {
    const raw = fs.readFileSync(path.join(repoDir, 'workshop.yaml'), 'utf-8');
    workshopConfig = WorkshopSchema.parse(YAML.parse(raw));
  } else {
    console.error(error(`${label ? `[${label}] ` : ''}Could not load workshop.yaml from main branch.`));
    process.exit(1);
  }

  const { chapters } = workshopConfig;
  if (chapters.length < 2) {
    console.log(info(`${label ? `[${label}] ` : ''}Workshop has ${chapters.length} chapter(s). Cascade requires at least 2 chapters.`));
    return;
  }

  const originalBranch = getCurrentBranch(repoDir) || 'main';
  console.log(info(`${label ? `[${label}] ` : ''}Starting sequential branch cascade across ${chapters.length} chapters...`));

  for (let i = 0; i < chapters.length - 1; i++) {
    const sourceChapter = chapters[i];
    const targetChapter = chapters[i + 1];

    const sourceBranch = `chapter/${sourceChapter}`;
    const targetBranch = `chapter/${targetChapter}`;

    console.log(`  Merging ${bold(sourceBranch)} -> ${bold(targetBranch)}...`);

    try {
      checkoutBranch(repoDir, targetBranch);
      execFileSync(
        'git',
        ['merge', sourceBranch, '-m', `chore: cascade merge from ${sourceBranch}`],
        { cwd: repoDir, stdio: 'pipe' },
      );
      console.log(`  ${success(`Merged ${sourceBranch} into ${targetBranch} cleanly.`)}`);
    } catch {
      console.error(error(`Merge conflict or error while merging ${sourceBranch} into ${targetBranch}!`));

      try {
        const conflictStatus = execSync('git status --porcelain', { cwd: repoDir, encoding: 'utf-8' });
        console.error(warn('Conflicted files:'));
        for (const line of conflictStatus.split('\n')) {
          if (line.startsWith('UU ') || line.startsWith('AA ') || line.startsWith('UD ') || line.startsWith('DU ')) {
            console.error(`  ${line.trim()}`);
          }
        }
        execFileSync('git', ['merge', '--abort'], { cwd: repoDir, stdio: 'pipe' });
        console.log(info('Aborted merge to leave repository clean. Resolve conflicts manually and re-run.'));
      } catch {
        // Ignored
      }

      process.exit(1);
    }
  }

  checkoutBranch(repoDir, originalBranch);
}

export function runCascade(options: { lang?: string } = {}): void {
  const cwd = process.cwd();
  const ws = findWorkspaceRoot(cwd);

  if (ws && !ws.activeRepo) {
    const targetRepos = options.lang
      ? ws.manifest.repos.filter((r) => r.language === options.lang)
      : ws.manifest.repos;

    if (targetRepos.length === 0) {
      console.error(error(`No repository found in workspace for language '${options.lang}'.`));
      process.exit(1);
    }

    for (const repo of targetRepos) {
      cascadeSingleRepo(path.join(ws.rootDir, repo.dir), `${repo.dir} (${repo.language})`);
    }

    console.log('');
    console.log(success(`Cascade completed across ${targetRepos.length} repository(s)! ✨`));
    return;
  }

  cascadeSingleRepo(cwd);
  console.log('');
  console.log(success('Cascade completed successfully across all chapters! ✨'));
}
