# Lesson 2.5 — Marketing Site (Generate & Ship)

The static marketing site, generated from `requirements.md` + `design.md`, shipped to Cloudflare.

> **Re-authoring note:** this folder was renamed from the pre-2026-08-09 lesson layout, and
> again to `c2-l5-site` on 2026-08-14 for the 8-lesson spine; the site code lands here when
> the lesson is recorded. The Lesson 2.4 artifacts (`requirements.md`, `design.md`, page
> mocks) ship in this folder too.

## Run it (after recording)

```bash
npm install
npm run build     # static build
npm run preview   # serve the built output — verify against the mocks
```

## What will be here

- `requirements.md` + `design.md` — the documents every page is generated from
- Static pages: home, pricing, contact, 404 — built and served locally, deployed to Cloudflare
- The launch-compliance pass: ToS + data-policy pages, ADA fixes, geo-fencing rule, contact form + domain email
