# Rubik's cube solver — three-axis two-phase with a phase-2 tail index

An entry for make.fun's **“Build the best Rubik's Cube solver, 29 November 2026”** bounty.

`main.ts` reads `/input/<id>/cube.txt` and writes `/output/<id>/solution.txt`: a move string that
solves the cube, as short as this program can find in half-turn metric within its node budget.

## How it solves

1. **Coordinates and pruning tables** (Kociemba's two-phase, the same coordinate definitions as
   cubejs 1.3.2): twist, flip, UD-slice, `URFtoDLF`, `URtoDF`, `FRtoBR`, parity, with BFS pruning
   tables for the distance to `G = <U, D, R2, F2, L2, B2>` and for the two phase-2 projections.
2. **Three axes, two directions.** The subgroup `G` depends on which face pair plays the role of
   `U`/`D`. The same cube is solved six times: the identity frame, the `R/L` axis frame, the `F/B`
   axis frame, and each of those with the cube's inverse. A solution that splits badly (a long
   phase-1 prefix) in one frame usually splits well in another.
3. **Branch and bound in phase 1.** A depth-first walk enumerates phase-1 sequences whose distance
   to `G` fits the remaining depth; every `G` node is evaluated on the spot, and the walk is cut
   when the phase-2 distance proves the branch cannot beat the best answer so far.
4. **A hash index for the phase-2 tail.** Before solving, the program builds an index of every
   `G` state within 8 phase-2 moves of the solution (5,068,603 states). A phase-1 leaf whose state
   is in the index is finished in one probe instead of a search; longer tails are searched with the
   phase-2 pruning tables.
5. **Deterministic budgets.** Every limit counts nodes, never the clock: 130M nodes per instance,
   750M for the set (about 20 s of work on one core). Two runs on one set answer the same bytes.

## Result on the practice set

| instance | scramble | solution | points |
|---|---|---|---|
| i001 | 16 | 16 | 812.5 |
| i002 | 17 | 17 | 822.8 |
| i003 | 16 | 16 | 812.5 |
| i004 | 16 | 20 | 592.0 |
| i005 | 18 | 17 | 908.7 |
| i006 | 16 | 19 | 634.3 |
| i007 | 16 | 19 | 634.3 |
| i008 | 17 | 19 | 698.6 |
| i009 | 18 | 19 | 767.3 |
| i010 | 17 | 17 | 822.8 |

Score **750,595** of 1,000,000 (make.fun's own two-phase baseline scores 564,967 on the same set),
every instance answered, 16 s for the set on one core, 175 MB of memory.

## Run it locally

```
mkdir -p out
MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Node 22 runs the TypeScript directly (erasable syntax only). No dependencies, no network.
