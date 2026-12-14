# framework-labs

Next.js 14 + Supabase starter with Auth, RLS, and CI/CD.

## Stack

- **Framework**: Next.js 14 (App Router, Server Actions)
- **Database**: Supabase (PostgreSQL + Auth + Storage)
- **Deployment**: Vercel
- **CI/CD**: GitHub Actions

## Quick Start

### 1. Prerequisites

- Node.js 20+
- GitHub account
- Vercel account (connect via GitHub)
- Supabase account (connect via GitHub)

### 2. Local Setup

```bash
# Clone and install
git clone https://github.com/YOUR_USERNAME/framework-labs.git
cd framework-labs
npm install

# Copy environment template
cp .env.example .env.local
```

Edit `.env.local` with your Supabase credentials:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
```

### 3. Supabase Setup

1. Create a project at [supabase.com](https://supabase.com)
2. Go to **Settings → API** and copy:
   - Project URL → `NEXT_PUBLIC_SUPABASE_URL`
   - anon/public key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
3. Go to **Settings → Database** and copy:
   - Connection string (for migrations)
4. Run migrations locally:
   ```bash
   npx supabase link --project-ref YOUR_PROJECT_REF
   npx supabase db push
   ```

### 4. Vercel Deployment

1. Import the repo in Vercel
2. Add Environment Variables in Vercel dashboard:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (from Supabase Settings → API)
3. Deploy

### 5. GitHub Actions Secrets

Add these in GitHub repo → Settings → Secrets → Actions:

| Secret | Source |
|--------|--------|
| `VERCEL_TOKEN` | Vercel Account Settings → Tokens |
| `VERCEL_ORG_ID` | `vercel inspect` or project settings |
| `VERCEL_PROJECT_ID` | `vercel inspect` or project settings |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase Settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase Settings → API |

## Project Structure

```
src/
├── app/                    # Next.js App Router
│   ├── globals.css         # CSS variables + base styles
│   ├── layout.tsx          # Root layout
│   └── page.tsx            # Home page with auth UI
├── lib/
│   └── supabase/
│       ├── client.ts       # Browser client (SSR-compatible)
│       ├── server.ts       # Server client (RSC + Server Actions)
│       └── admin.ts        # Service role client (admin ops)
├── middleware.ts           # Session refresh on every request
└── types/                  # Generated Supabase types (run `npm run db:types`)

supabase/
├── config.toml             # Local Supabase config
└── migrations/             # SQL migrations
```

## Auth Flow

- **Middleware** refreshes session on every request
- **Server Components** use `createClient()` from `server.ts`
- **Client Components** use `createClient()` from `client.ts`
- **Admin operations** use `createAdminClient()` from `admin.ts`

## Database

### Profiles Table

Extends `auth.users` with `full_name`, `avatar_url`. RLS policies ensure users only access their own data.

### Storage

`avatars` bucket with policies for user-scoped uploads.

## Commands

```bash
npm run dev          # Start dev server
npm run build        # Production build
npm run lint         # ESLint
npm run typecheck    # TypeScript check
npm run db:push      # Push migrations to Supabase
npm run db:pull      # Pull schema from Supabase
npm run db:reset     # Reset local DB
npm run db:types     # Generate TypeScript types
```

## Security Notes

- **Never** commit `.env.local` or service role keys
- Service role key only in Vercel Environment Variables
- RLS enabled on all tables
- Middleware validates session on every request
- Server Actions validate auth before mutations

## License

MIT