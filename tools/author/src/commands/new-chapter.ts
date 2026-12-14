import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { success, error, info, warn } from '../utils/format.js';
import { getLanguageTemplate } from '../templates/languages.js';
import {
  CURRICULUM_DIR_NAME,
  copyDirRecursive,
  findWorkspaceRoot,
  writeFileMap,
} from '../utils/workspace.js';
import {
  branchExists,
  checkoutBranch,
  commitAll,
  createBranchFrom,
  getCurrentBranch,
  isWorkingTreeClean,
} from '../utils/git.js';

function formatChapterTitle(chapterId: string): string {
  return chapterId
    .split('-')
    .filter(Boolean)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join(' ');
}

function writeChapterHandrailFiles(handrailDir: string, chapterId: string): void {
  const contentDir = path.join(handrailDir, 'content');
  const testDir = path.join(handrailDir, 'tests', `${chapterId}-test-1`);
  fs.mkdirSync(contentDir, { recursive: true });
  fs.mkdirSync(testDir, { recursive: true });

  const chapterTitle = formatChapterTitle(chapterId);

  const chapterYaml = `id: ${chapterId}
title: ${chapterTitle}
summary: Learn and implement ${chapterTitle}.
est_minutes: 45
steps:
  - id: ${chapterId}-step-1
    title: Initial Implementation
    tests:
      - ${chapterId}-test-1
`;
  fs.writeFileSync(path.join(handrailDir, 'chapter.yaml'), chapterYaml, 'utf-8');

  const testYaml = `id: ${chapterId}-test-1
description: Verifies initial implementation for ${chapterTitle}
hidden: false
timeout_seconds: 30
`;
  fs.writeFileSync(path.join(testDir, 'test.yaml'), testYaml, 'utf-8');

  const makeMarkdown = (level: string) => `# ${chapterTitle}

Welcome to ${chapterTitle} at the ${level} depth level.

## Initial Implementation {#${chapterId}-step-1}

### Task
Implement the core logic for ${chapterTitle}.

### Theory
${level === 'beginner' ? 'Foundational concepts and line-by-line explanation.' : level === 'intermediate' ? 'Architectural overview and protocol specifications.' : 'Performance considerations, edge cases, and POSIX semantics.'}

### Hints
Consult the starter files and review standard library documentation.
`;

  fs.writeFileSync(path.join(contentDir, 'beginner.md'), makeMarkdown('beginner'), 'utf-8');
  fs.writeFileSync(path.join(contentDir, 'intermediate.md'), makeMarkdown('intermediate'), 'utf-8');
  fs.writeFileSync(path.join(contentDir, 'expert.md'), makeMarkdown('expert'), 'utf-8');
}

export function runNewChapter(chapterId: string, options: { from?: string; commit?: boolean } = {}): void {
  if (!/^[a-z0-9-]+$/.test(chapterId)) {
    console.error(error(`Invalid chapter ID '${chapterId}'. Use lowercase alphanumeric with hyphens.`));
    process.exit(1);
  }

  const ws = findWorkspaceRoot();
  if (ws) {
    runWorkspaceNewChapter(ws.rootDir, ws.manifest, chapterId, options);
    return;
  }

  runSingleRepoNewChapter(process.cwd(), chapterId);
}

