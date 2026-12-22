# Database Design

The initial schema uses PostgreSQL through Prisma. The initial entities are `User`, `Character`, and `Role`.

The provider is intentionally not coupled to a Prisma-specific hosted database. Configure `DATABASE_URL` and, when required by the provider, `DIRECT_URL` for a standard PostgreSQL deployment.

`User` owns accounts and characters. `Character` belongs to one user. Future reusable item definitions and owned item instances will be separate entities.

Use foreign keys, unique constraints, indexes and integer minor units for currency. Schema changes require versioned Prisma migrations.

## Environments

Development, Preview and Production use separate environment variables and databases. Preview deployments must never use the production database. Migrations require a direct connection where the provider requires it.

## Operations

Prisma Migrate applies versioned migrations. Never run reset, destructive database synchronization or automatic production seeds. Database connectivity is never assumed at build time.
