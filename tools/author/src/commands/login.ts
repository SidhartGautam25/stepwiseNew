import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { success, error, info, warn, bold } from '../utils/format.js';
import {
  apiRequest,
  getConfigPath,
  loadCliConfig,
  readStoredConfig,
  saveCliConfig,
  setActiveProfile,
} from '../utils/config.js';

export interface LoginOptions {
  apiUrl?: string;
  email?: string;
  password?: string;
  token?: string;
  org?: string;
  env?: string;
}

async function promptLine(question: string, defaultValue?: string): Promise<string> {
  const rl = readline.createInterface({ input, output });
  try {
    const suffix = defaultValue ? ` (${defaultValue})` : '';
    const answer = await rl.question(`${question}${suffix}: `);
    return answer.trim() || defaultValue || '';
  } finally {
    rl.close();
  }
}

export async function runLogin(options: LoginOptions = {}): Promise<void> {
  const targetEnv = options.env || 'dev';
  const current = loadCliConfig(targetEnv);
  const defaultUrl =
    targetEnv === 'prod' && current.apiUrl === 'http://localhost:4000'
      ? ''
      : current.apiUrl || 'http://localhost:4000';

  const apiUrl = (
    options.apiUrl ||
    defaultUrl ||
    (await promptLine(`API Gateway URL for [${targetEnv}]`))
  ).replace(/\/+$/, '');

  if (!apiUrl) {
    console.error(error(`API Gateway URL is required when logging into profile '${targetEnv}'.`));
    process.exit(1);
  }

  if (options.token) {
    saveCliConfig(
      {
        apiUrl,
        token: options.token.trim(),
        ...(options.org ? { org: options.org } : {}),
      },
      targetEnv,
      true,
    );
    console.log(
      success(`Saved API token for profile [${bold(targetEnv)}] (${apiUrl}) to ${getConfigPath()}`),
    );
    return;
  }

  const email = options.email || (await promptLine('Admin Email', current.email));
  const password = options.password || (await promptLine('Password'));

  if (!email || !password) {
    console.error(error('Email and password (or --token) are required.'));
    process.exit(1);
  }

  try {
    const result = await apiRequest<{
      user?: { id: string; email: string; roles?: string[] };
      session?: { accessToken?: string };
      accessToken?: string;
    }>('/v1/auth/login', {
      method: 'POST',
      apiUrl,
      env: targetEnv,
      requireAuth: false,
      body: { email, password },
    });

    const token = result.session?.accessToken || result.accessToken;
    if (!token) {
      console.error(error('Login response did not include an access token.'));
      process.exit(1);
    }

    const saved = saveCliConfig(
      {
        apiUrl,
        token,
        email: result.user?.email || email,
        ...(options.org ? { org: options.org } : {}),
      },
      targetEnv,
      true,
    );

    const roles = result.user?.roles?.join(', ') || 'unknown';
    console.log(
      success(
        `Logged in as ${bold(result.user?.email || email)} on [${bold(saved.profile)}] -> ${saved.apiUrl} (roles: ${roles})`,
      ),
    );
    if (saved.isProd) {
      console.log(warn('Active CLI profile is set to PRODUCTION. Switch back with: handrail-author env use dev'));
    }
    console.log(info(`Config saved to ${getConfigPath()}`));
  } catch (err: any) {
    console.error(error(`Login failed: ${err.message}`));
    process.exit(1);
  }
}

export async function runWhoami(options: { env?: string } = {}): Promise<void> {
  const cfg = loadCliConfig(options.env);
  if (!cfg.token) {
    console.log(info(`Profile: [${cfg.profile}] | Not logged in | Target API: ${cfg.apiUrl}`));
    console.log(info(`Run 'handrail-author login --env ${cfg.profile}' to authenticate.`));
    return;
  }

  try {
    const me = await apiRequest<{ id: string; email: string; roles?: string[] }>('/v1/auth/me', {
      env: cfg.profile,
    });
    console.log(success(`Authenticated on profile [${bold(cfg.profile)}] -> ${bold(cfg.apiUrl)}`));
    console.log(`  Email : ${me.email}`);
    console.log(`  User  : ${me.id}`);
    console.log(`  Roles : ${me.roles?.join(', ') || 'learner'}`);
    if (cfg.org) console.log(`  Org   : ${cfg.org}`);
  } catch (err: any) {
    console.error(error(`Session check failed ([${cfg.profile}] ${cfg.apiUrl}): ${err.message}`));
    process.exit(1);
  }
}

export function runEnvList(): void {
  const stored = readStoredConfig();
  console.log(`\n${bold('Configured CLI Profiles:')}`);
  for (const [name, p] of Object.entries(stored.profiles)) {
    const marker = name === stored.activeProfile ? '*' : ' ';
    const authStatus = p.token ? 'authenticated' : 'not logged in';
    console.log(` ${marker} ${bold(name)} -> ${p.apiUrl} (${authStatus})`);
  }
}

export function runEnvUse(profile: string): void {
  try {
    const cfg = setActiveProfile(profile);
    console.log(success(`Switched active CLI profile to [${bold(cfg.profile)}] -> ${cfg.apiUrl}`));
    if (cfg.isProd) {
      console.log(warn('Targeting PRODUCTION environment. All remote commands will affect live data.'));
    }
  } catch (err: any) {
    console.error(error(err.message));
    process.exit(1);
  }
}
