# DDEV Afterglow UI Kit v1.1.0

The fixed visual language of **DDEV Studio** for every FiveM NUI script. Clone a script from
`_template/` and the kit is already wired — **do not fork or restyle it per script**.

## What's new in v1.1.0

The "GTA VI-era glow-up" pass, ported from the accepted `ddev_farm` design:

- **8px default radius** (`var(--ddev-radius-xs)`) for chrome: buttons, badges, cards,
  inputs/selects, modal panel, toasts. Only true circles and toggle/streak pills stay round.
- **Uniform button metrics**: base 36px tall / `0 16px`, `--sm` 30px / `0 12px`,
  `--lg` 40px / `0 20px`, `--icon` 36×36 (`--sm` 32×32); glass secondary, sunset primary,
  aqua/danger/ghost variants; single `--ddev-focus-ring` on focus-visible.
- **Badges**: no more `::before` dot; tight `0.02em` tracking.
- **Inputs/selects**: 34px tall, 12.5px text, single focus ring (neutral border, no cyan glow stack).
- **Glass surfaces**: cards, modal panel and toasts use `--ddev-surface` + `blur(14px) saturate(1.2)`
  with strong borders and `--ddev-shadow-lg`.
- **New helpers**: `.ddev-row` (flat hairline row with soft `.is-active` / `.is-current` /
  `.is-dirty` / `.is-done` states), `.ddev-switch` (pill toggle), `.ddev-num`
  (Bebas display numbers, `--sm`/`--lg`), `.ddev-scroll` (thin token scrollbars).
- **Transparency fix**: `:root` is `color-scheme: light` now (CEF otherwise paints a dark
  canvas over transparent NUI); the dark widget scheme moved to `.ddev-body`.
- **Tighter type**: `--ddev-tracking-wide` and `--ddev-tracking-eyebrow` clamped to `0.02em`.

## Files

| File | Purpose |
| --- | --- |
| `tokens.css` | Palette, sunset gradients, fonts, spacing, radii, shadows, motion |
| `ui-kit.css` | Primitives: buttons, cards, badges, fields, rows, switch, numbers, scrollbars, modal, toasts, brand footer |
| `ui-kit.js` | Modal/toast behaviour, delegated open/close, NUI helpers (`window.DDEV`) |
| `fonts/` | Self-hosted Bebas Neue + Manrope (SIL OFL, licenses included) |
| `preview.html` | Standalone showcase of every primitive (design QA, not shipped in `files {}`) |

## Wiring (already done in `_template/fxmanifest.lua`)

```lua
ui_page 'web/index.html'

files {
    'web/ui-kit/tokens.css',
    'web/ui-kit/ui-kit.css',
    'web/ui-kit/ui-kit.js',
    'web/ui-kit/fonts/bebas-neue-latin-400.woff2',
    'web/ui-kit/fonts/manrope-latin-400.woff2',
    'web/ui-kit/fonts/manrope-latin-600.woff2',
    'web/ui-kit/fonts/manrope-latin-800.woff2',
    'web/index.html',
    'web/css/app.css',
    'web/js/app.js',
}
```

```html
<link rel="stylesheet" href="ui-kit/tokens.css">
<link rel="stylesheet" href="ui-kit/ui-kit.css">
...
<body class="ddev-body">
    ...
    <script src="ui-kit/ui-kit.js"></script>
</body>
```

`ui-kit/` sits inside `web/` beside `index.html`, `css/` and `js/`. Every path is relative
(`ui-kit/...`), which works in FiveM NUI, plain `file://` browsers and the OpenCode in-app
browser preview (parent-folder assets are refused there).

## Tokens (never hardcode raw colors in script CSS)

| Group | Examples |
| --- | --- |
| Palette | `--ddev-midnight`, `--ddev-cream`, `--ddev-mist`, `--ddev-muted`, `--ddev-aqua`, `--ddev-sun`, `--ddev-danger` |
| Sunset | `--ddev-sunset-orange`, `--ddev-sunset-pink`, `--ddev-sunset-violet`, `--ddev-sunset`, `--ddev-sunset-soft` |
| Surfaces | `--ddev-surface`, `--ddev-surface-raised`, `--ddev-surface-inset`, `--ddev-glass-strong`, `--ddev-scrim` |
| Type | `--ddev-font-display`, `--ddev-font-body`, `--ddev-text-xs` … `--ddev-display-xl` |
| Shape | `--ddev-radius-xs` … `--ddev-radius-pill`, `--ddev-space-1` … `--ddev-space-16` |
| Depth | `--ddev-shadow-sm/md/lg`, `--ddev-glow-pink`, `--ddev-glow-aqua` |
| Motion | `--ddev-ease`, `--ddev-dur-fast`, `--ddev-dur`, `--ddev-dur-slow` |

