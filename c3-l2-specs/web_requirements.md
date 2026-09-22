# Marketing website requirements

Messaging, claims, and product promises are owned by [product_requirements.md](./product_requirements.md) — this doc defines where and how the site presents them; never redefine them here.
Audience: corporate buyers (L&D / HR / training leaders); pages lead with business outcomes (see product_requirements.md → Who is Lectory.dev for).

## Design & Layout Principles (Function Over Flash)
- **Zero Scroll-Jacking:** Standard native document scrolling only. No hijacked mouse wheels, no infinite scroll loops, and no sluggish parallax animations.
- **Outcome-Led Visual Hierarchy:** Crisp, readable contrast and direct B2B messaging over decorative clutter.
- **Standard Navigation Structure:** Clean fixed/sticky header with predictable navigation, clear CTA hierarchy, and comprehensive footer.

## Header Navigation & Responsive Contract

### Desktop Layout (`≥ 768px`)
```text
[ LOGO ]        Features    Solutions    About    Contact        [ Sign In ]   [ Go to App ]
```
- **Brand Logo:** Logo lockup linking to `/index.html`
- **Center Nav Links:**
  - `Features` → `/#features` (anchor link to Home features section)
  - `Solutions` → `/#solutions` (anchor link to Home corporate training use cases)
  - `About` → `/#about` (anchor link to company mission & approach)
  - `Contact` → `/contact.html` (dedicated inquiry & demo booking page)
- **Right Action CTAs:**
  - `Sign In` (text link) → `https://app.lectory.dev/login`
  - `Go to App` (primary button) → `https://app.lectory.dev`

### Mobile Layout & Responsive Breakpoint (`< 768px`)
```text
[ LOGO ]                                                                 [ ☰ MENU ]
┌─────────────────────────────────────────────────────────────────────────────────┐
│ • Features (/#features)                                                         │
│ • Solutions (/#solutions)                                                       │
│ • About (/#about)                                                               │
│ • Contact (/contact.html)                                                       │
│ ─────────────────────────────────────────────────────────────────────────────── │
│ [ Sign In ]                                                                     │
│ [ Go to App ] (Primary CTA)                                                     │
└─────────────────────────────────────────────────────────────────────────────────┘
```
- **Header Bar (Mobile):** Shows brand logo on the left and an accessible hamburger toggle button on the right. Inline navigation links and desktop action buttons are hidden from the top bar.
- **Hamburger Toggle Element:** `<button class="nav-toggle" aria-expanded="false" aria-controls="mobile-nav" aria-label="Toggle navigation">` with animated 3-bar / close icon.
- **Mobile Drawer / Panel (`#mobile-nav`):** Full-width or slide-down overlay container containing all 4 navigation links and stacked action CTAs (`Sign In` and `Go to App`).

### Interactive & State Mechanics (Mobile Menu)
- **Zero Heavy Framework Invariant:** Mobile navigation toggle must use lightweight vanilla JS (<35 LOC) or native CSS toggle without adding third-party UI libraries.
- **Accessibility & ARIA Contract:**
  - Toggle button toggles `aria-expanded="true"` / `aria-expanded="false"` and `is-open` class on the navigation drawer.
  - Pressing `Escape` key immediately closes the open drawer and returns focus to the toggle button.
  - Clicking any navigation link inside the drawer automatically dismisses the drawer.
  - Clicking outside the drawer (backdrop overlay) closes the menu.
- **Body Scroll Lock:** When the mobile menu drawer is open, scrolling on `document.body` should be locked (`overflow: hidden`) to prevent background scroll drift.

> **Note on Pricing:** Public self-serve pricing tiers are excluded at launch during private beta / design partner phase. All commercial demand and demo requests are channeled directly through the **Contact** page.

## SEO & Social Sharing (SNS) Metadata
- Universal HTML `<head>` requirements across all pages:
  - Title tag: descriptive, keyword-optimized title per page (e.g. `Lectory — AI-Native Compliance Training & Live Avatars`)
  - Meta description: compelling 150-160 character summary focused on business outcomes
  - Open Graph (OG) protocol: `og:title`, `og:description`, `og:image` (`/brand/og-share.png`), `og:url`, `og:type="website"`
  - Twitter / X Cards: `twitter:card="summary_large_image"`, `twitter:title`, `twitter:description`, `twitter:image`
  - Favicon & App Manifest: `<link rel="icon" href="/favicon.svg">`, `<link rel="apple-touch-icon">`, `<link rel="manifest" href="/site.webmanifest">`

