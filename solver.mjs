// My own implementation of Kociemba's two-phase algorithm for the 3x3x3 cube.
// Written from scratch for the rubiks-cube-solver-01 bounty: coordinates, move tables,
// pruning tables and an iterative-deepening two-phase search. Deterministic: the search
// counts nodes only, never the clock.

export const FACES = 'URFDLB';

// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR.
const URF = 0, UFL = 1, ULB = 2, UBR = 3, DFR = 4, DLF = 5, DBL = 6, DRB = 7;
const UR = 0, UF = 1, UL = 2, UB = 3, DR = 4, DF = 5, DL = 6, DB = 7, FR = 8, FL = 9, BL = 10, BR = 11;

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800];
const CNK = (() => {
  const t = [];
  for (let n = 0; n <= 12; n++) {
    t[n] = [];
    for (let k = 0; k <= 12; k++) t[n][k] = k > n ? 0 : k === 0 || k === n ? 1 : t[n - 1][k - 1] + t[n - 1][k];
  }
  return t;
})();

/** The six face turns as cubie permutations and orientation deltas (Kociemba's definition). */
const BASIC = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

const fidx = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [fidx('U', 9), fidx('R', 1), fidx('F', 3)], [fidx('U', 7), fidx('F', 1), fidx('L', 3)],
  [fidx('U', 1), fidx('L', 1), fidx('B', 3)], [fidx('U', 3), fidx('B', 1), fidx('R', 3)],
  [fidx('D', 3), fidx('F', 9), fidx('R', 7)], [fidx('D', 1), fidx('L', 9), fidx('F', 7)],
  [fidx('D', 7), fidx('B', 9), fidx('L', 7)], [fidx('D', 9), fidx('R', 9), fidx('B', 7)],
];
const EDGE_FACELET = [
  [fidx('U', 6), fidx('R', 2)], [fidx('U', 8), fidx('F', 2)], [fidx('U', 4), fidx('L', 2)], [fidx('U', 2), fidx('B', 2)],
  [fidx('D', 6), fidx('R', 8)], [fidx('D', 2), fidx('F', 8)], [fidx('D', 4), fidx('L', 8)], [fidx('D', 8), fidx('B', 8)],
  [fidx('F', 6), fidx('R', 4)], [fidx('F', 4), fidx('L', 6)], [fidx('B', 6), fidx('L', 4)], [fidx('B', 4), fidx('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** A cube in cubie form. cp/co: 8 corners, ep/eo: 12 edges. -1 marks "don't care" slots. */
export class Cube {
  constructor() {
    this.cp = [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }
  clone() {
    const c = new Cube();
    c.cp = this.cp.slice(); c.co = this.co.slice(); c.ep = this.ep.slice(); c.eo = this.eo.slice();
    return c;
  }
  cornerMultiply(m) {
    const cp = new Array(8), co = new Array(8);
    for (let to = 0; to < 8; to++) {
      const from = m.cp[to];
      cp[to] = this.cp[from];
      co[to] = this.cp[from] < 0 ? 0 : (this.co[from] + m.co[to]) % 3;
    }
    this.cp = cp; this.co = co;
    return this;
  }
  edgeMultiply(m) {
    const ep = new Array(12), eo = new Array(12);
    for (let to = 0; to < 12; to++) {
      const from = m.ep[to];
      ep[to] = this.ep[from];
      eo[to] = this.ep[from] < 0 ? 0 : (this.eo[from] + m.eo[to]) % 2;
    }
    this.ep = ep; this.eo = eo;
    return this;
  }
  /** Apply move number m (face*3 + power: 0 quarter, 1 half, 2 counter-quarter). */
  turn(m) {
    const face = BASIC[(m / 3) | 0];
    for (let k = 0; k <= m % 3; k++) this.cornerMultiply(face).edgeMultiply(face);
    return this;
  }
  apply(moves) { for (const m of moves) this.turn(m); return this; }
  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }
  toFacelets() {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
    for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + this.co[i]) % 3]] = CORNER_COLOR[this.cp[i]][n];
    for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + this.eo[i]) % 2]] = EDGE_COLOR[this.ep[i]][n];
    return out.join('');
  }
  static fromFacelets(s) {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
    const c = new Cube();
    const seenC = new Set();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
      const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
      const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j);
      c.cp[i] = j; c.co[i] = ori;
    }
    const seenE = new Set();
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
      let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j);
      c.ep[i] = j; c.eo[i] = o;
    }
    if (c.toFacelets() !== s) return null;
    return c;
  }
}

