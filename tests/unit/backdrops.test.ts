import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BACKDROPS } from '../../src/phone/backdrops';
import { parseCtl } from '../../src/shared/protocol';

const SCENES_DIR = join(__dirname, '../../src/tv/scenes');
/** TV scenes that are not games: no background, the plain camera picture. */
const NOT_GAMES = ['menu', 'check', 'setup'];

function sceneNames(): string[] {
  return readdirSync(SCENES_DIR)
    .filter((f) => f.endsWith('.ts'))
    .map((f) => /readonly name = '([a-z-]+)'/.exec(readFileSync(join(SCENES_DIR, f), 'utf8')))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => m[1]);
}

describe('game backgrounds', () => {
  it('every game scene on the TV has a background, and nothing else does', () => {
    const games = sceneNames().filter((n) => !NOT_GAMES.includes(n));
    expect(games).toHaveLength(6);
    expect(Object.keys(BACKDROPS).sort()).toEqual(games.sort());
  });

  it('the scene message carries a scene name and nothing odd', () => {
    expect(parseCtl('{"t":"scene","scene":"bubble-beat"}')).toEqual({ t: 'scene', scene: 'bubble-beat' });
    expect(parseCtl('{"t":"scene","scene":"<b>"}')).toBeNull();
    expect(parseCtl('{"t":"scene","scene":7}')).toBeNull();
    expect(parseCtl('{"t":"scene","scene":"' + 'a'.repeat(41) + '"}')).toBeNull();
  });
});

describe('silhouette check', () => {
  it('tells an empty silhouette from one with a child in it', async () => {
    const { maskHasContent } = await import('../../src/phone/mask-read');
    expect(maskHasContent(new Float32Array(100_000))).toBe(false);
    const d = new Float32Array(100_000);
    d.fill(0.9, 40_000, 60_000);
    expect(maskHasContent(d)).toBe(true);
  });
});
