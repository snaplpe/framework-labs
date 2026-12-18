# framework-labs

Architecture Simulation Platform — Next.js 14 + Supabase + Vercel

## Features

### Core Platform
- **Project Management**: Create, version, duplicate, export/import projects
- **Simulation Engine**: Queue-based async simulations with cost tracking
- **Scenario Builder**: Seismic, fire, flood, wind, blast, custom scenarios
- **Results Visualization**: Stress heatmaps, displacement fields, pass/fail analysis
- **Real-time Collaboration**: Yjs-based collaborative editing (planned)

### Security & Auth
- **MFA**: TOTP (Google Authenticator/Authy) + WebAuthn/passkeys
- **Session Management**: Device tracking, revocation, concurrency limits
- **API Keys**: Scoped, rotatable, with spend caps
- **Audit Logging**: Immutable 7-year retention
- **Rate Limiting**: Per-IP, per-user, per-endpoint
- **Cookie Security**: HttpOnly, Secure, SameSite=Strict, rotating refresh tokens

### Teams & Billing
- **Team Workspaces**: Role-based access (Owner/Admin/Engineer/View)
- **Invitations**: Expiring tokens, approval workflows
- **Share Links**: Time-limited, permissioned, revocable
- **Stripe Billing**: Tiered plans, metered usage, portal

### Infrastructure
- **Supabase**: Postgres + Auth + Storage + Realtime
- **Vercel**: Edge deployment, preview deployments
- **GitHub Actions**: CI/CD with preview/production
- **Upstash Redis**: Rate limiting, queues, idempotency
- **Modal**: GPU simulation workers (off Vercel)

## Quick Start

### Prerequisites
- Node.js 20+
- GitHub account
- Vercel account (connect via GitHub)
- Supabase account (connect via GitHub)

### 1. Clone & Install
```bash
git clone https://github.com/VeryCoolChip/framework-labs.git
cd framework-labs
npm install
```

### 2. Environment Setup
```bash
cp .env.example .env.local
```

Edit `.env.local` with your Supabase credentials from **Settings → API**:
- `NEXT_PUBLIC_SUPABASE_URL` = Project URL
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` = anon public key
- `SUPABASE_SERVICE_ROLE_KEY` = service_role secret (server only!)

### 3. Supabase Setup
```bash
# Link to your Supabase project
npx supabase link --project-ref YOUR_PROJECT_REF

