# Domain Docs

How the engineering skills should use this repo's domain documentation. This is a single-context repo: one glossary, one ADR folder.

## Before exploring, read these

- **[`GLOSSARY.md`](../../GLOSSARY.md)** at the repo root: the canonical domain terms.
- **[`docs/adr/`](../adr/README.md)**: read the ADRs that touch the area you are about to work in. The index lists each ADR's status; skip the superseded ones unless you need the history.

## Use the glossary's vocabulary

When your output names a domain concept (issue title, refactor proposal, hypothesis, test name, commit message), use the term as defined in `GLOSSARY.md`. Don't use the synonyms its `_Avoid_` lines list. Old identifiers that are not renamed yet (such as `Actress`) are the exception; ROADMAP.md tracks them under「程式碼對齊術語表」.

If the concept you need isn't in the glossary, either you are inventing language the project doesn't use (reconsider), or there is a real gap: resolve it with `/domain-modeling` and add the term.

## Flag ADR conflicts

If your output contradicts an existing ADR, say so explicitly instead of silently overriding it:

> _Contradicts ADR-0014 (Job Lanes refuse, not queue), but worth reopening because…_

A decision that replaces an ADR gets a new ADR that supersedes the old one. Past ADRs are not rewritten (see the conventions in the ADR index).
