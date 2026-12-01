// Entry driver: solves every cube of a set and writes /output/<id>/solution.txt.
// Budgeting is by search nodes only, never by the clock, so two runs of this program
// on the same set produce byte-identical outputs.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, initTables, moveName, solve, solveAxes } from './solver.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Fixed work budgets (search nodes). Calibrated so the whole set finishes well inside
// the 60 s wall on one CPU: table build ~2 s, safety ~2-3 s, improvement ~35 s.
const SAFETY_NODES = 50_000_000;
const PASS1_NODES = 10_000_000;
const PASS2_NODES = 100_000_000;
const PASS2_SLOTS = 2;
const PASS3_NODES = 300_000_000;
const PASS4_NODES = 100_000_000;
const TOTAL_IMPROVE_NODES = 700_000_000;

initTables();

const ids = readdirSync(I).sort();
const best = new Map();

function writeOut(id, moves) {
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}

// Pass 0 (safety): a first solution of at most 22 moves for every cube, so no cube is ever left unanswered.
for (const id of ids) {
  try {
    const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
    if (cube === null) throw new Error('bad cube.txt');
    const r = solve(cube, { maxLength: 22, nodes: SAFETY_NODES, first: true });
    if (r.moves === null) throw new Error('no safety solution');
    best.set(id, r.moves);
  } catch {
    best.set(id, []);
  }
}

// Pass 1: a short fixed improvement budget for every cube, split over the three axes.
let spent = 0;
for (const id of ids) {
  try {
    const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const cur = best.get(id);
    if (cur.length === 0) continue;
    const r = solveAxes(facelets, { maxLength: cur.length - 1, nodesPerAxis: Math.floor(PASS1_NODES / 3), first: false });
    spent += r.nodes;
    if (r.moves !== null) best.set(id, r.moves);
  } catch { /* keep the safety solution */ }
}

// Pass 2: medium slots for the longest solutions first. Two slots only: the third
// longest cube's 100M slot historically buys nothing, and its budget funds pass 4.
const bigSlot = new Set();
const order = [...ids].sort((a, b) => best.get(b).length - best.get(a).length || (a < b ? -1 : 1));
let p2count = 0;
for (const id of order) {
  if (p2count >= PASS2_SLOTS) break;
  if (spent >= TOTAL_IMPROVE_NODES - PASS3_NODES - PASS4_NODES) break;
  try {
    const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const cur = best.get(id);
    if (cur.length === 0) continue;
    const budget = Math.min(PASS2_NODES, TOTAL_IMPROVE_NODES - PASS3_NODES - PASS4_NODES - spent);
    const r = solveAxes(facelets, { maxLength: cur.length - 1, nodesPerAxis: Math.floor(budget / 3), first: false });
    spent += r.nodes;
    bigSlot.add(id);
    p2count++;
    if (r.moves !== null) best.set(id, r.moves);
  } catch { /* keep the current best */ }
}

// Pass 3 (deep): one deep slot for the single longest remaining solution. Deep searches
// occasionally find far shorter solutions (a 15-move answer turned up at this depth).
const order3 = [...ids].sort((a, b) => best.get(b).length - best.get(a).length || (a < b ? -1 : 1));
for (const id of order3) {
  if (spent >= TOTAL_IMPROVE_NODES - PASS4_NODES) break;
  try {
    const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const cur = best.get(id);
    if (cur.length === 0) continue;
    const budget = Math.min(PASS3_NODES, TOTAL_IMPROVE_NODES - PASS4_NODES - spent);
    const r = solveAxes(facelets, { maxLength: cur.length - 1, nodesPerAxis: Math.floor(budget / 3), first: false });
    spent += r.nodes;
    bigSlot.add(id);
    if (r.moves !== null) best.set(id, r.moves);
  } catch { /* keep the current best */ }
  break; // only the single worst cube gets the deep slot
}

// Pass 4 (spread): one medium slot for the longest cube that has not had a large
// slot yet, so the budget also reaches a longest cube the earlier passes skipped.
// Ties go to the later id, which spreads the search over a different cube than the
// longest-first order already covered.
const order4 = [...ids]
  .filter((id) => !bigSlot.has(id))
  .sort((a, b) => best.get(b).length - best.get(a).length || (a < b ? 1 : -1));
for (const id of order4) {
  if (spent >= TOTAL_IMPROVE_NODES) break;
  try {
    const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const cur = best.get(id);
    if (cur.length === 0) continue;
    const budget = Math.min(PASS4_NODES, TOTAL_IMPROVE_NODES - spent);
    const r = solveAxes(facelets, { maxLength: cur.length - 1, nodesPerAxis: Math.floor(budget / 3), first: false });
    spent += r.nodes;
    if (r.moves !== null) best.set(id, r.moves);
  } catch { /* keep the current best */ }
  break; // only one spread slot
}

for (const id of ids) writeOut(id, best.get(id));