## Components

- **Buttons** — `.ddev-btn` (36px, 8px radius) + `--primary`, `--glass`, `--aqua`,
  `--danger`, `--ghost`; sizes `--sm` (30px), `--lg` (40px), `--block`, `--icon` (36×36).
- **Cards** — `.ddev-card` (glass, 8px radius, strong border), `--aqua`, `--flat`, `--quiet`,
  `--interactive`; inner parts `.ddev-card__header`, `__title`, `__text`, `__footer`.
- **Badges** — `.ddev-badge` + `--sunset`, `--aqua`, `--sun`, `--danger`, `--plain` (no dot).
- **Fields** — `.ddev-field`, `.ddev-label`, `.ddev-input`, `.ddev-select`, `.ddev-hint`
  (34px tall, single focus ring).
- **Rows** — `.ddev-row` flat hairline row; states `.is-active`, `.is-current`, `.is-dirty`
  (soft sunset wash + inset ring), `.is-done` (muted text).
- **Switch** — `.ddev-switch` pill toggle button (`role="switch"`, `.on` = aqua).
- **Numbers** — `.ddev-num` Bebas display numbers (`--sm` 14px, default 18px, `--lg` 21px).
- **Scroll** — `.ddev-scroll` thin token-colored scrollbar area.
- **Modal** — markup below; open with `data-ddev-modal-open="<id>"` or `DDEV.openModal(id)`.
- **Toasts** — `DDEV.toast({ type, title, message, timeout })`; types `info`, `success`,
  `warning`, `error`; `timeout: 0` keeps it until dismissed.
- **Brand footer** — `.ddev-brand-footer` at the bottom of panels/modals.
- **Typography helpers** — `.ddev-display` (+ `--sunset`, `--sm/md/lg/xl`), `.ddev-eyebrow`,
  `.ddev-muted`, `.ddev-code`, `.ddev-stack`, `.ddev-divider`.

### Modal markup

```html
<div class="ddev-modal" id="my-modal" hidden aria-hidden="true" role="dialog"
     aria-modal="true" aria-labelledby="my-modal-title">
    <div class="ddev-modal__backdrop" data-ddev-modal-close></div>
    <div class="ddev-modal__panel" role="document">
        <header class="ddev-modal__header">
            <div>
                <p class="ddev-modal__eyebrow">Section label</p>
                <h2 class="ddev-modal__title" id="my-modal-title">Dialog title</h2>
            </div>
            <button type="button" class="ddev-btn ddev-btn--glass ddev-btn--icon ddev-btn--sm"
                    data-ddev-modal-close aria-label="Close dialog">×</button>
        </header>
        <div class="ddev-modal__body">...</div>
        <footer class="ddev-modal__footer">
            <button type="button" class="ddev-btn ddev-btn--ghost" data-ddev-modal-close>Cancel</button>
            <button type="button" class="ddev-btn ddev-btn--primary">Confirm</button>
        </footer>
    </div>
</div>
```

Escape closes the top modal, Tab is trapped inside it, backdrop click closes it, and focus
returns to the opener. Add `data-ddev-autofocus` to the element that should receive focus.

## JS API (`window.DDEV`)

| Call | Behaviour |
| --- | --- |
| `DDEV.openModal(id, opener?)` | Opens a `.ddev-modal`; remembers the opener for focus restore |
| `DDEV.closeModal(id?)` / `DDEV.closeAllModals()` | Closes one (or the top) / all modals |
| `DDEV.toast({ type, title, message, timeout })` | Returns the toast element; stack is capped at 4 |
| `DDEV.dismissToast(el)` | Plays the exit animation and removes it |
| `DDEV.nuiPost(event, data)` | `fetch('https://<resource>/<event>')`, JSON reply or `null` outside FiveM |
| `DDEV.nuiOn(cb)` | Subscribes to `window` messages that carry a string `action` |
| `DDEV.isNui` | `true` only when `GetParentResourceName` exists |

## Rules

1. Never edit tokens inside a script; change the kit here in `_template/web/ui-kit/` and clone it.
2. No raw hex colors, font stacks or radii in `web/css/app.css` — only `var(--ddev-*)`
   (chrome radius defaults to `var(--ddev-radius-xs)`; circles/pills only where truly round).
3. Every panel/dialog includes the brand footer; every destructive action uses `--danger`.
4. Use original artwork/icons only — no Rockstar/GTA logos, screenshots or leaked assets.
5. Keep `preview.html` out of `fxmanifest.lua` `files {}`; it is a design QA page.
6. Test both `preview.html` and the script panel in a browser before FiveM.
