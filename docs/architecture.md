# Handrail Architecture Specification

## 1. Executive Summary & Goals
Handrail is a guided learn-by-building platform for engineers. Learners build real systems (e.g., "Build your own Redis") by downloading starter projects and developing locally in their own IDE. Testing and verification occur via GitHub Actions (Phase 1) and a reusable test runner package (prepped for a Phase 2 Go Cobra CLI).

### Core Differentiators
- **No In-Browser IDE**: Learners write code in their local editor and push to GitHub.
- **Strict Content Hierarchy**: `Workshop -> Chapters -> Steps`.
  - A *workshop* is one complete build project.
  - *Chapters* group steps only.
  - *Steps* are the atomic unit of work, theory, hints, acceptance criteria, and automated testing.
  - The terms "course" or "challenge" are strictly avoided in code, schemas, URLs, and UI.
- **Three-Level Content Depth**: Task, theory, and hints exist in three distinct depth levels (`beginner`, `intermediate`, `expert`). The learner can switch levels live in the UI without page reloads.
- **Server-Decided Verdicts**: The test runner executes tests against a local instance, posts structured run telemetry to the server via GitHub OIDC-authenticated endpoints, and the server computes and publishes the final pass/fail verdict.
- **Real-Time Feedback**: Step progress updates are pushed to the web UI via Server-Sent Events (SSE).

---

## 2. System Overview & Monorepo Layout

```
.
├── apps/
│   └── web/                     # Next.js App Router (TanStack Query, Zustand, Tailwind, Supabase)
├── services/
│   ├── api-gateway/             # Port 4000: Reverse proxy, JWT/CSRF validation, rate limiting, SSE passthrough
│   ├── catalog-service/         # Port 4001: Multi-repo Git ingestion, 3-level content, S3 presigned starter delivery
│   ├── starter-service/         # Port 4002: Legacy starter metadata service (superseded by catalog-service DeliveryController)
│   ├── verification-service/    # Port 4003: GitHub OIDC verification, test specs, run evaluation, webhooks
│   ├── profile-service/         # Port 4004: User profiles, preferences, enrollment, step progression & access policy
│   ├── progress-service/        # Port 4004: Legacy progress module (consolidated into profile-service)
│   ├── realtime-service/        # Port 4005: Redis pub/sub to SSE bridge for user live feedback
│   ├── auth-service/            # Port 4006: GoTrue proxy, cookie/JWT session issuing & revocation
│   └── payment-service/         # Port 4007: Razorpay orders, HMAC verification, webhooks, purchase checks
├── packages/
│   ├── contracts/               # Shared Zod schemas, TypeScript DTOs, Event definitions
│   ├── auth/                    # Jose-based Supabase JWT validation (JWKS + HS256 fallback), NestJS guards
│   ├── common/                  # Structured logging, Correlation IDs, NestJS filters, Health checks
│   └── content-core/            # Workshop schemas, markdown parsers, 12-rule linter, deterministic zip/tar packagers
├── tools/
│   ├── author/                  # Standalone bundled CLI (`handrail-author`) for external multi-repo workshop authoring
│   ├── runner/                  # Go test runner package (black-box TCP/HTTP/stdio test engine)
│   └── db-push.ts               # Self-healing multi-service Prisma schema push + client generation
├── infra/
│   ├── docker-compose.yml       # Local development backing services and microservices
│   └── verify-workflow/         # Pinned reusable GitHub Actions workflow
└── docs/
    ├── architecture.md
    ├── authoring.md
    ├── catalog-service.md
    ├── assumptions.md
    └── adr/
```

---

## 3. Technology Stack

| Layer | Technology | Key Details |
|---|---|---|
| Monorepo Orchestration | Turborepo + pnpm Workspaces | Fast caching, strictly isolated packages |
| Frontend | Next.js 15 (App Router), TypeScript, Tailwind CSS | MDX rendering, Zustand (client/level state), TanStack Query |
| Authentication | Supabase Auth (Email + GitHub OAuth) | Validated via `jose` with JWKS endpoint; HS256 secret fallback |
| Microservices | NestJS (Fastify or Express HTTP adapter) | Modular architecture, OpenAPI `@nestjs/swagger`, microservice transport |
| Database | PostgreSQL 16 | One logical database, isolated schema per service (`catalog`, `starter`, etc.) |
| ORM / Migrations | Prisma ORM | Dedicated schema per service matching its DB schema |
| Event Bus | RabbitMQ | NestJS Microservices RabbitMQ transport for async decoupled events |
| Caching & Realtime | Redis 7 | Rate limiting, pub/sub for SSE stream multiplexing |
| Object Storage | MinIO (S3 Compatible) | Starter template archives and signed download URLs |
| Verification Engine | Go 1.22+ (`/tools/runner`) | Standalone runner core executing declarative tests, reporting to API |

---

## 4. Service Boundaries & Responsibilities

### 4.1 `api-gateway` (Port 4000)
- Single public entry point for client traffic.
- Validates Supabase JWTs at the perimeter, injecting verified user headers (`x-user-id`, `x-user-email`).
- Correlation ID propagation (`x-correlation-id`) via asynchronous local storage / request interceptor.
- Unbuffered SSE proxying for `/v1/realtime/events`.
- In-memory / Redis token-bucket rate limiting.

