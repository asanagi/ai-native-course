# agent-c4-l3 — test harness (Lesson 4.3)

Run everything from this sample's root. No npm script and no dependencies are
required — the samples ship zero runtime packages, so the plain runner is the
contract:

```
node --test "tests/**/*.test.js"
```

Expected: `tests 14 / pass 14 / fail 0` in a few hundred milliseconds.

## What each file covers

- `1_diff.test.js` — Layer 1: `src/diff.js` is brand new here and is pure string
  work, so it needs no workspace and no provider. The preview is what a human
  reads before approving, so its shape (write header with the true line count,
  patch `- /+` sections, the 40-line cap) and its never-throw guarantee on
  malformed JSON are the contract.
- `2_approval.test.js` — Layer 2: the `onApproval` gate inside `runAgentTurn`.
  Asserts the gate runs **before** `executeTool` touches disk, that a rejection
  yields a `[NOT EXECUTED] User rejected: …` tool message instead of a thrown
  error, that the turn then continues so the model can replan, and that an
  absent callback leaves the turn ungated (the CLI's HITL path vs a plain call).

`src/server.js` is byte-identical to `agent-c4-l2`, so there is no Layer 3 file —
the HTTP contract is already covered there. The lesson's CLI prompt loop needs a
real TTY, so it is exercised through the same `onApproval` seam the CLI wires up
rather than by driving a terminal.

Each test writes to its own fixture path (`approved.txt`, `rejected.txt`,
`…`) — a rejected write must provably leave no trace, which only holds when
suites cannot collide on a filename.
