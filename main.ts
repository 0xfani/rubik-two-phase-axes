// make.fun rubik bounty entry: read every instance's cube, write a move string that solves it.
// The search is deterministic: every limit counts nodes, never the clock, and the two executions of
// an entry must answer the same bytes (the rules require it). One wall budget covers the whole set,
// so the global node budget below is split across the instances by a fixed per-instance cap.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.ts';
import { buildIndex, initTables, solve } from './engine.ts';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/** nodes one instance may spend */
const PER_INSTANCE = 160_000_000;
/** nodes the whole set may spend (the wall is 60 s for the set; this is about 24 s of work here) */
const SET_BUDGET = 800_000_000;

initTables();
buildIndex(8);

const ids = readdirSync(I).sort();
const budget = { used: 0, left: SET_BUDGET };
for (let k = 0; k < ids.length; k++) {
  const id = ids[k];
  // the set's wall is shared fairly: no instance may starve the ones after it
  const share = Math.min(PER_INSTANCE, Math.floor(budget.left / (ids.length - k)));
  const text = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = Cube.fromFacelets(text);
  let moves = null;
  if (cube !== null) {
    const r = solve(cube, {
      nodes: share,
      budget,
      axes: 3,
      maxD1: 12,
      maxD1Axes: [12, 12, 11],
      maxTail: 9,
      tail: 8,
      shuffle: true,
    });
    moves = r.moves;
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (moves === null ? [] : moves).map(moveName).join(' ') + '\n');
}
