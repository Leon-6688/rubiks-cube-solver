# Rubik's Cube Solver

A two-phase (Kociemba-style) solver for the 3x3x3 cube, written from scratch for
the make.fun `rubiks-cube-solver-01` bounty.

## How it works

`main.ts` reads every cube in the input directory (`cube.txt`, Kociemba's 54-letter
facelet string) and writes one `solution.txt` per cube. The solver in `solver.mjs` is
a from-scratch implementation of Kociemba's two-phase algorithm:

- Cubie model with corner/edge orientation and permutation coordinates
- Move tables and BFS pruning tables built at startup (~2 s)
- Phase 1: iterative deepening to the `<U, D, R2, F2, L2, B2>` subgroup
- Phase 2: iterative deepening inside the subgroup
- Each cube is also solved in two rotated frames (a different face pair as the
  "vertical" axis) and the shortest verified solution wins

## Budgeting

The search is budgeted purely by node counts, never by the clock, so two runs on
the same set produce byte-identical outputs. The whole set runs in ~30 s on one
CPU, inside the 60 s wall budget.

- Safety pass: first solution of at most 22 moves for every cube (no cube is ever
  left unanswered)
- Pass 1: short improvement budget for every cube
- Pass 2: the remaining budget goes to the longest solutions first

## Practice-set score

On the kit's practice set this scores **737,377** (house baseline: 564,967),
with per-instance lengths 16, 19, 16, 15, 17, 20, 20, 19, 20, 20. Whole-set
wall time is ~41 s on one CPU, inside the 60 s budget.

## Run it

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Requires Node 22+. No dependencies, no network.
