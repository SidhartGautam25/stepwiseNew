# `handrail-author` CLI — Publishing, Usage & Updating Guide

`handrail-author` (`tools/author`) is a **self-contained, bundled CLI** (`dist/cli.bundle.mjs`) with zero runtime `workspace:*` dependencies. It lets content creators scaffold, edit, lint, cascade, push, and publish external multi-repo workshops from **any directory** without cloning the main application monorepo.

---

## Table of Contents
1. [Should You Publish It? (3 Distribution Options)](#1-should-you-publish-it-3-distribution-options)
2. [How Maintainers Publish `handrail-author` (First Release)](#2-how-maintainers-publish-handrail-author-first-release)
3. [How Content Creators Install & Use the CLI](#3-how-content-creators-install--use-the-cli)
4. [Complete CLI Command Reference](#4-complete-cli-command-reference)
5. [How to Release CLI Updates (Maintainer Workflow)](#5-how-to-release-cli-updates-maintainer-workflow)
6. [How Content Creators Upgrade to New Versions](#6-how-content-creators-upgrade-to-new-versions)

---

## 1. Should You Publish It? (3 Distribution Options)

**Yes — if content creators will work on separate machines without cloning the main monorepo.**

Because `tools/author/package.json` bundles `@app/content-core`, `commander`, `yaml`, and `zod` into `dist/cli.bundle.mjs` and declares `"dependencies": {}`, you can distribute it cleanly in three ways:

| Method | Best For | Pros |
|---|---|---|
| **A. npm Registry or GitHub Packages** (`npm publish`) | Multiple external writers / remote contractors | Standard `npm install -g ...` and `npm update -g ...` |
| **B. Release Tarball `.tgz`** (`npm pack`) | Small private team without an npm registry | Zero registry setup; share one `.tgz` file via GitHub Releases / Drive |
| **C. Local `npm link`** | Core developers who already cloned the app monorepo | Instant updates whenever you rebuild `tools/author` |

---

## 2. How Maintainers Publish `handrail-author` (First Release)

### Option A: Publish to npm or GitHub Packages

1. **Choose a package name** (if publishing publicly to npmjs.com, `handrail-author` may be taken — use a scoped name like `@your-org/author-cli` in `tools/author/package.json`):
   ```json
   {
     "name": "@your-org/author-cli",
     "version": "0.2.0"
   }
   ```
   *(Keep `"bin": { "handrail-author": "./dist/cli.bundle.mjs" }` so the installed command name stays `handrail-author`.)*

2. **Build `@app/content-core` and bundle the CLI:**
   ```bash
   # From monorepo root:
   pnpm --filter @app/content-core build
   pnpm --filter handrail-author build
   pnpm --filter handrail-author test
   ```

3. **Verify what will be shipped (`npm pack --dry-run`):**
   ```bash
   cd tools/author
   npm pack --dry-run
   ```
   Confirm the archive includes **only**:
   - `package.json`
   - `dist/cli.bundle.mjs`
   - `README.md`

4. **Publish:**
   - **Public npm:**
     ```bash
     npm login
     npm publish --access public
     ```
   - **Private GitHub Packages** (create `tools/author/.npmrc` with `@your-org:registry=https://npm.pkg.github.com` and authenticate with a GitHub PAT):
     ```bash
     npm publish
     ```

### Option B: Build a Portable `.tgz` Package (No Registry Needed)

```bash
# From monorepo root:
pnpm --filter @app/content-core build
pnpm --filter handrail-author build
cd tools/author
npm pack
```
This outputs `handrail-author-0.2.0.tgz`, which anyone with **Node.js 20+** and **Git** can install globally.

---

## 3. How Content Creators Install & Use the CLI

### Prerequisites on the Content Creator's Machine
- **Node.js v20+**
- **Git**
- *(Optional)* **GitHub CLI (`gh`)** authenticated via `gh auth login` if using `handrail-author github init`

### Install
- **From npm / GitHub Packages:**
  ```bash
  npm install -g @your-org/author-cli
  ```
- **From `.tgz` tarball:**
  ```bash
  npm install -g ./handrail-author-0.2.0.tgz
  ```
- **From monorepo clone (`npm link`):**
  ```bash
  cd path/to/stepwsie/tools/author
  npm link
  ```

Verify installation anywhere on disk:
```bash
handrail-author --version
handrail-author --help
```

### Quick-Start End-to-End Usage (Outside the Monorepo)

```bash
# 1. Authenticate with your Handrail platform API Gateway once
handrail-author login --api-url https://api.yourdomain.in --org your-github-org

# 2. Scaffold a multi-repo workshop workspace in your courses folder
mkdir D:\workshops && cd D:\workshops
handrail-author new-workshop build-your-own-dns --languages go,python
cd build-your-own-dns

# 3. Edit canonical workshop metadata & overview
#    -> _curriculum/main/workshop.yaml
#    -> _curriculum/main/overview.md

# 4. Create chapters & edit canonical lesson markdown + tests
handrail-author new-chapter parse-header
#    -> edit _curriculum/chapters/parse-header/handrail/...
#    -> write reference solutions in build-your-own-dns-go/solution/ and build-your-own-dns-python/solution/

# 5. Sync canonical _curriculum into every language repository and validate
handrail-author sync-content --commit
handrail-author lint

# 6. Provision GitHub repositories, push branches, register & publish
handrail-author github init --push --webhook
handrail-author remote register
handrail-author remote sync
handrail-author remote publish 1.0.0
```

---

## 4. Complete CLI Command Reference

### Local Authoring & Multi-Repo Commands

| Command | Description | Key Flags |
|---|---|---|
| `handrail-author new-workshop <slug>` | Scaffolds umbrella workspace (`.handrail-workspace.yaml`, `_curriculum/main/`, and 1 Git repo per language). | `-l, --languages <langs>` (`go,javascript,typescript,python,java,rust`), `--org <org>`, `--access free\|paid`, `-d, --target-dir <dir>`, `--no-git` |
| `handrail-author add-language <lang>` | Adds a new language Git repo to an existing workspace and replays existing `_curriculum/chapters/*` branches into it. | `--no-git` |
| `handrail-author new-chapter <id>` | Creates `_curriculum/chapters/<id>/handrail/` and checks out `chapter/<id>` across all language repos with `solution/` stubs. | `--from <branch>`, `--no-commit` |
| `handrail-author sync-content` | Copies `_curriculum/main/*` (`main` branch) and `_curriculum/chapters/*/handrail/*` (`chapter/*` branches) into all language repos without touching `solution/`. | `--commit` |
| `handrail-author lint` | Validates workshop schemas, 3-level markdown parity, tests, starters, and solutions across all repos in workspace (or single repo). | `-a, --all`, `-l, --lang <lang>` |
| `handrail-author cascade` | Sequentially merges `chapter/1 -> chapter/2 -> ...` across all language repos (aborts cleanly on conflict). | `-l, --lang <lang>` |
| `handrail-author snapshot` | Compiles deterministic local `.artifacts/` (`starters/<lang>.zip`, `chapters/<id>/tests.tar.gz`, `snapshot.json`). | `-o, --output-dir <dir>` |
| `handrail-author push` | Pushes `main` and all `chapter/*` branches across workspace language repos. | `-l, --lang <lang>`, `-r, --remote <remote>`, `--dry-run` |

### Remote Platform & GitHub Commands

| Command | Description | Key Flags |
|---|---|---|
| `handrail-author login` | Authenticates with `/v1/auth/login` (or saves a direct Bearer token) into a named profile in `~/.handrail/config.json`. | `--env dev\|prod`, `--api-url <url>`, `-e, --email`, `-p, --password`, `-t, --token`, `--org <org>` |
| `handrail-author whoami` | Verifies active CLI session against `/v1/auth/me`. | `--env dev\|prod` |
| `handrail-author env list` | Lists all configured CLI profiles (`dev`, `prod`) and shows the active target. | — |
| `handrail-author env use <profile>` | Switches default active CLI profile (`dev` or `prod`). | — |
| `handrail-author github init` | Uses `gh` CLI to create `<org>/<slug>-<lang>` GitHub repos, set `origin`, optionally push, and configure webhooks. | `--public`, `--push`, `--webhook`, `--webhook-url <url>`, `--webhook-secret <secret>` |
| `handrail-author remote register` | Registers workshop & all language repos (`languageRepos`) in `catalog-service` (prompts confirmation in `prod`). | `--env dev\|prod`, `--access public\|private`, `--installation-id <id>`, `--update`, `-y, --yes` |
| `handrail-author remote sync` | Triggers catalog ingest and polls `ingest-runs` until every language completes or prints lint errors. | `--env dev\|prod`, `-l, --lang <lang>`, `-f, --force`, `--no-wait`, `--timeout-seconds <sec>` |
| `handrail-author remote status` | Shows draft/published versions, artifact counts, lint status, and recent ingest runs. | `--env dev\|prod` |
| `handrail-author remote publish <semver>` | Promotes verified draft to an immutable SemVer release (prompts confirmation in `prod`). | `--env dev\|prod`, `-n, --notes <markdown>`, `--version-id <id>`, `-y, --yes` |
| `handrail-author remote deprecate <semver>` | Marks a published version as deprecated (prompts confirmation in `prod`). | `--env dev\|prod`, `-r, --reason <text>`, `-y, --yes` |

Environment variable overrides: `HANDRAIL_ENV`, `HANDRAIL_API_URL`, `HANDRAIL_TOKEN`, `HANDRAIL_GITHUB_ORG`, `HANDRAIL_CONFIG_DIR`.

---

## 5. How to Release CLI Updates (Maintainer Workflow)

Whenever you change `packages/content-core` or `tools/author`:

1. **Make and test your changes:**
   ```bash
   pnpm --filter @app/content-core build
   pnpm --filter @app/content-core test
   pnpm --filter handrail-author build
   pnpm --filter handrail-author test
   ```
2. **Bump the version consistently** in both:
   - `tools/author/package.json` (`"version": "0.2.1"`)
   - `tools/author/src/cli.ts` (`.version('0.2.1')`)
3. **Rebuild the bundle & publish:**
   ```bash
   pnpm --filter handrail-author build
   cd tools/author
   npm pack --dry-run   # sanity-check contents
   npm publish          # or `npm pack` to distribute a new .tgz
   ```
4. **If schema/API contracts changed** (e.g. new fields in `workshop.yaml`, `CatalogController`, or `AdminController`):
   - Deploy/update `catalog-service` **before** telling content creators to upgrade if the CLI calls new endpoints.
   - Note any breaking schema changes in your release notes.

---

## 6. How Content Creators Upgrade to New Versions

- **If installed from npm / GitHub Packages:**
  ```bash
  npm install -g @your-org/author-cli@latest
  handrail-author --version
  ```
- **If installed from a `.tgz` release file:**
  ```bash
  npm install -g ./handrail-author-0.2.1.tgz
  handrail-author --version
  ```
- **If linked locally from the monorepo (`npm link`):**
  ```bash
  cd path/to/stepwsie
  git pull
  pnpm install
  pnpm --filter @app/content-core build
  pnpm --filter handrail-author build
  ```
  *(No need to re-run `npm link` — rebuilding `dist/cli.bundle.mjs` updates the global `handrail-author` command immediately.)*

After upgrading the CLI, run `handrail-author lint` inside your existing workshop workspaces to verify your content against any newly added lint rules.