export const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

export function parseMoves(text) {
  const out = [];
  for (const tok of text.split(/\s+/)) {
    if (tok === '') continue;
    const m = /^([URFDLB])([2']?)$/.exec(tok);
    if (m === null) return null;
    out.push(FACES.indexOf(m[1]) * 3 + (m[2] === '' ? 0 : m[2] === '2' ? 1 : 2));
  }
  return out;
}

// ---------------------------------------------------------------- ranking helpers

/** rank of sorted positions p[0..k-1] among n slots: sum C(p[i], i+1). */
function combRank(pos, k) {
  let r = 0;
  for (let i = 0; i < k; i++) r += CNK[pos[i]][i + 1];
  return r;
}
/** positions (ascending) of rank r choosing k from n. */
function combUnrank(r, n, k) {
  const pos = new Array(k);
  let x = k;
  for (let j = n - 1; j >= 0 && x > 0; j--) {
    const c = CNK[j][x];
    if (r >= c) { r -= c; pos[--x] = j; }
  }
  return pos;
}
/** Lehmer rank of an ordering of 0..k-1. */
function permRank(order) {
  const k = order.length;
  let r = 0;
  const used = new Array(k).fill(false);
  for (let i = 0; i < k; i++) {
    let c = 0;
    for (let v = 0; v < order[i]; v++) if (!used[v]) c++;
    r += c * FACT[k - 1 - i];
    used[order[i]] = true;
  }
  return r;
}
/** ordering of 0..k-1 with Lehmer rank r. */
function permUnrank(r, k) {
  const vals = [];
  for (let i = 0; i < k; i++) vals.push(i);
  const order = [];
  for (let i = 0; i < k; i++) {
    const f = FACT[k - 1 - i];
    const idx = (r / f) | 0;
    r %= f;
    order.push(vals.splice(idx, 1)[0]);
  }
  return order;
}

/**
 * A "which slots hold cubies lo..hi, and in what order" coordinate.
 * get: combRank(positions) * fact[k] + permRank(order). set: the inverse.
 * Slots outside the tracked set are -1 ("don't care").
 */
function subsetCoord(nSlots, lo, hi) {
  const k = hi - lo + 1;
  const f = FACT[k];
  return {
    get(cube, isCorner) {
      const perm = isCorner ? cube.cp : cube.ep;
      const pos = [];
      const order = [];
      for (let s = 0; s < nSlots; s++) {
        const v = perm[s];
        if (v >= lo && v <= hi) { pos.push(s); order.push(v - lo); }
      }
      return combRank(pos, k) * f + permRank(order);
    },
    set(cube, idx, isCorner) {
      const perm = isCorner ? cube.cp : cube.ep;
      const comb = (idx / f) | 0;
      const order = permUnrank(idx % f, k);
      const pos = combUnrank(comb, nSlots, k);
      for (let s = 0; s < nSlots; s++) perm[s] = -1;
      for (let i = 0; i < k; i++) perm[pos[i]] = order[i] + lo;
      return cube;
    },
  };
}

const COORD = {
  twist: {
    get(cube) { let v = 0; for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i]; return v; },
    set(cube, v) {
      let parity = 0;
      for (let i = 6; i >= 0; i--) { const o = v % 3; v = (v / 3) | 0; cube.co[i] = o; parity += o; }
      cube.co[7] = (3 - (parity % 3)) % 3;
      return cube;
    },
  },
  flip: {
    get(cube) { let v = 0; for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i]; return v; },
    set(cube, v) {
      let parity = 0;
      for (let i = 10; i >= 0; i--) { const o = v % 2; v = (v / 2) | 0; cube.eo[i] = o; parity += o; }
      cube.eo[11] = (2 - (parity % 2)) % 2;
      return cube;
    },
  },
  FRtoBR: subsetCoord(12, 8, 11),   // 11880 = C(12,4) * 4!
  URFtoDLF: subsetCoord(8, 0, 5),   // 20160 = C(8,6) * 6!
  URtoUL: subsetCoord(12, 0, 2),    // 1320 = C(12,3) * 3!
  UBtoDF: subsetCoord(12, 3, 5),    // 1320
  URtoDF: subsetCoord(8, 0, 5),     // 20160, valid only when edges 0..5 sit in slots 0..7
};

const cornerParity = (cube) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++;
  return s % 2;
};

// ---------------------------------------------------------------- tables