### 4.2 `catalog-service` (Port 4001)
- Single source of truth for workshops, chapters, steps, 3-level content (`beginner`, `intermediate`, `expert`), and starter/test artifacts.
- Ingests external multi-repo workshops (`WorkshopLanguageRepo`: 1 Git repository per `(workshop, language)`) via GitHub App webhooks (`/v1/github/content-webhook`), Admin API (`/v1/admin/workshops`), or local external Git paths (`CONTENT_LOCAL_REPOS`).
- Packages deterministic starter `.zip` and test `.tar.gz` bundles into MinIO/S3 and generates short-lived presigned starter download URLs (`GET /v1/workshops/:slug/starter?language=`) using `S3_PUBLIC_ENDPOINT`.
- Database schema: `catalog` (`workshops`, `workshop_language_repos`, `workshop_versions`, `chapters`, `chapter_intros`, `steps`, `step_contents`, `workshop_overviews`, `artifacts`, `ingest_runs`, `audit_events`).

### 4.3 `starter-service` (Port 4002 — Legacy)
- Retained for backward compatibility; active web starter downloads now route directly through `catalog-service` (`GET /v1/workshops/:slug/starter?language=`) using MinIO/S3 presigned URLs rather than reading monorepo disk files.

### 4.4 `verification-service` (Port 4003)
- Handles GitHub App repository linking (`repo_links`).
- Validates GitHub OIDC tokens (`issuer`, `audience`, `job_workflow_ref`, branch, repo ID).
- Manages verification run lifecycle (`POST /v1/verify/runs` -> returns test bundle + randomized nonce).
- Validates test execution reports (`POST /v1/verify/runs/:id/result`), enforces that all required tests executed, computes verdict, and publishes `run.completed` event.
- Ingests GitHub `workflow_run` webhooks to cross-check execution authenticity.
- Database schema: `verification` (`repo_links`, `verify_runs`, `verify_attempts`, `webhook_events`).

### 4.5 `progress-service` (Port 4004)
- Tracks user enrollments: `(user_id, workshop_id, language)`.
- Tracks step progress: `LOCKED`, `AVAILABLE`, `COMPLETED`.
- Consumes `run.completed` events; when verdict is `PASSED`, marks the current step as `COMPLETED` and unlocks the subsequent step in `global_order`.
- Publishes `step.unlocked` events.
- Database schema: `progress` (`enrollments`, `step_progress`).

### 4.6 `realtime-service` (Port 4005)
- Subscribes to Redis channels for verification and progress events.
- Serves client SSE connections: `GET /v1/realtime/events`.
- Authenticates incoming SSE connections via user JWT.
- Streams real-time run statuses (`run.queued`, `run.started`, `run.progress`, `run.passed`, `run.failed`, `step.unlocked`).

---

## 5. Security & Authentication Model

1. **User Identity (Web & API)**:
   - Supabase issues RS256/ES256 JWTs containing `sub` (User UUID) and metadata.
   - Microservices and API Gateway fetch Supabase public keys via `jose.createRemoteJWKSet(new URL(jwksUri))` with in-memory caching.
   - For environments lacking JWKS access, an HS256 secret is supported as a fallback.
   - Services never trust client-supplied user IDs; `req.user.id` is derived strictly from the validated JWT token.

2. **Actions Verification Identity (GitHub OIDC)**:
   - GitHub Actions workflow requests an OIDC token (`actions/core.getIDToken('handrail-api')`).
   - `verification-service` verifies the OIDC token against `https://token.actions.githubusercontent.com`.
   - Validates claims:
     - `aud`: `handrail-api`
     - `repository_id`: matches enrolled learner's linked repository
     - `ref`: `refs/heads/main` or `refs/heads/master` (default branch)
     - `event_name`: `push`
     - `job_workflow_ref`: pinned Handrail reusable workflow ref.
   - Single-use policy: `(run_id, run_attempt)` is recorded and idempotently rejected if submitted multiple times.

3. **Internal Service-to-Service Communication**:
   - Asynchronous messaging via RabbitMQ queues.
   - Synchronous internal calls (e.g. content sync) use shared secret header tokens (`x-internal-token`).

---

## 6. Real-Time Event Flow

```mermaid
sequenceDiagram
    participant Learner as Learner (Local Git)
    participant GH as GitHub Actions Runner
    participant VS as verification-service
    participant RMQ as RabbitMQ
    participant PS as progress-service
    participant Redis as Redis Pub/Sub
    participant RS as realtime-service
    participant Web as Next.js Web App

    Learner->>GH: git push origin main
    GH->>VS: POST /v1/verify/runs (OIDC Token)
    VS-->>GH: run_id, tests, nonce
    VS->>RMQ: emit run.started
    RMQ->>RS: forward run.started
    RS->>Redis: publish to user channel
    Redis->>Web: SSE: run.started
    
    GH->>GH: Execute black-box tests (Go runner)
    GH->>VS: POST /v1/verify/runs/:id/result (telemetry)
    VS->>VS: Validate test completeness & compute verdict
    VS-->>GH: Official verdict (PASSED/FAILED)
    GH->>Learner: Action log prints server verdict
    
    VS->>RMQ: emit run.completed (verdict)
    RMQ->>PS: run.completed
    PS->>PS: Step unlocked (if passed)
    PS->>RMQ: emit step.unlocked
    RMQ->>RS: forward step.unlocked
    RS->>Web: SSE: step.unlocked (Update Web UI live)
```

---

## 7. Go Test Runner Package Architecture (`/tools/runner`)
- Reusable package `pkg/runner` capable of executing:
  - TCP connectivity and protocol assertions (e.g. RESP parsing).
  - HTTP request/response assertions.
  - Stdio process spawning and stream checks.
- Interprets JSON test specifications provided by `verification-service`.
- Reports live test progress to stdout and posts structured results back.
- Designed with clean interfaces so Phase 2 Cobra CLI can import `pkg/runner` directly.

