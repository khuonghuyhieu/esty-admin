<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Compact Admin UI

- Inspect `src/components/ui/index.tsx`, `src/components/ui/admin.module.css` and existing consumers first. Import `Button`, `Input`, `Select`, `Textarea`, `Panel`, `ScrollArea` and `Table` from `@/components/ui` as needed. Extend repeated patterns there instead of copying controls. Keep data, permissions, validation decisions and workflows in the feature.
- Follow `src/features/workspace-foundation/login-screen.tsx` for labeled inputs, native refs and explicit button types. `Panel` renders a section; retain native fieldsets and legends for grouped forms. Follow `src/features/fulfillment/draft-screen.tsx` for `<ScrollArea aria-label="Editable export preview"><Table>…</Table></ScrollArea>` with a caption and scoped headers. Do not add a second tab stop to the wrapper.
- Independent client roots use `{...adminSurface}` and `adminClass` together, as in `src/features/application-preview/application-shell.tsx`. Native dialogs inherit through the DOM; apply both to a separate portal container if introduced. Use `--ui-control`, `--ui-gap`, `--ui-card`, `--ui-row`, `--ui-edge` and `--ui-shadow` for feature-specific layouts.
- Use Admin-scoped tokens, including in dialogs and portal roots. Preserve Doodle shapes, contrast and readable typography. Keep landing and privacy unchanged. Never use page zoom or transforms for density.
- At desktop 100% aim for a 224px sidebar, 24px page inset, 16px cards, 8–20px gaps, 34–36px controls, 14px body and 13px tables with 8–10px cell padding. Fit columns to content. On narrow/touch screens allow wrapping and 44px targets; contain wide data inside its own scroll region.
- Avoid heavy pointer and section focus borders. Show keyboard focus with contrasting fill or underline, retain forced-colors indicators, and preserve validation messages and invalid states. Prefer thin, auto-hiding overlay scrollbars without layout shifts; retain native dragging, keyboard and touch scrolling where overlays are unavailable.
- Verify changed journeys with functional and Playwright tests, including keyboard traversal, focus return, both scroll axes, narrow overflow and public routes. Run lint, typecheck and production build. Compare matched desktop and mobile screenshots against the baseline and application reference; label zoom approximations. Record actual results and limitations in `PROJECT_STATE.md`, not planned checks as passes.