## Static Page Breakdown & Routing Contract
- **Home (`index.html`)**:
  - **Outcome-Led Hero:**
    - *Layout:* Asymmetric 2-column split (60% content / 40% visual card).
    - *Left Column:* Eyebrow badge (`AI-NATIVE COMPLIANCE & TRAINING`), outcome-led H1, sub-headline, proof metric badges (completion rates, cost per trained employee, rollout speed), and dual CTA button group (`Go to App` primary, `Try a Class` secondary deep-link).
    - *Right Column:* Elevated preview card container displaying a simulated AI classroom session with live avatar prompt exchange.
    - *Responsive:* Stacks into single column on mobile (< 768px), prioritizing headline and CTAs above the fold.
  - **Social Proof & Comparison Matrix:**
    - *Layout:* Centered 2-column comparison table directly contrasting `Legacy LMS Platforms` against `Lectory Lean Admin`.
    - *Metrics Highlighted:* Time-to-publish (<10s vs weeks), compliance audit exports (1-click vs manual), and video rendering compute (zero vs studio re-encoding).
  - **Key Features Section (`id="features"`):**
    - *Layout:* 3-column responsive card grid (1 column on mobile, 3 columns on desktop `≥ 1024px`).
    - *Card Structure:* Top icon badge, bold title, 2-line feature description, and outcome bullet:
      1. *Zero Video Pipeline:* Render at playback; instant policy updates without studio re-recording.
      2. *Conversational AI Avatars:* Real-time voice and chat simulations replacing passive video lectures.
      3. *Audit-Ready Compliance:* Automated rubric scoring and verifiable completion logs.
  - **Solutions Section (`id="solutions"`):**
    - *Layout:* 3 persona-oriented horizontal use-case cards with badge chips and outcome summaries:
      1. *Compliance & Ethics Simulations:* Branching real-time scenario evaluations.
      2. *Managerial Role-Play Sandboxes:* Low-stakes 1-on-1 feedback and difficult conversation practice.
      3. *Interactive Onboarding Immersion:* First-week active culture and policy assimilation.
  - **About Section (`id="about"`):**
    - *Layout:* Centered single-column editorial narrative block on Lectory's core mission: shifting corporate learning from passive video consumption to experiential practice.
  - **Bottom CTA Banner:**
    - *Layout:* Full-width high-contrast container with centered bold headline, secondary trial explanation, and primary launch button (`Launch Lectory Now` → `https://app.lectory.dev`).
- **Contact (`contact.html`)**:
  - Sales & support inquiry form routing to `contact@lectory.dev` (Cloudflare Email Routing)
- **Terms of Service (`tos.html`)**:
  - Commercial terms, AI content ownership, SLA, and governing jurisdiction
- **Privacy Policy (`privacy.html`)**:
  - Zero-retention model training policy, sub-processor disclosures, and Security & Trust section (`id="security"`)
- **404 (`404.html`)**:
  - Branded recovery page with "Return to Home" button

## App Link & CTA Boundary
- The marketing site builds none of the application state or auth funnel: all interactive app actions ("Sign In", "Go to App", "Try a Class") are direct links or query-parameter deep links to `https://app.lectory.dev`.
- Marketing site remains 100% static HTML with zero server-side auth or runtime database dependencies.

## Footer Structure
- **Brand Column:** Logo lockup + tagline (*"Real-time AI avatar simulations for enterprise training & compliance."*)
- **Column 1 (Platform):**
  - Features (`/#features`)
  - Solutions (`/#solutions`)
  - Go to App (`https://app.lectory.dev`)
- **Column 2 (Company):**
  - About Us (`/#about`)
  - Contact Sales / Inquiries (`/contact.html`)
  - System Status (`#status`)
- **Column 3 (Trust & Legal):**
  - Terms of Service (`/tos.html`)
  - Privacy Policy (`/privacy.html`)
  - Security & Trust (`/privacy.html#security`)
- **Bottom Bar:**
  - Copyright: `© 2026 Lectory, Inc. All rights reserved.`
  - Social Links: GitHub, X (Twitter), LinkedIn
