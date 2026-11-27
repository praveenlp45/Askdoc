---
name: Synthetix Intelligence
colors:
  surface: '#f8f9ff'
  surface-dim: '#cbdbf5'
  surface-bright: '#f8f9ff'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#eff4ff'
  surface-container: '#e5eeff'
  surface-container-high: '#dce9ff'
  surface-container-highest: '#d3e4fe'
  on-surface: '#0b1c30'
  on-surface-variant: '#434655'
  inverse-surface: '#213145'
  inverse-on-surface: '#eaf1ff'
  outline: '#737686'
  outline-variant: '#c3c6d7'
  surface-tint: '#0053db'
  primary: '#004ac6'
  on-primary: '#ffffff'
  primary-container: '#2563eb'
  on-primary-container: '#eeefff'
  inverse-primary: '#b4c5ff'
  secondary: '#712ae2'
  on-secondary: '#ffffff'
  secondary-container: '#8a4cfc'
  on-secondary-container: '#fffbff'
  tertiary: '#006058'
  on-tertiary: '#ffffff'
  tertiary-container: '#007b71'
  on-tertiary-container: '#b3fff3'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#dbe1ff'
  primary-fixed-dim: '#b4c5ff'
  on-primary-fixed: '#00174b'
  on-primary-fixed-variant: '#003ea8'
  secondary-fixed: '#eaddff'
  secondary-fixed-dim: '#d2bbff'
  on-secondary-fixed: '#25005a'
  on-secondary-fixed-variant: '#5a00c6'
  tertiary-fixed: '#89f5e7'
  tertiary-fixed-dim: '#6bd8cb'
  on-tertiary-fixed: '#00201d'
  on-tertiary-fixed-variant: '#005049'
  background: '#f8f9ff'
  on-background: '#0b1c30'
  surface-variant: '#d3e4fe'
typography:
  display-hero:
    fontFamily: Plus Jakarta Sans
    fontSize: 48px
    fontWeight: '700'
    lineHeight: 56px
    letterSpacing: -0.025em
  display-hero-mobile:
    fontFamily: Plus Jakarta Sans
    fontSize: 32px
    fontWeight: '700'
    lineHeight: 40px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 30px
    fontWeight: '600'
    lineHeight: 38px
    letterSpacing: -0.02em
  headline-lg-mobile:
    fontFamily: Plus Jakarta Sans
    fontSize: 24px
    fontWeight: '600'
    lineHeight: 32px
    letterSpacing: -0.015em
  headline-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 22px
    fontWeight: '600'
    lineHeight: 30px
    letterSpacing: -0.015em
  headline-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 26px
    letterSpacing: -0.01em
  body-lg:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 26px
  body-md:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 22px
  body-sm:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '400'
    lineHeight: 18px
  label-code:
    fontFamily: JetBrains Mono
    fontSize: 12px
    fontWeight: '500'
    lineHeight: 16px
    letterSpacing: 0.02em
  label-status:
    fontFamily: Inter
    fontSize: 11px
    fontWeight: '600'
    lineHeight: 14px
    letterSpacing: 0.04em
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  gutter: 1.25rem
  gutter-desktop: 1.75rem
  margin: 1rem
  margin-tablet: 1.5rem
  margin-desktop: 2.5rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2.5rem
---

## Brand & Style
This design system defines an enterprise-grade AI operations and orchestration workspace. It merges crystalline clarity with high-velocity cognitive tooling, presenting complex Retrieval-Augmented Generation (RAG) pipelines, semantic index telemetry, and dynamic LangGraph agent states in an intuitive, calming viewport.

The aesthetic philosophy is **Luminous Enterprise Minimalism with Precision Glassmorphism**. The visual field relies on pristine whites, pale ethereal gradients, structural hairline borders, and translucent surfaces that organize multi-agent workflows without visual friction. The interface must communicate surgical precision, low latency, and absolute operational reliability for AI engineers, data platform leads, and enterprise decision-makers.

## Colors
The palette balances an ultra-pure white foundation (`#FFFFFF` to `#F8FAFC`) with vibrant, electric accents that denote computational intelligence and execution states:

- **Primary Accent (`#2563EB` Electric Blue)**: Drives operational primaries, vector search highlights, node selections, and active execution pathways.
- **Secondary Accent (`#7C3AED` Radiant Violet)**: Flags generative completions, LangGraph agent decision branches, semantic parsing, and autonomous reasoning loops.
- **Tertiary Accent (`#0D9488` Deep Teal)**: Reserved for RAG ingestion status, live index synchronizations, and embedding cache health.
- **Semantic Feedback States**:
  - Success/Complete: `#10B981` (Emerald)
  - Processing/Pending: `#F59E0B` (Amber)
  - Interrupted/Error: `#EF4444` (Rose)
- **Surfaces & Layers**:
  - Base canvas: `#FAFBFC`
  - High-elevation glass: `rgba(255, 255, 255, 0.72)` over blended ambient radial gradients (`rgba(37, 99, 235, 0.03)` and `rgba(124, 58, 237, 0.03)`).
  - Borders & Dividers: `rgba(226, 232, 240, 0.8)` and active glass hairline `rgba(255, 255, 255, 0.9)`.

## Typography
The system enforces a tri-font hierarchy calibrated for high-density computational interfaces:

1. **Display & Section Headers (Plus Jakarta Sans)**: Delivers geometric warmth with contemporary structural authority. Used across page titles, graph node parent classifications, and key performance metric cards.
2. **Body & Controls (Inter)**: The standard for systemic utility, long-form conversation transcripts, document chunk previews, and configuration panels. Exceptional x-height optimizes scanning speed.
3. **Telemetry, Graph Nodes & Metadata (JetBrains Mono)**: Conveys machine logic, memory footprints, model IDs (`claude-3-5-sonnet`, `text-embedding-3-small`), token metrics, and vector distances.

