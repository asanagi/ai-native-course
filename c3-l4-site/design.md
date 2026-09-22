# Lectory Marketing Site Design System

Visual design tokens, layout hierarchy, and component styling guide for `lectory.dev`.

## Color Palette
- **Background Main:** `#090d16` (Deep Midnight Dark)
- **Background Card:** `#131b2e` (Navy Slate)
- **Background Surface:** `#1e293b` (Elevated Slate)
- **Primary Brand:** `#4f46e5` (Indigo)
- **Primary Hover:** `#4338ca`
- **Accent Cyan:** `#06b6d4`
- **Accent Gradient:** `linear-gradient(135deg, #6366f1 0%, #06b6d4 100%)`
- **Text Main:** `#f8fafc`
- **Text Muted:** `#94a3b8`
- **Text Dim:** `#64748b`

## Typography
- **Primary Font:** Inter, system-ui, -apple-system, sans-serif
- **Hero Title:** 3.5rem (56px), 800 Weight, -0.03em tracking
- **Section Headers:** 2.25rem (36px), 700 Weight, -0.02em tracking
- **Body Text:** 1rem / 1.6 line height

## Layout & Components
- **Equal-Height Cards:** All grid cards (`.grid-3 .card`, `.pricing-card`) use Flexbox column layout with `height: 100%` and `flex: 1` body containers to ensure matching card heights across responsive breakpoints.
- **Sticky Navigation:** Fixed 72px navbar with backdrop blur (`rgba(9, 13, 22, 0.85)` + `blur(12px)`).
- **Interactive Buttons:** Solid primary action, surface secondary, and outline tertiary buttons.
