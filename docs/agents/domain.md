# Domain docs

## Before exploring

This repo uses a single-context layout across its apps and packages.

Read `CONTEXT.md` at the repo root and the ADRs in `docs/adr/` that touch the area being explored.

If a referenced document is absent, proceed silently. Domain documents are created lazily through the domain-modeling skill when terminology or decisions are resolved.

## File structure

- `CONTEXT.md`: shared domain vocabulary.
- `docs/adr/`: architectural and domain decisions.

## Use the glossary's vocabulary

Use terms as defined in `CONTEXT.md` when naming domain concepts in issues, proposals, hypotheses, tests, and code.

If a needed concept is absent, reconsider whether it belongs to the domain or note the gap for domain-modeling.

## Flag ADR conflicts

Explicitly identify any conflict with an existing ADR and explain why reopening the decision may be appropriate.