const N_TWIST = 2187, N_FLIP = 2048, N_FRtoBR = 11880;
const N_SLICE = 495, N_SLICE2 = 24;
const N_URFtoDLF = 20160, N_URtoDF = 20160, N_URtoUL = 1320, N_UBtoDF = 1320;
const SLICE_HOME = 494; // standard combination rank of the E-slice slots {FR,FL,BL,BR}
const FRtoBR_HOME = SLICE_HOME * N_SLICE2; // 11856: full FRtoBR coord of a phase-2 state with arrangement 0

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

/** Moves allowed after a move of face f (6 = start): no face twice running, opposite faces only in U D, R L, F B order. */
function nextMoves(last, moves) {
  const out = [];
  for (const m of moves) {
    const face = (m / 3) | 0;
    if (last === 6 || (face !== last && face !== last - 3)) out.push(m);
  }
  return out;
}
const ALL18 = Array.from({ length: 18 }, (_, m) => m);
const NEXT1 = Array.from({ length: 7 }, (_, last) => nextMoves(last, ALL18));
const NEXT2 = Array.from({ length: 7 }, (_, last) => nextMoves(last, MOVES2));

const T = { ready: false };

/** Move table for a coordinate: table[i*18 + m] = coordinate after move m. Builds by applying each face turn 1..4 times. */
function moveTable(coord, size, isCorner) {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  for (let i = 0; i < size; i++) {
    coord.set(cube, i, isCorner);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        if (isCorner) cube.cornerMultiply(BASIC[j]); else cube.edgeMultiply(BASIC[j]);
        table[i * 18 + j * 3 + k] = coord.get(cube, isCorner);
      }
      if (isCorner) cube.cornerMultiply(BASIC[j]); else cube.edgeMultiply(BASIC[j]);
    }
  }
  return table;
}

/** Move table for URtoDF (valid only in phase-2 states): only the 10 phase-2 moves are filled. */
function urtodfMoveTable() {
  const table = new Int32Array(N_URtoDF * 18);
  const cube = new Cube();
  for (let i = 0; i < N_URtoDF; i++) {
    COORD.URtoDF.set(cube, i, false);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        cube.edgeMultiply(BASIC[j]);
        const m = j * 3 + k;
        if (IN_MOVES2[m]) table[i * 18 + m] = COORD.URtoDF.get(cube, false);
      }
      cube.edgeMultiply(BASIC[j]);
    }
  }
  return table;
}

/** Breadth-first pruning table over `size` states from `start`, via next(i, m) over `moves`. */
function pruningTable(size, start, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[start] = 0;
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head];
    const d = table[i] + 1;
    for (const m of moves) {
      const j = next(i, m);
      if (table[j] === 255) { table[j] = d; queue.push(j); }
    }
  }
  return table;
}

