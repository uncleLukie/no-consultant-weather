# No-Consultant Weather — Tech Stack & Architecture

This document outlines the technical architecture for **No-Consultant Weather**, designed to run cleanly within Cloudflare's Free Tier with zero overage costs and strong protection against public abuse.

## Core Architecture
The application is a React SPA deployed on **Cloudflare Pages** (`ncw.unclelukie.com`) paired with a **Cloudflare Worker** API (`workers/api.js`, `ncw-api`) routed on the same origin (`ncw.unclelukie.com/api/*`).

### Frontend
- **Framework:** React 19
- **Language:** TypeScript 7
- **Build Tool:** Vite 8
- **Routing:** React Router 7
- **Styling:** Tailwind CSS v4 (`@tailwindcss/postcss`)

### Backend & Edge Infrastructure (Cloudflare Free Tier)
- **Worker API (`workers/api.js`)**:
  - `GET /api/radar/:productId` — Fetches & parses BoM `reg.bom.gov.au` loop frames (strict `/^IDR\d{2,3}[1234I]$/` validation, 2-minute edge cache).
  - `GET /api/weather?lat&lng[&name&state]` — Fetches localized current weather & 7-day forecast from Open-Meteo (Australian bounding box validation, 0.05° grid snapping, 10-minute edge cache).
  - `GET /api/location` — Instant zero-cost IP geolocation via Cloudflare `request.cf` (`private, no-store`).
  - `GET /api/geocode?q` — Australian suburb search via Open-Meteo Geocoding (population-sorted, 24-hour edge cache) and 4-digit AU postcode lookup via Nominatim (7-day edge cache).
  - `GET /api/health` & `GET /health` — Health check.
- **Abuse Prevention & Free-Tier Safeguards**:
  - Same-origin custom domain routing (`ncw.unclelukie.com/api/*`) activates Cloudflare's `caches.default` Edge Cache at every PoP.
  - Native Cloudflare Workers Rate Limiting bindings (`API_RATE_LIMITER`: 60 req/min/IP, `GEOCODE_RATE_LIMITER`: 20 req/min/IP) + Zone WAF rate-limiting rule.
  - Strict CORS origin allowlist (`ncw.unclelukie.com`, `*.no-consultant-weather.pages.dev`, `localhost`), `GET`/`OPTIONS`-only method enforcement, and 8s upstream fetch timeouts.
- **Local Dev Parity (`server/index.js`)**: Express 5 server mirroring all Worker endpoints for local development.

### Testing Strategy
- **Test Runner:** Vitest 5 with `@vitest/coverage-v8`
- **Frontend Tests:** React Testing Library, Happy DOM, MSW 3
- **Worker & Server Tests:** Direct Worker fetch tests (`workers/api.test.js`) and Supertest Express tests (`server/index.test.js`)
