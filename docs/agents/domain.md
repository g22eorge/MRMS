# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

This repo is **single-context**: one glossary at `GLOSSARY.md` (created when the first term is resolved), and ADRs in `docs/decisions/`, which already holds `ADR-001` to `ADR-004`. Name new ADRs the same way: `docs/decisions/ADR-NNN-short-title.md`.

## Before exploring, read these

- **`GLOSSARY.md`** at the repo root, once it exists.
- **`docs/decisions/`**: read ADRs that touch the area you're about to work in.
- **`AGENTS.md`**: the runbook. Its security invariants, tenant rules and verification steps apply to every skill and override it where they disagree.

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill (reached through the grilling flows, `/triage`, `/wayfinder`, and `/improve-architecture`, or directly) creates them lazily when terms or decisions actually get resolved.

## File structure

```
/
|-- AGENTS.md            runbook (CLAUDE.md imports it)
|-- GLOSSARY.md          domain terms, created lazily by /domain-modeling
|-- docs/decisions/
|   |-- ADR-001-money-types.md
|   |-- ADR-002-tenant-fks.md
|   |-- ADR-003-repair-parts.md
|   `-- ADR-004-money-types-on-postgres.md
|-- prisma/schema.prisma the data model
|-- app/                 Next.js routes, pages and server actions
`-- lib/                 domain and infrastructure code
```

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in the relevant configured glossary. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-002 (tenant FKs), but worth reopening because..._
