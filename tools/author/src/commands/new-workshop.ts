import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { success, error, info, warn, bold } from '../utils/format.js';
import { getLanguageTemplate, parseLanguagesOption } from '../templates/languages.js';
import {
  CURRICULUM_DIR_NAME,
  writeWorkspaceManifest,
  writeFileMap,
  type WorkspaceManifest,
  type WorkspaceRepoEntry,
} from '../utils/workspace.js';
import { initGitRepoMain, isGitAvailable } from '../utils/git.js';
import { loadCliConfig } from '../utils/config.js';

export interface NewWorkshopOptions {
  targetDir?: string;
  languages?: string;
  org?: string;
  access?: 'free' | 'paid';
  git?: boolean;
}

export function formatTitleFromSlug(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join(' ');
}

export function buildOverviewMarkdown(slug: string, prerequisitesLine: string): string {
  return `# Build your own ${slug}

## What we build
A production-grade, minimal clone demonstrating foundational systems concepts.

## What you will learn
Socket programming, protocol encoding, concurrency, and client-server state.

## Prerequisites
${prerequisitesLine}, and your favorite code editor.

## Limitations and scope
Focuses on core protocol mechanisms and network primitives; clustering and advanced persistence are omitted.

## How this workshop works
Develop locally in your favorite editor, run verification tests via Git push, and track your step-by-step progress in real time.
`;
}

export function scaffoldLanguageRepo(params: {
  repoDir: string;
  slug: string;
  language: string;
  allLanguages: string[];
  workshopYamlObj: Record<string, any>;
  overviewMd: string;
  initGit: boolean;
}): void {
  const { repoDir, slug, language, allLanguages, workshopYamlObj, overviewMd, initGit } = params;
  const tmpl = getLanguageTemplate(language);

  fs.mkdirSync(repoDir, { recursive: true });

  const repoWorkshopYaml = {
    ...workshopYamlObj,
    language: tmpl.id,
    repo_layout: 'single-language',
    languages: allLanguages,
  };
  fs.writeFileSync(path.join(repoDir, 'workshop.yaml'), YAML.stringify(repoWorkshopYaml), 'utf-8');
  fs.writeFileSync(path.join(repoDir, 'overview.md'), overviewMd, 'utf-8');

  const baseIgnore = [
    '.DS_Store',
    'Thumbs.db',
    '.artifacts/',
    '.env',
    ...tmpl.gitignore,
    '',
  ].join('\n');
  fs.writeFileSync(path.join(repoDir, '.gitignore'), baseIgnore, 'utf-8');

  const starterDir = path.join(repoDir, 'starter');
  writeFileMap(starterDir, tmpl.starterFiles(slug));

  if (initGit) {
    initGitRepoMain(repoDir);
  }
}

export function runNewWorkshop(slug: string, options: NewWorkshopOptions): void {
  if (!/^[a-z0-9-]+$/.test(slug)) {
    console.error(error(`Invalid slug '${slug}'. Slug must be lowercase alphanumeric with hyphens.`));
    process.exit(1);
  }

  let languages: string[];
  try {
    languages = parseLanguagesOption(options.languages);
  } catch (err: any) {
    console.error(error(err.message));
    process.exit(1);
  }

  const targetDir = path.resolve(process.cwd(), options.targetDir || slug);
  if (fs.existsSync(targetDir) && fs.readdirSync(targetDir).length > 0) {
    console.error(error(`Target directory '${targetDir}' already exists and is not empty.`));
    process.exit(1);
  }

  const org = options.org || loadCliConfig().org || 'handrail-courses';
  const access: 'free' | 'paid' = options.access === 'paid' ? 'paid' : 'free';
  const initGit = options.git !== false && isGitAvailable();

  if (options.git !== false && !initGit) {
    console.log(warn('Git executable not found; skipping automatic git initialization.'));
  }

  fs.mkdirSync(targetDir, { recursive: true });

  const title = `Build your own ${formatTitleFromSlug(slug)}`;
  const prerequisitesList = languages.map((l) => getLanguageTemplate(l).prerequisite);
  const overviewMd = buildOverviewMarkdown(slug, prerequisitesList.join(', '));

  const canonicalWorkshopYaml: Record<string, any> = {
    slug,
    title,
    summary: `A comprehensive systems engineering workshop building ${slug} from scratch.`,
    difficulty: 'intermediate',
    estimated_hours: 12,
    access,
    languages,
    prerequisites: [
      'Basic understanding of command-line tools',
      'Familiarity with network sockets',
    ],
    chapters: ['bind-port'],
  };

  // 1. Canonical _curriculum/main/
  const curriculumMainDir = path.join(targetDir, CURRICULUM_DIR_NAME, 'main');
  fs.mkdirSync(curriculumMainDir, { recursive: true });
  fs.writeFileSync(
    path.join(curriculumMainDir, 'workshop.yaml'),
    YAML.stringify(canonicalWorkshopYaml),
    'utf-8',
  );
  fs.writeFileSync(path.join(curriculumMainDir, 'overview.md'), overviewMd, 'utf-8');

  // 2. One independent Git repo per language
  const repos: WorkspaceRepoEntry[] = [];
  for (let i = 0; i < languages.length; i++) {
    const lang = languages[i];
    const repoFolderName = `${slug}-${lang}`;
    const repoDir = path.join(targetDir, repoFolderName);

    scaffoldLanguageRepo({
      repoDir,
      slug,
      language: lang,
      allLanguages: languages,
      workshopYamlObj: canonicalWorkshopYaml,
      overviewMd,
      initGit,
    });

    repos.push({
      language: lang,
      dir: repoFolderName,
      repoFullName: `${org}/${repoFolderName}`,
      isPrimary: i === 0,
    });

    console.log(`  ${success(`Created language repo [${lang}]`)} -> ${repoDir}`);
  }

  // 3. Workspace manifest (.handrail-workspace.yaml)
  const manifest: WorkspaceManifest = {
    version: 1,
    slug,
    org,
    access,
    primaryLanguage: languages[0],
    repos,
  };
  writeWorkspaceManifest(targetDir, manifest);

  console.log('');
  console.log(success(`Scaffolded multi-repo workshop workspace '${bold(slug)}' at ${targetDir}`));
  console.log(info(`Languages (${languages.length}): ${languages.join(', ')}`));
  console.log(info(`Next steps:`));
  console.log(`  cd ${path.relative(process.cwd(), targetDir) || targetDir}`);
  console.log(`  handrail-author new-chapter bind-port`);
}
