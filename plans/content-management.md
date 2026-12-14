# External Multi-Repo Content Management & Catalog Delivery Plan

> **Goal:** Decouple all workshop/course content completely from this application monorepo, adopt a **1 repo per `(workshop, language)`** Git architecture managed from anywhere on disk via a standalone global `handrail-author` CLI, keep shared Markdown & tests synced via **Option A (Canonical Content Synced by CLI)**, and route all runtime starter downloads & content delivery exclusively through **`catalog-service` + S3/MinIO**.

---

## 1. Overall Vision & Architectural Principles

1. **Application Monorepo = Code Only (`d:\navneet_games\stepwsie`)**
   - This repository will contain only platform services (`services/*`), web frontend (`apps/web`), shared libraries (`packages/*`), and tooling (`tools/*`).
   - Zero course repositories or large workshop directories will live inside `content/` in production.

2. **One Git Repository per `(Workshop, Language)`**
   - Every workshop language track gets its own dedicated Git repository (for example, `build-your-own-dns` in 5 languages = 5 GitHub repositories):
     - `<org>/build-your-own-dns-go`
     - `<org>/build-your-own-dns-javascript`
     - `<org>/build-your-own-dns-python`
     - `<org>/build-your-own-dns-java`
     - `<org>/build-your-own-dns-rust`
   - **Why:** Each repo's `main` branch contains a clean starter project for only that language, and each `chapter/<chapterId>` branch accumulates reference solutions for only that language—making `cascade` branch merges conflict-free and keeping learner starter downloads clean.

