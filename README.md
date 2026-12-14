# Handrail 🛠️

> **A Guided Learn-by-Building Platform for Systems Engineers**  
> Work locally in your favorite editor. Push to GitHub for automated verification. Stream real-time feedback with adaptive depth levels.

---

## 📑 Table of Contents
1. [Overview & Philosophy](#-overview--philosophy)
2. [Key Differentiators](#-key-differentiators)
3. [Architecture & System Design](#-architecture--system-design)
4. [Monorepo Structure](#-monorepo-structure)
5. [Codebase Breakdown](#-codebase-breakdown)
6. [Getting Started (Development Options)](#-getting-started-development-options)
   - [⚡ Quick Start (TL;DR)](#-quick-start-tldr)
   - [Option A: Hybrid Local Development (Recommended)](#option-a-hybrid-local-development-recommended)
   - [Option B: Full Docker Compose Environment](#option-b-full-docker-compose-environment)
   - [Option C: Native / Standalone Local Setup](#option-c-native--standalone-local-setup)
   - [💡 Common Troubleshooting & Tips](#-common-troubleshooting--tips)
7. [Service Ports & Endpoints Directory](#-service-ports--endpoints-directory)
8. [Testing & Verification](#-testing--verification)
9. [Content Model & Linter](#-content-model--linter)
10. [Milestones & Roadmap](#-milestones--roadmap)

---

## 🎯 Overview & Philosophy

**Handrail** is built for engineers who want to master real systems programming by implementing foundational software from scratch (such as building a Redis-compatible in-memory store, an HTTP server, a Git client, or a database engine).

Unlike browser-based learning playgrounds, Handrail adheres to the **local-first philosophy**:
- **Real Engineering Tooling**: You develop on your local machine using your favorite IDE (VS Code, Neovim, GoLand, PyCharm), using standard compilers, debuggers, and language servers.
- **Git Push Verification**: You push commits directly to GitHub. Pinned GitHub Actions workflows invoke our black-box test runner.
- **Server-Decided Verdicts**: Official test outcomes and step unlocks are evaluated by our backend, preventing client-side spoofing.
- **Real-Time Synchronized UI**: Step progression, test logs, and unlocking events are pushed live to the web browser via Server-Sent Events (SSE).

---

## ✨ Key Differentiators

| Feature | Handrail | Traditional Learning Platforms |
|---|---|---|
| **Development Environment** | **Local IDE & native terminal** | Browser-based sandbox / WebContainer |
| **Content Hierarchy** | **Workshop ➔ Chapters ➔ Steps** *(Never "course" or "challenge")* | Generic courses or exercises |
| **Content Depth** | **Adaptive 3-Level Depth** (`Beginner`, `Intermediate`, `Expert`) with live switching | Static single explanation |
| **Verification Model** | **GitHub Actions + Cryptographic OIDC verification** | Heavy server microVMs or client-side checks |
| **Language Freedom** | Starters tailored for multiple languages (`Go`, `Python`, etc.) | Often locked to JavaScript/Python |

---

## 🏛️ Architecture & System Design

Handrail is built as a high-performance TypeScript monorepo orchestrated with **Turborepo** and **pnpm workspaces**, backed by NestJS microservices, a Next.js 15 App Router web application, PostgreSQL with schema-level isolation, RabbitMQ, Redis, and MinIO.

```mermaid
flowchart TD
    subgraph Client["Learner Workstation"]
        LocalIDE["Local Editor (VS Code / Neovim)"]
        GitClient["Local Git"]
    end

    subgraph GitHubActions["GitHub Platform"]
        GHRepo["Learner's GitHub Repo"]
        GHActions["GitHub Actions Runner"]
        RunnerPkg["Go Test Runner (/tools/runner)"]
    end

    subgraph Edge["Perimeter & Ingress"]
        Web["Next.js Web Client (:3000)"]
        Gateway["API Gateway (:4000)\n• JWT Perimeter Validation\n• Rate Limiting\n• Correlation IDs\n• Unbuffered SSE Proxy"]
    end

    subgraph Services["Microservices (NestJS)"]
        CatalogSvc["catalog-service (:4001)\nSchema: catalog (Content + S3 Starters)"]
        VerifySvc["verification-service (:4003)\nSchema: verification"]
        ProfileSvc["profile-service (:4004)\nSchema: profile_svc"]
        RealtimeSvc["realtime-service (:4005)\nSSE Streaming"]
        AuthSvc["auth-service (:4006)\nSchema: auth_svc"]
        PaymentSvc["payment-service (:4007)\nSchema: payment_svc"]
    end

    subgraph Backing["Infrastructure Services"]
        PG[(PostgreSQL 16\nDedicated Schemas)]
        RMQ{{RabbitMQ Event Bus}}
        RedisCache[(Redis 7\nPub/Sub & Throttling)]
        S3Bucket[(MinIO / S3\nStarter Zips & Test Bundles)]
    end

    LocalIDE -->|git push| GitClient
    GitClient -->|push main| GHRepo
    GHRepo -->|trigger workflow| GHActions
    GHActions -->|execute assertions| RunnerPkg
    RunnerPkg -->|POST /v1/verify/runs (OIDC)| Gateway

    Web -->|HTTP / REST| Gateway
    Web -.->|SSE Stream| Gateway

    Gateway --> CatalogSvc
    Gateway --> VerifySvc
    Gateway --> ProfileSvc
    Gateway --> RealtimeSvc
    Gateway --> AuthSvc
    Gateway --> PaymentSvc

    CatalogSvc --> PG & S3Bucket & RMQ
    VerifySvc --> PG & RMQ
    ProfileSvc --> PG & RMQ
    AuthSvc --> PG & RMQ
    PaymentSvc --> PG & RMQ
    RealtimeSvc --> RedisCache

    VerifySvc -.->|emit run.completed| RMQ
    RMQ -.->|consume| ProfileSvc
    ProfileSvc -.->|emit step.unlocked| RMQ
    RMQ -.->|publish| RealtimeSvc
    RealtimeSvc -.->|SSE live update| Web
```

---

## 📂 Monorepo Structure

```
.
├── apps/
│   └── web/                     # Next.js 15 (App Router, Tailwind CSS, TanStack Query, Zustand)
├── services/
│   ├── api-gateway/             # Port 4000: Edge routing, JWT/CSRF validation, SSE passthrough
│   ├── catalog-service/         # Port 4001: Multi-repo workshop ingest, 3-level content & S3 starter delivery
│   ├── starter-service/         # Port 4002: Legacy starter service (superseded by catalog-service S3 delivery)
│   ├── verification-service/    # Port 4003: GitHub OIDC token validation & run telemetry
│   ├── profile-service/         # Port 4004: User profiles, preferences, enrollments & step unlocks
│   ├── progress-service/        # Port 4004: Legacy progress module
│   ├── realtime-service/        # Port 4005: Redis pub/sub to SSE live event bridge
│   ├── auth-service/            # Port 4006: Auth session cookies, JWT refresh & revocation
│   └── payment-service/         # Port 4007: Razorpay checkout orders, verification & webhooks
├── packages/
│   ├── contracts/               # Shared Zod schemas, TypeScript DTOs, event definitions
│   ├── auth/                    # Jose Supabase JWT verification (JWKS + HS256 fallback), NestJS guard
│   ├── common/                  # Structured logging, correlation ID middleware, exception filters
│   └── content-core/            # Workshop schemas, markdown parsers, 12-rule linter & deterministic packagers
├── tools/
│   ├── author/                  # Standalone global CLI (`handrail-author`) for external multi-repo workshops
│   ├── runner/                  # Go black-box test runner package
│   └── db-push.ts               # Self-healing multi-service Prisma schema push & client generation
├── infra/
│   ├── docker-compose.yml       # Local PostgreSQL, RabbitMQ, Redis, MinIO, GoTrue orchestration
│   └── init-db.sql              # Database schema initialization script
├── plans/
│   └── content-management.md    # External multi-repo content & CLI architecture plan
└── docs/
    ├── architecture.md          # Complete architectural specification
    ├── authoring.md             # Workshop creator & external multi-repo CLI manual
    ├── catalog-service.md       # Catalog service architecture & API operations
    ├── assumptions.md           # Log of baseline architectural assumptions
    └── adr/                     # Architecture Decision Records (ADRs 0001 - 0013)
```

---

## 🔍 Codebase Breakdown

### 1. `apps/web` (Frontend Web Application)
- **Framework**: Next.js 15 with App Router, TypeScript, and Tailwind CSS.
- **Hook-Based Architecture**: UI components do not handle data fetching or state management. All logic is encapsulated in custom hooks (`useWorkshops`, `useWorkshopOverview`, `useStepDetail`, `useLevelPreference`).
- **Centralized Configuration**:
  - `src/config/api.config.ts`: Base URLs, route mappings, and header keys.
  - `src/config/query-keys.ts`: TanStack Query key factory.
  - `src/config/content-levels.ts`: Metadata and badge definitions for depth levels.
  - `src/config/site.ts`: Centralized application branding (`PRODUCT_NAME = 'Handrail'`).
- **Atomic Reusable Design System**:
  - `components/ui/Button`: Standardized button with variants (`primary`, `secondary`, `outline`, `ghost`, `danger`, `emerald`), sizes, and loading spinners.
  - `components/ui/Badge`, `Card`, `Tabs`, `Skeleton`.
- **Live Depth Switcher**:
  - Persisted in client storage (`localStorage` via Zustand) with per-workshop overrides.
  - The step detail page prefetches all 3 levels (`beginner`, `intermediate`, `expert`), allowing instant content and theory swapping without page reloads.

### 2. `services/api-gateway`
- Acts as the single perimeter ingress for frontend and runner traffic.
- Validates Supabase JWTs at the boundary using `jose`.
- Injects verified user identity headers (`x-user-id`, `x-user-email`) into internal service requests.
- Implements token-bucket rate limiting via `@nestjs/throttler`.
- Configured with unbuffered SSE pass-through headers (`X-Accel-Buffering: no`, `Cache-Control: no-cache`) to ensure live streaming events are never buffered.

### 3. `services/catalog-service`
- Manages the workshop content catalog stored in PostgreSQL schema `catalog` and deterministic artifacts stored in MinIO/S3 (`handrail-catalog` bucket).
- Supports **multi-repo language tracks** (`WorkshopLanguageRepo`: 1 Git repo per `(workshop, language)`) ingested via GitHub App webhooks (`POST /v1/github/content-webhook`), Admin API (`/v1/admin/workshops`), or local external repos (`CONTENT_SOURCE=local` + `CONTENT_LOCAL_REPOS`).
- Generates short-lived presigned S3 starter download URLs (`GET /v1/workshops/:slug/starter?language=`) using `S3_PUBLIC_ENDPOINT`.
- Public APIs:
  - `GET /v1/workshops`: Catalog list with metadata, languages, and total steps.
  - `GET /v1/workshops/:slug`: Complete overview, prerequisites, limitations, languages, and syllabus.
  - `GET /v1/workshops/:slug/chapters/:chapterId` & `/steps/:stepId?level=`: Gated 3-level content endpoints.

### 4. `services/auth-service` (`:4006`) & `services/payment-service` (`:4007`)
- `auth-service`: Proxies Supabase GoTrue, sets HttpOnly session cookies, handles token refresh and Redis revocation.
- `payment-service`: Creates Razorpay checkout orders, verifies HMAC payment signatures, processes Razorpay webhooks, and notifies `profile-service` to auto-enroll purchasers.

### 5. `services/verification-service` (`:4003`) & `services/profile-service` (`:4004`)
- `verification-service`: Handles GitHub repository links, validates GitHub Actions OIDC tokens, issues test bundles (`GET /internal/versions/:versionId/chapters/:chapterId/tests`), and computes pass/fail verdicts.
- `profile-service`: Stores learner profiles, preferences, workshop enrollments, step progression (`LOCKED`, `AVAILABLE`, `COMPLETED`), and access gating policy for `catalog-service`.

### 7. `services/realtime-service`
- Subscribes to Redis channels for test run and step progression events.
- Serves SSE connections at `GET /v1/realtime/events`.
- Broadcasts real-time events (`run.queued`, `run.started`, `run.passed`, `run.failed`, `step.unlocked`).

### 8. `packages/contracts`, `packages/auth`, and `packages/common`
- `@app/contracts`: Zod schemas, TypeScript DTOs, and event payloads shared between web and backend.
- `@app/auth`: Dual-mode Supabase JWT validation using asymmetric JWKS keys with HS256 secret fallback, `@CurrentUser()` parameter decorator, and `JwtAuthGuard`.
- `@app/common`: Correlation ID tracking (`x-correlation-id`), structured JSON logging, standard exception filters, and health indicators.

---

## 🚀 Getting Started (Development Options)

You can run Handrail locally using any of the three workflows below.

### ⚡ Quick Start (TL;DR — Fresh Clone)
To start developing immediately after cloning:

```bash
# 1. Copy environment template
cp .env.example .env

# 2. Install monorepo dependencies
pnpm install

# 3. Start backing services (PostgreSQL, RabbitMQ, Redis, MinIO, GoTrue Auth)
docker compose --env-file .env -f infra/docker-compose.yml up -d

# 4. Generate Prisma clients & push all microservice schemas to PostgreSQL
pnpm db:push

# 5. Build shared packages and link the global authoring CLI (one-time)
pnpm --filter @app/content-core build
pnpm --filter handrail-author build
cd tools/author && npm link && cd ../..

# 6. Start all microservices (:4000-:4007) and web client (:3000)
pnpm dev
```
> **Note on Content Storage**: Workshop content lives **outside** this application monorepo in dedicated per-language Git repositories (e.g. `D:\workshops\<slug>\<slug>-<lang>`), ingested by `catalog-service` into PostgreSQL (`catalog` schema) and MinIO/S3 (`handrail-catalog` bucket). Running `pnpm db:push` no longer depends on an in-repo `content/` directory.

Then open [http://localhost:3000/workshops](http://localhost:3000/workshops) in your browser.

---

### 📋 Developer & Content Author Workflow Cheat Sheet

| Role / Scenario | Commands to Run | Why / What Happens |
|---|---|---|
| **1. First-Time App Setup** *(Fresh Clone)* | `cp .env.example .env`<br>`pnpm install`<br>`docker compose --env-file .env -f infra/docker-compose.yml up -d`<br>`pnpm db:push`<br>`pnpm --filter @app/content-core build && pnpm --filter handrail-author build`<br>`cd tools/author && npm link` | Installs dependencies, boots infrastructure, initializes all microservice Postgres schemas (`auth_svc`, `profile_svc`, `catalog`, `starter`, `verification`, `progress`, `payment_svc`), and installs `handrail-author` globally. |
| **2. Day-to-Day App Development** | `docker compose -f infra/docker-compose.yml up -d`<br>`pnpm dev` | Boots backing containers and runs all NestJS services + Next.js web with live hot-reloading (`tools/dev-runner.js`). |
| **3. Changing Prisma Database Schemas** | Edit `services/<service>/prisma/schema.prisma`<br>`pnpm db:push` | Pushes schema changes to PostgreSQL and automatically regenerates TypeScript Prisma clients across all services. |
| **4. Updating Shared Packages (`contracts` / `content-core`)** | `pnpm --filter @app/contracts build`<br>`pnpm --filter @app/content-core build`<br>`pnpm --filter handrail-author build` | Rebuilds shared workspace libraries and refreshes the standalone `handrail-author` CLI bundle (`dist/cli.bundle.mjs`). |
| **5. Pulling New Commits (`git pull`)** | `pnpm install`<br>`pnpm db:push`<br>`pnpm --filter handrail-author build` | Updates dependencies, applies any new DB schema changes, and updates the global CLI bundle. |
| **6. Creating a New External Workshop** *(Outside Monorepo)* | `cd D:\workshops`<br>`handrail-author new-workshop build-your-own-dns --languages go,python --org <org>` | Scaffolds `_curriculum/`, `.handrail-workspace.yaml`, and 1 Git repository per language (`<slug>-go`, `<slug>-python`, etc.). |
| **7. Day-to-Day Content Updates** *(Outside Monorepo)* | Edit `_curriculum/` or `<slug>-<lang>/solution/`<br>`handrail-author sync-content --commit`<br>`handrail-author lint` -> `cascade` -> `push`<br>`handrail-author remote sync`<br>`handrail-author remote publish <semver>` | Syncs canonical markdown & tests across all language repos, validates all 12 lint rules, pushes to GitHub, triggers `catalog-service` ingest, and promotes a new immutable SemVer release. |

See [docs/authoring.md](docs/authoring.md) for the complete external multi-repo authoring manual, and [docs/author-cli.md](docs/author-cli.md) for publishing, installing, and updating `handrail-author`.

---

### 💡 Understanding `db:push` vs `db:generate`

Many developers wonder: *Why do we have two separate commands, and what does each actually do?*

| Command | Target | Does it talk to PostgreSQL? | What it does |
|---|---|---|---|
| **`pnpm db:push`** | **PostgreSQL Database** | **YES** | Connects to PostgreSQL, compares your `schema.prisma` files with the actual tables/columns in the database, and executes SQL statements (`CREATE TABLE`, `ALTER TABLE`, etc.) to update the database. |
| **`pnpm db:generate`** | **TypeScript Code on Disk** | **NO** *(Can run offline)* | Reads `schema.prisma` and writes TypeScript type definitions into `services/*/src/generated/client`. It gives your TypeScript code auto-complete and type-safety. |

#### Why did the first-time setup fail before, but works seamlessly now?
- `prisma db push` on its own **only** updates PostgreSQL tables.
- However, our project's `tools/init-auth-schema.ts` (which creates the Supabase GoTrue `postgres` superuser and `auth` schema) is a **TypeScript script** that imports `PrismaClient` from `services/auth-service/src/generated/client`.
- On a fresh clone, because `generated/` is ignored by Git, that TypeScript import does not exist yet until `pnpm db:generate` is run.
- **Automated Solution**: `pnpm db:push` has been enhanced to be completely self-healing. If client types are missing, it generates them first, pushes the tables to PostgreSQL, and automatically regenerates all client types at the end. You can simply run `pnpm db:push` whenever schemas change!

---

### 💻 Common Development Scenarios

#### Scenario 1: Day-to-Day Development
When starting work every morning:
```bash
# 1. Ensure Docker containers are running
docker compose -f infra/docker-compose.yml up -d

# 2. Start all microservices (:4000-:4005) and web client (:3000)
pnpm dev
```
Both backend microservices (via `tsx watch`) and the Next.js web application (via React Fast Refresh) will automatically hot-reload when you save files.

#### Scenario 2: Modifying a Database Schema
When you add a new model or column to a service:
```bash
# 1. Edit the schema file, e.g.:
#    services/catalog-service/prisma/schema.prisma

# 2. Push changes to PostgreSQL and regenerate TypeScript types
pnpm db:push

# 3. Resume development (types are immediately available in VS Code)
pnpm dev
```

### Prerequisites
- **Node.js**: v20 or v22+
- **pnpm**: v10+ (`npm install -g pnpm`)
- **Docker & Docker Compose**: (for backing infrastructure)
- **Git**

---

### Option A: Hybrid Local Development (Recommended)
*Run backing databases and queues in Docker, while running NestJS microservices and Next.js locally for fast hot-reloading and debugging.*

#### 1. Clone the repository & create environment file
```bash
git clone https://github.com/your-username/stepwsie.git
cd stepwsie

# Create your local .env file from the reference template
cp .env.example .env
```

#### 2. Start backing services with Docker Compose
```bash
docker compose -f infra/docker-compose.yml up -d
```
*This starts PostgreSQL 16, Supabase GoTrue Auth (`supabase/gotrue` lightweight standalone container on port 54321), RabbitMQ (with management UI), Redis 7, and MinIO/Silo.*

#### 3. Install monorepo dependencies
```bash
pnpm install
```

#### 4. Generate Prisma Client SDKs across microservices
```bash
pnpm db:generate
```
*Because generated types are gitignored, this generates the isolated Prisma clients in `services/*/src/generated/client` for all microservices.*

#### 5. Push database schemas and create tables
```bash
pnpm db:push
```
*This connects to PostgreSQL, initializes required extensions (`uuid-ossp`, `pgcrypto`) and GoTrue schemas, and pushes all tables across `auth_svc`, `profile_svc`, `catalog`, `starter`, `verification`, `progress`, and `payment_svc`.*

> **Local Authentication Note**: When developing locally with Docker Compose, `auth-service` automatically handles GitHub OAuth and email/password authentication locally using the configured `SUPABASE_JWT_SECRET`. To connect to a live Supabase project, simply set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` in `.env`.

#### 6. Build and link the standalone Author CLI (one-time)
```bash
pnpm --filter @app/content-core build
pnpm --filter handrail-author build
cd tools/author
npm link
cd ../..
```

#### 7. Start all backend microservices and the web app in parallel
```bash
pnpm dev
```
*This starts API Gateway (`:4000`), Catalog Service (`:4001`), Starter Service (`:4002`), Verification (`:4003`), Profile/Progress (`:4004`), Realtime (`:4005`), Auth Service (`:4006`), Payment Service (`:4007`), and Next.js Web (`:3000`).*

#### 8. Create & publish an external workshop (outside the monorepo)
In a separate directory outside `stepwsie` (e.g. `D:\workshops`):
- If testing **locally without GitHub**, set `CONTENT_SOURCE=local` and `CONTENT_LOCAL_REPOS=D:\workshops` in `.env`.
- Run:
```bash
cd D:\workshops
handrail-author new-workshop build-your-own-dns --languages go,python
cd build-your-own-dns
handrail-author new-chapter parse-header
handrail-author sync-content --commit
handrail-author lint
handrail-author login --api-url http://localhost:4000
handrail-author remote register
handrail-author remote sync
handrail-author remote publish 1.0.0
```
Navigate to [http://localhost:3000/workshops](http://localhost:3000/workshops) to view and enroll in the published workshop.

---

### Option B: Full Docker Compose Environment
*Run the entire platform including all microservices and web application inside containers.*

```bash
# Start all infrastructure and application services
docker compose -f infra/docker-compose.yml up -d --build

# View logs
docker compose -f infra/docker-compose.yml logs -f
```

---

### Option C: Native / Standalone Local Setup
*If you already have PostgreSQL, Redis, and RabbitMQ installed on your host machine without Docker.*

1. **Configure Postgres**:
   Create a database named `handrail_db` and initialize schemas:
   ```sql
   CREATE SCHEMA IF NOT EXISTS catalog;
   CREATE SCHEMA IF NOT EXISTS starter;
   CREATE SCHEMA IF NOT EXISTS verification;
   CREATE SCHEMA IF NOT EXISTS progress;
   ```
2. **Update `.env`**:
   Adjust `DATABASE_URL_*`, `REDIS_URL`, and `RABBITMQ_URL` in `.env` to match your local credentials.
3. **Run Commands**:
   ```bash
   pnpm install
   pnpm build
   pnpm db:push
   pnpm dev
   ```

---

### 💡 Common Troubleshooting & Tips

- **`The table 'auth_svc.outbox_event' (or 'catalog.workshop_language_repos') does not exist in the current database`**:
  - Run `pnpm db:push`. This pushes Prisma schemas to PostgreSQL and creates all required tables across all microservice schemas (`auth_svc`, `profile_svc`, `catalog`, `starter`, `verification`, `progress`, `payment_svc`).
- **`Failed to load workshops: Failed to fetch`**:
  - Ensure `pnpm dev` is running in your terminal. This boots up the API Gateway on port `4000` and the Catalog Service on port `4001`.
- **`Starter download fails in browser inside Docker`**:
  - Ensure `S3_PUBLIC_ENDPOINT` in `.env` is set to a browser-reachable host (e.g. `http://localhost:9000` locally or `https://storage.<yourdomain>` in production) so presigned URLs are valid for client browsers.
- **Running `handrail-author` outside the monorepo**:
  - Run `pnpm --filter @app/content-core build && pnpm --filter handrail-author build`, then run `npm link` inside `tools/author`.

---

## 🌐 Service Ports & Endpoints Directory

| Service | Port | Base URL | Swagger / OpenAPI Docs | Purpose |
|---|---|---|---|---|
| **Web Frontend** | `3000` | `http://localhost:3000` | N/A | Next.js Learner Portal |
| **API Gateway** | `4000` | `http://localhost:4000` | `http://localhost:4000/api/docs` | Edge routing, JWT/CSRF validation, SSE passthrough |
| **Catalog Service** | `4001` | `http://localhost:4001` | `http://localhost:4001/api/docs` | Multi-repo workshop catalog, ingest & S3 starter downloads |
| **Starter Service** *(Legacy)* | `4002` | `http://localhost:4002` | `http://localhost:4002/api/docs` | Legacy starter service (superseded by `catalog-service`) |
| **Verification Service** | `4003` | `http://localhost:4003` | `http://localhost:4003/api/docs` | GitHub OIDC evaluation & test coordination |
| **Profile / Progress Service** | `4004` | `http://localhost:4004` | `http://localhost:4004/api/docs` | Profiles, enrollments, access policy & step progression |
| **Realtime Service** | `4005` | `http://localhost:4005` | `http://localhost:4005/api/docs` | SSE live stream (`/v1/live`) |
| **Auth Service** | `4006` | `http://localhost:4006` | `http://localhost:4006/api/docs` | Session cookies, login/signup/refresh & revocation |
| **Payment Service** | `4007` | `http://localhost:4007` | `http://localhost:4007/api/docs` | Razorpay orders, verification & webhooks |
| **GoTrue Auth** | `54321` | `http://localhost:54321` | N/A | Local Supabase Auth backend |
| **PostgreSQL 16** | `5432` | `localhost:5432` | N/A | Database (`handrail_db`) |
| **RabbitMQ Admin** | `15672` | `http://localhost:15672` | UI: `handrail` / `handrail_password` | AMQP Management Console |
| **MinIO Console** | `9001` | `http://localhost:9001` | UI: `minioadmin` / `minioadminpassword` | S3 Object Storage Console |

---

## 🧪 Testing & Verification

Handrail maintains strict test suites across all packages and services:

```bash
# Run all unit and integration tests across the monorepo
pnpm test

# Run tests for specific packages or services
pnpm --filter @app/contracts test
pnpm --filter @app/content-core test
pnpm --filter @app/auth test
pnpm --filter @app/common test
pnpm --filter handrail-author test
pnpm --filter api-gateway test
pnpm --filter catalog-service test
pnpm --filter profile-service test
pnpm --filter payment-service test
```

---

## 📚 External Content Model & Linter

Workshops are authored **outside** the application monorepo using `handrail-author`, with one Git repository per `(workshop, language)` and canonical shared Markdown & tests synced from `_curriculum/`:

```text
D:\workshops\build-your-own-dns\
├── .handrail-workspace.yaml
├── _curriculum\
│   ├── main\{workshop.yaml, overview.md}
│   └── chapters\<chapterId>\handrail\{chapter.yaml, content\{beginner,intermediate,expert}.md, tests\}
├── build-your-own-dns-go\            # main: starter/ | chapter/<id>: handrail/ + solution/
└── build-your-own-dns-python\        # main: starter/ | chapter/<id>: handrail/ + solution/
```

See [docs/authoring.md](docs/authoring.md) for the full 12-rule linter reference, language template options (`go`, `javascript`, `typescript`, `python`, `java`, `rust`), GitHub provisioning, and publishing commands.

---

## 🗺️ Milestones & Roadmap

- [x] **Milestone 1: Foundation**
  - Turborepo + pnpm monorepo structure.
  - Multi-schema PostgreSQL, RabbitMQ, Redis, MinIO via Docker Compose.
  - End-to-end Supabase authentication with JWKS and fallback HS256 validation.
  - Perimeter API Gateway with protected `GET /v1/me`.
  - Structured logging with correlation IDs and OpenAPI documentation.
- [x] **Milestone 2: Content & Learning UI**
  - Content hierarchy schema (`Workshop -> Chapter -> Step -> StepContent`).
  - Sample workshop: *Build Your Own Redis* (2 chapters, 4 steps in 3 levels).
  - Content linting engine with automated unit tests (`pnpm lint:content`).
  - Hook-based frontend design and atomic UI component library (`Button`, `Badge`, `Card`, `Tabs`, `Skeleton`).
  - Interactive learning pages (`/workshops`, `/workshops/[workshop]`, `/steps/[step]`) with live level switching.
- [x] **Milestone 3: Starters, Enrollment & Multi-Workshop Support**
  - User enrollment endpoint (`POST /workshops/:slug/enroll` with language selection).
  - Step progression initialization in `progress-service` (first step `AVAILABLE`, subsequent steps `LOCKED`).
  - Starter archive generation with PKZIP 2.0 and HMAC-signed secure download URLs in `starter-service`.
  - UI download modal with direct signed zip download, SHA-256 checksum, and copyable `git init && git push` instructions.
  - Multi-workshop architecture across all backend microservices, contracts, and database models.
  - 4 full production workshops (Redis, React, Git, npm/yarn) with complete 3-level MDX content and test suites.
  - Dual-mode database content synchronization script (`pnpm content:sync`).
- [ ] **Milestone 4: Verification Pipeline & Go Runner**
  - Pinned reusable GitHub Actions verification workflow.
  - Strict GitHub OIDC token validation in `verification-service`.
  - Black-box Go test runner package under `/tools/runner`.
  - Real-time SSE feedback stream and automated step progression unlocking.
- [ ] **Phase 2 (Future): Go Cobra CLI**
  - Standalone binary wrapping `/tools/runner` for offline local testing (`handrail test`).

