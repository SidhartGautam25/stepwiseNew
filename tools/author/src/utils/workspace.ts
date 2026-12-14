import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

export const WORKSPACE_MANIFEST_FILE = '.handrail-workspace.yaml';
export const CURRICULUM_DIR_NAME = '_curriculum';

export interface WorkspaceRepoEntry {
  language: string;
  dir: string;
  repoFullName: string;
  isPrimary: boolean;
}

export interface WorkspaceManifest {
  version: 1;
  slug: string;
  org: string;
  access: 'free' | 'paid';
  primaryLanguage: string;
  repos: WorkspaceRepoEntry[];
}

export interface LocatedWorkspace {
  rootDir: string;
  manifestPath: string;
  manifest: WorkspaceManifest;
  activeRepo?: WorkspaceRepoEntry;
}

export function findWorkspaceRoot(startDir: string = process.cwd()): LocatedWorkspace | null {
  let curr = path.resolve(startDir);
  while (true) {
    const candidate = path.join(curr, WORKSPACE_MANIFEST_FILE);
    if (fs.existsSync(candidate)) {
      const raw = fs.readFileSync(candidate, 'utf-8');
      const manifest = YAML.parse(raw) as WorkspaceManifest;
      const resolvedStart = path.resolve(startDir);
      const activeRepo = manifest.repos?.find((r) => {
        const repoAbs = path.resolve(curr, r.dir);
        return resolvedStart === repoAbs || resolvedStart.startsWith(repoAbs + path.sep);
      });
      return {
        rootDir: curr,
        manifestPath: candidate,
        manifest,
        activeRepo,
      };
    }

    const parent = path.dirname(curr);
    if (parent === curr) {
      return null;
    }
    curr = parent;
  }
}

export function writeWorkspaceManifest(rootDir: string, manifest: WorkspaceManifest): void {
  const manifestPath = path.join(rootDir, WORKSPACE_MANIFEST_FILE);
  fs.writeFileSync(manifestPath, YAML.stringify(manifest), 'utf-8');
}

export function writeFileMap(baseDir: string, files: Record<string, string>): void {
  for (const [relPath, content] of Object.entries(files)) {
    const fullPath = path.join(baseDir, relPath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content, 'utf-8');
  }
}

export function copyDirRecursive(srcDir: string, destDir: string): void {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(destDir, { recursive: true });
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}