export function initTables() {
  if (T.ready) return;
  T.twist = moveTable(COORD.twist, N_TWIST, true);
  T.flip = moveTable(COORD.flip, N_FLIP, false);
  T.frtobr = moveTable(COORD.FRtoBR, N_FRtoBR, false);
  T.urftodlf = moveTable(COORD.URFtoDLF, N_URFtoDLF, true);
  T.urtoul = moveTable(COORD.URtoUL, N_URtoUL, false);
  T.ubdf = moveTable(COORD.UBtoDF, N_UBtoDF, false);
  T.urtodf = urtodfMoveTable();
  T.merge = new Int32Array(336 * 336);
  {
    const a = new Cube(), b = new Cube();
    for (let x = 0; x < 336; x++) {
      for (let y = 0; y < 336; y++) {
        COORD.URtoUL.set(a, x, false);
        COORD.UBtoDF.set(b, y, false);
        let bad = false;
        for (let i = 0; i < 12; i++) {
          if (a.ep[i] !== -1) {
            if (b.ep[i] !== -1) { bad = true; break; }
            b.ep[i] = a.ep[i];
          }
        }
        T.merge[x * 336 + y] = bad ? -1 : COORD.URtoDF.get(b, false);
      }
    }
  }
  // Phase-1 pruning: distance to (orientation 0, slice home). Start index is the goal state itself.
  const sliceAfter = (slice, m) => ((T.frtobr[(slice * N_SLICE2) * 18 + m] / N_SLICE2) | 0);
  T.sliceTwist = pruningTable(N_SLICE * N_TWIST, SLICE_HOME, ALL18, (i, m) => {
    const slice = i % N_SLICE, twist = (i / N_SLICE) | 0;
    return T.twist[twist * 18 + m] * N_SLICE + sliceAfter(slice, m);
  });
  T.sliceFlip = pruningTable(N_SLICE * N_FLIP, SLICE_HOME, ALL18, (i, m) => {
    const slice = i % N_SLICE, flip = (i / N_SLICE) | 0;
    return T.flip[flip * 18 + m] * N_SLICE + sliceAfter(slice, m);
  });
  // Phase-2 pruning: distance to solved inside <U, D, R2, F2, L2, B2>, folded with parity.
  const arrAfter = (arr, m) => T.frtobr[(FRtoBR_HOME + arr) * 18 + m] % N_SLICE2;
  const parAfter = (parity, m) => parity ^ (m % 3 === 1 ? 0 : 1);
  T.sliceURFtoDLFParity = pruningTable(N_SLICE2 * N_URFtoDLF * 2, 0, MOVES2, (i, m) => {
    const parity = i % 2, slice = ((i / 2) | 0) % N_SLICE2, c = ((i / 2 / N_SLICE2) | 0);
    return (T.urftodlf[c * 18 + m] * N_SLICE2 + arrAfter(slice, m)) * 2 + parAfter(parity, m);
  });
  T.sliceURtoDFParity = pruningTable(N_SLICE2 * N_URtoDF * 2, 0, MOVES2, (i, m) => {
    const parity = i % 2, slice = ((i / 2) | 0) % N_SLICE2, c = ((i / 2 / N_SLICE2) | 0);
    return (T.urtodf[c * 18 + m] * N_SLICE2 + arrAfter(slice, m)) * 2 + parAfter(parity, m);
  });
  T.ready = true;
}

// ---------------------------------------------------------------- the search

/**
 * Shortest solution of `cube` found within `maxLength` moves and `nodes` search nodes.
 * With `first`, stops at the first solution (like a plain two-phase answer); otherwise keeps
 * searching for shorter ones until the node budget is spent. {moves, nodes}; moves null when
 * no solution within maxLength was found. Node-counted only: fully deterministic.
 */
