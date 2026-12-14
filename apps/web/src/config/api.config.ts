import { getRuntimeEnv } from './env';

export const API_CONFIG = {
  get baseUrl() {
    return getRuntimeEnv().NEXT_PUBLIC_API_URL;
  },
  endpoints: {
    me: '/v1/me',
    workshops: '/v1/workshops',
    workshopOverview: (slug: string) => `/v1/workshops/${slug}`,
    stepDetail: (workshopSlug: string, stepSlug: string, level?: string) =>
      `/v1/workshops/${workshopSlug}/steps/${stepSlug}${level ? `?level=${level}` : ''}`,
    enroll: (slug: string) => `/v1/workshops/${slug}/enroll`,
    workshopProgress: (slug: string) => `/v1/workshops/${slug}/progress`,
    allProgress: '/v1/progress',
    starterInfo: (slug: string, language: string) =>
      `/v1/workshops/${slug}/starter?language=${encodeURIComponent(language)}`,
    createPaymentOrder: '/v1/payments/orders',
    verifyPayment: '/v1/payments/verify',
    paymentHistory: '/v1/payments/history',
    realtimeEvents: '/v1/realtime/events',
    healthGateway: '/health',
  },
  headers: {
    correlationId: 'x-correlation-id',
    authorization: 'Authorization',
  },
  timeoutMs: 15000,
} as const;
