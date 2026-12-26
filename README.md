# Othmar

Dark fantasy RPG foundation built with Next.js, TypeScript, Tailwind CSS, Prisma and PostgreSQL.

## Local development

The local setup uses a separate PostgreSQL 17 cluster owned by the current Windows user. It listens only on `127.0.0.1:5433`, in `%LOCALAPPDATA%\Othmar\PostgreSQL\17\data`, and does not change or stop the existing PostgreSQL Windows service.

Run these commands from PowerShell in the repository root:

```powershell
.\scripts\setup-local-postgres.ps1
npm run prisma:migrate
npm run prisma:seed
npm run dev
```

The setup script requires PostgreSQL 17 binaries under `C:\Program Files\PostgreSQL\17\bin`, creates separate `othmar_dev` and `othmar_test` databases, enables SCRAM-SHA-256, and generates local-only credentials. It writes them to ignored `.env.local`, `.env.test.local` and `.env.pgcluster.local` files without printing secrets. It removes production URL aliases and the Vercel OIDC token from the ignored root `.env`; Vercel project settings are not changed.

`npm run dev`, `npm start`, `npm run prisma:migrate` and `npm run prisma:seed` validate the target before starting. They require the exact local development database on port 5433; production and any remote host are rejected. Vercel's platform-managed runtime is unchanged. Integration tests load `.env.test.local` when `TEST_DATABASE_URL` is not already set, validate the test database target, apply migrations to `othmar_test`, then run the integration suite. `npm test` and `npm run test:watch` exclude integration tests.

Prisma 6.19.1 loads the repository's `prisma.config.ts` for direct CLI invocations too. Database CLI operations, including URL-override flags, are restricted to `othmar_dev` or `othmar_test` on `127.0.0.1:5433`. Prefer the guarded npm scripts. Do not override the config with `--config` or invoke Prisma's engine binaries directly. Prisma migrations are not run automatically during build or startup.

`npm run build` explicitly generates Prisma Client from `prisma/schema.prisma` before running the Next.js production build. Client generation uses the local Prisma CLI and does not connect to a database. Keep `prisma` and `@prisma/client` on the same pinned version.
The project requests Node.js 22.x through `engines.node` so Vercel builds use a supported, consistent runtime instead of the platform default.

### Local PostgreSQL recovery

Check the isolated cluster:

```powershell
$pgBin = 'C:\Program Files\PostgreSQL\17\bin'
$data = Join-Path $env:LOCALAPPDATA 'Othmar\PostgreSQL\17\data'
& "$pgBin\pg_ctl.exe" -D $data status
```

Start only the isolated port-5433 cluster:

```powershell
$pgBin = 'C:\Program Files\PostgreSQL\17\bin'
$data = Join-Path $env:LOCALAPPDATA 'Othmar\PostgreSQL\17\data'
$log = Join-Path $env:LOCALAPPDATA 'Othmar\PostgreSQL\17\postgres.log'
& "$pgBin\pg_ctl.exe" -D $data -l $log -o '-h 127.0.0.1 -p 5433' -w start
```

Stop only the isolated port-5433 cluster:

```powershell
$pgBin = 'C:\Program Files\PostgreSQL\17\bin'
$data = Join-Path $env:LOCALAPPDATA 'Othmar\PostgreSQL\17\data'
& "$pgBin\pg_ctl.exe" -D $data -m fast stop
```

The setup script refuses to overwrite an existing data directory or local credential files. If the cluster or its admin credential is lost, preserve the data directory and recover it deliberately; do not rerun `initdb`, reset the database, or remove the directory as a shortcut. Keep the existing PostgreSQL service on port 5432 and all Vercel production settings separate.

## Production authentication

Session cookies are signed with `SESSION_SECRET`. Set this variable in the Vercel **Production** environment before deploying; the value must contain at least 32 characters and should be generated from cryptographically secure randomness. Set a separate secret for **Preview** if authentication is used on preview deployments. Do not expose it with a `NEXT_PUBLIC_` prefix or commit it to the repository.

The secret must remain stable across function instances and deployments. Rotating it invalidates existing sessions. Production authentication and database-backed features never select demo persistence when production configuration is missing.

## Production activity scheduler

Vercel Cron is not configured. To keep expedition activity processing running in production, configure cron-job.org or another external scheduler to call this endpoint every minute:

- URL: `https://<production-domain>/api/internal/activities/resolve`
- Method: `GET`
- Header: `Authorization: Bearer <CRON_SECRET>`

Set `CRON_SECRET` in the Vercel project's **Production Environment Variables** and use that value as the scheduler's bearer token. The endpoint rejects missing or incorrect tokens; player-triggered catch-up remains available if the external scheduler is delayed or not yet configured.

## Validation

```powershell
npm run typecheck
npm run lint
npm test
npm run test:integration
npm run build
```
