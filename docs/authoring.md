# Handrail Workshop Authoring Guide 🛠️

This guide is the complete manual for workshop creators on the Handrail platform. It covers installing the standalone `handrail-author` CLI, creating external multi-repo workshop workspaces outside the application monorepo, managing canonical 3-level Markdown & black-box tests (`_curriculum/`), cascading changes across chapter branches, provisioning GitHub repositories, and publishing releases to `catalog-service`.

---

## Table of Contents

1. [Core Authoring Philosophy](#1-core-authoring-philosophy)
2. [External Multi-Repo Workspace Architecture](#2-external-multi-repo-workspace-architecture)
3. [One-Time Global CLI Setup](#3-one-time-global-cli-setup)
4. [Step 1: Scaffolding a Multi-Language Workshop](#4-step-1-scaffolding-a-multi-language-workshop)
5. [Step 2: Canonical Metadata & Overview (`_curriculum/main`)](#5-step-2-canonical-metadata--overview-_curriculummain)
6. [Step 3: Language Starters (`<slug>-<lang>/starter/`)](#6-step-3-language-starters-slug-langstarter)
7. [Step 4: Authoring Chapters & Solutions](#7-step-4-authoring-chapters--solutions)
8. [Step 5: Syncing Canonical Content (`sync-content`)](#8-step-5-syncing-canonical-content-sync-content)
9. [Markdown Content Rules (Three Levels)](#9-markdown-content-rules-three-levels)
10. [Day-to-Day Authoring & Update Workflow](#10-day-to-day-authoring--update-workflow)
11. [Validating, Snapshotting & Cascading](#11-validating-snapshotting--cascading)
12. [Publishing to GitHub & Catalog Service](#12-publishing-to-github--catalog-service)
13. [Lint Rules & Diagnostics Reference](#13-lint-rules--diagnostics-reference)

---

## 1. Core Authoring Philosophy

Handrail keeps the **application monorepo** (`stepwsie`) strictly for platform code, while **all workshop content lives in external Git repositories**:

- **One Git Repo per `(Workshop, Language)`**: If `build-your-own-dns` supports 5 languages (`go`, `javascript`, `python`, `java`, `rust`), it has 5 separate repositories (`<org>/build-your-own-dns-go`, `<org>/build-your-own-dns-javascript`, etc.).
- **Canonical Content Synced by CLI**: Shared Markdown (`overview.md`, `beginner.md`, `intermediate.md`, `expert.md`) and black-box tests are authored once inside `_curriculum/` and synced into every language repo via `handrail-author sync-content`, so every repository stays 100% self-contained and lint-valid.
- **Conflict-Free Branch Accumulation**: Each chapter lives on `chapter/<chapterId>` branched sequentially from the prior chapter. Because each repo holds only one language's solution, `cascade` merges stay clean and isolated.
- **Single Starter Distribution**: Learners receive **one** deterministic `starter/<lang>.zip` upon enrollment; later chapters unlock only Markdown instructions and server-side black-box test bundles.

---

## 2. External Multi-Repo Workspace Architecture

Run `handrail-author` in an external directory such as `D:\workshops\` (or `~/workshops/`):

```text
D:\workshops\build-your-own-dns\          <-- Umbrella workspace (NOT a single Git repo)
├── .handrail-workspace.yaml              <-- Maps slug, GitHub org, primary language & child repos
├── _curriculum\                          <-- Canonical shared narrative & tests (edit shared docs here)
│   ├── main\
│   │   ├── workshop.yaml
│   │   └── overview.md
│   └── chapters\
│       └── bind-port\
│           └── handrail\
│               ├── chapter.yaml
│               ├── content\{beginner,intermediate,expert}.md
│               └── tests\<testId>\test.yaml
├── build-your-own-dns-go\                <-- Independent Git Repo 1 (primary)
├── build-your-own-dns-javascript\        <-- Independent Git Repo 2
├── build-your-own-dns-python\            <-- Independent Git Repo 3
├── build-your-own-dns-java\              <-- Independent Git Repo 4
└── build-your-own-dns-rust\              <-- Independent Git Repo 5
```

Inside each individual `<slug>-<lang>\` repository:

```text
[main] branch
├── workshop.yaml                         # Includes language: <lang>, repo_layout: single-language
├── overview.md                           # Synced from _curriculum/main/overview.md
├── starter\                              # Packaged into <lang>.zip (never includes solutions or tests)
│   ├── handrail.yaml
│   ├── .github\workflows\verify.yml
│   ├── README.md
│   └── <language files: go.mod, package.json, pyproject.toml, Main.java, Cargo.toml, ...>
└── .gitignore

[chapter/<chapterId>] branches
├── handrail\                             # Synced from _curriculum/chapters/<chapterId>/handrail/
│   ├── chapter.yaml
│   ├── content\{beginner,intermediate,expert}.md
│   └── tests\<testId>\test.yaml
└── solution\                             # Language-specific reference solution (accumulates across chapters)
```

*(Legacy single-repo layouts using `starters/<lang>/` and `solutions/<lang>/` remain supported for backward compatibility.)*

---

## 3. One-Time Global CLI Setup

Build and globally link `handrail-author` from the application monorepo once so it can run from **any** folder on your machine (`dist/cli.bundle.mjs` bundles `@app/content-core` with zero workspace runtime dependencies):

```bash
# Inside the application monorepo root:
pnpm install
pnpm --filter @app/content-core build
pnpm --filter handrail-author build

# Link globally:
cd tools/author
npm link
```

Verify outside the monorepo (e.g. in `D:\workshops`):

```bash
cd D:\workshops
handrail-author --version
```

> **Note for developers updating CLI code**: Whenever you modify `packages/content-core` or `tools/author`, re-run `pnpm --filter @app/content-core build && pnpm --filter handrail-author build` (your global `npm link` automatically picks up the rebuilt `dist/cli.bundle.mjs`).
>
> **Distributing to external content creators?** See [docs/author-cli.md](author-cli.md) for publishing `handrail-author` to npm / GitHub Packages or `.tgz`, full CLI command flags, and upgrading versions.

---

## 4. Step 1: Scaffolding a Multi-Language Workshop

Supported languages: **`go`**, **`javascript`** (`js`), **`typescript`** (`ts`), **`python`** (`py`), **`java`**, **`rust`** (`rs`).

```bash
cd D:\workshops
handrail-author new-workshop build-your-own-dns --languages go,python --org your-github-org
cd build-your-own-dns
```

Options:
- `-l, --languages <langs>`: Comma-separated list (default: `go,python`). Example: `--languages go,javascript,python,java,rust`.
- `--org <org>`: GitHub owner/org for `repoFullName` (defaults to saved CLI `org` or `handrail-courses`).
- `--access <type>`: `free` or `paid` (default: `free`).
- `-d, --target-dir <dir>`: Custom destination directory.
- `--no-git`: Skip automatic `git init -b main` + initial commit.

To add another language repository later to an existing workshop:

```bash
handrail-author add-language rust
handrail-author sync-content --commit
```

---

## 5. Step 2: Canonical Metadata & Overview (`_curriculum/main`)

Edit `_curriculum/main/workshop.yaml` and `_curriculum/main/overview.md`:

### `_curriculum/main/workshop.yaml`
```yaml
slug: build-your-own-dns
title: Build Your Own DNS Server
summary: Implement a UDP/TCP DNS resolver and packet parser from scratch.
difficulty: intermediate       # beginner | intermediate | advanced
estimated_hours: 12
access: free                   # free | paid
languages:
  - go
  - python
prerequisites:
  - Basic understanding of command-line tools
  - Familiarity with network sockets
chapters:
  - parse-header
  - forward-queries
```

### `_curriculum/main/overview.md`
Must contain all 5 `##` H2 sections:
1. `## What we build`
2. `## What you will learn`
3. `## Prerequisites`
4. `## Limitations and scope`
5. `## How this workshop works`

---

## 6. Step 3: Language Starters (`<slug>-<lang>/starter/`)

Each language repository's `main` branch holds its starter under `starter/`:
- `starter/handrail.yaml` — declares how the verification runner builds and runs the learner's project:
  ```yaml
  build: ["go", "build", "-o", "app", "."]
  run:
    default: ["./app"]
    windows: ["app.exe"]
  ```
- `starter/.github/workflows/verify.yml` — pinned verification workflow.

When `catalog-service` packages `<lang>.zip`, **only** files under `starter/` are included (`tests/`, `solution/`, `.git/`, `.DS_Store`, `Thumbs.db` are strictly excluded).

---

## 7. Step 4: Authoring Chapters & Solutions

From the umbrella workspace (`D:\workshops\build-your-own-dns`):

```bash
handrail-author new-chapter parse-header
```

This automatically:
1. Creates `_curriculum/chapters/parse-header/handrail/{chapter.yaml, content/{beginner,intermediate,expert}.md, tests/parse-header-test-1/test.yaml}`.
2. Updates `_curriculum/main/workshop.yaml` (and replaces the initial `bind-port` placeholder automatically if it hasn't been branched yet).
3. Checks out `chapter/parse-header` in **every** language repo (forking from the previous chapter branch or `main`), copies `handrail/`, creates `solution/` stubs, and commits the scaffold.

Write each language's reference solution inside `<slug>-<lang>/solution/` on that repo's `chapter/<id>` branch and commit your solution code there.

---

## 8. Step 5: Syncing Canonical Content (`sync-content`)

Whenever you edit `_curriculum/main/overview.md`, `_curriculum/main/workshop.yaml`, or `_curriculum/chapters/<id>/handrail/**`:

```bash
# Run from the umbrella workspace root:
handrail-author sync-content --commit
```

`sync-content`:
- Checks out `main` in every language repo and updates `overview.md` & `workshop.yaml` (preserving each repo's `language` and `repo_layout: single-language`).
- Checks out every `chapter/<id>` branch across all language repos and syncs `handrail/` without touching `solution/` or `starter/`.
- Commits changes across branches cleanly when `--commit` is passed.

---

## 9. Markdown Content Rules (Three Levels)

Inside `handrail/content/`, every chapter must provide:
- `beginner.md`
- `intermediate.md`
- `expert.md`

Every file must follow this structure:

```markdown
# Chapter Title (Optional)
Chapter context paragraph.

## Step Title {#step-id}

### Task
Clear imperative instructions for what the learner must build.

### Theory
Deep conceptual explanation of how the protocol/system works.

### Hints
Optional tips and standard-library pointers.
```

Rules enforced by the linter:
1. Every `## ` step heading must include `{#step-id}` matching `handrail/chapter.yaml`.
2. Step IDs across `beginner.md`, `intermediate.md`, and `expert.md` must match 100%.
3. Every step requires non-empty `### Task` and `### Theory` (`### Hints` is optional).
4. No raw HTML (`<script>`, `<iframe>`, etc.).
5. Local Markdown images must exist in the branch and be `< 5MB`; Markdown files must be `< 500KB`.

---

## 10. Day-to-Day Authoring & Update Workflow

| Scenario | Commands to Run |
| :--- | :--- |
| **Fix a typo in overview, chapter text, or tests** | 1. Edit files under `_curriculum/`<br>2. `handrail-author sync-content --commit`<br>3. `handrail-author lint`<br>4. `handrail-author push` (or `remote sync`) |
| **Fix an earlier chapter's solution code** | 1. Edit `<slug>-<lang>/solution/` on `chapter/<earlier>` and commit<br>2. `handrail-author cascade -l <lang>`<br>3. `handrail-author lint`<br>4. `handrail-author push -l <lang>` |
| **Add a brand-new chapter** | 1. `handrail-author new-chapter <chapter-id>`<br>2. Edit `_curriculum/chapters/<chapter-id>/handrail/`<br>3. `handrail-author sync-content --commit`<br>4. Add solutions in each `<slug>-<lang>/solution/`<br>5. `handrail-author lint` -> `handrail-author push` -> `handrail-author remote sync` -> `handrail-author remote publish <semver>` |
| **Add a new programming language** | 1. `handrail-author add-language <lang>`<br>2. `handrail-author sync-content --commit`<br>3. Write solutions on each `chapter/*` branch in `<slug>-<lang>`<br>4. `handrail-author github init --push --webhook`<br>5. `handrail-author remote register --update` -> `handrail-author remote sync` -> `handrail-author remote publish <next-semver>` |

---

## 11. Validating, Snapshotting & Cascading

```bash
# Lint all language repos in the workspace (inspects Git branch tips)
handrail-author lint

# Lint only one language track
handrail-author lint -l go

# Lint uncommitted working tree inside a single repo folder
cd build-your-own-dns-go
handrail-author lint

# Build local deterministic .artifacts/ (starters/*.zip, chapters/*/tests.tar.gz, snapshot.json)
handrail-author snapshot

# Merge chapter/1 -> chapter/2 -> ... forward across all language repos
handrail-author cascade
```

---

## 12. Publishing to GitHub & Catalog Service

### A. Authenticate CLI Once
```bash
handrail-author login --api-url http://localhost:4000 --org your-github-org
handrail-author whoami
```

### B. Provision GitHub Repos (Optional `gh` Automation)
```bash
# Creates private repos <org>/<slug>-<lang>, attaches origin remotes, pushes branches, and sets webhooks:
handrail-author github init --push --webhook
```

*(Or manually add remotes to each `<slug>-<lang>` folder and run `handrail-author push`.)*

### C. Register, Ingest & Publish to `catalog-service`
```bash
# 1. Register workshop and all language repos in catalog-service
handrail-author remote register

# 2. Trigger ingest & wait for lint/S3 packaging results across all languages
handrail-author remote sync

# 3. Inspect draft/published versions & ingest history
handrail-author remote status

# 4. Promote passing draft to an immutable SemVer release
handrail-author remote publish 1.0.0 --notes "Initial multi-language release"
```

> **Local Testing Without GitHub**: Set `CONTENT_SOURCE=local` and `CONTENT_LOCAL_REPOS=D:\workshops` in the platform `.env`, restart `catalog-service`, and run `handrail-author remote register` + `handrail-author remote sync` + `handrail-author remote publish 1.0.0`.

---

## 13. Lint Rules & Diagnostics Reference

| Rule ID | Name | Severity | Description |
|---|---|---|---|
| `RULE-001` | `LEVEL_FILES_EXIST` | **Error** | `beginner.md`, `intermediate.md`, and `expert.md` must all exist in `handrail/content/`. |
| `RULE-002` | `STEP_IDS_MATCH` | **Error** | Step IDs across all 3 level files must be identical and match `chapter.yaml`. |
| `RULE-003` | `STEP_SUBSECTIONS_PRESENT` | **Error** | Every step must have non-empty `### Task` and `### Theory` subsections. |
| `RULE-004` | `STEP_TESTS_EXIST` | **Error** | Every step must list tests, and `handrail/tests/<testId>/test.yaml` must exist. |
| `RULE-005` | `BRANCH_CHAPTER_MATCH` | **Error** | `id` in `chapter.yaml` must equal the Git branch suffix `chapter/<id>`. |
| `RULE-006` | `WORKSHOP_BRANCHES_EXIST` | **Error** | Every chapter in `workshop.yaml` must exist as a Git branch. |
| `RULE-007` | `STARTER_HANDRAIL_EXISTS` | **Error** | Every starter (`starter/` in single-language repos, or `starters/<lang>/` in legacy repos) must contain `handrail.yaml` and `.github/workflows/verify.yml`. |
| `RULE-008` | `CHAPTER_SOLUTIONS_EXIST` | **Warning** | Every chapter should include `solution/` (single-language repos) or `solutions/<lang>/`. |
| `RULE-009` | `IMAGES_VALID` | **Error** | Referenced images in markdown must exist in the branch and be smaller than 5MB. |
| `RULE-010` | `NO_RAW_HTML` | **Error** | Raw `<script>` or unallowed HTML tags are forbidden in markdown content. |
| `RULE-011` | `HEADING_IDS_UNIQUE` | **Error** | Step heading IDs `{#id}` must be unique within each markdown level file. |
| `RULE-012` | `FILE_SIZE_LIMIT` | **Error** | Markdown content files must not exceed 500KB. |
