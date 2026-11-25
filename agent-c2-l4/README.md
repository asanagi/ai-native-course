# Agent Class 2 · Lesson 2.4 — Procedural Memory: Agent Skills & Progressive Disclosure

Reference sample code for **Building Agentic AI — Lesson 2.4: Procedural Memory: Agent Skills & Progressive Disclosure**.

## What Was Added

- `skills/security-audit/SKILL.md` & `skills/migration-check/SKILL.md` — Reusable Markdown playbooks with YAML frontmatter (`name`, `description`) and full step-by-step instructions.
- `src/skills.js` — Zero-dependency skill registry (`parseFrontmatter`, `listSkills`, `loadSkill`, `formatSkillCatalog`) scanning `skills/*/SKILL.md` cleanly.
- `src/context.js` — Injects only the lightweight skill catalog (`name` + 1-line `description`) into `messages[0]`, keeping full playbooks out of the initial prompt.
- `src/tools.js` — Exposes the `load_skill(name)` tool so the agent lazy-loads full checklist instructions only when a task matches a skill.
- `src/cli.js` — Displays discovered skill count on startup and adds `/skills` to inspect registered skills directly.

## Quickstart

Requires **Node.js 22+** (uses native `fetch` and built-in `--env-file=.env` with zero npm dependencies).

```bash
cp .env.example .env
# Edit .env with your Gemini / OpenAI API key (or Ollama local endpoint)

npm run cli
```

Run `/skills` and `/context` at startup to verify only the lightweight skill catalog sits inside `messages[0]`. Ask a general question (zero skill loads), then ask *"Run a security audit on src/tools.js."* and watch `load_skill({"name":"security-audit"})` fire dynamically before auditing.
