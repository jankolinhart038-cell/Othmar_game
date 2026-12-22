# Othmar

Dark fantasy RPG foundation built with Next.js, TypeScript, Tailwind CSS, Prisma and PostgreSQL.

## Local setup

1. Copy `.env.example` to `.env.local`.
2. Set `DATABASE_URL`, `DIRECT_URL` and `SESSION_SECRET` for your external PostgreSQL deployment.
3. Run `npm install`.
4. Run `npx prisma migrate dev`.
5. Run `npm run dev`.

Prisma is provider-neutral and is not tied to Prisma Postgres. Database migrations are never executed automatically during application build.

When `DATABASE_URL` is not configured, local development automatically uses an in-memory authentication store so the interface can be exercised without a database. This mode is not persistent and must not be used in production.

## Validation

```powers
npm run typecheck
npm run lint
npm test
npm run build
```
