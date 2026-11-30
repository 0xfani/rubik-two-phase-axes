// The solver: Kociemba's two-phase structure (coordinates, move tables and pruning tables in the
// style of cubejs 1.3.2, MIT), driven by a branch-and-bound phase-1 walk over the three axes of the
// cube, with a hash index for short phase-2 tails. Every limit counts nodes, never time, so the
// answer is the same on every machine.

import { BASIC, Cube } from './cube.ts';

// Solver engine v2: branch-and-bound over phase-1 depth with counters and an optional
// twist x flip pruning table (max of three admissible bounds for distance-to-G1).

const Cnk = (n, k) => {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) { s *= i; s /= j; }
  return s;
};
const factorial = (n) => { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };
const rotateLeft = (a, l, r) => { const t = a[l]; for (let i = l; i < r; i++) a[i] = a[i + 1]; a[r] = t; };
const rotateRight = (a, l, r) => { const t = a[r]; for (let i = r; i > l; i--) a[i] = a[i - 1]; a[l] = t; };

function permutationIndex(corners, start, end, fromEnd = false) {
  const maxOur = end - start;
  const maxB = factorial(maxOur + 1);
  const maxAll = corners ? 7 : 11;
  const name = corners ? 'cp' : 'ep';
  const our = new Array(maxOur + 1).fill(0);
  return {
    set(cube, index) {
      for (let i = 0; i <= maxOur; i++) our[i] = i + start;
      let b = index % maxB;
      let a = (index / maxB) | 0;
      const perm = cube[name];
      for (let i = 0; i <= maxAll; i++) perm[i] = -1;
      for (let j = 1; j <= maxOur; j++) {
        let k = b % (j + 1);
        b = (b / (j + 1)) | 0;
        while (k > 0) { rotateRight(our, 0, j); k--; }
      }
      let x = maxOur;
      if (fromEnd) {
        for (let j = 0; j <= maxAll; j++) {
          const c = Cnk(maxAll - j, x + 1);
          if (a - c >= 0) { perm[j] = our[maxOur - x]; a -= c; x--; }
        }
      } else {
        for (let j = maxAll; j >= 0; j--) {
          const c = Cnk(j, x + 1);
          if (a - c >= 0) { perm[j] = our[x]; a -= c; x--; }
        }
      }
      return cube;
    },
    get(cube) {
      const perm = cube[name];
      for (let i = 0; i <= maxOur; i++) our[i] = -1;
      let a = 0, b = 0, x = 0;
      if (fromEnd) {
        for (let j = maxAll; j >= 0; j--) if (start <= perm[j] && perm[j] <= end) { a += Cnk(maxAll - j, x + 1); our[maxOur - x] = perm[j]; x++; }
      } else {
        for (let j = 0; j <= maxAll; j++) if (start <= perm[j] && perm[j] <= end) { a += Cnk(j, x + 1); our[x] = perm[j]; x++; }
      }
      for (let j = maxOur; j >= 0; j--) {
        let k = 0;
        while (our[j] !== start + j) { rotateLeft(our, 0, j); k++; }
        b = (j + 1) * b + k;
      }
      return a * maxB + b;
    },
  };
}

const COORD = {
  twist: {
    set(cube, twist) { let parity = 0; for (let i = 6; i >= 0; i--) { const ori = twist % 3; twist = (twist / 3) | 0; cube.co[i] = ori; parity += ori; } cube.co[7] = (3 - (parity % 3)) % 3; return cube; },
    get(cube) { let v = 0; for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i]; return v; },
  },
  flip: {
    set(cube, flip) { let parity = 0; for (let i = 10; i >= 0; i--) { const ori = flip % 2; flip = (flip / 2) | 0; cube.eo[i] = ori; parity += ori; } cube.eo[11] = (2 - (parity % 2)) % 2; return cube; },
    get(cube) { let v = 0; for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i]; return v; },
  },
  URFtoDLF: permutationIndex(true, 0, 5),
  URtoUL: permutationIndex(false, 0, 2),
  UBtoDF: permutationIndex(false, 3, 5),
  URtoDF: permutationIndex(false, 0, 5),
  FRtoBR: permutationIndex(false, 8, 11, true),
};

