# agent-c4-l1 — test harness (Lesson 4.1)

Run everything from this sample's root. No npm script and no dependencies are
required — the samples ship zero runtime packages, so the plain runner is the
contract:

```
node --test "tests/**/*.test.js"
```

Expected: `tests 35 / pass 35 / fail 0` in well under a second.

## What each file covers

- `1_tools.test.js` — Layer 1: path sandboxing (`resolveSafePath` /
  `resolveSafeDocPath`), tool policies and the fail-closed default, output
  truncation, and the exact return strings of every handler. `executeTool` must
  never throw; failures come back as `Tool Error (...)` text.
- `2_agent.test.js` — Layer 2: the agent loop against a scripted
  OpenAI-compatible stub provider. Asserts parallel execution only happens for an
  all-read-only multi-call batch, that tool results carry the right
  `tool_call_id`, and that exhausting `maxSteps` throws.
- `3_server.test.js` — Layer 3: the real `src/server.js` booted as a child
  process against a fixture workspace, exercised over HTTP (JSON `/api/chat`,
  `/api/state`, `/api/sessions`, `/api/reset`, 404 body).

`helpers/` holds the fixture workspace, the stub provider, the child-server
launcher, and fetch wrappers. Everything is deterministic: no provider network
calls, no randomness, and every fixture is created and deleted inside the run.
`tools.js` and friends snapshot `process.cwd()` at module load, so
each file chdirs (or spawns) into its fixture **before** importing `src/*.js`;
that is why the suites must stay in separate files.
