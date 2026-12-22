# Development Guidelines

## Coding standards

- Use strict TypeScript and explicit public types.
- Avoid `any`.
- Keep functions focused and components small.
- Validate external input with Zod.
- Use descriptive names and consistent feature-oriented folders.

## Module boundaries

Read the architecture before changing code. Feature-specific code stays in that feature. Cross-feature access goes through documented contracts. Do not import another feature's internal files or duplicate game rules.

## Database

Keep Prisma access in infrastructure and application repositories. Use explicit transactions for related mutations. Never reset production databases or run destructive schema synchronization against production.

## Errors and logging

Use typed application errors for expected failures. Log unexpected server errors once at their boundary. Do not return password hashes or session tokens to the browser.

## Testing

Add a focused test for every new domain rule or application use case. Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` before completion.