function runWorkspaceNewChapter(
  rootDir: string,
  manifest: { slug: string; repos: Array<{ language: string; dir: string }> },
  chapterId: string,
  options: { from?: string; commit?: boolean },
): void {
  const curriculumChapterHandrail = path.join(rootDir, CURRICULUM_DIR_NAME, 'chapters', chapterId, 'handrail');
  const curriculumWorkshopPath = path.join(rootDir, CURRICULUM_DIR_NAME, 'main', 'workshop.yaml');

  if (!fs.existsSync(curriculumWorkshopPath)) {
    console.error(error(`Missing canonical workshop.yaml at ${curriculumWorkshopPath}`));
    process.exit(1);
  }

  // Verify all repos have clean working trees before creating branches
  for (const repo of manifest.repos) {
    const repoDir = path.join(rootDir, repo.dir);
    if (!fs.existsSync(path.join(repoDir, '.git'))) {
      console.error(error(`Repo '${repo.dir}' is not a git repository.`));
      process.exit(1);
    }
    if (!isWorkingTreeClean(repoDir)) {
      console.error(error(`Repo '${repo.dir}' has uncommitted changes. Commit or stash before creating a new chapter.`));
      process.exit(1);
    }
  }

  // 1. Scaffold canonical chapter files in _curriculum/chapters/<chapterId>/handrail/
  if (!fs.existsSync(curriculumChapterHandrail)) {
    writeChapterHandrailFiles(curriculumChapterHandrail, chapterId);
    console.log(success(`Created canonical curriculum template at _curriculum/chapters/${chapterId}/handrail/`));
  } else {
    console.log(info(`Using existing canonical curriculum at _curriculum/chapters/${chapterId}/handrail/`));
  }

  // 2. Update _curriculum/main/workshop.yaml chapters list
  const workshopYamlObj = YAML.parse(fs.readFileSync(curriculumWorkshopPath, 'utf-8')) as Record<string, any>;
  let existingChapters: string[] = Array.isArray(workshopYamlObj.chapters) ? workshopYamlObj.chapters : [];

  // If only the initial 'bind-port' placeholder exists and hasn't been branched yet, replace it when authoring a custom first chapter
  if (
    existingChapters.length === 1 &&
    existingChapters[0] === 'bind-port' &&
    chapterId !== 'bind-port' &&
    !manifest.repos.some((r) => branchExists(path.join(rootDir, r.dir), 'chapter/bind-port'))
  ) {
    existingChapters = [chapterId];
    workshopYamlObj.chapters = existingChapters;
    fs.writeFileSync(curriculumWorkshopPath, YAML.stringify(workshopYamlObj), 'utf-8');
  } else if (!existingChapters.includes(chapterId)) {
    existingChapters.push(chapterId);
    workshopYamlObj.chapters = existingChapters;
    fs.writeFileSync(curriculumWorkshopPath, YAML.stringify(workshopYamlObj), 'utf-8');
  }

  // Determine previous branch
  const chIdx = existingChapters.indexOf(chapterId);
  const prevChapterId = chIdx > 0 ? existingChapters[chIdx - 1] : null;
  const branchName = `chapter/${chapterId}`;
  const shouldCommit = options.commit !== false;

  // 3. Create branch & language-specific solution stub in each repo
  for (const repo of manifest.repos) {
    const repoDir = path.join(rootDir, repo.dir);
    const tmpl = getLanguageTemplate(repo.language);

    if (branchExists(repoDir, branchName)) {
      console.log(warn(`Branch '${branchName}' already exists in ${repo.dir}; skipping branch creation.`));
      continue;
    }

    let baseBranch = options.from || 'main';
    if (!options.from && prevChapterId && branchExists(repoDir, `chapter/${prevChapterId}`)) {
      baseBranch = `chapter/${prevChapterId}`;
    }

    // Update main's workshop.yaml if chapter was newly added
    checkoutBranch(repoDir, 'main');
    const repoWorkshopPath = path.join(repoDir, 'workshop.yaml');
    if (fs.existsSync(repoWorkshopPath)) {
      const repoYaml = YAML.parse(fs.readFileSync(repoWorkshopPath, 'utf-8')) as Record<string, any>;
      repoYaml.chapters = existingChapters;
      fs.writeFileSync(repoWorkshopPath, YAML.stringify(repoYaml), 'utf-8');
      if (shouldCommit) {
        commitAll(repoDir, `chore: register chapter ${chapterId} in workshop.yaml`);
      }
    }

    createBranchFrom(repoDir, branchName, baseBranch);

    // Copy canonical handrail content & tests
    copyDirRecursive(curriculumChapterHandrail, path.join(repoDir, 'handrail'));

    // Ensure solution/ exists for this language (inherit accumulated solution if branched from previous chapter)
    const solutionDir = path.join(repoDir, 'solution');
    if (!fs.existsSync(solutionDir)) {
      writeFileMap(solutionDir, tmpl.solutionFiles(manifest.slug, chapterId));
    }

    if (shouldCommit) {
      commitAll(repoDir, `chore: scaffold chapter/${chapterId}`);
    }

    console.log(`  ${success(`${repo.dir} [${repo.language}]`)} -> branch '${branchName}' (from '${baseBranch}')`);
  }

  console.log('');
  console.log(success(`Chapter '${chapterId}' created across ${manifest.repos.length} language repository(s).`));
  console.log(info(`Edit shared docs/tests in _curriculum/chapters/${chapterId}/handrail/ and run 'handrail-author sync-content --commit' when ready.`));
}

function runSingleRepoNewChapter(repoDir: string, chapterId: string): void {
  if (!fs.existsSync(path.join(repoDir, '.git'))) {
    console.error(error('Must run handrail-author new-chapter inside a Git repository or workshop workspace.'));
    process.exit(1);
  }

  const branchName = `chapter/${chapterId}`;
  const currentBranch = getCurrentBranch(repoDir) || 'main';

  try {
    createBranchFrom(repoDir, branchName, currentBranch);
  } catch (err: any) {
    console.error(error(`Failed to checkout new branch ${branchName}: ${err.message}`));
    process.exit(1);
  }

  const handrailDir = path.join(repoDir, 'handrail');
  writeChapterHandrailFiles(handrailDir, chapterId);

  // Detect single-language vs legacy multi-language from workshop.yaml
  const workshopYamlPath = path.join(repoDir, 'workshop.yaml');
  if (fs.existsSync(workshopYamlPath)) {
    const wsYaml = YAML.parse(fs.readFileSync(workshopYamlPath, 'utf-8')) as Record<string, any>;
    if (wsYaml.language || wsYaml.repo_layout === 'single-language') {
      const lang = wsYaml.language || wsYaml.languages?.[0] || 'go';
      const tmpl = getLanguageTemplate(lang);
      const solDir = path.join(repoDir, 'solution');
      if (!fs.existsSync(solDir)) {
        writeFileMap(solDir, tmpl.solutionFiles(wsYaml.slug || 'workshop', chapterId));
      }
    } else {
      const langs: string[] = Array.isArray(wsYaml.languages) ? wsYaml.languages : ['go', 'python'];
      for (const lang of langs) {
        const tmpl = getLanguageTemplate(lang);
        const solDir = path.join(repoDir, 'solutions', lang);
        if (!fs.existsSync(solDir)) {
          writeFileMap(solDir, tmpl.solutionFiles(wsYaml.slug || 'workshop', chapterId));
        }
      }
    }
  } else {
    writeFileMap(path.join(repoDir, 'solutions', 'go'), getLanguageTemplate('go').solutionFiles('workshop', chapterId));
    writeFileMap(path.join(repoDir, 'solutions', 'python'), getLanguageTemplate('python').solutionFiles('workshop', chapterId));
  }

  console.log(success(`Created and checked out branch '${branchName}' with handrail templates.`));
  console.log(info(`Ready for content authoring! Run 'handrail-author lint' to validate.`));
}
