import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface HandrailCliConfig {
  apiUrl: string;
  token?: string;
  email?: string;
  org?: string;
}

export function getConfigPath(): string {
  const dir = process.env.HANDRAIL_CONFIG_DIR || path.join(os.homedir(), '.handrail');
  return path.join(dir, 'config.json');
}

export function loadCliConfig(): HandrailCliConfig {
  const configPath = getConfigPath();
  let fileConfig: Partial<HandrailCliConfig> = {};

  if (fs.existsSync(configPath)) {
    try {
      fileConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as Partial<HandrailCliConfig>;
    } catch {
      fileConfig = {};
    }
  }

  return {
    apiUrl: (process.env.HANDRAIL_API_URL || fileConfig.apiUrl || 'http://localhost:4000').replace(/\/+$/, ''),
    token: process.env.HANDRAIL_TOKEN || fileConfig.token,
    email: fileConfig.email,
    org: process.env.HANDRAIL_GITHUB_ORG || fileConfig.org,
  };
}

export function saveCliConfig(updates: Partial<HandrailCliConfig>): HandrailCliConfig {
  const existing = loadCliConfig();
  const next: HandrailCliConfig = {
    ...existing,
    ...updates,
    apiUrl: (updates.apiUrl || existing.apiUrl || 'http://localhost:4000').replace(/\/+$/, ''),
  };

  const configPath = getConfigPath();
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify(next, null, 2) + '\n', {
    encoding: 'utf-8',
    mode: 0o600,
  });
  return next;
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
    requireAuth?: boolean;
  } = {},
): Promise<T> {
  const cfg = loadCliConfig();
  const baseUrl = (options.apiUrl || cfg.apiUrl).replace(/\/+$/, '');
  const token = options.token ?? cfg.token;

  if (options.requireAuth !== false && !token) {
    throw new Error(
      `Not authenticated. Run 'handrail-author login' or set HANDRAIL_TOKEN first.`,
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
