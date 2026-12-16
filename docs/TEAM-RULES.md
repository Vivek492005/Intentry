# Team rules (design)

Status: implemented in `intentry team export` and `intentry team sync` (roadmap item 12 in `research/comparison-2026-12.md`).

## Problem

Each developer's ledger (`.intentry/`) is local and gitignored. It holds private things: task notes, pending captures, session logs. A team still needs one shared set of rules, the way Claude Code offers a managed `CLAUDE.md` and Cursor offers Team Rules. Committing the ledger would leak the private parts, and two append-only logs cannot be merged line by line.

## Design

**One shared file, `intentry.rules.jsonl`, committed to the repository.** It holds only accepted, project-scoped constraints and decisions that someone chose to share. Ledgers stay local; the file is how rules move between them.

```
{"intentry":"team-rules","version":1}
{"key":"ci_0a1b2c3d4e5f","type":"constraint","text":"Do not add dependencies without discussing it first","check":{"kind":"no-new-deps"},"addedAt":"2026-12-16T10:00:00.000Z"}
{"key":"ci_9f8e7d6c5b4a","type":"decision","text":"Use pnpm, not npm","addedAt":"2026-12-16T10:05:00.000Z","updatedAt":"2026-12-20T09:00:00.000Z","retired":"2026-12-20T09:00:00.000Z"}
```

- **Identity.** `key` is the id of the item in the ledger that first shared it. An item synced into another ledger keeps the link as `source: "team:<key>"`, so later edits and retirements find it.
- **JSON Lines, merged as a union.** A header line, then one rule per line, sorted by key, with no commas or brackets. Two people adding rules at the same place would normally get a git conflict, so `team export` adds `intentry.rules.jsonl merge=union` to `.gitattributes`: git keeps both sides' lines, and the file stays valid. (A first version used a JSON array; a test merging two branches showed that conflicts, which is why the format changed before release.)
- **Two edits to one rule.** After a union merge a key can appear twice. Each rule carries `updatedAt`, and the newer version wins; on a tie, the version that keeps a check. The next `team export` writes the key once again. If the newer version retires a rule that had a check, the merge's diff shows it and `no-loosening` reports it.
- **Retiring is a tombstone.** A retired rule stays in the file with `retired: <date>`, so the retirement reaches every ledger instead of the rule silently coming back from someone who has not synced.

**Sharing is explicit.** `team export <id...>` or `team export --all` adds rules to the file. Rules already in the file are always kept up to date (text, check, retirement). Nothing private is exported by default: tasks, pending captures, docs, stale items and expired rules never go in. Text is redacted on the way out.

**Syncing is reviewed.** `team sync` reads the file and adds, updates or retires the linked items in your ledger. `--dry-run` shows the plan first.

- A team rule that is very similar to one you already have is skipped and reported, not added. Adding it would let the ledger's de-duplication retire your rule, and your rule's check with it.
- `command` checks arrive without approval. They run a shell command, so each person approves them locally.
- Retiring a rule that has a check, removing a check or changing one is loosening: `team sync` refuses it when `INTENTRY_AGENT` is set, like `retire` and `check rm`.
- A rule you retired locally is not brought back by sync. Export to retire it for the team, or remember it again.

**The file is guarded like the checks.** When a change retires a team rule that has a check, or removes or changes such a rule's check, `no-loosening` reports it. Adding rules is never flagged. A human can still do it deliberately with a waiver in `intentry.waivers.json` (see the README).

## What it does not do

- **No cryptographic signatures.** Trust comes from the repository: code review of `intentry.rules.jsonl` and, where a team wants it, signed commits and branch protection. That is the same trust a team already places in `CLAUDE.md` or `AGENTS.md`.
- **No server.** There is no central policy store and no push to other machines. People get new rules when they pull and run `team sync`.
- **No org-wide rules across repositories.** For that, use the agent's own managed settings (below).

## Recipe: managed CLAUDE.md for a whole organisation

Claude Code reads an organisation-wide `CLAUDE.md` from a system path that IT deploys (see the Claude Code memory docs for the current path on each OS). To put a repository's shared rules there:

```sh
intentry team sync
intentry export --file /path/to/managed/CLAUDE.md
```

The managed file then carries the same rules for every repository on that machine. Keep it small: Claude Code documents a 200-line, 40,000-character limit for `CLAUDE.md`, and `intentry doctor` warns past it.

## Effect on the P0 study

None. The study is pinned to `intentry@0.2.0`, and team sync only adds items to a ledger; the hook's selection and budget are unchanged.
