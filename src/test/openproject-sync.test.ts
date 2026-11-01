import { describe, expect, it } from 'vitest';
import { parseOddFeature } from '../../tools/openproject/sync.mjs';

const COMMIT_URL = 'https://github.com/dotanote/dotanote/commit';

function taskMeta(taskLine: string): string | null {
  const markdown = ['## Tasks', '', '### Phase 5: Desktop', '', taskLine, '', '## Log'].join('\n');
  const [phase] = parseOddFeature(markdown) as { tasks: { meta: string | null }[] }[];
  return phase.tasks[0].meta;
}

describe('parseOddFeature task metadata', () => {
  it('links every commit sha to its GitHub commit page', () => {
    expect(taskMeta('- [x] 5.3 Model download | S1, S13 | inline | commit: e7f2aec, bd3178b')).toBe(
      `Specs: S1, S13 · Route: inline · Commit: [e7f2aec](${COMMIT_URL}/e7f2aec), ` +
        `[bd3178b](${COMMIT_URL}/bd3178b)`
    );
  });

  it('keeps a task without a commit as plain text', () => {
    expect(taskMeta('- [ ] 10.1 Spike | S14 | spike | commit: —')).toBe(
      'Specs: S14 · Route: spike · Commit: —'
    );
  });
});
