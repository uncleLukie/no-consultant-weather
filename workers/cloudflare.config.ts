export default {
  worker: {
    name: 'ncw-api',
    compatibilityDate: '2026-12-01',
    entrypoint: './api.js',
    observability: {
      enabled: true,
    },
    env: {
      API_RATE_LIMITER: {
        type: 'rate-limit' as const,
        namespace: '1001',
        simple: { limit: 60, period: 60 as const },
      },
      GEOCODE_RATE_LIMITER: {
        type: 'rate-limit' as const,
        namespace: '1002',
        simple: { limit: 20, period: 60 as const },
      },
    },
    triggers: [
      {
        type: 'fetch' as const,
        pattern: 'ncw.unclelukie.com/api/*',
        zone: 'unclelukie.com',
      },
    ],
  },
};
