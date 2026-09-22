# Lectory Marketing Site Requirements

Messaging, claims, and product promises for the static marketing surface (`lectory.dev`).

## Audience
Corporate buyers (L&D, HR, and Training Leaders). Pages lead with business outcomes: completion rates, cost per trained employee, and rollout speed.

## Design & Layout Principles (Function Over Flash)
- **Zero Scroll-Jacking:** Standard native document scrolling only. No hijacked mouse wheels, no infinite scroll loops, and no sluggish parallax animations.
- **Outcome-Led Visual Hierarchy:** Crisp, readable contrast and direct B2B messaging over decorative clutter.
- **Standard Navigation Structure:** Clean fixed/sticky header with predictable navigation, clear CTA hierarchy, and comprehensive footer.

## SEO & Social Sharing (SNS) Metadata
- Universal HTML `<head>` requirements across all pages:
  - Title tag: descriptive, keyword-optimized title per page
  - Meta description: compelling 150-160 character summary focused on business outcomes
  - Open Graph (OG) protocol: `og:title`, `og:description`, `og:image`, `og:url`, `og:type="website"`
  - Twitter / X Cards: `twitter:card="summary_large_image"`
  - Favicon: `/favicon.svg`

## Header Navigation & Responsive Contract

### Desktop Layout (`≥ 768px`)
```text
[ LOGO ]        Features    Solutions    Pricing    Contact        [ Sign In ]   [ Go to App ]
```
- **Brand Logo:** Logo lockup linking to `/index.html`
- **Center Nav Links:**
  - `Features` → `/#features` (anchor link to Home features section)
  - `Solutions` → `/#solutions` (anchor link to Home corporate training use cases)
  - `Pricing` → `/pricing.html` (dedicated page link)
  - `Contact` → `/contact.html` (dedicated page link)
- **Right Action CTAs:**
  - `Sign In` (text link) → `https://app.lectory.dev/login`
  - `Go to App` (primary button) → `https://app.lectory.dev`

### Mobile Layout & Responsive Breakpoint (`< 768px`)
```text
[ LOGO ]                                                                 [ ☰ MENU ]
┌─────────────────────────────────────────────────────────────────────────────────┐
│ • Features (/#features)                                                         │
│ • Solutions (/#solutions)                                                       │
│ • Pricing (/pricing.html)                                                       │
│ • Contact (/contact.html)                                                       │
│ ─────────────────────────────────────────────────────────────────────────────── │
│ [ Sign In ]                                                                     │
│ [ Go to App ] (Primary CTA)                                                     │
└─────────────────────────────────────────────────────────────────────────────────┘
```
- **Header Bar (Mobile):** Shows brand logo on the left and an accessible hamburger toggle button on the right.
- **Hamburger Toggle Element:** `<button class="nav-toggle" aria-expanded="false" aria-controls="mobile-nav" aria-label="Toggle navigation">`
- **Mobile Drawer / Panel (`#mobile-nav`):** Slide-down overlay container containing all navigation links and action CTAs.
- **Interactive Mechanics:** Accessible vanilla JS toggle with `Escape` dismiss, backdrop click close, and automatic link click close.

## Core Site Pages
1. **Home (`index.html`)**: Outcome-led hero, comparison table, feature cards (`#features`), solutions section (`#solutions`), CTA buttons.
2. **Pricing (`pricing.html`)**: Equal-height card matrix (Starter Sandbox, Pro Studio, Enterprise) with transparent per-seat pricing.
3. **Contact (`contact.html`)**: Inquiry form routing to `contact@lectory.dev` (Cloudflare Email Routing).
4. **Terms of Service (`tos.html` / `terms.html`)**: Commercial terms, AI content ownership, uptime SLA.
5. **Privacy Policy (`privacy.html`)**: Sub-processor disclosures, zero-retention model training policies, Security & Trust (`#security`).
6. **404 Not Found (`404.html`)**: Branded recovery page.

## Footer Structure
- **Brand Column:** Logo lockup + tagline (*"Real-time AI avatar simulations for enterprise training & compliance."*)
- **Column 1 (Product):**
  - Features (`/#features`)
  - Solutions (`/#solutions`)
  - Pricing (`/pricing.html`)
  - Go to App (`https://app.lectory.dev`)
- **Column 2 (Company & Support):**
  - Contact Us (`/contact.html`)
  - Support Inquiries (`/contact.html#support`)
  - System Status (`#status`)
- **Column 3 (Trust & Legal):**
  - Terms of Service (`/tos.html`)
  - Privacy Policy (`/privacy.html`)
  - Security & Trust (`/privacy.html#security`)
- **Bottom Bar:**
  - Copyright: `© 2026 Lectory, Inc. All rights reserved.`
  - Social Links: GitHub, X (Twitter), LinkedIn
