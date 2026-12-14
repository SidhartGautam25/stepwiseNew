import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { success, error, info, bold } from '../utils/format.js';
import { apiRequest, getConfigPath, loadCliConfig, saveCliConfig } from '../utils/config.js';

export interface LoginOptions {
  apiUrl?: string;
  email?: string;
  password?: string;
  token?: string;
  org?: string;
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
  const current = loadCliConfig();
  const apiUrl = (options.apiUrl || current.apiUrl || 'http://localhost:4000').replace(/\/+$/, '');

  if (options.token) {
    saveCliConfig({
      apiUrl,
      token: options.token.trim(),
      ...(options.org ? { org: options.org } : {}),
    });
    console.log(success(`Saved API token for ${bold(apiUrl)} to ${getConfigPath()}`));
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
      requireAuth: false,
      body: { email, password },
    });

    const token = result.session?.accessToken || result.accessToken;
    if (!token) {
      console.error(error('Login response did not include an access token.'));
      process.exit(1);
    }

    saveCliConfig({
      apiUrl,
      token,
      email: result.user?.email || email,
      ...(options.org ? { org: options.org } : {}),
    });

    const roles = result.user?.roles?.join(', ') || 'unknown';
    console.log(success(`Logged in as ${bold(result.user?.email || email)} (roles: ${roles})`));
    console.log(info(`Config saved to ${getConfigPath()}`));
  } catch (err: any) {
    console.error(error(`Login failed: ${err.message}`));
    process.exit(1);
  }
}

export async function runWhoami(): Promise<void> {
  const cfg = loadCliConfig();
  if (!cfg.token) {
    console.log(info(`Not logged in. Target API: ${cfg.apiUrl}`));
    console.log(info(`Run 'handrail-author login' to authenticate.`));
    return;
  }

  try {
    const me = await apiRequest<{ id: string; email: string; roles?: string[] }>('/v1/auth/me');
    console.log(success(`Authenticated against ${bold(cfg.apiUrl)}`));
    console.log(`  Email : ${me.email}`);
    console.log(`  User  : ${me.id}`);
    console.log(`  Roles : ${me.roles?.join(', ') || 'learner'}`);
    if (cfg.org) console.log(`  Org   : ${cfg.org}`);
  } catch (err: any) {
    console.error(error(`Session check failed (${cfg.apiUrl}): ${err.message}`));
    process.exit(1);
  }
}