## Layout & Spacing
The layout adheres to a 12-column adaptive fluid grid engineered for multi-pane dashboards, graph visualization panels, and chat sidebars:

- **Desktop (>= 1280px)**: 12-column configuration with dynamic split panes. Collapsible left navigation (64px mini / 240px full), central infinite canvas for LangGraph node orchestration or document visualizer, and a fixed or floating 420px copilot panel on the right.
- **Tablet (768px - 1279px)**: 8-column layout. Workspace and graph views switch to stacked or tab-based views; chat and inspector collapse into dismissible slide-over overlays.
- **Mobile (< 768px)**: 4-column layout. Prioritizes linear telemetry feeds, full-screen conversation threads, and condensed execution log cards.
- **Spacing Cadence**: All spatial relationships, component paddings, and card gaps conform strictly to 4px/8px increments to maintain precision alignment.

## Elevation & Depth
Depth is produced through subtle layered translucency (glassmorphism) rather than heavy drop shadows, reinforcing an airy, modern AI ecosystem:

- **Level 0 (Canvas Base)**: `#FAFBFC` background with subtle underlying radial gradients of `#2563EB` and `#7C3AED` at 2% to 4% opacity to create back-lit vitality.
- **Level 1 (Structural Containers)**: Background `rgba(255, 255, 255, 0.8)`, `backdrop-filter: blur(12px)`, border `1px solid rgba(226, 232, 240, 0.8)`. Box shadow: `0 1px 3px rgba(15, 23, 42, 0.04)`.
- **Level 2 (Interactive Floating Cards & Agent Nodes)**: Background `rgba(255, 255, 255, 0.92)`, `backdrop-filter: blur(16px)`, border `1px solid rgba(255, 255, 255, 1)`. Box shadow: `0 4px 16px -2px rgba(37, 99, 235, 0.06), 0 2px 6px -1px rgba(15, 23, 42, 0.04)`.
- **Level 3 (Popovers, Inspect Drawers, Tooltips)**: Background `#FFFFFF`, border `1px solid rgba(203, 213, 225, 0.6)`. Box shadow: `0 12px 32px -4px rgba(15, 23, 42, 0.08), 0 4px 12px -2px rgba(124, 58, 237, 0.06)`.
- **Active / Streaming State**: Emits an ambient outer glow using `0 0 0 1px rgba(37, 99, 235, 0.4), 0 0 20px -3px rgba(124, 58, 237, 0.25)`.

## Shapes
The shape language uses balanced curvature (`roundedness: 2`) to balance enterprise structural rigor with humanistic softness:
- Standard UI modules, text fields, buttons, and status cards employ `0.5rem` (8px) corners.
- Graph execution nodes, persistent copilot prompt bars, and floating modal containers leverage `rounded-lg` (`1rem` / 16px).
- Status badges, operational tag chips, and avatar containers use fully pill-shaped (`9999px`) geometries.

## Components

### Buttons
- **Primary Execution**: Linear gradient (`135deg, #2563EB 0%, #7C3AED 100%`), solid white text, subtle specular top inset border (`inset 0 1px 0 rgba(255, 255, 255, 0.25)`). Hover elevates via `0 4px 12px rgba(37, 99, 235, 0.28)`.
- **Secondary / Ghost**: High-translucency background `rgba(255, 255, 255, 0.8)`, border `1px solid #E2E8F0`, text `#1E293B`. Hover states transition to `rgba(241, 245, 249, 0.8)` with active border `rgba(124, 58, 237, 0.4)`.

### Chips & Semantic Status Badges
- **Status Indicators (Pill format)**:
  - *Embedding / Vectorizing*: Soft teal tint `rgba(13, 148, 136, 0.08)`, border `rgba(13, 148, 136, 0.2)`, text `#0F766E`, prefixed with a pulsating micro-dot.
  - *Agent Reasoning / LangGraph Routing*: Soft violet tint `rgba(124, 58, 237, 0.08)`, border `rgba(124, 58, 237, 0.25)`, text `#6D28D9`.
  - *Retrieval Match Score*: Monospace font (`JetBrains Mono`), slate background `rgba(241, 245, 249, 0.9)`, border `rgba(203, 213, 225, 0.6)`, text `#334155`.

### Input Fields & Prompt Composer
- **Chat Input Bar**: Floating, pill-rounded or `rounded-xl` glass container (`rgba(255, 255, 255, 0.9)` with 20px backdrop blur). Inset actions for context file attach, model selector chip, and variable prompt insertion. Focus triggers an electric blue-to-violet hairline border transition.
- **Search & Configuration Fields**: Crisp white fill, `1px solid #E2E8F0`, smooth transition to `#2563EB` border on focus with `0 0 0 3px rgba(37, 99, 235, 0.12)`.

### Cards & Graph Nodes
- **LangGraph Node Cards**: Built with `rounded-lg` glassmorphic backplates. Header shows node state (e.g., `RetrieveContext`, `RouteQuery`, `FormatResponse`), token usage ticker, and latency badge. Active executing nodes display a moving ambient gradient border.
- **RAG Chunk Preview Card**: Structured card presenting extracted citation metadata, cosine similarity score badge, and chunk boundary highlights with highlighted query terms in light blue tint (`rgba(37, 99, 235, 0.08)`).

### Checkboxes, Radio Buttons & Toggles
- Custom toggle switches feature a smooth track switching between inactive slate `#E2E8F0` and active dual-stop gradient (`#2563EB` to `#7C3AED`) with a crisp white elevation knob. Checkboxes use `rounded-sm` squares with sharp white checks on solid blue fill.