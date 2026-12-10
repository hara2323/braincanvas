# Project Overview
BrainCanvas: a desktop canvas app for organizing thoughts with cards, frames, lines and Mermaid, used side by side with Claude Code. Boards are JSON Canvas files in a `.braincanvas/` folder placed in any folder of a repo.
`docs/design.md` is the source of truth for design decisions. Read it before implementing; update it when a decision changes.

# Commands
- `npm run dev`: start the app with hot reload. To inspect the window from tools, add `REMOTE_DEBUGGING_PORT=<port>` and use the Chrome DevTools Protocol (port 9222 is often taken by Chrome).
- `npm test`: unit tests (Vitest). Single file: `npx vitest run tests/<target>.test.ts`.
- `npm run typecheck`, `npm run lint`, `npm run format`.
- `npm run build`: typecheck, then production build into `out/`.

# Code Conventions
- TypeScript strict. Lint with ESLint, format with Prettier (configs from the electron-vite template).
- File and folder names: kebab-case (`board-file.ts`). React components: PascalCase (`CardNode.tsx`).
- Unit tests: `tests/<target>.test.ts` (Vitest). E2E tests: `tests/e2e/` (Playwright).
- Do not name files after dependencies (`mermaid.ts`, `electron.ts`).

# Architecture
- Entry points follow electron-vite defaults: do not move `src/main/index.ts`, `src/preload/index.ts`, `src/renderer/index.html`. Renderer code sits directly in `src/renderer/` (no `src/renderer/src/`). Build output `out/` and packages `dist/` are git-ignored.
- `src/board/`: board rules (JSON Canvas read/write, card placement, version policy). Pure TypeScript: no imports from Electron, Node or React.
- `main` and `renderer` may import `board`; `board` imports nothing from the app. `renderer` reaches files only through the preload API.
- `tests/fixtures/`: sample boards with generic content.
- `bin/braincanvas`: CLI launcher. `skills/braincanvas/SKILL.md`: Claude Code skill that teaches agents the board format.
- Create folders only when needed. Split `src/main/` or `src/renderer/` into role folders once a group of related files appears. shadcn/ui parts copied into the app go in `src/renderer/ui/`.

# Workflow
- One GitHub issue, branch and PR per implementation phase.
- Implement a phase in small steps: after each step, start the app so the user can try it, then settle details with the user before moving on.
- Manual testing with real boards: `~/study_dir/research/cap_milestone_checker/.braincanvas/`.

# Constraints
- Never enable raw HTML rendering of card Markdown (e.g. `rehype-raw`). If HTML is needed, pass it through a sanitizer. Keep the renderer without direct Node access (`contextIsolation` on, `nodeIntegration` off).
