# agent-c3-l4 — test harness (Lesson 3.4)

Run everything from this sample's root. No npm script and no dependencies are
required — the samples ship zero runtime packages, so the plain runner is the
contract:

```
node --test --test-timeout=30000 "tests/**/*.test.js"
```

Expected: `tests 74 / pass 74 / fail 0` in about two seconds, fully offline — no
test in this suite opens a socket to the public internet. Lessons 3.1–3.3 are not
re-run here; this suite only covers what 3.4 adds (`src/web_fetch.js`, the
`fetch_url` tool, the citation rules, and the CLI changes).

## What each file covers

- `1_html_text.test.js` — Layer 1: `htmlToText()` as a pure string contract —
  script / style / noscript / svg bodies dropped (including the backreference that
  pairs the tag), only closing block tags becoming newlines, entities decoded,
  whitespace runs collapsed, blank lines merged, and the 8,000-character cut with
  its `...(truncated)` marker.
- `2_host_guard.test.js` — Layer 1/2: `isBlockedHost()` — `localhost`, `0.0.0.0`,
  `::1`, `[::1]`, `127.*`, `10.*`, `192.168.*`, `169.254.*` and the whole
  `172.16–31` band rejected, public hosts allowed, plus `PIN` cases for what the
  guard does *not* cover (CGNAT `100.64/10`, `app.localhost`, bare `172.168`).
- `3_fetch_page.test.js` — Layer 2: `fetchWebPage()` against a faked transport —
  non-http(s) refusal, the guard rejecting a URL before any socket, the
  `User-Agent`, `AbortSignal.timeout(10000)` wiring and abort-on-slow-origin,
  `HTTP 404 fetching ...`, html going through `htmlToText()` while a plain-text
  body is cut at 8,000 without the marker, and the returned
  `{ url, status, contentType, text }` with `url` taken from the redirect.
- `4_fetch_url_tool.test.js` — Layer 2: the `fetch_url` contract the model sees —
  catalog position and schema, `[Source: url]\nbody` output shape, the model-visible
  `Tool Error (fetch_url): Blocked local or private host: 127.0.0.1`, and the 3.4
  web/citation rules added to the system prompt.
- `5_cli_fetch.test.js` — Layer 3: the real `src/cli.js` as a child process — the
  fetch turn on screen and the removal of lesson 3.3's `[Hit #n]` renderer, which
  3.4 replaces with the citation line.
- `6_transcript_golden.test.js` — the transcript block of
  `agent_class3/lesson3_4/lesson_page.md` reproduced end to end, so the example.com
  turn on the page cannot drift from the shipped code.

`helpers/fake_fetch.js` installs a `Response`-shaped transport stub (recording the
`AbortSignal` and whether the body was read), starts a real loopback origin purely
to prove the guard never connects to it, and writes the page fixtures.
`helpers/web_fixture.mjs` is the child-process counterpart: `src/cli.js` runs under
`node --import=.../web_fixture.mjs`, which answers every non-local URL from
`AC3_WEB_FIXTURE` and throws for unknown ones. `tools.js` snapshots
`WORKSPACE = process.cwd()` and `llm.js` snapshots the provider env at module load,
so each file chdirs (or spawns) before importing `src/*.js` — which is also why
these suites must stay in separate files.