export function solve(cube, { maxLength = 22, nodes = Infinity, first = false } = {}) {
  initTables();
  const flip0 = COORD.flip.get(cube);
  const twist0 = COORD.twist.get(cube);
  const frtobr0 = COORD.FRtoBR.get(cube, false);
  const parity0 = cornerParity(cube);
  const urftodlf0 = COORD.URFtoDLF.get(cube, true);
  const urtoul0 = COORD.URtoUL.get(cube, false);
  const ub0 = COORD.UBtoDF.get(cube, false);

  const { twist, flip, frtobr, urftodlf, urtodf, sliceTwist, sliceFlip, sliceURFtoDLFParity, sliceURtoDFParity, merge } = T;
  const path = new Int8Array(64);
  let best = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let stop = false;

  const dist1 = (fl, tw, sl) => Math.max(sliceFlip[fl * N_SLICE + sl], sliceTwist[tw * N_SLICE + sl]);
  const dist2 = (ud, udlf, fb, pa) => Math.max(
    sliceURtoDFParity[(ud * N_SLICE2 + (fb % N_SLICE2)) * 2 + pa],
    sliceURFtoDLFParity[(udlf * N_SLICE2 + (fb % N_SLICE2)) * 2 + pa],
  );

  function phase2(depth, togo, ud, udlf, fb, pa, last) {
    if (++spent > nodes) { stop = true; return false; }
    if (togo === 0) return dist2(ud, udlf, fb, pa) === 0;
    if (dist2(ud, udlf, fb, pa) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, urtodf[ud * 18 + m], urftodlf[udlf * 18 + m], frtobr[fb * 18 + m], pa ^ (m % 3 === 1 ? 0 : 1), (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let udlf = urftodlf0;
    let fb = frtobr0;
    let pa = parity0;
    let urtoul = urtoul0;
    let ub = ub0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      udlf = urftodlf[udlf * 18 + m];
      fb = frtobr[fb * 18 + m];
      pa ^= (m % 3 === 1 ? 0 : 1);
      urtoul = T.urtoul[urtoul * 18 + m];
      ub = T.ubdf[ub * 18 + m];
    }
    const ud = merge[urtoul * 336 + ub];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(ud, udlf, fb, pa);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, ud, udlf, fb, pa, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (first) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, fl, tw, sl, last) {
    if (++spent > nodes) { stop = true; return; }
    if (togo === 0) {
      if (dist1(fl, tw, sl) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(fl, tw, sl) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, flip[fl * 18 + m], twist[tw * 18 + m], (frtobr[(sl * N_SLICE2) * 18 + m] / N_SLICE2) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, (frtobr0 / N_SLICE2) | 0, 6);
  return { moves: best, nodes: Math.min(spent, nodes) };
}

// ---------------------------------------------------------------- rotated frames
// Solving the same cube with a different face pair as the two-phase "vertical" axis
// searches a different tree and often finds a shorter solution for the same node budget.
// A relabelling by a 3D rotation R: facelet (p, n) moves to (R(p), R(n)) and its colour
// (the face it belongs to) is relabelled by R, so centres still match. A move on face f
// in the relabelled frame is a move on face R^-1(f) in the original frame.

const _coords = (face, r, c) => {
  switch (face) {
    case 0: return { p: [c - 1, 1, r - 1], n: [0, 1, 0] };
    case 1: return { p: [1, 1 - r, 1 - c], n: [1, 0, 0] };
    case 2: return { p: [c - 1, 1 - r, 1], n: [0, 0, 1] };
    case 3: return { p: [c - 1, -1, 1 - r], n: [0, -1, 0] };
    case 4: return { p: [-1, 1 - r, c - 1], n: [-1, 0, 0] };
    default: return { p: [1 - c, 1 - r, -1], n: [0, 0, -1] };
  }
};
const _key = (p, n) => p.join(',') + '|' + n.join(',');
const _indexOf = new Map();
for (let f = 0; f < 6; f++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
  const { p, n } = _coords(f, r, c);
  _indexOf.set(_key(p, n), f * 9 + r * 3 + c);
}
const _NORMALS = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
function _faceMap(fn) {
  const fm = [];
  for (let f = 0; f < 6; f++) {
    const rn = fn(_NORMALS[f]);
    fm.push(_NORMALS.findIndex((n) => n[0] === rn[0] && n[1] === rn[1] && n[2] === rn[2]));
  }
  return fm;
}
const AXES = [
  { name: 'id', fn: ([x, y, z]) => [x, y, z], faceMap: [0, 1, 2, 3, 4, 5] },
  { name: 'x', fn: ([x, y, z]) => [x, -z, y], faceMap: null },
  { name: 'z', fn: ([x, y, z]) => [-y, x, z], faceMap: null },
];
for (const a of AXES) if (!a.faceMap) a.faceMap = _faceMap(a.fn);

function rotateFacelets(s, axis) {
  const out = new Array(54);
  for (let f = 0; f < 6; f++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    const { p, n } = _coords(f, r, c);
    const j = _indexOf.get(_key(axis.fn(p), axis.fn(n)));
    const oldColor = s[f * 9 + r * 3 + c];
    out[j] = FACES[axis.faceMap[FACES.indexOf(oldColor)]];
  }
  return out.join('');
}

function mapMovesBack(moves, axis) {
  const inv = [];
  for (let f = 0; f < 6; f++) inv[axis.faceMap[f]] = f;
  return moves.map((m) => inv[(m / 3) | 0] * 3 + (m % 3));
}

/**
 * Solve `facelets` in each of the three rotated frames with `nodesPerAxis` nodes each
 * and return the shortest verified solution (moves in the original frame), or null.
 * Deterministic: fixed axes, fixed order, fixed node budgets.
 */
export function solveAxes(facelets, { maxLength = 22, nodesPerAxis = 10_000_000, first = false } = {}) {
  const original = Cube.fromFacelets(facelets);
  if (original === null) return null;
  let best = null;
  let spent = 0;
  for (const axis of AXES) {
    const relabelled = axis.name === 'id' ? facelets : rotateFacelets(facelets, axis);
    const cube = Cube.fromFacelets(relabelled);
    if (cube === null) continue;
    const r = solve(cube, { maxLength: best === null ? maxLength : Math.min(maxLength, best.length - 1), nodes: nodesPerAxis, first });
    spent += r.nodes;
    if (r.moves !== null) {
      const back = axis.name === 'id' ? r.moves : mapMovesBack(r.moves, axis);
      // Accept only solutions verified against the original cube.
      if (Cube.fromFacelets(facelets).apply(back).isSolved() && (best === null || back.length < best.length)) best = back;
    }
    if (first && best !== null) break;
  }
  return { moves: best, nodes: spent };
}
