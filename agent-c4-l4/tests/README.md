# agent-c4-l4 — test harness (Lesson 4.4)

Run everything from this sample's root. No npm script and no dependencies are
required — the samples ship zero runtime packages, so the plain runner is the
contract:

```
node --test "tests/**/*.test.js"
```

Expected: `tests 11 / pass 11 / fail 0` in under a second.

## What the file covers

`3_approval_flow.test.js` is Layer 3 only, because that is where the lesson's
delta lives. The agent already knew how to ask (4.3); what is new is the server
side — the `pendingApprovals` registry, the card-bearing `approval_required`
event written over the **still-open** SSE socket, `POST /api/approve`, and the
`{ once: true }` abort listener that settles an unanswered card. Tests approve a
card, deny one, answer the same card twice, cancel with a card open, and then
re-read the turn from `GET /api/sessions/:id`.

Cards are only ever answered when they carry `data.approvalId`, mirroring
`public/index.html`.

## Three behaviors the suite pins rather than "fixes"

1. **`/api/chat` (legacy JSON) has no approval channel.** It passes neither
   `onApproval` nor `signal`, so a `write_file` executes ungated. The web studio
   only uses `/api/chat/stream`; the pin exists so any future caller of the JSON
   route knows what it is getting.
2. **`approval_required` reaches the wire twice per gated write** — once from
   `src/agent.js` without an id, once from the server bridge with one. Intentional
   and harmless while clients filter on `approvalId`, but a client that drops the
   filter renders two buttons.
3. **The gate keys on `policy.readOnly`, not `policy.requiresApproval`,** so
   `save_memory` (`requiresApproval: false`) raises a card like a write does.

`helpers/http.js` provides `runStream(base, route, body, decide)`, which answers
every card it sees with `decide(card)` and returns the ordered event list — the
shape a UI test would need to click an approval without a browser.