3. **Canonical Content Synced by CLI (Option A)**
   - Locally, an author creates an umbrella workspace directory outside the monorepo (e.g., `D:\workshops\build-your-own-dns\`).
   - Shared narrative and test specs (`workshop.yaml`, `overview.md`, `chapters/<id>/handrail/content/{beginner,intermediate,expert}.md`, and `chapters/<id>/handrail/tests/*`) live in a single canonical `_curriculum/` directory inside the umbrella workspace.
   - Running `handrail-author sync-content` mirrors those canonical files into all language repositories (`-go`, `-javascript`, `-python`, `-java`, `-rust`) so **every single GitHub repository remains 100% self-contained and lint-valid on its own**.

4. **Catalog Service as Single Source of Truth + S3/MinIO Starter Delivery**
   - `catalog-service` ingests all language repos belonging to a workshop (via GitHub App webhooks, Admin API sync, or external local Git repos during development), packages deterministic `starter_zip` and `test_bundle` archives into S3/MinIO (`pgsty/silo`), and stores metadata + parsed Markdown in PostgreSQL (`catalog` schema).
   - Starter downloads route directly through `catalog-service` (`GET /v1/workshops/:slug/starter?language=<lang>`), retiring disk-based starter reading from `services/starter-service`.

---

## 2. Current State Audit (What Exists vs. Gaps)

### What Is Already Built
| Component | Status | Relevant Files |
| :--- | :--- | :--- |
| **Core Schemas, Parsers, Linter & Deterministic Packagers** | Built | `packages/content-core/src/schemas/*`, `lint/linter.ts`, `snapshot/snapshot-builder.ts`, `packaging/*`, `ports/local-git-source.ts` |
| **Author CLI Skeleton** | Partial | `tools/author/src/cli.ts`, `commands/{new-workshop,new-chapter,lint,snapshot,cascade}.ts` |
| **Catalog DB Schema & Versioning** | Partial | `services/catalog-service/prisma/schema.prisma` (`Workshop`, `WorkshopVersion`, `Chapter`, `Step`, `StepContent`, `Artifact`, `IngestRun`, `AuditEvent`) |
| **GitHub App & Webhook Ingestion** | Built (1-repo mode) | `services/catalog-service/src/github/{github-auth.service.ts,github-app-source.ts,github-webhook.controller.ts}` |
| **Ingest Worker & S3 Packaging** | Built (1-repo mode) | `services/catalog-service/src/ingest/{ingest.service.ts,ingest.queue.ts,packaging.service.ts}`, `storage/storage.service.ts` |
| **Admin Lifecycle API** | Built (needs 1 bug fix) | `services/catalog-service/src/admin/{admin.controller.ts,admin.service.ts}` |
| **Catalog Gated Delivery API** | Built (needs DTO alignment) | `services/catalog-service/src/delivery/{delivery.controller.ts,delivery.service.ts}` |

### Gaps & Mismatches to Resolve
1. **`--languages` flag missing & Go/Python hardcoded:**
   - `tools/author/src/cli.ts` (`new-workshop <slug>`) has no `--languages` flag.
   - `tools/author/src/commands/new-workshop.ts` hardcodes `languages: [go, python]` and `starters/go` + `starters/python`.
   - `tools/author/src/commands/new-chapter.ts` hardcodes `solutions/go` and `solutions/python`.
2. **Cannot run outside the monorepo:**
   - Root `package.json` exposes `"author": "tsx tools/author/src/cli.ts"`, which requires `cwd` inside the monorepo.
   - `tools/author/package.json` uses `"@app/content-core": "workspace:*"`, which breaks if executed standalone outside the workspace without bundling or global linking.
3. **1-repo-all-languages assumption across schema & ingest:**
   - `Workshop.repoFullName` in `services/catalog-service/prisma/schema.prisma` assumes **one** GitHub repo per workshop.
   - `IngestService.processJob` deletes and rewrites all `Artifact` rows on every ingest run instead of merging per-language starter artifacts, and `PackagingService.packageStarter` requires `starters/<lang>/` instead of single-language `starter/` root layout.
4. **Frontend downloads starters from `starter-service` (monorepo disk):**
   - `apps/web/src/hooks/use-enrollment.ts` hits `/v1/starters/:slug/:language` -> `services/starter-service/src/starter.service.ts`, which looks up `path.resolve(process.cwd(), 'content', workshopSlug, 'starters', language)` on local disk.
5. **Monorepo coupling in `db:push` & `sync-content.ts`:**
   - `tools/db-push.ts` always runs `pnpm content:sync`, and `tools/sync-content.ts` scans `<monorepo>/content/` using legacy flat folders (`chapters/`, `overview.mdx`).
6. **Bug in `AdminService.publishVersion`:**
   - `services/catalog-service/src/admin/admin.service.ts` checks `lintReport?.summary?.errors`, whereas `packages/content-core/src/lint/diagnostics.ts` outputs `lintReport.errorCount`.
7. **No CLI Remote Management Commands:**
   - No CLI commands yet for `login`, `register`, `sync`, `status`, `publish`, `push`, or `github init` against `catalog-service`.

---

## 3. Target Content Repository Layout (External Disk & GitHub)

### Local Umbrella Workspace (Outside Monorepo, e.g. `D:\courses\build-your-own-dns\`)
```text
build-your-own-dns/
├── .handrail-workspace.yaml           # Multi-repo manifest (slug, org, languages, primary, remotes)
├── _curriculum/                       # Canonical shared content (Option A source of truth)
│   ├── main/
│   │   ├── workshop.yaml              # Canonical metadata (slug, title, difficulty, languages, chapters)
│   │   └── overview.md                # Canonical overview sections
│   └── chapters/
│       └── bind-port/
│           └── handrail/
│               ├── chapter.yaml
│               ├── content/
│               │   ├── beginner.md
│               │   ├── intermediate.md
│               │   └── expert.md
│               └── tests/
│                   └── bind-port-test-1/
│                       ├── test.yaml
│                       └── ...
├── build-your-own-dns-go/             # Independent Git repo -> github.com/<org>/build-your-own-dns-go
├── build-your-own-dns-javascript/     # Independent Git repo -> github.com/<org>/build-your-own-dns-javascript
├── build-your-own-dns-python/         # Independent Git repo -> github.com/<org>/build-your-own-dns-python
├── build-your-own-dns-java/           # Independent Git repo -> github.com/<org>/build-your-own-dns-java
└── build-your-own-dns-rust/           # Independent Git repo -> github.com/<org>/build-your-own-dns-rust
```

### Structure Inside Each Individual Language Git Repo (`build-your-own-dns-<lang>/`)
Each repo is a standalone Git repository with `main` + `chapter/<id>` branches:

```text
[main branch]
├── workshop.yaml                      # languages: [<lang>] (or full list; language: <lang> declared)
├── overview.md                        # Synced from _curriculum/main/overview.md
├── starter/                           # Language starter project (packaged cleanly into <lang>.zip)
│   ├── handrail.yaml                  # Build/run commands for this language
│   ├── .github/workflows/verify.yml
│   ├── README.md
│   └── <language files: go.mod + main.go | package.json + index.js | pyproject.toml + server.py | pom.xml | Cargo.toml>
└── .gitignore

[chapter/<chapterId> branch] (branched sequentially from main -> chapter/1 -> chapter/2 ...)
├── handrail/                          # Synced from _curriculum/chapters/<chapterId>/handrail/
│   ├── chapter.yaml
│   ├── content/
│   │   ├── beginner.md
│   │   ├── intermediate.md
│   │   └── expert.md
│   └── tests/
│       └── <testId>/test.yaml (+ test scripts/specs)
├── solution/                          # Language-specific reference solution (never shipped in starter zip)
│   └── <accumulated working code for this chapter>
└── starter/                           # Original or updated project files evolved into solution
```

> **Backward Compatibility Note:** `@app/content-core` and `PackagingService` will support **both** the new single-language root layout (`starter/` + `solution/`) and the legacy multi-language layout (`starters/<lang>/` + `solutions/<lang>/`) so existing test fixtures continue passing.

---

## 4. Detailed Phase-by-Phase Implementation Plan

---

### Phase 1: Standalone Global CLI (`handrail-author`) & `@app/content-core` Multi-Repo Support

**Objective:** Allow running `handrail-author new-workshop build-your-own-dns --languages go,python` (or any subset of supported languages) from **any directory outside the monorepo**, creating a canonical `_curriculum/` + 1 Git repo per language, and managing all repos together.

#### 1.1 Update `@app/content-core` Schemas, Linter & Snapshot Builder
* **Files:**
  * `packages/content-core/src/schemas/workshop.schema.ts`
  * `packages/content-core/src/lint/linter.ts`
  * `packages/content-core/src/snapshot/snapshot-builder.ts`
* **Changes:**
  * Extend `WorkshopSchema` with optional `language: z.string().optional()` and `repo_layout: z.enum(['single-language', 'multi-language']).optional()`.
  * Update `lintWorkshop`, `lintChapterBranch`, and `buildWorkshopSnapshot` to detect single-language repos automatically:
    * On `main`: check `starter/handrail.yaml` & `starter/.github/workflows/verify.yml` (if `starters/<lang>/` is not used).
    * On `chapter/<id>`: check `solution/` (or `solutions/<lang>/`) exists alongside `handrail/chapter.yaml`, `handrail/content/{beginner,intermediate,expert}.md`, and `handrail/tests/*`.
  * Keep legacy `starters/<lang>/` + `solutions/<lang>/` path support intact so all existing `@app/content-core` unit tests pass.
  * Add unit tests in `packages/content-core/src/__tests__/` covering single-language repo linting & snapshot compilation.

#### 1.2 Build Dynamic Language Template Registry in `tools/author`
* **Files:**
  * `tools/author/src/templates/languages.ts` (new)
* **Supported Languages (extensible registry):**
  * **`go`**: `go.mod`, `main.go`, `handrail.yaml` (`go build -o app .` / `./app` / `app.exe`), solution template.
  * **`javascript`**: `package.json` (`type: module`), `src/index.js`, `handrail.yaml` (`node --check src/index.js` / `node src/index.js`), solution template.
  * **`typescript`**: `package.json`, `tsconfig.json`, `src/index.ts`, `handrail.yaml`, solution template.
  * **`python`**: `pyproject.toml` / `requirements.txt`, `app/main.py`, `handrail.yaml` (`python3` / `python`), solution template.
  * **`java`**: `pom.xml` (or `Makefile`/`javac`), `src/main/java/App.java`, `handrail.yaml`, solution template.
  * **`rust`**: `Cargo.toml`, `src/main.rs`, `handrail.yaml` (`cargo build --release`), solution template.
* Validate `--languages` against supported registry keys (clear error message listing supported languages if unknown).

#### 1.3 Redesign CLI Commands for Multi-Repo Umbrella Workspaces
* **Files:**
  * `tools/author/src/cli.ts`
  * `tools/author/src/utils/workspace.ts` (new: `.handrail-workspace.yaml` reader/writer & repo discovery)
  * `tools/author/src/commands/new-workshop.ts`
  * `tools/author/src/commands/add-language.ts` (new)
  * `tools/author/src/commands/new-chapter.ts`
  * `tools/author/src/commands/sync-content.ts` (new)
  * `tools/author/src/commands/lint.ts`
  * `tools/author/src/commands/cascade.ts`
  * `tools/author/src/commands/snapshot.ts`
  * `tools/author/src/commands/push.ts` (new)
* **Command Behavior Details:**
  1. **`handrail-author new-workshop <slug> --languages go,python [--org <org>] [--target-dir <dir>] [--access free|paid]`**
     * Creates `<targetDir>/<slug>/` (defaults to `./<slug>` in `process.cwd()`).
     * Writes `.handrail-workspace.yaml` containing `slug`, `org`, `primaryLanguage` (defaults to first language in list), and `repos` map (`language -> { dir, repoFullName }`).
     * Creates `_curriculum/main/{workshop.yaml, overview.md}`.
     * For each language in `--languages`:
       * Creates `<slug>-<lang>/` using the language template registry (`starter/`, `.gitignore`, `workshop.yaml`, `overview.md`).
       * Automatically runs `git init -b main`, `git add .`, and initial commit `"chore: initialize workshop starter"` (if Git is available, configurable with `--no-git`).
  2. **`handrail-author add-language <lang>`**
     * Run inside umbrella `<slug>/`: adds `<lang>` to `.handrail-workspace.yaml` and `_curriculum/main/workshop.yaml`, scaffolds `<slug>-<lang>/`, syncs all existing `_curriculum/chapters/*` branches into the new repo, and initializes git.
  3. **`handrail-author new-chapter <chapterId>`**
     * Run inside umbrella `<slug>/` (or inside a single repo):
     * Creates `_curriculum/chapters/<chapterId>/handrail/{chapter.yaml, content/{beginner,intermediate,expert}.md, tests/<chapterId>-test-1/test.yaml}` and appends `<chapterId>` to `_curriculum/main/workshop.yaml`.
     * Across every language repo `<slug>-<lang>/`: checks out `chapter/<chapterId>` from the previous chapter branch (or `main` if first chapter), syncs the `handrail/` files, creates `solution/` starter stub for that repo's language, and optionally commits or leaves staged for editing.
  4. **`handrail-author sync-content [--commit]`**
     * Reads canonical files from `_curriculum/` and copies:
       * `_curriculum/main/overview.md` & `workshop.yaml` -> `main` branch of every `<slug>-<lang>/` repo (preserving repo-specific `language: <lang>`).
       * `_curriculum/chapters/<id>/handrail/*` -> `chapter/<id>` branch of every `<slug>-<lang>/` repo (without touching each repo's `solution/` code).
     * With `--commit`, automatically commits synced doc/test changes on each branch cleanly.
  5. **`handrail-author lint [--all] [--lang <lang>]`**
     * When run from umbrella workspace, runs `lintWorkshop` across **every** language repo (`<slug>-<lang>/`) and prints a consolidated pass/fail table.
     * When run inside a single repo `<slug>-<lang>/`, lints only that repo (preserving current single-repo behavior).
  6. **`handrail-author cascade [--lang <lang>]`**
     * Sequentially merges `chapter/1 -> chapter/2 -> ...` in every language repo (or single targeted language), rolling back cleanly via `git merge --abort` if any repo hits a conflict and reporting the exact repo + file.
  7. **`handrail-author snapshot`**
     * Compiles artifacts across all language repos in the workspace into `.artifacts/` (producing `starters/<lang>.zip` from each repo + `chapters/<id>/tests.tar.gz` + `snapshot.json`).
  8. **`handrail-author push [--all]`**
     * Pushes `main` and all `chapter/*` branches across all language repos in the workspace to their configured `origin` remotes.

#### 1.4 Package `handrail-author` as a Standalone Global CLI
* **Files:**
  * `tools/author/package.json`
  * `tools/author/tsup.config.ts` (or `esbuild` build script)
* **Changes:**
  * Bundle `tools/author/src/cli.ts` + `@app/content-core` (and pure JS deps like `yaml`, `commander`, `zod`) into `tools/author/dist/cli.js` using `esbuild`/`tsup` so `@app/content-core` is **not** needed as a monorepo `workspace:*` link at runtime.
  * Keep `"bin": { "handrail-author": "./dist/cli.js" }` (and optionally alias `stepwise-author` if desired).
  * Document/provide one-time global installation: `pnpm --filter handrail-author build` + `npm link` (or `pnpm link --global` in `tools/author`), allowing you to run `handrail-author ...` from `D:\my-courses` or any folder outside the monorepo.

---

### Phase 2: Catalog Service Multi-Repo Ingestion & Bug Fixes

**Objective:** Enable `catalog-service` to link 1 workshop slug (`build-your-own-dns`) to N separate Git repositories (one per language), ingest each language repo independently into a shared `WorkshopVersion` draft, and fix existing publish validation bugs.

#### 2.1 Update Catalog Prisma Schema
* **File:** `services/catalog-service/prisma/schema.prisma`
* **Schema Additions:**
  * Add `WorkshopLanguageRepo` model under `@@schema("catalog")`:
    ```prisma
    model WorkshopLanguageRepo {
      id              String   @id @default(uuid())
      workshopId      String   @map("workshop_id")
      language        String
      repoFullName    String   @unique @map("repo_full_name")
      installationId  String?  @map("installation_id")
      isPrimary       Boolean  @default(false) @map("is_primary")
      lastMainSha     String?  @map("last_main_sha")
      createdAt       DateTime @default(now()) @map("created_at")
      updatedAt       DateTime @updatedAt @map("updated_at")

      workshop        Workshop @relation(fields: [workshopId], references: [id], onDelete: Cascade)

      @@unique([workshopId, language])
      @@map("workshop_language_repos")
      @@schema("catalog")
    }
    ```
  * Make `Workshop.repoFullName` nullable/optional (kept for backward compatibility or pointing to primary repo / workspace slug) and add relation `languageRepos WorkshopLanguageRepo[]`.
  * Update `IngestRun` with optional `language String?` and `repoFullName String?` so admins/CLI can see per-language ingest history.

#### 2.2 Update `PackagingService` & `IngestService` for Language-Scoped Repos
* **Files:**
  * `services/catalog-service/src/ingest/ingest-job.interface.ts`
  * `services/catalog-service/src/ingest/packaging.service.ts`
  * `services/catalog-service/src/ingest/ingest.service.ts`
* **Changes:**
  * Extend `IngestJob` with optional `language?: string` and `repoFullName?: string`.
  * Update `PackagingService.packageStarter(mainTree, language)`:
    * Support **both** `starter/` (single-language repo layout) and `starters/<lang>/` (legacy layout).
    * Enforce strict security filter (skip `.git/`, `solution/`, `solutions/`, `tests/`, `.DS_Store`, `Thumbs.db`).
  * Refactor `IngestService.processJob(job)`:
    * Resolve the target `WorkshopLanguageRepo` (if `job.language` or `job.repoFullName` is passed, ingest that specific language repo; if syncing the whole workshop without a specific language, enqueue or iterate over all registered `languageRepos`).
    * **Non-primary language repo ingest (`isPrimary = false`):**
      * Lint the repo (`lintWorkshop`).
      * Package only its `starter_zip` -> upload to S3 `workshops/<slug>/draft/starters/<language>.zip`.
      * Upsert **only** the `Artifact` row `{ versionId: draft.id, kind: 'starter_zip', language }` without deleting artifacts of the other 4 languages or clobbering chapters.
      * Validate chapter parity (`workshop.chapters` in this language repo match the canonical draft chapters, logging lint warning/error if out of sync).
    * **Primary language repo ingest (`isPrimary = true`, or legacy single-repo):**
      * Upsert `WorkshopOverview`, `Chapter`s, `ChapterIntro`s, `Step`s, `StepContent`s, `test_bundle` artifacts (`workshops/<slug>/draft/chapters/<chapterId>/tests.tar.gz`), **plus** its own `starter_zip` artifact without deleting `starter_zip` artifacts belonging to other languages!
    * **Idempotency:** Track `lastMainSha` + chapter SHAs per `WorkshopLanguageRepo` (or per job) rather than blindly skipping when a sibling language repo updated.

#### 2.3 Update Webhook, Admin API & ContentSourceFactory
* **Files:**
  * `services/catalog-service/src/github/github-webhook.controller.ts`
  * `services/catalog-service/src/admin/admin.controller.ts`
  * `services/catalog-service/src/admin/admin.service.ts`
  * `services/catalog-service/src/content-source/content-source.factory.ts`
* **Changes:**
  * **`GitHubWebhookController`:** Look up `WorkshopLanguageRepo` by `repoFullName` first (falling back to `Workshop.repoFullName`), and enqueue `{ workshopSlug, language, repoFullName, trigger: 'webhook' }`.
  * **`AdminController` / `AdminService`:**
    * Support registering a workshop with either `languageRepos: Array<{ language, repoFullName, installationId?, isPrimary? }>` or `POST /v1/admin/workshops/:slug/repos` to attach/update language repos incrementally.
    * Support `POST /v1/admin/workshops/:slug/sync` syncing all language repos (or a specific `{ language }` if passed) and returning `IngestRun` IDs (`GET /v1/admin/workshops/:slug/ingest-runs` endpoint for CLI status polling).
    * **Fix `publishVersion` lint check bug:** Replace `lintReport?.summary?.errors` with `lintReport?.errorCount`, and verify that all declared languages in `overview`/`languageRepos` have a `starter_zip` artifact before allowing publish.
  * **`ContentSourceFactory`:**
    * Ensure `CONTENT_LOCAL_REPOS` cleanly resolves external directories like `D:\workshops` as well as `<base>/<slug>/<slug>-<lang>` and `<base>/<repoFullName>` so local multi-repo testing works seamlessly without touching the monorepo.

---

### Phase 3: CLI Remote Management, Auth & GitHub Automation

**Objective:** Manage the entire remote lifecycle (GitHub repos, webhooks, catalog registration, syncing, lint checks, and SemVer publishing) from `handrail-author` outside the monorepo.

#### 3.1 CLI Auth & Profile Config
* **File:** `tools/author/src/utils/config.ts` (new), `tools/author/src/commands/login.ts` (new)
* Store CLI config in `~/.handrail/config.json` (with `apiGatewayUrl`, `authToken` or `adminSecret`, `githubOrg`).
* Add `handrail-author login` (or `--token` / `HANDRAIL_TOKEN` env var) authenticating via `/v1/auth/login` against API Gateway (storing the JWT or service/admin token safely) and `handrail-author whoami`.

#### 3.2 Remote Catalog Commands
* **File:** `tools/author/src/commands/remote.ts` (new)
* Subcommands reading `.handrail-workspace.yaml`:
  * `handrail-author remote register [--access free|paid]`: Registers the workshop + all language repos (`<org>/<slug>-<lang>`) via `POST /v1/admin/workshops`.
  * `handrail-author remote sync [--lang <lang>] [--force]`: Triggers `POST /v1/admin/workshops/:slug/sync` and polls `GET /v1/admin/workshops/:slug/ingest-runs` until every language repo finishes, printing any server-side lint errors clearly.
  * `handrail-author remote status`: Shows registered repos, latest draft SHA/lint status, and published versions (`GET /v1/admin/workshops/:slug/versions`).
  * `handrail-author remote publish <semver> [--notes "..."]`: Promotes the latest passing draft via `POST /v1/admin/workshops/:slug/versions/:versionId/publish`.
  * `handrail-author remote deprecate <semver> [--reason "..."]`: Calls `POST /v1/admin/workshops/:slug/deprecate`.

#### 3.3 Optional GitHub Repo Automation (`gh` CLI Integration)
* **File:** `tools/author/src/commands/github.ts` (new)
* `handrail-author github init [--private|--public]`:
  * Uses the official `gh` CLI (if installed) to create `<org>/<slug>-<lang>` repositories for every language in `.handrail-workspace.yaml`, configure `git remote add origin`, push `main` + `chapter/*`, and optionally register GitHub webhook URL `<apiGatewayUrl>/v1/github/content-webhook` with the webhook secret.

---

### Phase 4: Starter Delivery Cutover to `catalog-service` & Monorepo Cleanup

**Objective:** Route starter downloads through `catalog-service` (S3/MinIO signed URLs), remove monorepo disk dependencies from `starter-service` and `db:push`, and move all workshop content out of the application monorepo.

#### 4.1 Align `catalog-service` Delivery Endpoint & Gateway Routing
* **Files:**
  * `packages/contracts/src/dtos/catalog.dto.ts`
  * `services/catalog-service/src/delivery/delivery.service.ts`
  * `services/catalog-service/src/storage/storage.service.ts`
  * `services/catalog-service/src/config/catalog.config.ts`
  * `services/api-gateway/src/routes.config.ts`
* **Changes:**
  * Enrich `StarterDownloadUrlSchema` / `DeliveryService.getStarterDownloadUrl` to return:
    * `url` (presigned S3/MinIO URL), `filename`, `language`, `version`, `expiresAt`, **plus** `checksum` (from `artifact.sha256`), `fileSize` (from `artifact.size`), `workshopSlug`, and `instructions` (`gitInit`, `gitAdd`, `gitCommit`, `gitBranch`, `gitRemote`, `gitPush`).
    * This ensures `apps/web/src/components/DownloadStarterModal.tsx` (or starter UI) receives every field it expects with zero loss of UX.
  * **Important VPS / Docker Networking Detail (`S3_PUBLIC_ENDPOINT`):**
    * Inside Docker, `catalog-service` uploads objects via internal `S3_ENDPOINT` (`http://minio:9000`), but the **browser** cannot resolve `minio:9000`.
    * Add `S3_PUBLIC_ENDPOINT` (e.g., `http://localhost:9000` in local dev, or `https://storage.<yourdomain>.in` / Caddy reverse-proxied path in production) in `CatalogConfigService` and `StorageService.getSignedDownloadUrl` using a second presigning `S3Client` configured with `S3_PUBLIC_ENDPOINT` so AWS SigV4 signatures remain valid for the browser's host header!
  * Verify `api-gateway` routes `GET /v1/workshops/:slug/starter` (`routes.config.ts` already matches `catalog-gated-content` with `authMode: 'jwt'`).

#### 4.2 Update Web Frontend to Use `catalog-service` Starter Delivery
* **Files:**
  * `apps/web/src/hooks/use-enrollment.ts`
  * `apps/web/src/config/api.config.ts`
* **Changes:**
  * Replace calls to `API_CONFIG.endpoints.starterInfo(workshopSlug, language)` (`/v1/starters/...`) with `GET /v1/workshops/${workshopSlug}/starter?language=${language}`.
  * Update `useEnrollment` state/type to accept the enriched `StarterDownloadUrlV1` payload seamlessly.

#### 4.3 Retire Disk-Based Content Reading & Clean Up Monorepo
* **Files:**
  * `tools/db-push.ts`
  * `tools/sync-content.ts`
  * `services/starter-service/` (deprecate or mark legacy fallback removed from active enrollment path)
  * `package.json` (root)
* **Changes:**
  * Update `tools/db-push.ts` so it **only** pushes Prisma schemas & generates clients without failing or trying to seed from `./content` inside the monorepo.
  * Update `tools/sync-content.ts` (or replace with a thin helper script) to accept `--dir <external-content-path>` only if explicitly invoked in local dev, rather than assuming `./content/` exists inside the monorepo.
  * Migrate existing sample workshops (`build-your-own-git`, `build-your-own-npm`, `build-your-own-react`, `build-your-own-redis`) out of `d:\navneet_games\stepwsie\content` into the external courses directory using the new multi-repo layout, and remove `content/` from the application monorepo.

---

### Phase 5: End-to-End Verification & Production Checklist

#### 5.1 Automated Tests to Add / Run
1. **`packages/content-core`:** `pnpm --filter @app/content-core test` — test both single-language (`starter/`, `solution/`) and legacy (`starters/<lang>/`, `solutions/<lang>/`) lint & snapshot rules.
2. **`tools/author`:** `pnpm --filter handrail-author test` — test `new-workshop --languages go,python,rust`, `new-chapter`, `sync-content`, `lint --all`, `cascade` on temp directories outside the monorepo.
3. **`services/catalog-service`:** `pnpm --filter catalog-service test` — test multi-repo ingestion (updating 1 language repo preserves sibling languages' `starter_zip` artifacts), `WorkshopLanguageRepo` webhook resolution, `publishVersion` lint-error blocking, and `DeliveryService` presigned URL generation.
4. **`apps/web` & `services/api-gateway`:** `pnpm --filter web exec tsc --noEmit` and `pnpm --filter api-gateway test`.

#### 5.2 End-to-End Manual Smoke Workflow (Outside Monorepo)
1. Open terminal in `D:\workshops` (completely outside `d:\navneet_games\stepwsie`).
2. Run `handrail-author new-workshop build-your-own-dns --languages go,python`.
3. Run `handrail-author new-chapter parse-header` (and add a step + solution in `build-your-own-dns-go` and `build-your-own-dns-python`).
4. Run `handrail-author sync-content --commit`, `handrail-author lint --all`, and `handrail-author cascade`.
5. Either test locally (`CONTENT_SOURCE=local`, `CONTENT_LOCAL_REPOS=D:\workshops\build-your-own-dns`) or push to GitHub (`handrail-author push`).
6. Run `handrail-author remote register`, `handrail-author remote sync`, and `handrail-author remote publish 1.0.0`.
7. Open the web app (`/workshops/build-your-own-dns`), enroll/purchase, click **Download Starter Package** for Go and Python, and verify both ZIPs download via S3/MinIO signed URLs and contain only `starter/` files (no `solution/` or `handrail/tests/`).

---

## 5. Execution Order Summary

1. **Phase 1** (`content-core` single-language support + standalone bundled `handrail-author` CLI with `--languages`, `_curriculum/` sync, and multi-repo commands).
2. **Phase 2** (`catalog-service` Prisma `WorkshopLanguageRepo`, multi-repo `IngestService`/`PackagingService`, webhook + admin API updates, `publishVersion` bug fix).
3. **Phase 3** (`handrail-author` remote login/register/sync/publish + `gh` automation).
4. **Phase 4** (`catalog-service` `DeliveryService` S3 public presigning + `apps/web` cutover + `db:push`/`content/` monorepo cleanup).
5. **Phase 5** (Automated test suite + full external end-to-end smoke test).