const cornerParity = (cube) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++;
  return s % 2;
};

const N_TWIST = 2187, N_FLIP = 2048, N_FRtoBR = 11880, N_SLICE1 = 495, N_SLICE2 = 24;
const N_URFtoDLF = 20160, N_URtoDF = 20160, N_URtoUL = 1320, N_UBtoDF = 1320;

const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

const mkNext1 = (strict) => Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (let face = 0; face < 6; face++) {
    if (last !== 6) {
      if (face === last) continue;
      if (strict && face === last - 3) continue;
    }
    for (let p = 0; p < 3; p++) out.push(face * 3 + p);
  }
  return Int8Array.from(out);
});
const NEXT1_STRICT = mkNext1(true);
const NEXT1_FULL = mkNext1(false);
const NEXT2 = Array.from({ length: 7 }, (_, last) => Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))));

const T = { ready: false };

function moveTable(corners, coord, size) {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  const apply = corners ? 'cornerMultiply' : 'edgeMultiply';
  for (let i = 0; i < size; i++) {
    COORD[coord].set(cube, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) { cube[apply](BASIC[j]); table[i * 18 + j * 3 + k] = COORD[coord].get(cube); }
      cube[apply](BASIC[j]);
    }
  }
  return table;
}

/** Breadth-first pruning table (queue based, far faster than rescanning). */
function pruningTable(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  table[0] = 0;
  queue[tail++] = 0;
  const nm = moves.length;
  while (head < tail) {
    const i = queue[head++];
    const d = table[i] + 1;
    for (let k = 0; k < nm; k++) {
      const j = next(i, moves[k]);
      if (table[j] === 255) { table[j] = d; queue[tail++] = j; }
    }
  }
  return table;
}

