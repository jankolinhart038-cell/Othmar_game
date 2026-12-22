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

## Production authentication

Session cookies are signed with `SESSION_SECRET`. Set this variable in the Vercel **Production** environment before deploying; the value must contain at least 32 characters and should be generated from cryptographically secure randomness. Set a separate secret for **Preview** if authentication is used on preview deployments. Do not expose it with a `NEXT_PUBLIC_` prefix or commit it to the repository.

The secret must remain stable across function instances and deployments. Rotating it invalidates existing sessions. Production authentication never falls back to in-memory demo users when database or session configuration is missing.

## Validation

```powers
npm run typecheck
npm run lint
npm test
npm run build
```
