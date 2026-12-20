# Agent guide

## Code style

- Comments explain only the why that the code cannot show. Do not restate what the code does.
- Never put plan or task IDs (S#, L#, T#, D#) in code or comments. They belong in the commit message.
- No emojis in code, comments or UI strings.
- When a task touches a file, clean it in the same change: trim comments to the why and replace `any` with real types.

## Checks

Before handing a change over, run `pnpm test`, `pnpm type-check`, `pnpm lint` and `pnpm build`. `docs/development.md` lists what each command does.

## Authorship

- Everything pushed to GitHub (commits, merges, tags, pull requests, comments, releases) is authored by the repository owner, `Sebaslopez-dev <sebaslopez@proton.me>`. Set `git config user.name` and `git config user.email` to that before the first commit of a session.
- Never name Claude, Anthropic, an AI agent or an assistant as author, committer or co-author, and never mention them as the tool that made the change: no `Co-Authored-By` trailers, no "Generated with" footers, no session links.
- Before every push, check that `git log --format='%an %ae %cn %ce%n%b' origin/main..HEAD` shows none of them.
