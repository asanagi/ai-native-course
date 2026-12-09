# agent-c4-l2 — test harness (Lesson 4.2)

Run everything from this sample's root. No npm script and no dependencies are
required — the samples ship zero runtime packages, so the plain runner is the
contract:

```
node --test "tests/**/*.test.js"
```

Expected: `tests 14 / pass 14 / fail 0` in about two seconds.

## What each file covers

- `2_abort.test.js` — Layer 2: `src/agent.js` grew a `signal` parameter and
  `throwIfAborted()` in this lesson. A pre-aborted signal must never contact the
  provider, aborting mid-batch stops the not-yet-started calls, and the abort must
  actually reach `fetch` so the socket closes. Just as importantly: cancelling a
  write does **not** roll the file back — it only stops the loop — and passing no
  signal behaves exactly like lesson 4.1.
- `3_sse.test.js` — Layer 3: the real `src/server.js` over the wire. Asserts the
  `text/event-stream` headers and event order, that tool traffic is streamed live
  rather than held to the end, that a cancelled run ends in `aborted` and is never
  persisted, that cancelling with nothing live reports `false` instead of failing,
  that the `activeRuns` registry is emptied after a stream, and that the exhausted
  step budget surfaces as `error` — distinct from a user abort.

There is deliberately no `1_*.test.js` here: `src/tools.js` is byte-identical to
`agent-c4-l1`, so that contract is covered there. Each lesson's suite tests only
its own delta.

`helpers/` adds `sseEvents()` — an async generator that yields events **as they
arrive** and stops at a terminal one. That is the only way a test can cancel a
run mid-flight instead of after the fact; the cancel-while-active tests poll the
endpoint because registering the run is a race, and a `cancelled: false` answer
means "not active yet", never "fail".
