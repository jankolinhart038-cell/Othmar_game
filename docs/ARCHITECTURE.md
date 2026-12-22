# Architecture

Othmar is a modular monolith built with Next.js App Router. All modules are deployed together while retaining clear internal boundaries.

## Layers

- **Presentation**: routes, layouts, forms and reusable UI components.
- **Application**: use cases, authentication checks, validation and persistence coordination.
- **Domain**: framework-independent game rules and calculations.
- **Infrastructure**: Prisma, database repositories, authentication, RNG and logging.

## Dependency direction

Presentation -> Application -> Domain. Infrastructure implements dependencies used by application and domain code. Domain code does not import Next.js, React or Prisma.

## Module structure

Features live in `src/features/<feature>/` with presentation, application, domain, infrastructure, contracts and tests folders when that code exists. A feature exposes public use cases through a small public interface; other features must not import internal implementation files.

## Data flow

External input reaches a route or server action, is validated with Zod, and is passed to an application service. The service coordinates domain logic and infrastructure. Mutations involving multiple records use Prisma transactions.

## Server/client boundary

The browser is untrusted. Authentication, prices, rewards, game calculations and persistence remain server-side. UI components must not import Prisma or expose session secrets.

## Testing

Vitest covers domain rules and application validation. React Testing Library is available for component behavior. Integration tests use an isolated PostgreSQL test database and must never target production.
