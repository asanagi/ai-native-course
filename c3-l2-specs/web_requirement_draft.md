# Marketing Website Requirements (Early Draft / Work in Progress)

> Note: Product features and core value props are in product_requirements.md. This doc is just for the marketing site pages and layout.

## Target Audience
- Corporate training managers / HR leaders
- Needs to look professional and enterprise-ready

## General Site Requirements
- Modern, clean SaaS website look and feel
- Fast loading and mobile responsive
- Clear call to action buttons (Get Started / Book Demo)

## Header Navigation
- Logo (links to Home)
- Search bar (do we need this for a marketing site? TBD)
- Nav Links:
  - Home
  - Solutions (Compliance, Corporate Training)
  - AI Lector (explain live avatar feature vs video)
  - Authoring (explain course creator wizard)
  - Pricing (TBD: list tiers or just "Contact Sales"?)
- Right Actions:
  - "Sign In"
  - "Try a Class" or "Get Started" button

## Page Breakdown

### 1. Home Page
- **Hero Section:** Headline about AI-powered live interactive corporate training + primary CTA button ("Try a Class").
- **Social Proof / Logos:** Placeholder for enterprise customer logos.
- **Comparison Section:** Show why Lectory is better than traditional recorded LMS videos.
- **Key Features Section:**
  - Real-time interactive avatar lector (voice & chat)
  - No video rendering / easy course authoring wizard
  - Audit-ready compliance tracking
- **Bottom CTA Banner:** Direct to demo/trial.

### 2. Solutions Page
- Focus on compliance training and corporate onboarding use cases.
- Explain why live interactive skits improve completion rates.

### 3. AI Lector Page
- Explain how the 3D avatar works in real time in browser (emphasize it is NOT a static MP4 video).
- Highlight voice and text conversational interaction.

### 4. Authoring Page
- Show how L&D teams can create classes with avatars and voices without video editing skills.

### 5. Pricing Page
- Needs seat-based tiers and an Enterprise tier with "Talk to sales".

### 6. Interactive Demo / "Try a Class" & Auth CTAs
- All application action CTAs (Sign In, Sign Up, Get Started, Try a Class) link directly to the web app player at `https://app.lectory.dev` with appropriate query parameters (e.g. `?trial=compliance-sample`).
- Marketing site remains 100% static HTML with zero auth or trial backend logic.

## Footer
- Company Info & About Us
- Contact / Book a Demo
- Legal: Terms of Service, Privacy Policy
- Social links (LinkedIn, Twitter/X)
