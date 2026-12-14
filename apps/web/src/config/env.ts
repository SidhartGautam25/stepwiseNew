import { z } from 'zod';

const runtimeConfigSchema = z.object({
  NEXT_PUBLIC_API_URL: z.string().url().default('http://localhost:4000'),
  API_INTERNAL_URL: z.string().url().default('http://localhost:4000'),
  AUTH_ACCESS_COOKIE_NAME: z.string().default('hr_at'),
  NEXT_PUBLIC_APP_URL: z.string().url().default('http://localhost:3000'),
  NEXT_PUBLIC_RAZORPAY_KEY_ID: z.string().default(''),
});

export type HandrailRuntimeConfig = z.infer<typeof runtimeConfigSchema>;

export interface PublicRuntimeConfig {
  NEXT_PUBLIC_API_URL: string;
  NEXT_PUBLIC_APP_URL: string;
  NEXT_PUBLIC_RAZORPAY_KEY_ID: string;
}

declare global {
  interface Window {
    __HANDRAIL_RUNTIME_CONFIG__?: Partial<PublicRuntimeConfig>;
  }
}

/**
 * Reads public domain/key overrides on the Next.js server at request time
 * using dynamic indexing so Next.js does not freeze build-time defaults.
 */
export function getServerPublicRuntimeConfig(): PublicRuntimeConfig {
  const pEnv = process.env as Record<string, string | undefined>;
  return {
    NEXT_PUBLIC_API_URL:
      pEnv['API_PUBLIC_URL'] ||
      pEnv['NEXT_PUBLIC_API_URL'] ||
      'http://localhost:4000',
    NEXT_PUBLIC_APP_URL:
      pEnv['APP_PUBLIC_URL'] ||
      pEnv['FRONTEND_URL'] ||
      pEnv['NEXT_PUBLIC_APP_URL'] ||
      'http://localhost:3000',
    NEXT_PUBLIC_RAZORPAY_KEY_ID: pEnv['NEXT_PUBLIC_RAZORPAY_KEY_ID'] || '',
  };
}

export function getRuntimeEnv(): HandrailRuntimeConfig {
  if (typeof window !== 'undefined') {
    const injected = window.__HANDRAIL_RUNTIME_CONFIG__;
    const apiUrl =
      injected?.NEXT_PUBLIC_API_URL ||
      process.env.NEXT_PUBLIC_API_URL ||
      'http://localhost:4000';
    const appUrl =
      injected?.NEXT_PUBLIC_APP_URL ||
      process.env.NEXT_PUBLIC_APP_URL ||
      window.location.origin ||
      'http://localhost:3000';

    return runtimeConfigSchema.parse({
      NEXT_PUBLIC_API_URL: apiUrl,
      API_INTERNAL_URL: apiUrl,
      AUTH_ACCESS_COOKIE_NAME:
        process.env.NODE_ENV === 'production' ? '__Secure-hr_at' : 'hr_at',
      NEXT_PUBLIC_APP_URL: appUrl,
      NEXT_PUBLIC_RAZORPAY_KEY_ID:
        injected?.NEXT_PUBLIC_RAZORPAY_KEY_ID ??
        process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ??
        '',
    });
  }

  const pEnv = process.env as Record<string, string | undefined>;
  const serverPublic = getServerPublicRuntimeConfig();

  return runtimeConfigSchema.parse({
    NEXT_PUBLIC_API_URL: serverPublic.NEXT_PUBLIC_API_URL,
    API_INTERNAL_URL:
      pEnv['API_INTERNAL_URL'] ||
      serverPublic.NEXT_PUBLIC_API_URL ||
      'http://localhost:4000',
    AUTH_ACCESS_COOKIE_NAME:
      pEnv['AUTH_ACCESS_COOKIE_NAME'] ||
      (pEnv['NODE_ENV'] === 'production' ? '__Secure-hr_at' : 'hr_at'),
    NEXT_PUBLIC_APP_URL: serverPublic.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_RAZORPAY_KEY_ID: serverPublic.NEXT_PUBLIC_RAZORPAY_KEY_ID,
  });
}

export const env: HandrailRuntimeConfig = {
  get NEXT_PUBLIC_API_URL() {
    return getRuntimeEnv().NEXT_PUBLIC_API_URL;
  },
  get API_INTERNAL_URL() {
    return getRuntimeEnv().API_INTERNAL_URL;
  },
  get AUTH_ACCESS_COOKIE_NAME() {
    return getRuntimeEnv().AUTH_ACCESS_COOKIE_NAME;
  },
  get NEXT_PUBLIC_APP_URL() {
    return getRuntimeEnv().NEXT_PUBLIC_APP_URL;
  },
  get NEXT_PUBLIC_RAZORPAY_KEY_ID() {
    return getRuntimeEnv().NEXT_PUBLIC_RAZORPAY_KEY_ID;
  },
};
