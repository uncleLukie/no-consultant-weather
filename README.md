# No-Consultant Weather

built this because the new Australian Bureau of Meteorology (BoM) website redesign was a nightmare. this is just a fast, minimal, alternative that i personally prefer.

no clutter. no consultants. just you and the radar.

<img width="1011" height="669" alt="image" src="https://github.com/user-attachments/assets/4ae0ed14-b957-4a59-9bda-846ec4ff10ba" />

## features
- **smart location & radar pin**: asks cleanly for GPS location, searches any Australian suburb or postcode, and falls back smartly to Cloudflare edge IP geolocation or browser timezone — plus renders a calibrated pin showing exactly where you are on the radar map
- **localised weather & 7-day forecast**: current conditions, feels-like, daily high/low, UV, wind, and a collapsible 7-day forecast based on *your* actual location (not just the radar tower), powered by Open-Meteo
- **always fresh**: BoM radar loops auto-play and refresh every 5 minutes (64/128/256/512 km + Doppler wind where supported)
- **resilient & free-tier hardened**: multi-layer Cloudflare Edge caching, 0.05° weather grid snapping, native Workers rate limiting, strict CORS allowlist, and Australian region validation
- **coverage**: all 64 Australian radar locations included

## the stack
- **ui**: Vite 8, React 19, TypeScript 7, Tailwind CSS v4, React Router 7
- **production api**: Cloudflare Worker (`workers/api.js`) routed on `ncw.unclelukie.com/api/*` (BoM radar loops, Open-Meteo weather & geocoding, Cloudflare `request.cf` IP geolocation)
- **local dev api**: Express 5 (`server/index.js`) with full feature parity

## run it locally
you'll need Node.js 22+. install dependencies for both root folder and server folder first:
```bash
npm install
cd server && npm install
```

then fire up both environments:

#### terminal 1 (backend proxy):
```bash
cd server && npm run dev
```
runs on `http://localhost:3001` (or run `npm run worker:dev` for the Cloudflare Worker on `http://localhost:8787`)

#### terminal 2 (frontend):
```bash
npm run dev
```
runs on `http://localhost:5173`

## deployment
- **frontend**: Cloudflare Pages (`ncw.unclelukie.com`, auto-deploys from `main`)
- **api worker**: Cloudflare Workers (`ncw-api`, routed on `ncw.unclelukie.com/api/*`)

## tests
comprehensive Vitest + React Testing Library + MSW + Supertest suite covering frontend, Cloudflare Worker, and Express server:
```bash
npm run test:coverage
cd server && npm run test:coverage
```

## license
MIT, just do whatever you want. it's data served to the australian public anyway.
