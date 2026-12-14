import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { success, error, info, warn } from '../utils/format.js';
import { findWorkspaceRoot } from '../utils/workspace.js';
import { hasRemote } from '../utils/git.js';

export interface PushOptions {
  lang?: string;
  remote?: string;
  dryRun?: boolean;
}

function pushSingleRepo(repoDir: string, label: string, remote: string, dryRun: boolean): boolean {
  if (!hasRemote(repoDir, remote)) {
    console.log(warn(`  [${label}] remote '${remote}' is not configured; skipped.`));
    return false;
  }

  const args = ['push', remote, 'main', 'refs/heads/chapter/*'];
  if (dryRun) {
    args.push('--dry-run');
  }

  try {
    execFileSync('git', args, { cwd: repoDir, stdio: 'inherit' });
    console.log(`  ${success(`[${label}] pushed main & chapter/* to '${remote}'${dryRun ? ' (dry-run)' : ''}`)}`);
    return true;
  } catch (err: any) {
    console.error(error(`  [${label}] git push failed: ${err.message}`));
    process.exit(1);
  }
}

export function runPush(options: PushOptions = {}): void {
  const remote = options.remote || 'origin';
  const dryRun = Boolean(options.dryRun);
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

    console.log(info(`Pushing ${targetRepos.length} language repository(s) to '${remote}'...`));
    let pushed = 0;
    for (const repo of targetRepos) {
      const repoDir = path.join(ws.rootDir, repo.dir);
      if (pushSingleRepo(repoDir, `${repo.dir} (${repo.language})`, remote, dryRun)) {
        pushed++;
      }
    }

    console.log('');
    console.log(success(`Push finished (${pushed}/${targetRepos.length} repository(s) pushed).`));
    return;
  }

  pushSingleRepo(cwd, path.basename(cwd), remote, dryRun);
}