# Push migrations
npx supabase db push
```

Or manually run migrations in Supabase Dashboard → SQL Editor:
1. `supabase/migrations/20240101000000_initial_schema.sql`
2. `supabase/migrations/20240101000001_security_foundation.sql`
3. `supabase/migrations/20240101000002_profiles_security.sql`

### 4. Storage Buckets
Create in Supabase Dashboard → Storage:
- `avatars` (public, 5MB, images)
- `project-files` (private, 100MB, JSON/IFC/STEP)
- `exports` (private, 50MB, PDF/CSV/ZIP)

### 5. Vercel Deployment
1. Import repo in Vercel → **Add New Project**
2. Add Environment Variables in Vercel Dashboard:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
2. Deploy

### 5. GitHub Actions Secrets
Add in GitHub → Settings → Secrets → Actions:
| Secret | Value |
|--------|-------|
| `VERCEL_TOKEN` | Vercel Account → Tokens |
| `VERCEL_ORG_ID` | `vercel inspect` output |
| `VERCEL_PROJECT_ID` | `vercel inspect` output |
| `NEXT_PUBLIC_SUPABASE_URL` | Same as Vercel |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Same as Vercel |

### 6. Optional Services
- **Upstash Redis**: For rate limiting (add `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`)
- **Stripe**: For billing (add keys + webhook)
- **Modal**: For GPU simulations (add token)

## Development

```bash
npm run dev          # Start dev server (localhost:3000)
npm run build        # Production build
npm run lint         # ESLint
npm run typecheck    # TypeScript check
npm run db:push      # Push migrations to Supabase
npm run db:types     # Generate TypeScript types
npm run test:lab     # Physics and stress checks for the 3D Lab (Node 22.18+)
```

## 3D Lab (Create)

`/create` is the 3D Lab: drag real building parts onto a platform, with live rigid-body physics
(Rapier) and a beam-theory solver that shows bending, shear and tension, deflection, buckling,
yielding and fracture. The catalogue has 120 parts in four tabs (building, structure, sheets, loads); each can be resized from
its gear button before it is dragged out. The parts panel is docked beside the scene and the
divider between them drags. Parts can be fixed to each other (Attach): the fixing carries force until it is overloaded, then lets go.
Freeze (Z) holds everything in place while you build. Simulate runs an earthquake, hurricane-force wind, a storm, a tornado, a flood, a fire, car crashes or a surprise on whatever is in the scene; Reset scene puts back what stood before it, and Restart project (after asking) starts again (`engine/hazards.ts` for the physics, `engine/effects.ts` for how it looks). A single-storey house with a pitched tiled roof, built from 61 catalogue parts (`engine/prebuilt.ts`), stands beside the platform and can be dragged in again from the Prebuilt tab. It runs entirely in the browser and is open without signing in while it is being built;
the start page has a "Testing" shortcut to it.

- `src/components/lab/engine/parts.ts`: the catalogue: materials, cross-sections (generated), parts.
- `src/components/lab/engine/sim.ts`: physics and stress. No DOM, runs headless under Node.
- `src/components/lab/engine/view.ts`: renderer, part meshes, dragging and rotating.
- `src/components/lab/Lab.tsx`, `lab.css`: the panels around the scene.
- `public/textures/lab/`: material maps.
- `tools/lab/`: how the assets and numbers were made. See `tools/lab/README.md`.

## Project Structure

```
src/
├── app/                    # Next.js App Router
│   ├── auth/               # Auth routes (login, signup, MFA, etc.)
│   ├── create/             # 3D Lab (public while in testing)
│   ├── dashboard/          # Protected dashboard
│   ├── projects/           # Project CRUD
│   ├── simulations/        # Simulation routes
│   ├── teams/              # Team management
│   ├── auth/               # Auth API routes
│   └── api/                # Other API routes
├── components/
│   ├── auth/               # Auth components (forms, MFA, sessions)
│   ├── lab/                # 3D Lab: physics engine, renderer, UI
│   └── projects/           # Project components (dashboard, detail)
├── lib/
│   ├── auth/               # Auth utilities (client, server, actions)
│   ├── supabase/           # Supabase clients (client, server, admin)
│   └── db/                 # Database utilities (audit, rate limit)
└── middleware.ts           # Rate limiting, security headers

supabase/
├── config.toml             # Local Supabase config
└── migrations/             # SQL migrations
```

## Security Checklist (Launch)

- [ ] CSP tested with WASM/WebWorker
- [ ] All auth cookies: `HttpOnly; Secure; SameSite=Strict`
- [ ] Refresh token rotation + reuse detection
- [ ] Rate limiting on `/auth/*`, `/api/simulations/*`
- [ ] CSP `report-uri` to Sentry
- [ ] HSTS preload submitted
- [ ] `security.txt` + PGP key published
- [ ] Cookie banner blocks non-necessary until consent
- [ ] Terms/Privacy/Cookie pages accessible
- [ ] DPA downloadable for B2B
- [ ] Audit log covers all sensitive actions
- [ ] RLS enabled on every table
- [ ] Service role key only in Vercel env
- [ ] Stripe webhook signature verification
- [ ] Backup/restore tested (PITR)
- [ ] Incident response runbook written

## Architecture Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| State sync | Supabase Realtime + Yjs | Built-in, scales |
| Simulation compute | Modal GPU workers | Off Vercel, cost-effective |
| Version control | Postgres temporal tables | Native, simple |
| Encryption | Client-side (Web Crypto) for Pro+ | Zero-knowledge |
| Monorepo | Single Next.js app | Simplicity |
| Components | shadcn/ui + Radix | Accessible, customizable |
| Forms | React Hook Form + Zod | Type-safe |

## License

MIT