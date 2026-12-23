---
name: Skillnox AI Design System
description: High-contrast technical precision system for B.Tech campus placement operations, live voice/coding interviews, and Career-Ops workflows.
colors:
  primary: "#2563eb"
  primary-dark: "#3b82f6"
  sky-accent: "#0ea5e9"
  emerald-verified: "#059669"
  emerald-pulse: "#10b981"
  amber-consider: "#d97706"
  crimson-skip: "#dc2626"
  rose-alert: "#e11d48"
  neutral-bg-light: "#f8fafc"
  neutral-surface-light: "#ffffff"
  neutral-border-light: "#e2e8f0"
  neutral-ink-light: "#0f172a"
  neutral-bg-dark: "#0b101b"
  neutral-surface-dark: "#111827"
  neutral-border-dark: "#1e293b"
  neutral-ink-dark: "#f8fafc"
typography:
  display:
    fontFamily: "Outfit, Geist Variable, sans-serif"
    fontSize: "3.75rem"
    fontWeight: 700
    lineHeight: 1.08
    letterSpacing: "-0.03em"
  body:
    fontFamily: "Geist Variable, Inter, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "0em"
  mono:
    fontFamily: "JetBrains Mono, monospace"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.45
    letterSpacing: "0.02em"
  telemetry-label:
    fontFamily: "JetBrains Mono, monospace"
    fontSize: "11px"
    fontWeight: 600
    lineHeight: 1.4
  telemetry-micro:
    fontFamily: "JetBrains Mono, monospace"
    fontSize: "10px"
    fontWeight: 700
    lineHeight: 1.35
  badge-xxs:
    fontFamily: "JetBrains Mono, monospace"
    fontSize: "9px"
    fontWeight: 700
    lineHeight: 1.3
  hud-nano:
    fontFamily: "JetBrains Mono, monospace"
    fontSize: "8px"
    fontWeight: 700
    lineHeight: 1.25
  hud-rank:
    fontFamily: "JetBrains Mono, monospace"
    fontSize: "7px"
    fontWeight: 800
    lineHeight: 1.2
rounded:
  sm: "6px"
  md: "10px"
  lg: "14px"
  xl: "18px"
  full: "9999px"
spacing:
  sm: "8px"
  md: "16px"
  lg: "24px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "#ffffff"
    rounded: "{rounded.md}"
    padding: "10px 18px"
  card-surface:
    backgroundColor: "{colors.neutral-surface-light}"
    textColor: "{colors.neutral-ink-light}"
    rounded: "{rounded.lg}"
    padding: "24px"
---

# Design System

## Overview

Skillnox AI pairs crisp architectural slate neutrals with **Electric Cobalt** (`#2563EB` / `#3B82F6`) and **Emerald Pulse** (`#059669` / `#10B981`). Every surface commits intentionally to its Impeccable mode:
- **Persuade** (`/landing`, `/login`): clean editorial structure with authoritative typography and deep obsidian contrast bands.
- **Read** (`/shared/report/:shareToken`): printable, distraction-free evaluation report with 65–75ch prose measure.
- **Operate** (Student Suite, Career-Ops, Interview Room, Admin Console): restrained functional clarity, crisp `1px` structural borders, tabular telemetry numbers, and zero decorative blur or gradient bloat.

## Colors

- **Primary Action — Electric Cobalt:** `#2563EB` (`221 83% 53%`) for fills in both themes, so white labels stay above 4.5:1. Cobalt *text* uses `--primary-text`: Light `224 76% 45%`, Dark `213 94% 72%`. Reserved for primary CTAs, active navigation indicators, progress fills, and interactive focus rings.
- **Positive Verification — Emerald:** Light `#059669`, Dark `#10B981`. Used strictly for verified ATS uplift, `Apply` verdicts, passing Fact Gate checks, and active audio/system health.
- **Warning / Caution — Amber:** `#D97706` / `#F59E0B` for `Consider` decisions and advisory warnings.
- **Alert / Skip — Crimson:** `#DC2626` / `#EF4444` for `Skip` verdicts, destructive actions, and proctoring prohibitions.
- **Banned AI Tells:** No purple/violet (`indigo-500`, `purple-500`, `violet-500`) gradients, no neon cyan-on-dark pairings as default decoration, no `bg-clip-text` gradient text, and no tiled pixel grid backgrounds.

## Typography

- **Display / Headings (`Outfit`):** Clean geometric grotesk with `-0.025em` to `-0.03em` tracking. Headings carry weight through size and contrast alone — never kickers/eyebrows or gradient clipping.
- **UI & Prose (`Geist Variable`):** High legibility at dense table sizes (`13px–14px`) and comfortable reading (`15px–16px`, `65–75ch` max measure for JD reports).
- **Telemetry & IDs (`JetBrains Mono`):** Used exclusively for code editors, roll numbers, API endpoints, latency readouts, and tabular scores (`tabular-nums`).

## Layout

- **App Shell:** Fixed left collapsible sidebar (`16rem` expanded / `3.5rem` icon-only) with crisp `1px` border divider, single sticky breadcrumb + telemetry header (`h-16`), and spacious content canvas (`p-6 md:p-8`).
- **Cards & Tables:** Structural separation via surface contrast (`bg-card` on `bg-background`) and subtle borders (`border-border/80`). Avoid nested cards; prefer clean tables, hairline dividers, and inline actions.

## Elevation & Depth

- Restrained functional depth: hairline borders (`border-border`) + subtle offset shadow (`0 1px 2px rgba(15,23,42,0.06)`) in Operate mode; clean elevation shifts (`bg-card` vs `bg-muted/40`) on hover. Zero zero-offset neon halos.

## Shapes

- Standardized corners: `rounded-md` (`6px`–`8px`) for buttons/badges/inputs, `rounded-xl` (`12px`) for cards/panels, `rounded-2xl` (`16px`) for dialogs. Focus rings `2px solid hsl(var(--ring))` with `2px` offset.

## Components

- All buttons use solid high-contrast fills or crisp bordered outlines with exponential `150ms–200ms` (`cubic-bezier(0.16, 1, 0.3, 1)`) feedback — never bounce or elastic easing.
- Loading states use clean pulse skeletons or subtle linear progress tracks (`bg-primary`).
- Secondary text on colored buttons/surfaces tints cleanly from white (`text-white` / `text-white/90` on Cobalt/Emerald) — never muted grey on colored fills.

## Do's and Don'ts

- **Do:** Keep `tabular-nums` on every score, duration, latency, and percentage metric.
- **Do:** Use solid dark/light ink contrast meeting WCAG AA (`>= 4.5:1`).
- **Don't:** Use `from-indigo-*`, `from-purple-*`, `from-violet-*`, `text-gradient`, `animate-bounce`, or decorative tiled grid backgrounds.
