---
name: "Student Playlist Tracker"
description: "Flat, utilitarian dark design system for a student YouTube playlist learning tracker with high-contrast yellow and green state accents."
---

## Overview

A clean, minimal, utility-first dark interface built for focused student study sessions. The visual language is strictly flat and utilitarian: deep neutral surfaces separated by crisp 1px borders, zero gradients, zero glassmorphism, zero glowing shadows, and zero decorative graphics. Every element serves information density, scannability, and rapid progress tracking.

## Colors

The palette anchors on near-black `#0B0B0C` for the main canvas and `#121214` for cards and the persistent sidebar, with `#1A1A1E` for interactive pills and inputs. Crisp 1px `#242428` borders define structure without elevation shadows.

- **Primary (`#FACC15`):** Yellow accent reserved for active navigation items, completed checkpoint borders, circular progress ring strokes, and primary projected metrics.
- **Success (`#22C55E`):** Green accent used strictly for 100% completed progress bars.
- **Neutrals:** Deep charcoal surfaces paired with `#F3F0F2` primary text and `#929093` muted metadata.

```yaml
colors:
  background: "#0B0B0C"
  on-background: "#F3F0F2"
  surface: "#121214"
  on-surface: "#F3F0F2"
  surface-elevated: "#1A1A1E"
  on-surface-elevated: "#F3F0F2"
  on-surface-muted: "#929093"
  border: "#242428"
  border-subtle: "#303032"
  primary: "#FACC15"
  on-primary: "#0B0B0C"
  primary-tint: "#231B00"
  success: "#22C55E"
  on-success: "#0B0B0C"
  error: "#DE3730"
  on-error: "#070707"
```

## Typography

A technical, clean sans-serif pairing using **Wix Madefor Display** for page and card headings, **Instrument Sans** for UI labels and checkpoint titles, and **Spline Sans Mono** for tabular durations, sequence numbers, and statistical readouts. All durations, percentages, and counters apply `tabular-nums` for vertical alignment.

```yaml
typography:
  headline-lg:
    fontFamily: "Wix Madefor Display"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 32px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Wix Madefor Display"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.15px
  title-md:
    fontFamily: "Instrument Sans"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0px
  body-md:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Instrument Sans"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Instrument Sans"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0px
  label-md:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.25px
  label-sm:
    fontFamily: "Instrument Sans"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.6px
  mono-md:
    fontFamily: "Spline Sans Mono"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "Spline Sans Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

Desktop-first application shell featuring a fixed `240px` left sidebar, a compact top header bar, and a `1280px+` fluid main workspace. The primary content area uses an asymmetric 2-column grid split (~65% left for the main playlist checkpoint workspace, ~35% right for stacked study plan and time analysis cards). Spacing follows a strict 4px/8px grid.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 32px
  page-margin: 24px
```

## Elevation & Depth

Strictly flat. Hierarchy is communicated exclusively through surface contrast (`#0B0B0C` canvas vs. `#121214` cards vs. `#1A1A1E` pills) and crisp 1px borders (`#242428`, or `#FACC15` for completed/active states). Drop shadows, ambient glows, backdrop blurs, and gradients are forbidden.

## Shapes

Compact, utilitarian corner radii that keep cards and interactive rows crisp without feeling overly soft.

```yaml
rounded:
  sm: 4px
  DEFAULT: 6px
  md: 8px
  lg: 12px
  full: 9999px
```

## Motion & Micro-interaction

Immediate, crisp state feedback with zero decorative animation. Interactive rows and speed selector buttons transition border and text colors within 100ms.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
```

## Voice & Content Strategy

Direct, concise, and academic-utility focused. Section headers use uppercase tracking (`STUDY PLAN`, `TIME ANALYSIS`, `TODAY'S GOALS`). Numbers use consistent units (`42h 15m`, `18:42`, `Jan 6, 2027`, `45 mins / day`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **List** → `@components/list.html` — `list-single`, `list-two-line`, `list-leading-icon`, `list-trailing-action`, `list-interactive`, `list-interactive-2`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
