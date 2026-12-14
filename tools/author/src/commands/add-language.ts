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
  writeWorkspaceManifest,
} from '../utils/workspace.js';
import { scaffoldLanguageRepo } from './new-workshop.js';
import {
  branchExists,
  checkoutBranch,
  commitAll,
  createBranchFrom,
  isGitAvailable,
} from '../utils/git.js';

export function runAddLanguage(rawLanguage: string, options: { git?: boolean } = {}): void {
  const ws = findWorkspaceRoot();
  if (!ws) {
    console.error(error('add-language must be run inside a workshop workspace containing .handrail-workspace.yaml'));
    process.exit(1);
  }

  let tmpl;
  try {
    tmpl = getLanguageTemplate(rawLanguage);
  } catch (err: any) {
    console.error(error(err.message));
    process.exit(1);
  }

  const lang = tmpl.id;
  if (ws.manifest.repos.some((r) => r.language === lang)) {
    console.error(error(`Language '${lang}' already exists in workspace '${ws.manifest.slug}'.`));
    process.exit(1);
  }

  const workshopYamlPath = path.join(ws.rootDir, CURRICULUM_DIR_NAME, 'main', 'workshop.yaml');
  const overviewPath = path.join(ws.rootDir, CURRICULUM_DIR_NAME, 'main', 'overview.md');

  if (!fs.existsSync(workshopYamlPath) || !fs.existsSync(overviewPath)) {
    console.error(error(`Canonical _curriculum/main files missing in ${ws.rootDir}`));
    process.exit(1);
  }

  const workshopYamlObj = YAML.parse(fs.readFileSync(workshopYamlPath, 'utf-8')) as Record<string, any>;
  const overviewMd = fs.readFileSync(overviewPath, 'utf-8');

  const updatedLanguages = Array.from(new Set([...(workshopYamlObj.languages || []), lang]));
  workshopYamlObj.languages = updatedLanguages;
  fs.writeFileSync(workshopYamlPath, YAML.stringify(workshopYamlObj), 'utf-8');

  const repoFolderName = `${ws.manifest.slug}-${lang}`;
  const repoDir = path.join(ws.rootDir, repoFolderName);
  const initGit = options.git !== false && isGitAvailable();

  scaffoldLanguageRepo({
    repoDir,
    slug: ws.manifest.slug,
    language: lang,
    allLanguages: updatedLanguages,
    workshopYamlObj,
    overviewMd,
    initGit,
  });

  // Replay existing canonical chapters into the newly created repo
  const chaptersDir = path.join(ws.rootDir, CURRICULUM_DIR_NAME, 'chapters');
  if (initGit && fs.existsSync(chaptersDir)) {
    const declaredChapters: string[] = Array.isArray(workshopYamlObj.chapters)
      ? workshopYamlObj.chapters
      : [];
    let prevBranch = 'main';

    for (const chId of declaredChapters) {
      const chHandrailSrc = path.join(chaptersDir, chId, 'handrail');
      if (!fs.existsSync(chHandrailSrc)) continue;

      const branchName = `chapter/${chId}`;
      if (!branchExists(repoDir, branchName)) {
        createBranchFrom(repoDir, branchName, prevBranch);
      } else {
        checkoutBranch(repoDir, branchName);
      }

      copyDirRecursive(chHandrailSrc, path.join(repoDir, 'handrail'));
      const solDir = path.join(repoDir, 'solution');
      if (!fs.existsSync(solDir)) {
        writeFileMap(solDir, tmpl.solutionFiles(ws.manifest.slug, chId));
      }
      commitAll(repoDir, `chore: scaffold chapter/${chId} for ${lang}`);
      prevBranch = branchName;
    }

    checkoutBranch(repoDir, 'main');
  } else if (!initGit) {
    console.log(warn('Git unavailable; skipped chapter branch creation for new language repo.'));
  }

  ws.manifest.repos.push({
    language: lang,
    dir: repoFolderName,
    repoFullName: `${ws.manifest.org}/${repoFolderName}`,
    isPrimary: false,
  });
  writeWorkspaceManifest(ws.rootDir, ws.manifest);

  console.log(success(`Added language repo '${repoFolderName}' (${lang}) to workshop '${ws.manifest.slug}'.`));
  console.log(info(`Run 'handrail-author sync-content --commit' to update workshop.yaml across sibling repos.`));
}