export function initTables(opts = {}) {
  if (T.ready) return T;
  const t0 = Date.now();
  T.twist = moveTable(true, 'twist', N_TWIST);
  T.flip = moveTable(false, 'flip', N_FLIP);
  T.FRtoBR = moveTable(false, 'FRtoBR', N_FRtoBR);
  T.URFtoDLF = moveTable(true, 'URFtoDLF', N_URFtoDLF);
  T.URtoDF = moveTable(false, 'URtoDF', N_URtoDF);
  T.URtoUL = moveTable(false, 'URtoUL', N_URtoUL);
  T.UBtoDF = moveTable(false, 'UBtoDF', N_UBtoDF);
  T.merge = new Int32Array(336 * 336);
  const a = new Cube(), b = new Cube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      COORD.URtoUL.set(a, x);
      COORD.UBtoDF.set(b, y);
      let v = 0;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) { v = -1; break; }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = v === -1 ? -1 : COORD.URtoDF.get(b);
    }
  }
  const all = Array.from({ length: 18 }, (_, m) => m);
  T.sliceTwist = pruningTable(N_SLICE1 * N_TWIST, all, (i, m) => {
    const slice = i % N_SLICE1, twist = (i / N_SLICE1) | 0;
    return T.twist[twist * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceFlip = pruningTable(N_SLICE1 * N_FLIP, all, (i, m) => {
    const slice = i % N_SLICE1, flip = (i / N_SLICE1) | 0;
    return T.flip[flip * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceURFtoDLFParity = pruningTable(N_SLICE2 * N_URFtoDLF * 2, MOVES2, (i, m) => {
    const parity = i % 2, slice = ((i / 2) | 0) % N_SLICE2, c = ((i / 2 / N_SLICE2) | 0);
    return (T.URFtoDLF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.sliceURtoDFParity = pruningTable(N_SLICE2 * N_URtoDF * 2, MOVES2, (i, m) => {
    const parity = i % 2, slice = ((i / 2) | 0) % N_SLICE2, c = ((i / 2 / N_SLICE2) | 0);
    return (T.URtoDF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  {
    const SIZE = N_TWIST * N_FLIP;
    const tf = new Uint8Array(SIZE).fill(255);
    const q = new Int32Array(SIZE);
    let head = 0, tail = 0;
    tf[0] = 0; q[tail++] = 0;
    while (head < tail) {
      const i = q[head++];
      const tw = (i / N_FLIP) | 0, fl = i % N_FLIP;
      const nd = tf[i] + 1;
      for (let m = 0; m < 18; m++) {
        const j = T.twist[tw * 18 + m] * N_FLIP + T.flip[fl * 18 + m];
        if (tf[j] === 255) { tf[j] = nd; q[tail++] = j; }
      }
    }
    T.twistFlip = tf;
  }
  T.ready = true;
  T.buildMs = Date.now() - t0;
  return T;
}
{ T as tables, NEXT1_STRICT, NEXT1_FULL, NEXT2, MOVES2, IN_MOVES2, PARITY_MOVE,
  N_TWIST, N_FLIP, N_SLICE1, N_SLICE2, N_URFtoDLF, N_URtoDF, N_URtoUL, N_UBtoDF, N_FRtoBR, COORD };


const T2 = T;
const init2 = initTables;

// ---------------------------------------------------------------- G1 hash index

const HASH_BITS = 23;
const HASH_SIZE = 1 << HASH_BITS;
let IDX = null;

const pow2 = (n) => n;

const keyOf = (u, f, d, p) => (((u * 11880 + f) * 20160 + d) * 2 + p);

export function buildIndex(tail = 7) {
  if (IDX && IDX.tail >= tail) return IDX;
  init2();
  const keys = new Float64Array(HASH_SIZE).fill(-1);
  const dist = new Uint8Array(HASH_SIZE);
  const mask = HASH_SIZE - 1;
  const h = (k) => {
    const lo = (k % 4294967296) | 0;
    const hi = (k / 4294967296) | 0;
    let x = Math.imul(lo ^ hi, 0x9e3779b1);
    x ^= x >>> 15;
    x = Math.imul(x, 0x85ebca6b);
    return (x ^ (x >>> 13)) & mask;
  };
  const cube = new Cube();
  const cap = 1 << 23;
  const qK = new Float64Array(cap);
  const qD = new Uint8Array(cap);
  const qL = new Uint8Array(cap);
  let head = 0, tailI = 1;
  const k0 = keyOf(COORD.URFtoDLF.get(cube), COORD.FRtoBR.get(cube), COORD.URtoDF.get(cube), cornerParity(cube));
  qK[0] = k0; qD[0] = 0; qL[0] = 6;
  let slot = h(k0);
  while (keys[slot] !== -1) slot = (slot + 1) & mask;
  keys[slot] = k0; dist[slot] = 0;
  let count = 1;
  while (head < tailI) {
    const k = qK[head], dep = qD[head], last = qL[head];
    head++;
    if (dep >= tail) continue;
    const u = Math.floor(k / 2 / 20160 / 11880), r1 = k - u * 2 * 20160 * 11880;
    const f = Math.floor(r1 / 2 / 20160), r2 = r1 - f * 2 * 20160;
    const d = Math.floor(r2 / 2), p = r2 - d * 2;
    const next = NEXT2[last];
    for (let i = 0; i < next.length; i++) {
      const m = next[i];
      const nk = keyOf(T2.URFtoDLF[u * 18 + m], T2.FRtoBR[f * 18 + m], T2.URtoDF[d * 18 + m], PARITY_MOVE[p][m]);
      let s = h(nk);
      while (keys[s] !== -1 && keys[s] !== nk) s = (s + 1) & mask;
      if (keys[s] === -1) {
        keys[s] = nk; dist[s] = dep + 1;
        qK[tailI] = nk; qD[tailI] = dep + 1; qL[tailI] = (m / 3) | 0;
        tailI++; count++;
        if (tailI >= cap) throw new Error('index overflow');
      }
    }
  }
  IDX = { keys, dist, mask, h, count, tail };
  return IDX;
}

function tailDist(u, f, d, p) {
  const k = keyOf(u, f, d, p);
  const { keys, dist, mask, h } = IDX;
  let s = h(k);
  for (;;) {
    const v = keys[s];
    if (v === -1) return 99;
    if (v === k) return dist[s];
    s = (s + 1) & mask;
  }
}

function tailMoves0(u, f, d, p, n, last0) {
  const out = [];
  let cu = u, cf = f, cd = d, cp = p, last = last0;
  for (let step = n; step > 0; step--) {
    const next = NEXT2[last];
    let moved = false;
    for (let i = 0; i < next.length; i++) {
      const m = next[i];
      const nu = T2.URFtoDLF[cu * 18 + m], nf = T2.FRtoBR[cf * 18 + m], nd = T2.URtoDF[cd * 18 + m], np = PARITY_MOVE[cp][m];
      if (tailDist(nu, nf, nd, np) === step - 1) { out.push(m); cu = nu; cf = nf; cd = nd; cp = np; last = (m / 3) | 0; moved = true; break; }
    }
    if (!moved) throw new Error('tail');
  }
  return out;
}
function tailMoves(u, f, d, p, n, last0 = 6) {
  try { return tailMoves0(u, f, d, p, n, last0); } catch { return tailMoves0(u, f, d, p, n, 6); }
}

/** cancels adjacent same-face moves */
function normalize(ms) {
  const out = [];
  for (const m of ms) {
    if (out.length && ((out[out.length - 1] / 3) | 0) === ((m / 3) | 0)) {
      const a = out[out.length - 1] % 3, b = m % 3;
      const sum = (a === 1 ? 2 : a === 0 ? 1 : -1) + (b === 1 ? 2 : b === 0 ? 1 : -1);
      const face = (m / 3) | 0;
      out.pop();
      const s2 = ((sum % 4) + 4) % 4;
      if (s2 === 1) out.push(face * 3);
      else if (s2 === 2) out.push(face * 3 + 1);
      else if (s2 === 3) out.push(face * 3 + 2);
    } else out.push(m);
  }
  return out;
}

const invMove = (m) => (m % 3 === 1 ? m : m % 3 === 0 ? m + 2 : m - 2);

export function inverseCube(c) {
  const o = new Cube();
  for (let i = 0; i < 8; i++) o.cp[c.cp[i]] = i;
  for (let i = 0; i < 8; i++) o.co[c.cp[i]] = (3 - c.co[i]) % 3;
  for (let i = 0; i < 12; i++) o.ep[c.ep[i]] = i;
  for (let i = 0; i < 12; i++) o.eo[c.ep[i]] = c.eo[i];
  return o;
}

// ---------------------------------------------------------------- all-moves quotient tables

let DEEP = null;
export function buildDeep() {
  if (DEEP) return DEEP;
  init2();
  const size = 20160 * 24 * 2;
  const mk = (coord, table) => {
    const out = new Uint8Array(size).fill(255);
    const q = new Int32Array(size);
    let head = 0, tail = 0;
    out[0] = 0; q[tail++] = 0;
    const all = [];
    for (let m = 0; m < 18; m++) all.push(m);
    while (head < tail) {
      const i = q[head++];
      const c = (i / 2) | 0, sl = c % 24, cc = (c / 24) | 0, p = i % 2;
      const nd = out[i] + 1;
      for (let k = 0; k < 18; k++) {
        const m = all[k];
        const j = ((table[cc * 18 + m] * 24 + ((T2.FRtoBR[sl * 24 * 18 + m] / 24) | 0)) * 2) + PARITY_MOVE[p][m];
        if (out[j] === 255) { out[j] = nd; q[tail++] = j; }
      }
    }
    return out;
  };
  DEEP = { corner: mk('URFtoDLF', T2.URFtoDLF), edge: mk('URtoDF', T2.URtoDF) };
  return DEEP;
}

// ---------------------------------------------------------------- search

const d1sOf = (flip, twist, slice) => {
  const a = T2.sliceFlip[N_SLICE1 * flip + slice], b = T2.sliceTwist[N_SLICE1 * twist + slice];
  let m = a > b ? a : b;
  if (T2.twistFlip) { const c = T2.twistFlip[twist * N_FLIP + flip]; if (c > m) m = c; }
  return m;
};
const d2sOf = (u, f, d, p) => {
  const a = T2.sliceURtoDFParity[(N_SLICE2 * d + f) * 2 + p];
  const b = T2.sliceURFtoDLFParity[(N_SLICE2 * u + f) * 2 + p];
  return a > b ? a : b;
};

/** classic two-phase, first answer under maxLen */
export function classic(cube, maxLen, nodeCap) {
  const flip0 = COORD.flip.get(cube), twist0 = COORD.twist.get(cube);
  const frtobr0 = COORD.FRtoBR.get(cube), slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const u0 = COORD.URFtoDLF.get(cube), uul0 = COORD.URtoUL.get(cube), udf0 = COORD.UBtoDF.get(cube);
  const path = new Int8Array(48);
  let best = null, stop = false, spent = 0, bestLen = maxLen + 1;
  function p2(depth, togo, u, f, d, pa, last) {
    if (++spent > nodeCap) { stop = true; return false; }
    if (togo === 0) return d2sOf(u, f, d, pa) === 0;
    if (d2sOf(u, f, d, pa) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (p2(depth + 1, togo - 1, T2.URFtoDLF[u * 18 + m], T2.FRtoBR[f * 18 + m], T2.URtoDF[d * 18 + m], PARITY_MOVE[pa][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }
  function start2(d1) {
    let u = u0, f = frtobr0, pa = parity0, uul = uul0, udf = udf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      u = T2.URFtoDLF[u * 18 + m]; f = T2.FRtoBR[f * 18 + m];
      pa = PARITY_MOVE[pa][m]; uul = T2.URtoUL[uul * 18 + m]; udf = T2.UBtoDF[udf * 18 + m];
    }
    const d = T2.merge[uul * 336 + udf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    for (let d2 = d2sOf(u, f, d, pa); d1 + d2 < bestLen; d2++) {
      if (p2(d1, d2, u, f, d, pa, last)) { best = Array.from(path.subarray(0, d1 + d2)); bestLen = d1 + d2; return true; }
      if (stop) return false;
    }
    return false;
  }
  function p1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodeCap) { stop = true; return; }
    if (togo === 0) { if (d1sOf(flip, twist, slice) === 0) start2(depth); return; }
    if (d1sOf(flip, twist, slice) > togo) return;
    const next = NEXT1_STRICT[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      p1(depth + 1, togo - 1, T2.flip[flip * 18 + m], T2.twist[twist * 18 + m], (T2.FRtoBR[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }
  for (let d1 = 0; d1 < bestLen && !stop; d1++) p1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: spent };
}

/**
 * solve(cube, {nodes, maxD1, maxTail, tail, fallbackNodes, trace})
 */
export function solve(cube, opts = {}) {
  init2(); buildIndex(opts.tail ?? 7);
  const budget = opts.budget && typeof opts.budget.used === 'number' ? opts.budget : null;
  const deep = opts.deep === true;
  const shuffle = opts.shuffle === true;
  if (deep) buildDeep();
  let nodes = opts.nodes ?? 40000000;
  if (budget) nodes = Math.min(nodes, budget.left);
  const maxD1 = opts.maxD1 ?? 12;
  const maxTail = opts.maxTail ?? 8;
  const trace = opts.trace ?? null;

  let fb = classic(cube, 21, opts.fallbackNodes ?? 1200000);
  if (!fb.moves) fb = classic(cube, 24, 40000000);
  let best = fb.moves, bestLen = best ? best.length : 99;

  const path = new Int8Array(48);
  const pfx = new Int8Array(16);
  let spent = 0, leaves = 0, lookups = 0, hits = 0, stop = false;

  function record(d1, p, u, f, d, pa, last) {
    const t = tailDist(u, f, d, pa);
    lookups++;
    if (t === 99) return;
    hits++;
    const tot = d1 + p + t;
    if (tot >= bestLen) return;
    const tail = tailMoves(u, f, d, pa, t, last);
    const raw = [];
    for (let i = 0; i < d1; i++) raw.push(path[i]);
    for (let i = 0; i < p; i++) raw.push(pfx[i]);
    for (const m of tail) raw.push(m);
    const out = normalize(raw);
    if (out.length >= bestLen) return;
    best = out; bestLen = out.length;
    if (trace) trace(`  found ${bestLen} d1=${d1} p=${p} t=${t}`);
  }

  function view(c0, share, d1cap) {
    const flip0 = COORD.flip.get(c0), twist0 = COORD.twist.get(c0);
    const frtobr0 = COORD.FRtoBR.get(c0), slice0 = (frtobr0 / 24) | 0;
    const parity0 = cornerParity(c0);
    const u0 = COORD.URFtoDLF.get(c0), uul0 = COORD.URtoUL.get(c0), udf0 = COORD.UBtoDF.get(c0), urtodf0 = COORD.URtoDF.get(c0);
    const limit = spent + share;

    function search2(d1, p, u, f, d, pa, last) {
      if (stop) return;
      const base = d1 + p;
      if (base + d2sOf(u, f, d, pa) >= bestLen) return;
      const t = tailDist(u, f, d, pa);
      lookups++;
      if (t !== 99) {
        if (base + t < bestLen) record(d1, p, u, f, d, pa, last);
        return;
      }
      if (p >= maxTail) return;
      const next = NEXT2[last];
      for (let k = 0; k < next.length; k++) {
        const m = next[k];
        pfx[p] = m;
        search2(d1, p + 1, T2.URFtoDLF[u * 18 + m], T2.FRtoBR[f * 18 + m], T2.URtoDF[d * 18 + m], PARITY_MOVE[pa][m], (m / 3) | 0);
        if (stop) return;
      }
    }

    function leaf(d1, last) {
      leaves++;
      let u = u0, f = frtobr0, pa = parity0, uul = uul0, udf = udf0;
      for (let i = 0; i < d1; i++) {
        const mm = path[i];
        u = T2.URFtoDLF[u * 18 + mm]; f = T2.FRtoBR[f * 18 + mm];
        pa = PARITY_MOVE[pa][mm]; uul = T2.URtoUL[uul * 18 + mm]; udf = T2.UBtoDF[udf * 18 + mm];
      }
      const d = T2.merge[uul * 336 + udf];
      search2(d1, 0, u, f, d, pa, last);
    }

    function rec(depth, flip, twist, frtobr, last) {
      if (++spent > limit) { stop = true; return; }
      const slice = (frtobr / 24) | 0;
      const h = d1sOf(flip, twist, slice);
      if (depth + h > d1cap) return;
      if (h === 0) {
        leaves++;
        let u = u0, f = frtobr0, pa = parity0, uul = uul0, udf = udf0;
        for (let i = 0; i < depth; i++) {
          const mm = path[i];
          u = T2.URFtoDLF[u * 18 + mm]; f = T2.FRtoBR[f * 18 + mm];
          pa = PARITY_MOVE[pa][mm]; uul = T2.URtoUL[uul * 18 + mm]; udf = T2.UBtoDF[udf * 18 + mm];
        }
        const dd = T2.merge[uul * 336 + udf];
        search2(depth, 0, u, f, dd, pa, last);
        if (depth + d2sOf(u, f, dd, pa) >= bestLen) return;
      }
      if (depth >= d1cap) return;
      const next = NEXT1_STRICT[last];
      const n = next.length;
      let off = 0;
      if (shuffle) off = (Math.imul(flip ^ Math.imul(twist, 0x85ebca6b) ^ frtobr, 0x9e3779b1) >>> 0) % n;
      for (let i = 0; i < n; i++) {
        const m = next[off + i < n ? off + i : off + i - n];
        path[depth] = m;
        rec(depth + 1, T2.flip[flip * 18 + m], T2.twist[twist * 18 + m], T2.FRtoBR[slice * 24 * 18 + m], (m / 3) | 0);
        if (stop) return;
      }
    }
    {
      const n0 = spent, l0 = leaves, h0 = hits;
      rec(0, flip0, twist0, frtobr0, 6);
      if (trace) trace(`view nodes=${spent - n0} leaves=${leaves - l0} hits=${hits - h0} best=${bestLen}`);
    }
  }

  const nAxes = Math.min(opts.axes ?? 1, FACE_PERM.length);
  const share = Math.floor(nodes / (2 * nAxes));
  const mAx = opts.maxD1Axes ?? null;
  const maxD1Axes = mAx ?? Array.from({ length: nAxes }, () => maxD1);
  for (let a = 0; a < nAxes; a++) {
    const base = a === 0 ? cube : rotateCube(cube, a);
    for (let dir = 0; dir < 2; dir++) {
      stop = false;
      const c0 = dir === 0 ? base : inverseCube(base);
      const before = bestLen;
      const prevBest = best;
      view(c0, share, maxD1Axes[a]);
      if (bestLen < before) {
        let sol = best;
        if (dir === 1) { const o = []; for (let i = sol.length - 1; i >= 0; i--) o.push(invMove(sol[i])); sol = o; }
        if (a !== 0) sol = unrotateMoves(sol, a);
        best = sol;
      } else {
        best = prevBest;
      }
    }
  }
  if (budget) budget.left -= spent;
  return { moves: best, nodes: spent, leaves, lookups, hits };
}

// ---------------------------------------------------------------- axis views

const FACES = 'URFDLB';
// grid coordinate of a facelet: face f, row r (1..3), col c (1..3) -> 3D integer vector
function faceletVec(f, r, c) {
  const x = c - 2, y = r - 2;
  switch (FACES[f]) {
    case 'U': return [x, 1, y];
    case 'D': return [x, -1, -y];
    case 'F': return [x, -y, 1];
    case 'B': return [-x, -y, -1];
    case 'R': return [1, -y, -x];
    default: return [-1, -y, x];   // L
  }
}
// and back: which facelet of face f' carries the vector w
const NORMAL = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
function vecOnFace(f, w) {
  for (let r = 1; r <= 3; r++) for (let c = 1; c <= 3; c++) {
    const u = faceletVec(f, r, c);
    if (u[0] === w[0] && u[1] === w[1] && u[2] === w[2]) return 9 * f + 3 * (r - 1) + (c - 1);
  }
  return -1;
}
/** the 54 facelet permutation of the rigid rotation x -> M x, and its face permutation */
function rotationPerm(M) {
  const perm = new Int8Array(54).fill(-1);
  const faceMap = {};
  const mul = (v) => [M[0][0] * v[0] + M[0][1] * v[1] + M[0][2] * v[2],
                      M[1][0] * v[0] + M[1][1] * v[1] + M[1][2] * v[2],
                      M[2][0] * v[0] + M[2][1] * v[1] + M[2][2] * v[2]];
  for (let f = 0; f < 6; f++) {
    const n = mul(NORMAL[f]);
    let nf = -1;
    for (let g = 0; g < 6; g++) if (NORMAL[g][0] === n[0] && NORMAL[g][1] === n[1] && NORMAL[g][2] === n[2]) nf = g;
    faceMap[FACES[nf]] = FACES[f];
    for (let r = 1; r <= 3; r++) for (let c = 1; c <= 3; c++) {
      const j = vecOnFace(nf, mul(faceletVec(f, r, c)));
      perm[j] = 9 * f + 3 * (r - 1) + (c - 1);
    }
  }
  return { perm, faceMap };
}
const FACE_PERM = [
  { name: 'UD', M: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] },
  { name: 'RL', M: [[0, 1, 0], [-1, 0, 0], [0, 0, 1]] },
  { name: 'FB', M: [[1, 0, 0], [0, 0, -1], [0, 1, 0]] },
].map((v, i) => ({ ...v, ...rotationPerm(v.M) }));

/** the cube as it reads after the whole puzzle is rotated by the axis view */
const RENAME = FACE_PERM.map((v) => {
  const r = new Array(6);
  for (const g of Object.keys(v.faceMap)) r[FACES.indexOf(v.faceMap[g])] = g;   // old letter -> new letter
  return r;
});
export function rotateCube(c, a) {
  const s = c.toFacelets();
  const { perm } = FACE_PERM[a];
  const ren = RENAME[a];
  let out = '';
  for (let i = 0; i < 54; i++) out += ren[FACES.indexOf(s[perm[i]])];
  return Cube.fromFacelets(out);
}
/** a move list of the rotated view, mapped back to the original frame */
function unrotateMoves(moves, a) {
  const p = FACE_PERM[a].faceMap;          // new face letter -> original face letter
  const out = [];
  for (const m of moves) out.push(FACES.indexOf(p[FACES[(m / 3) | 0]]) * 3 + (m % 3));
  return out;
}
