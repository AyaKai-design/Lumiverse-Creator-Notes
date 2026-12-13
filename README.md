# Lumiverse Creator Notes

A Lumiverse Spindle extension that adds a **Creator Notes** button directly alongside each character card's **Edit** and **Favorite** controls on the character selection/search screen, opening that card's creator notes in a dedicated **Creator Notes** drawer tab without clicking into the card.

## Features

- **Card Action Button:** Appears alongside the Edit/Favorite buttons on Grid, Single-Column, and List-View character cards (including virtualized and search-filtered results), and also supports `[data-spindle-mount="character_browser_card_actions"]`. Clicking it stops propagation so the card itself is never opened.
- **Dedicated Creator Notes Tab:** Opens the **Creator Notes** tab in the ViewportDrawer with:
  - Character avatar, name, creator, and tags
  - Formatted Markdown view (XSS-safe DOM rendering) and Raw plain-text toggle
  - One-click Copy to clipboard & Refresh
  - Recent characters switcher and searchable **All Characters** library browser with a **Has Notes** filter
- **Live Updates & Permissions:** Updates automatically on `CHARACTER_EDITED`, `CHARACTER_CREATED`, `CHARACTER_DELETED`, and `CHARACTER_DUPLICATED` events, and prompts cleanly if the `characters` permission has not yet been granted.

## Commands

```bash
bun install
bun run check   # typecheck + unit/lifecycle tests + build dist/backend.js and dist/frontend.js
```

## Rollback / Removal

Disable or remove **Creator Notes** from Lumiverse's Extensions panel. All injected card buttons, styles, and the drawer tab are removed cleanly on disable/unload.
