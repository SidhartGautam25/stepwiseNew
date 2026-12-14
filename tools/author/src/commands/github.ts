import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { success, error, warn, info, bold } from '../utils/format.js';
import { findWorkspaceRoot } from '../utils/workspace.js';
import { loadCliConfig } from '../utils/config.js';
import { hasRemote } from '../utils/git.js';
import { runPush } from './push.js';

export interface GithubInitOptions {
  private?: boolean;
  push?: boolean;
  webhook?: boolean;
  webhookUrl?: string;
  webhookSecret?: string;
}

function ensureGhCli(): void {
  try {
    execFileSync('gh', ['--version'], { stdio: 'ignore' });
  } catch {
    console.error(error("GitHub CLI ('gh') is not installed or not in PATH. Install from https://cli.github.com/"));
    process.exit(1);
  }

  try {
    execFileSync('gh', ['auth', 'status'], { stdio: 'ignore' });
  } catch {
    console.error(error("GitHub CLI is not authenticated. Run 'gh auth login' first."));
    process.exit(1);
  }
}

function remoteRepoExists(repoFullName: string): boolean {
  try {
    execFileSync('gh', ['repo', 'view', repoFullName], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

export function runGithubInit(options: GithubInitOptions = {}): void {
  const ws = findWorkspaceRoot();
  if (!ws) {
    console.error(
      error(
        'github init must be run inside a workshop workspace containing .handrail-workspace.yaml',
      ),
    );
    process.exit(1);
  }

  ensureGhCli();

  const visibilityFlag = options.private === false ? '--public' : '--private';
  const cfg = loadCliConfig();
  const webhookUrl =
    options.webhookUrl || (options.webhook ? `${cfg.apiUrl}/v1/github/content-webhook` : undefined);
  const webhookSecret = options.webhookSecret || process.env.GITHUB_WEBHOOK_SECRET;

  console.log(
    info(
      `Provisioning ${ws.manifest.repos.length} GitHub repository(s) (${visibilityFlag.replace('--', '')})...`,
    ),
  );

  for (const repo of ws.manifest.repos) {
    const repoDir = path.join(ws.rootDir, repo.dir);
    const remoteUrl = `https://github.com/${repo.repoFullName}.git`;

    if (remoteRepoExists(repo.repoFullName)) {
      console.log(warn(`  [${repo.language}] GitHub repo '${repo.repoFullName}' already exists.`));
    } else {
      execFileSync('gh', ['repo', 'create', repo.repoFullName, visibilityFlag], {
        cwd: repoDir,
        stdio: 'inherit',
      });
      console.log(`  ${success(`[${repo.language}] Created ${bold(repo.repoFullName)}`)}`);
    }

    if (!hasRemote(repoDir, 'origin')) {
      execFileSync('git', ['remote', 'add', 'origin', remoteUrl], { cwd: repoDir, stdio: 'pipe' });
    } else {
      execFileSync('git', ['remote', 'set-url', 'origin', remoteUrl], { cwd: repoDir, stdio: 'pipe' });
    }

    if (webhookUrl) {
      try {
        const apiArgs = [
          'api',
          `repos/${repo.repoFullName}/hooks`,
          '-X',
          'POST',
          '-f',
          'name=web',
          '-F',
          'active=true',
          '-f',
          'events[]=push',
          '-f',
          `config[url]=${webhookUrl}`,
          '-f',
          'config[content_type]=json',
        ];
        if (webhookSecret) {
          apiArgs.push('-f', `config[secret]=${webhookSecret}`);
        }
        execFileSync('gh', apiArgs, { stdio: 'ignore' });
        console.log(`  ${success(`[${repo.language}] Webhook registered -> ${webhookUrl}`)}`);
      } catch {
        console.log(warn(`  [${repo.language}] Could not create webhook (it may already exist or URL is localhost).`));
      }
    }
  }

  if (options.push) {
    console.log('');
    runPush({});
  } else {
    console.log(info(`Remotes configured. Run 'handrail-author push' when ready to push branches.`));
  }
}
