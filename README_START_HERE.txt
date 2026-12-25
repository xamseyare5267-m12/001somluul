================================================================================
SomLuul — FAST EVERYWHERE (local + production deploy)
================================================================================

DEFAULT: app never waits on Supabase for clicks/navigation/uploads.
Background sync keeps data durable without freezing the UI.

.env essentials:
  JWT_SECRET=...
  OWNER_USERNAME=...
  OWNER_PASSWORD=...
  OWNER_EMAIL=...
  SUPABASE_URL=...
  SUPABASE_SERVICE_ROLE_KEY=...
  SUPABASE_ANON_KEY=...
  SOFT_HYDRATION=1
  LOCAL_FAST=1
  STRICT_HYDRATION=0
  SCALE_MODE=0

Deploy (Vercel/etc): set the same env vars. Do NOT set STRICT_HYDRATION=1
unless you explicitly want every API call to wait on Postgres.

npm install
npm run dev          # local
npm run build && npm start   # production-like local

Browser once:
  localStorage.clear(); sessionStorage.clear(); location.reload();
================================================================================
