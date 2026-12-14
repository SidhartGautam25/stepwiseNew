import fs from 'node:fs';
import path from 'node:path';
import {
  LocalGitSource,
  lintWorkshop,
  lintChapterBranch,
  createLintReport,
  WorkshopSchema,
  type LintReport,
  type WorkshopConfig,
} from '@app/content-core';
import YAML from 'yaml';
import { success, error, warn, info, bold } from '../utils/format.js';
import { findWorkspaceRoot } from '../utils/workspace.js';
import { readFileFromBranch } from '../utils/git.js';

function collectFilesRecursively(dir: string, baseDir: string = dir): Map<string, Buffer> {
  const result = new Map<string, Buffer>();
  if (!fs.existsSync(dir)) return result;

  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '.artifacts') {
      continue;
    }

    if (entry.isDirectory()) {
      const nested = collectFilesRecursively(fullPath, baseDir);
      for (const [k, v] of nested) {
        result.set(k, v);
      }
    } else if (entry.isFile()) {
      const relPath = path.relative(baseDir, fullPath).replace(/\\/g, '/');
      result.set(relPath, fs.readFileSync(fullPath));
    }
  }

  return result;
}

async function lintGitRepoAllBranches(repoDir: string): Promise<LintReport> {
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

  return lintWorkshop({
    mainTree,
    chapterTrees,
    availableBranches: Array.from(tips.keys()),
  });
}

function printReport(report: LintReport, label?: string): void {
  if (label) {
    console.log(`\n${bold(label)}`);
  } else {
    console.log('');
  }

  for (const diag of report.diagnostics) {
    const loc = diag.line ? `${diag.filePath}:${diag.line}` : diag.filePath;
    if (diag.severity === 'error') {
      console.log(`  ${error(diag.ruleId)} ${bold(loc)}: ${diag.message}`);
    } else {
      console.log(`  ${warn(diag.ruleId)} ${bold(loc)}: ${diag.message}`);
    }
  }

  if (report.valid) {
    if (report.warningCount > 0) {
      console.log(warn(`Lint passed with ${report.warningCount} warning(s).`));
    } else {
      console.log(success('Lint passed with zero errors or warnings! ✨'));
    }
  } else {
    console.error(error(`Lint failed with ${report.errorCount} error(s) and ${report.warningCount} warning(s).`));
  }
}

export async function runLint(options: { all?: boolean; lang?: string } = {}): Promise<void> {
  const repoDir = process.cwd();
  const ws = findWorkspaceRoot(repoDir);

  if (ws && !ws.activeRepo) {
    const targetRepos = options.lang
      ? ws.manifest.repos.filter((r) => r.language === options.lang)
      : ws.manifest.repos;

    if (targetRepos.length === 0) {
      console.error(error(`No repository found in workspace for language '${options.lang}'.`));
      process.exit(1);
    }

    console.log(info(`Linting ${targetRepos.length} language repository(s) in workspace '${ws.manifest.slug}'...`));
    let anyFailed = false;

    for (const repo of targetRepos) {
      const targetPath = path.join(ws.rootDir, repo.dir);
      try {
        const report = await lintGitRepoAllBranches(targetPath);
        printReport(report, `[${repo.language}] ${repo.dir}`);
        if (!report.valid) {
          anyFailed = true;
        }
      } catch (err: any) {
        console.error(error(`[${repo.language}] ${repo.dir}: ${err.message}`));
        anyFailed = true;
      }
    }

    if (anyFailed) {
      process.exit(1);
    }
    return;
  }

  console.log(info(`Running Handrail content linter in: ${repoDir}`));

  let report: LintReport;

  if (options.all) {
    if (!fs.existsSync(path.join(repoDir, '.git'))) {
      console.error(error('Flag --all requires running inside a Git repository.'));
      process.exit(1);
    }

    console.log(info('Inspecting all Git branch tips via plumbing...'));
    try {
      report = await lintGitRepoAllBranches(repoDir);
    } catch (err: any) {
      console.error(error(err.message));
      process.exit(1);
    }
  } else {
    const files = collectFilesRecursively(repoDir);

    if (files.has('workshop.yaml')) {
      const chapterTrees = new Map<string, Map<string, Buffer>>();
      report = lintWorkshop({
        mainTree: files,
        chapterTrees,
      });
    } else if (files.has('handrail/chapter.yaml')) {
      const yamlBuf = files.get('handrail/chapter.yaml')!;
      let branchSuffix = 'unknown';
      try {
        const parsed = YAML.parse(yamlBuf.toString('utf-8'));
        branchSuffix = parsed.id || 'unknown';
      } catch {
        // Handled in lintChapterBranch
      }

      let workshopConfig: WorkshopConfig | null = null;
      if (fs.existsSync(path.join(repoDir, '.git'))) {
        const mainYaml = readFileFromBranch(repoDir, 'main', 'workshop.yaml');
        if (mainYaml) {
          const parsedWs = WorkshopSchema.safeParse(YAML.parse(mainYaml));
          if (parsedWs.success) {
            workshopConfig = parsedWs.data;
          }
        }
      }

      const diagnostics = lintChapterBranch(branchSuffix, files, workshopConfig);
      report = createLintReport(diagnostics);
    } else {
      console.error(error('Neither workshop.yaml nor handrail/chapter.yaml found in current directory.'));
      process.exit(1);
    }
  }

  printReport(report);
  if (!report.valid) {
    process.exit(1);
  }
}
