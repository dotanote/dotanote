# Agent guide

## Code style

- Comments explain only the why that the code cannot show. Do not restate what the code does.
- Never put plan or task IDs (S#, L#, T#, D#) in code or comments. They belong in the commit message.
- No emojis in code, comments or UI strings.
- When a task touches a file, clean it in the same change: trim comments to the why and replace `any` with real types.

## Checks

Before handing a change over, run `pnpm test`, `pnpm type-check`, `pnpm lint` and `pnpm build`. `docs/development.md` lists what each command does.
