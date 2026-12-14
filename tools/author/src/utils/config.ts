import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface ProfileConfig {
  apiUrl: string;
  token?: string;
  email?: string;
  org?: string;
}

export interface StoredCliConfig {
  activeProfile: string;
  profiles: Record<string, ProfileConfig>;
}

export interface ResolvedCliConfig extends ProfileConfig {
  profile: string;
  isProd: boolean;
}

export function getConfigPath(): string {
  const dir = process.env.HANDRAIL_CONFIG_DIR || path.join(os.homedir(), '.handrail');
  return path.join(dir, 'config.json');
}

export function isProductionTarget(profile: string, apiUrl: string): boolean {
  const lower = profile.toLowerCase();
  if (lower === 'prod' || lower === 'production') return true;
  if (lower === 'dev' || lower === 'development' || lower === 'local') return false;
  return !apiUrl.includes('localhost') && !apiUrl.includes('127.0.0.1');
}

export function readStoredConfig(): StoredCliConfig {
  const configPath = getConfigPath();
  if (!fs.existsSync(configPath)) {
    return {
      activeProfile: 'dev',
      profiles: {
        dev: { apiUrl: 'http://localhost:4000' },
      },
    };
  }

  try {
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as any;
    if (raw && typeof raw === 'object' && raw.profiles) {
      return {
        activeProfile: raw.activeProfile || 'dev',
        profiles: raw.profiles,
      };
    }

    // Migrate legacy single-profile config into profiles.dev
    return {
      activeProfile: 'dev',
      profiles: {
        dev: {
          apiUrl: (raw?.apiUrl || 'http://localhost:4000').replace(/\/+$/, ''),
          token: raw?.token,
          email: raw?.email,
          org: raw?.org,
        },
      },
    };
  } catch {
    return {
      activeProfile: 'dev',
      profiles: {
        dev: { apiUrl: 'http://localhost:4000' },
      },
    };
  }
}

export function writeStoredConfig(stored: StoredCliConfig): void {
  const configPath = getConfigPath();
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify(stored, null, 2) + '\n', {
    encoding: 'utf-8',
    mode: 0o600,
  });
}

export function loadCliConfig(profileOverride?: string): ResolvedCliConfig {
  const stored = readStoredConfig();
  const profile =
    profileOverride || process.env.HANDRAIL_ENV || stored.activeProfile || 'dev';
  const entry = stored.profiles[profile] || {
    apiUrl: profile === 'prod' ? '' : 'http://localhost:4000',
  };

  const apiUrl = (process.env.HANDRAIL_API_URL || entry.apiUrl || 'http://localhost:4000').replace(
    /\/+$/,
    '',
  );

  return {
    profile,
    apiUrl,
    token: process.env.HANDRAIL_TOKEN || entry.token,
    email: entry.email,
    org: process.env.HANDRAIL_GITHUB_ORG || entry.org,
    isProd: isProductionTarget(profile, apiUrl),
  };
}

export function saveCliConfig(
  updates: Partial<ProfileConfig>,
  profileOverride?: string,
  setActive = true,
): ResolvedCliConfig {
  const stored = readStoredConfig();
  const profile =
    profileOverride || process.env.HANDRAIL_ENV || stored.activeProfile || 'dev';
  const existing = stored.profiles[profile] || { apiUrl: 'http://localhost:4000' };

  const nextEntry: ProfileConfig = {
    ...existing,
    ...updates,
    apiUrl: (updates.apiUrl || existing.apiUrl || 'http://localhost:4000').replace(/\/+$/, ''),
  };

  stored.profiles[profile] = nextEntry;
  if (setActive) {
    stored.activeProfile = profile;
  }
  writeStoredConfig(stored);

  return {
    profile,
    ...nextEntry,
    isProd: isProductionTarget(profile, nextEntry.apiUrl),
  };
}

export function setActiveProfile(profile: string): ResolvedCliConfig {
  const stored = readStoredConfig();
  if (!stored.profiles[profile]) {
    throw new Error(
      `Profile '${profile}' is not configured yet. Run 'handrail-author login --env ${profile} --api-url <url>' first.`,
    );
  }
  stored.activeProfile = profile;
  writeStoredConfig(stored);
  return loadCliConfig(profile);
}

export class CliHttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly body?: unknown,
  ) {
    super(message);
  }
}

export async function apiRequest<T>(
  endpoint: string,
  options: {
    method?: string;
    body?: unknown;
    apiUrl?: string;
    token?: string;
    env?: string;
    requireAuth?: boolean;
  } = {},
): Promise<T> {
  const cfg = loadCliConfig(options.env);
  const baseUrl = (options.apiUrl || cfg.apiUrl).replace(/\/+$/, '');
  const token = options.token ?? cfg.token;

  if (options.requireAuth !== false && !token) {
    throw new Error(
      `Not authenticated for profile '${cfg.profile}' (${baseUrl}). Run 'handrail-author login --env ${cfg.profile}' or set HANDRAIL_TOKEN.`,
    );
  }

  const cleanPath = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${baseUrl}${cleanPath}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let parsed: any = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }

  if (!res.ok) {
    const msg =
      (parsed && typeof parsed === 'object' && (parsed.message || parsed.error)) ||
      `HTTP ${res.status} ${res.statusText}`;
    throw new CliHttpError(res.status, Array.isArray(msg) ? msg.join(', ') : String(msg), parsed);
  }

  return parsed as T;
}
