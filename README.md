# Persistent Inspect Editor (Chrome Extension)

Visually edit **any website** directly in your browser — like Chrome DevTools' Inspect Element, except **every change is saved locally and automatically reapplied** after refreshing, closing the browser, or revisiting the site.

## Key Features

- **No-Code Visual Customizer (Shopify-Style)**: Click any element and customize it with plain-English visual controls — no CSS knowledge required:
  - **Icon Studio**: Click any icon (`<svg>` or icon font) to swap it from a built-in searchable library of 56 crisp icons, recolor it with palette swatches (even hardcoded-fill SVGs), resize it with a slider, adjust line thickness, rotate, or add a circular/rounded badge.
  - **One-Click Style Presets**: Restyle buttons (Primary, Pill, Dark, Outline, Soft, Success, Danger, Gradient) and sections/cards (Clean Card, Dark Card, Glass, Highlight) in one click.
  - **Visual Controls**: Curated color palettes, font style cards, text size/spacing/roundness/shadow/opacity sliders, photo upload + crop/shape/filter sliders, and collapsible accordion sections.
  - **Developer Mode Still Included**: Collapsible *Developer & Raw CSS* section plus dedicated **HTML** and **CSS** tabs for power users.
- **Advanced Inspector Panel** (isolated in a closed Shadow DOM so website CSS never breaks the editor):
  - **Design Tab**: Organized into 8 sections — *Text, Appearance, Layout, Typography, Background, Borders, Effects, Advanced*.
  - **HTML Tab**: Interactive parent/sibling/child DOM tree, syntax-highlighted source preview, safe inner-HTML editor, and element insertion templates.
  - **CSS Tab**: Custom CSS manager supporting full selectors, `:hover` / pseudo-classes, `@media` queries, `!important` override toggle, and whole-site vs. single-page scoping.
  - **Changes Tab**: Per-page and whole-site list of every saved modification with locate, edit, toggle, delete, element search, and search-and-replace text.
  - **History Tab**: Full session Undo/Redo (`Ctrl+Z` / `Ctrl+Shift+Z`) plus persistent site modification timeline.
- **Resilient Persistence Engine**:
  - Stored in `chrome.storage.local` keyed by website origin (`site:<origin>`).
  - Multi-signal element identification combining stable IDs, `data-testid`/ARIA/name/href attributes, non-hashed class names, anchored ancestor paths, and a fuzzy element fingerprint fallback (never relying solely on brittle `nth-child()` paths).
  - `MutationObserver` + SPA route detection automatically reapplies changes to dynamically loaded content and client-side navigations while draining self-inflicted mutations to prevent infinite loops.
- **Popup & Saved Changes Dashboard**:
  - Quick popup with editing toggle, live modification counts, preview-original mode, site pause toggle, and reset.
  - Full-page dashboard to browse customized websites, inspect/edit/delete individual changes or CSS rules, temporarily pause websites, export/import JSON backups (with merge or replace), and configure global settings (dark/light/system theme, default scope, dynamic reapply).
- **Safe by Design**:
  - Saved HTML and imported backups are sanitized to strip `<script>`, `<iframe>`, `<object>`, inline event handlers (`on*`), and `javascript:` URLs.
  - Supports Trusted Types policies for sites with strict CSP.

## Installation (Chrome Developer Mode)

1. Open Chrome and navigate to `chrome://extensions/`.
2. Enable **Developer mode** using the toggle in the top-right corner.
3. Click **Load unpacked**.
4. Select the `persistent-editor/` folder containing `manifest.json`.
5. (Optional) Pin **Persistent Inspect Editor** to your Chrome toolbar for one-click access.
6. (Optional) To edit local `file://` HTML files, click **Details** on the extension card and turn on **Allow access to file URLs**.

## Usage

- Click the extension icon and press **Enter Visual Editing Mode** (or press `Alt+Shift+E` on any page, or right-click any element → **Edit Element with Persistent Editor**).
- Click any element to select it; double-click to edit text directly on the page.
- Use the floating draggable toolbar for quick actions (select/interact toggle, edit text, styles, HTML, hide, delete, duplicate, move, undo, redo, preview original, inspector panel, exit).
- Press `?` while in editing mode to view all keyboard shortcuts.
- Refresh the page or restart Chrome — your edits are automatically restored.

## Project Structure

```text
persistent-editor/
├── manifest.json                 # Manifest V3 configuration
├── background/
│   └── service-worker.js         # Context menu, shortcuts, badge & tab coordination
├── content/
│   ├── util.js                   # Sanitizer, Trusted Types, shared helpers
│   ├── selector.js               # Multi-signal CSS selector & fingerprint engine
│   ├── persistence.js            # chrome.storage.local store & cross-tab sync
│   ├── applier.js                # Reversible DOM & CSSStyleSheet applier
│   ├── history.js                # Coalescing Undo/Redo history stack
│   ├── mutation-observer.js      # Dynamic DOM & SPA route watcher
│   ├── editor-ui.js              # Shadow DOM styles, icons & hyperscript helper
│   ├── editor.js                 # Floating toolbar, overlays & advanced inspector
│   ├── content.js                # document_start bootstrap & message bridge
│   └── styles.css                # Minimal page-level editing outline styles
├── popup/
│   ├── popup.html
│   ├── popup.css
│   └── popup.js
├── dashboard/
│   ├── dashboard.html
│   ├── dashboard.css
│   └── dashboard.js
├── assets/
│   └── icons/                    # 16, 32, 48, 128 px PNG icons
└── README.md
```

## Known Limitations & Browser Security Restrictions

- **Protected Chrome Pages**: Chrome prevents all extensions from running on `chrome://`, `chrome-extension://`, `edge://`, `about:`, and Chrome Web Store pages. The popup detects these and explains why editing is unavailable.
- **Cross-Origin `<iframe>` Elements**: Because content scripts run on the top-level document (`all_frames: false`), elements inside cross-origin iframes cannot be directly selected or modified due to Same-Origin Policy restrictions.
- **Closed Shadow DOM on Target Sites**: Elements nested inside a website's own closed Shadow DOM cannot be queried from the outer document; selecting inside an open Shadow DOM climbs to its host element so selectors remain valid.
- **Strict Content Security Policy (CSP)**: Custom CSS uses `document.adoptedStyleSheets` (constructable stylesheets) with a `<style>` fallback, which works on most CSP-protected sites, though external image URLs you paste may still be blocked by a site's `img-src` CSP (uploading a local image embeds it as a data URL if allowed by `img-src`).
- **Major Website Redesigns**: If a website completely removes or rewrites an element so neither its fallback selectors nor its fingerprint match, the extension gracefully skips it and surfaces a clear warning in the **Changes** tab.
