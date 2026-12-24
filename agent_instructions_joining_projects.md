# Othmar – Core Development Principle

The current repository (`C:\Games\New Game`) is the authoritative project.

Its existing architecture, domain logic, business rules, API contracts, database model, persistence mechanisms, and tested behavior are considered established and must be preserved.

The legacy repository (`C:\Games\Othmar`) is strictly a reference for:
- UI and visual design
- UX patterns and workflows
- graphical assets
- missing features and gameplay concepts

## Non-negotiable rules

1. Never replace or redesign existing new-project logic just because the legacy implementation differs.
2. Never copy legacy database schemas, migrations, repositories, services, or business logic into the new project.
3. Prefer additive changes: new components, adapters, presentation layers, and isolated feature extensions.
4. Preserve existing API contracts and domain behavior unless a specific defect is demonstrated and explicitly approved for correction.
5. Before modifying an existing feature, identify its current behavior, dependencies, and tests.
6. After modification, run relevant regression tests and verify that unrelated features remain unaffected.
7. Do not combine unrelated refactors with feature implementation.
8. Do not remove existing functionality or simplify business rules without explicit approval.
9. If a requested improvement appears to require changing established domain logic or database contracts, stop and explain the reason, risks, and alternatives before implementation.
10. Treat existing uncommitted changes as user work. Never overwrite or discard them.

**Priority:** Preserve the new project's correctness first. Improve its functionality and presentation without destabilizing what already works.