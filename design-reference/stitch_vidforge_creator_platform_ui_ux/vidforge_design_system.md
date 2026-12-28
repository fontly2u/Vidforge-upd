---
name: "VidForge Design System"
description: "Dark-mode-first creator productivity design system for VidForge — Create Smarter. Grow Faster."
---

## Overview

VidForge is an independent, intelligent, and fast creator tools platform built to help digital creators produce, optimize, and understand their content without friction. The visual language is **dark-mode-first**, crisp, and utilitarian-modern: deep obsidian canvases (`#0B0D12`) minimize eye fatigue during long editing and research sessions, while elevated slate surfaces (`#171A22`, `#1C202A`) and hairline borders (`#292E39`) create clear spatial separation without visual clutter.

Red (`#FF4545`) is reserved strictly for creative actions and video-centric interactions, while blue (`#2878FF`) communicates intelligence, navigation, AI generation, and trust. Gradients, glowing borders, and glassmorphism are avoided so the functional tools remain the undisputed focal point on both desktop and mobile viewports.

## Colors

VidForge uses a disciplined dark-mode-first palette with complementary red and blue accents and high-contrast semantic indicators.

- **Surface & Elevation:** `#0B0D12` serves as the primary canvas background, `#171A22` for secondary structural regions (header, footer, side panels, toolbars), and `#1C202A` for elevated interactive cards and result containers.
- **Primary Accent Red (`#FF4545`):** Communicates creative action, video extraction, and primary tool triggers.
- **Secondary Accent Blue (`#2878FF`):** Communicates intelligence, AI generation, active navigation, and trust.
- **Text Hierarchy:** `#FFFFFF` for primary headings and body copy; `#A1A7B3` for secondary descriptions, metadata, and helper text.
- **Borders & Dividers:** `#292E39` provides subtle 1px structural definition.
- **Semantic States:** `#25C685` for success and copy confirmations, `#FFB547` for warnings and non-blocking notices, and `#FF5449` for errors.

```yaml
colors:
  primary: "#FF4545"
  on-primary: "#0B0D12"
  primary-hover: "#FF5450"
  primary-tint: "#410004"
  secondary: "#2878FF"
  on-secondary: "#0B0D12"
  secondary-hover: "#568DFF"
  secondary-tint: "#001945"
  surface: "#0B0D12"
  on-surface: "#FFFFFF"
  surface-secondary: "#171A22"
  on-surface-secondary: "#FFFFFF"
  surface-elevated: "#1C202A"
  on-surface-elevated: "#FFFFFF"
  surface-subtle: "#222734"
  on-surface-muted: "#A1A7B3"
  outline: "#292E39"
  outline-strong: "#3A4150"
  success: "#25C685"
  on-success: "#0B0D12"
  success-tint: "#0D2B20"
  warning: "#FFB547"
  on-warning: "#0B0D12"
  warning-tint: "#2E210C"
  error: "#FF5449"
  on-error: "#0B0D12"
  error-tint: "#3B1210"
```

## Typography

VidForge uses **Inter** for both display/headings and functional UI/body copy, paired with **Spline Sans Mono** for timestamps, transcript timecodes (`SRT`/`VTT`), resolution badges, and keyboard shortcuts. Every display or headline level above `32px` includes a `-mobile` counterpart for crisp legibility on narrow Android viewports.

```yaml
typography:
  display-lg:
    fontFamily: "Inter"
    fontSize: 44px
    fontWeight: 700
    lineHeight: 52px
    letterSpacing: -0.02em
  display-lg-mobile:
    fontFamily: "Inter"
    fontSize: 30px
    fontWeight: 700
    lineHeight: 36px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: "Inter"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 40px
    letterSpacing: -0.015em
  headline-md:
    fontFamily: "Inter"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: "Inter"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.01em
  title-lg:
    fontFamily: "Inter"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 26px
  title-md:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
  body-lg:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 26px
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 22px
  label-lg:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
  label-md:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
  label-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
  mono-md:
    fontFamily: "Spline Sans Mono"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 20px
  mono-sm:
    fontFamily: "Spline Sans Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
```

## Layout & Spacing

VidForge uses a **12-column max-width grid (`1200px`)** on desktop (`1280px+`) and a **single-column fluid layout** with `16px` horizontal padding on mobile (`390px`). Spacing follows a strict `4px` / `8px` base unit so form controls, cards, and section rhythms align cleanly. Touch targets on mobile are at least `44px` tall.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section-sm: 40px
  section-md: 56px
  page-x-mobile: 16px
  page-x-desktop: 24px
```

## Elevation & Depth

Hierarchy is communicated through **tonal surface steps** (`#0B0D12` → `#171A22` → `#1C202A`) paired with **1px low-contrast borders** (`#292E39`). Heavy drop shadows, neon glows, and backdrop-blur glassmorphism are explicitly avoided so the interface remains fast on low-end mobile devices and crisp in dark mode.

## Shapes

Corners are crisp and functional: `8px` for buttons and form inputs, `12px` for tool cards and result panels, `16px` for featured hero containers and modals, and `9999px` for status pills and category tags.

```yaml
rounded:
  sm: 6px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  full: 9999px
```

## Motion & Micro-interaction

Motion is restrained, fast, and purposeful—supporting low-end Android devices and respecting `prefers-reduced-motion`. Only `transform`, `opacity`, and color transitions are animated.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Clear, direct, and creator-savvy—helpful without hype or buzzwords. Never claim guaranteed SEO rankings, unlimited usage, or fabricated user counts.
- **Capitalisation:** Sentence case for headings, descriptions, and form labels; Title Case for brand/tool names (e.g., *YouTube Transcript Generator*).
- **Action labels:** Verb-first, outcome-oriented (`Generate Transcript`, `Fetch Thumbnails`, `Extract Tags`, `Copy All Tags`, `Download SRT`).
- **State copy:** Every error or empty state explains what happened in plain language and offers a concrete next step (e.g., *"No captions found for this video. Try pasting a transcript manually or testing another public video."*).
- **Do's and Don'ts:**
  - **Do** keep the primary tool interface above the fold and immediately usable.
  - **Do** pair color with icons and text labels for all success, warning, and error states.
  - **Don't** use gradients, glowing borders, glassmorphism, or YouTube's logo/branding.
  - **Don't** show obstructive popups or ads that mimic tool buttons.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
