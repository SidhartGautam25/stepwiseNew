import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { success, error, warn, info, bold } from '../utils/format.js';
import { findWorkspaceRoot } from '../utils/workspace.js';
import { apiRequest, CliHttpError, loadCliConfig } from '../utils/config.js';

function requireWorkspace(cwd = process.cwd()) {
  const ws = findWorkspaceRoot(cwd);
  if (!ws) {
    console.error(
      error(
        'Remote commands must be run inside a workshop workspace containing .handrail-workspace.yaml',
      ),
    );
    process.exit(1);
  }
  return ws;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function confirmProdAction(
  actionLabel: string,
  envName: string | undefined,
  skipConfirm?: boolean,
): Promise<void> {
  const cfg = loadCliConfig(envName);
  const tag = cfg.isProd ? `PRODUCTION (${cfg.profile})` : cfg.profile;
  console.log(info(`Target: [${bold(tag)}] ${cfg.apiUrl}`));

  if (!cfg.isProd || skipConfirm) {
    return;
  }

  if (!input.isTTY) {
    console.error(
      error(
        `Refusing non-interactive '${actionLabel}' against PRODUCTION without '--yes' flag.`,
      ),
    );
    process.exit(1);
  }

  const rl = readline.createInterface({ input, output });
  try {
    const answer = await rl.question(
      warn(`You are about to run '${actionLabel}' on PRODUCTION (${cfg.apiUrl}). Type 'yes' to continue: `),
    );
    if (answer.trim().toLowerCase() !== 'yes') {
      console.log(info('Cancelled.'));
      process.exit(0);
    }
  } finally {
    rl.close();
  }
}

export async function runRemoteRegister(options: {
  access?: string;
  installationId?: string;
  update?: boolean;
  env?: string;
  yes?: boolean;
} = {}): Promise<void> {
  const ws = requireWorkspace();
  const { slug, access, repos } = ws.manifest;

  await confirmProdAction(`register ${slug}`, options.env, options.yes);

  const languageRepos = repos.map((r) => ({
    language: r.language,
    repoFullName: r.repoFullName,
    isPrimary: r.isPrimary,
    ...(options.installationId ? { installationId: options.installationId } : {}),
  }));

  console.log(info(`Registering workshop '${bold(slug)}' with ${languageRepos.length} language repo(s)...`));

  try {
    const created = await apiRequest<any>('/v1/admin/workshops', {
      method: 'POST',
      env: options.env,
      body: {
        slug,
        access: options.access || (access === 'paid' ? 'private' : 'public'),
        installationId: options.installationId,
        languageRepos,
      },
    });
    console.log(success(`Registered workshop '${created.slug}' (id: ${created.id}) and enqueued initial ingest.`));
  } catch (err: any) {
    if (err instanceof CliHttpError && err.status === 409 && options.update) {
      console.log(info(`Workshop '${slug}' already registered; updating language repositories...`));
      for (const lr of languageRepos) {
        await apiRequest(`/v1/admin/workshops/${encodeURIComponent(slug)}/repos`, {
          method: 'POST',
          env: options.env,
          body: lr,
        });
        console.log(`  ${success(`Synced repo mapping [${lr.language}] -> ${lr.repoFullName}`)}`);
      }
      return;
    }

    console.error(error(`Failed to register workshop '${slug}': ${err.message}`));
    process.exit(1);
  }
}

export async function runRemoteSync(options: {
  lang?: string;
  force?: boolean;
  wait?: boolean;
  timeoutSeconds?: number;
  env?: string;
} = {}): Promise<void> {
  const ws = requireWorkspace();
  const { slug } = ws.manifest;
  const cfg = loadCliConfig(options.env);
  const startedAt = Date.now();

  console.log(
    info(
      `[${bold(cfg.profile)}] Triggering catalog ingest sync for '${bold(slug)}'${options.lang ? ` (language: ${options.lang})` : ''}...`,
    ),
  );

  try {
    await apiRequest(`/v1/admin/workshops/${encodeURIComponent(slug)}/sync`, {
      method: 'POST',
      env: options.env,
      body: {
        force: Boolean(options.force),
        ...(options.lang ? { language: options.lang } : {}),
      },
    });
  } catch (err: any) {
    console.error(error(`Sync trigger failed: ${err.message}`));
    process.exit(1);
  }

  if (options.wait === false) {
    console.log(success(`Sync enqueued for '${slug}'. Run 'handrail-author remote status' to check progress.`));
    return;
  }

  const timeoutMs = (options.timeoutSeconds || 90) * 1000;
  const expectedCount = options.lang ? 1 : ws.manifest.repos.length;
  console.log(info(`Waiting for ${expectedCount} ingest run(s) to finish...`));

  while (Date.now() - startedAt < timeoutMs) {
    await sleep(1500);
    const runs = await apiRequest<
      Array<{
        id: string;
        language?: string | null;
        repoFullName?: string | null;
        status: string;
        error?: string | null;
        logExcerpt?: string | null;
        createdAt: string;
      }>
    >(`/v1/admin/workshops/${encodeURIComponent(slug)}/ingest-runs?limit=20`, {
      env: options.env,
    });

    const recentRuns = runs.filter((r) => new Date(r.createdAt).getTime() >= startedAt - 5000);
    if (recentRuns.length < expectedCount) {
      continue;
    }

    const active = recentRuns.filter((r) => r.status === 'pending' || r.status === 'running');
    if (active.length > 0) {
      continue;
    }

    let anyFailed = false;
    for (const run of recentRuns.slice(0, expectedCount)) {
      const label = run.language || run.repoFullName || slug;
      if (run.status === 'completed') {
        console.log(`  ${success(`[${label}]`)} ${run.logExcerpt || 'completed'}`);
      } else {
        anyFailed = true;
        console.error(`  ${error(`[${label}]`)} ${run.error || 'ingest failed'}`);
        if (run.logExcerpt) {
          console.error(run.logExcerpt);
        }
      }
    }

    if (anyFailed) {
      process.exit(1);
    }

    console.log(success(`All ${recentRuns.length} ingest run(s) completed cleanly!`));
    return;
  }

  console.log(warn(`Timed out waiting for ingest runs. Check 'handrail-author remote status'.`));
}

export async function runRemoteStatus(options: { env?: string } = {}): Promise<void> {
  const ws = requireWorkspace();
  const { slug } = ws.manifest;
  const cfg = loadCliConfig(options.env);

  try {
    const [versions, runs] = await Promise.all([
      apiRequest<
        Array<{
          id: string;
          version: string;
          kind: string;
          mainSha: string;
          chaptersCount: number;
          artifactsCount: number;
          lintReport?: { valid?: boolean; errorCount?: number; warningCount?: number };
          publishedAt?: string | null;
        }>
      >(`/v1/admin/workshops/${encodeURIComponent(slug)}/versions`, { env: options.env }),
      apiRequest<
        Array<{
          id: string;
          language?: string | null;
          status: string;
          error?: string | null;
          createdAt: string;
        }>
      >(`/v1/admin/workshops/${encodeURIComponent(slug)}/ingest-runs?limit=10`, {
        env: options.env,
      }),
    ]);

    console.log(`\n${bold(`Workshop: ${slug}`)} [${cfg.profile}: ${cfg.apiUrl}]`);
    console.log(bold('Versions:'));
    if (versions.length === 0) {
      console.log('  (none)');
    } else {
      for (const v of versions) {
        const lintErrors = v.lintReport?.errorCount ?? 0;
        const lintLabel = v.lintReport ? (lintErrors === 0 ? 'lint: OK' : `lint: ${lintErrors} error(s)`) : '';
        console.log(
          `  - ${bold(v.version)} [${v.kind}] id=${v.id} chapters=${v.chaptersCount} artifacts=${v.artifactsCount} ${lintLabel}`,
        );
      }
    }

    console.log(`\n${bold('Recent Ingest Runs:')}`);
    if (runs.length === 0) {
      console.log('  (none)');
    } else {
      for (const r of runs) {
        const tag = r.language ? `[${r.language}]` : '[all]';
        console.log(`  - ${r.createdAt} ${tag} ${r.status}${r.error ? `: ${r.error}` : ''}`);
      }
    }
  } catch (err: any) {
    console.error(error(`Failed to fetch status: ${err.message}`));
    process.exit(1);
  }
}

export async function runRemotePublish(
  version: string,
  options: { notes?: string; versionId?: string; env?: string; yes?: boolean } = {},
): Promise<void> {
  const ws = requireWorkspace();
  const { slug } = ws.manifest;

  await confirmProdAction(`publish ${slug}@${version}`, options.env, options.yes);

  try {
    let targetVersionId = options.versionId;
    if (!targetVersionId) {
      const versions = await apiRequest<Array<{ id: string; kind: string; version: string }>>(
        `/v1/admin/workshops/${encodeURIComponent(slug)}/versions`,
        { env: options.env },
      );
      const draft = versions.find((v) => v.kind === 'draft');
      if (!draft) {
        console.error(error(`No draft version found for '${slug}'. Run 'handrail-author remote sync' first.`));
        process.exit(1);
      }
      targetVersionId = draft.id;
    }

    const res = await apiRequest<{ version: string; versionId: string; publishedAt: string }>(
      `/v1/admin/workshops/${encodeURIComponent(slug)}/versions/${encodeURIComponent(targetVersionId)}/publish`,
      {
        method: 'POST',
        env: options.env,
        body: {
          version,
          ...(options.notes ? { releaseNotes: options.notes } : {}),
        },
      },
    );

    console.log(
      success(`Published workshop '${bold(slug)}' version ${bold(res.version)} (id: ${res.versionId})!`),
    );
  } catch (err: any) {
    console.error(error(`Publish failed: ${err.message}`));
    process.exit(1);
  }
}

export async function runRemoteDeprecate(
  version: string,
  options: { reason?: string; env?: string; yes?: boolean } = {},
): Promise<void> {
  const ws = requireWorkspace();
  const { slug } = ws.manifest;

  await confirmProdAction(`deprecate ${slug}@${version}`, options.env, options.yes);

  try {
    await apiRequest(`/v1/admin/workshops/${encodeURIComponent(slug)}/deprecate`, {
      method: 'POST',
      env: options.env,
      body: {
        version,
        ...(options.reason ? { reason: options.reason } : {}),
      },
    });
    console.log(success(`Deprecated version '${version}' of workshop '${slug}'.`));
  } catch (err: any) {
    console.error(error(`Deprecate failed: ${err.message}`));
    process.exit(1);
  }
}
