# Lesson 3.4 — Marketing Site (Generate & Ship)

The static marketing site for `lectory.dev`, generated from `requirements.md` + `design.md` + `web_tech_spec.md`, and deployed live to Cloudflare Workers.

## Run it locally

```bash
npm install
npm run build     # static multi-page build to dist/
npm run preview   # serve built static pages locally (http://localhost:4173)
```

## Reference files included

- `requirements.md`, `design.md`, & `web_tech_spec.md` — product specs, design tokens, and technical architecture contract
- `index.html` — outcome-led landing page (hero, feature grid, testimonials, CTA)
- `pricing.html` — equal-height pricing card matrix (Starter, Pro, Enterprise)
- `contact.html` — contact inquiry form configured for `contact@lectory.dev`
- `terms.html` — Terms of Service (AI IP ownership, SLA guarantees)
- `privacy.html` — Privacy Policy (sub-processors, zero-retention policies)
- `404.html` — custom branded error page
- `css/main.css` — dark mode theme palette, flexbox equal-height utilities, typography
- `favicon.svg` — brand vector icon
