/**
 * Resolves the API base URL across development, test, preview, and production.
 *
 * - Explicit VITE_API_URL always wins (used for Cloudflare Pages previews or custom endpoints).
 * - Production builds default to same-origin ('') so `/api/*` hits the Cloudflare Worker
 *   route directly on `ncw.unclelukie.com/api/*` (enabling edge caching and zero CORS preflight).
 * - Development and tests default to `http://localhost:3001`.
 */
export function getApiBaseUrl(): string {
  const envUrl = import.meta.env.VITE_API_URL;
  if (envUrl !== undefined && envUrl !== '') {
    return envUrl.replace(/\/+$/, '');
  }
  if (import.meta.env.PROD) {
    return '';
  }
  return 'http://localhost:3001';
}
