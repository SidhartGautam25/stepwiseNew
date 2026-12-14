import { execFileSync, execSync } from 'node:child_process';

export function isGitAvailable(): boolean {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

export function isWorkingTreeClean(repoDir: string): boolean {
  const status = execFileSync('git', ['status', '--porcelain'], {
    cwd: repoDir,
    encoding: 'utf-8',
  }).trim();
  return status.length === 0;
}

export function getCurrentBranch(repoDir: string): string | null {
  try {
    return execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: repoDir,
      encoding: 'utf-8',
    }).trim();
  } catch {
    return null;
  }
}

export function branchExists(repoDir: string, branch: string): boolean {
  try {
    execFileSync('git', ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], {
      cwd: repoDir,
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

export function initGitRepoMain(repoDir: string, commitMessage = 'chore: initialize workshop starter'): boolean {
  try {
    try {
      execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir, stdio: 'ignore' });
    } catch {
      execFileSync('git', ['init'], { cwd: repoDir, stdio: 'ignore' });
      execFileSync('git', ['checkout', '-B', 'main'], { cwd: repoDir, stdio: 'ignore' });
    }
    return commitAll(repoDir, commitMessage);
  } catch {
    return false;
  }
}

export function commitAll(repoDir: string, message: string): boolean {
  try {
    execFileSync('git', ['add', '-A'], { cwd: repoDir, stdio: 'ignore' });
    if (isWorkingTreeClean(repoDir)) {
      return false;
    }
    try {
      execFileSync('git', ['commit', '-m', message], { cwd: repoDir, stdio: 'ignore' });
    } catch {
      // Fallback author identity when global git user.name/email isn't configured (e.g. CI/fresh machine)
      execFileSync(
        'git',
        ['-c', 'user.name=Handrail Author', '-c', 'user.email=author@handrail.dev', 'commit', '-m', message],
        { cwd: repoDir, stdio: 'ignore' },
      );
    }
    return true;
  } catch {
    return false;
  }
}

export function checkoutBranch(repoDir: string, branch: string): void {
  execFileSync('git', ['checkout', branch], { cwd: repoDir, stdio: 'pipe' });
}

export function createBranchFrom(repoDir: string, newBranch: string, baseBranch: string): void {
  execFileSync('git', ['checkout', '-b', newBranch, baseBranch], { cwd: repoDir, stdio: 'pipe' });
}

export function readFileFromBranch(repoDir: string, branch: string, filePath: string): string | null {
  try {
    return execSync(`git show ${branch}:${filePath}`, { cwd: repoDir, encoding: 'utf-8', stdio: 'pipe' });
  } catch {
    return null;
  }
}

export function hasRemote(repoDir: string, remote = 'origin'): boolean {
  try {
    const out = execFileSync('git', ['remote'], { cwd: repoDir, encoding: 'utf-8' });
    return out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .includes(remote);
  } catch {
    return false;
  }
}
