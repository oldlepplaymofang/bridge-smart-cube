/* ============================================================
 * solver-core.js — 三阶魔方逻辑核心
 * 几何引擎(真值) + 紧凑坐标 + 走法表(经验派生+断言校验)
 * 走法集：18面转 + M/r/l (±,2) 共30个状态走法；x/y/z 仅视角
 * ============================================================ */
(function (root) {
'use strict';

/* ---------- 24 个旋转（带符号置换矩阵，行主序） ---------- */
function mulFlat(a, b) {
  const r = new Array(9);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += a[i * 3 + k] * b[k * 3 + j];
      r[i * 3 + j] = s;
    }
  return r;
}
const ROT = [];
{
  const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const RX = [1, 0, 0, 0, 0, -1, 0, 1, 0]; // Rx(+90): y->z, z->-y
  const RY = [0, 0, 1, 0, 1, 0, -1, 0, 0]; // Ry(+90): z->x, x->-z
  const RZ = [0, -1, 0, 1, 0, 0, 0, 0, 1]; // Rz(+90): x->y, y->-x
  const seen = new Map([[I.join(','), 0]]);
  ROT.push(I);
  const queue = [0];
  while (queue.length) {
    const ai = queue.shift();
    for (const g of [RX, RY, RZ]) {
      const m = mulFlat(g, ROT[ai]);
      const k = m.join(',');
      if (!seen.has(k)) { seen.set(k, ROT.length); ROT.push(m); queue.push(ROT.length - 1); }
    }
  }
}
const RMUL = []; // RMUL[a][b] = 旋转 a·b（先施加 b 再施加 a）
const RINV = new Array(24);
for (let a = 0; a < 24; a++) {
  RMUL.push([]);
  for (let b = 0; b < 24; b++) {
    const m = mulFlat(ROT[a], ROT[b]);
    const k = m.join(',');
    // 在已生成的 24 个里查找等价矩阵（群封闭，必然存在）
    let idx = -1;
    for (let i = 0; i < 24; i++) if (ROT[i].join(',') === k) { idx = i; break; }
    RMUL[a].push(idx);
    if (idx === a && a !== 0) { /* noop */ }
  }
  const trans = [ROT[a][0], ROT[a][3], ROT[a][6], ROT[a][1], ROT[a][4], ROT[a][7], ROT[a][2], ROT[a][5], ROT[a][8]];
  const tk = trans.join(',');
  for (let i = 0; i < 24; i++) if (ROT[i].join(',') === tk) { RINV[a] = i; break; }
}
function rotIdxOf(matrix) {
  const k = matrix.join(',');
  for (let i = 0; i < 24; i++) if (ROT[i].join(',') === k) return i;
  throw new Error('matrix not in rotation group');
}
const RX1 = rotIdxOf([1, 0, 0, 0, 0, -1, 0, 1, 0]);
const RY1 = rotIdxOf([0, 0, 1, 0, 1, 0, -1, 0, 0]);
const RZ1 = rotIdxOf([0, -1, 0, 1, 0, 0, 0, 0, 1]);
function rotApply(r, v) {
  const m = ROT[r];
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}
const vecKey = v => v[0] + ',' + v[1] + ',' + v[2];
const classOf = v => (v[0] !== 0 ? 1 : (v[1] !== 0 ? 0 : 2)); // y->0, x->1, z->2
const CLASS_VEC = [[0, 1, 0], [1, 0, 0], [0, 0, 1]];

/* ---------- 位置定义 ---------- */
const CORNERS = [ // 0 URF 1 UFL 2 ULB 3 UBR 4 DFR 5 DLF 6 DBL 7 DRB
  [1, 1, 1], [-1, 1, 1], [-1, 1, -1], [1, 1, -1],
  [1, -1, 1], [-1, -1, 1], [-1, -1, -1], [1, -1, -1],
];
const EDGES = [ // 0 UR 1 UF 2 UL 3 UB 4 DR 5 DF 6 DL 7 DB 8 FR 9 FL 10 BL 11 BR
  [1, 1, 0], [0, 1, 1], [-1, 1, 0], [0, 1, -1],
  [1, -1, 0], [0, -1, 1], [-1, -1, 0], [0, -1, -1],
  [1, 0, 1], [-1, 0, 1], [-1, 0, -1], [1, 0, -1],
];
const posIndexOf = v => {
  for (let i = 0; i < 8; i++) if (CORNERS[i][0] === v[0] && CORNERS[i][1] === v[1] && CORNERS[i][2] === v[2]) return i;
  for (let i = 0; i < 12; i++) if (EDGES[i][0] === v[0] && EDGES[i][1] === v[1] && EDGES[i][2] === v[2]) return i;
  return -1;
};

/* 每个块在家位置的贴纸轴（带符号单位向量） */
function stickerAxes(pos) {
  const out = [];
  for (let i = 0; i < 3; i++) {
    if (pos[i] !== 0) { const v = [0, 0, 0]; v[i] = pos[i]; out.push(v); }
  }
  return out;
}
const CORNER_AXES = CORNERS.map(stickerAxes);
const EDGE_AXES = EDGES.map(stickerAxes);
/* 主贴纸：角块=U/D 色贴纸(±y)；棱块=含U/D色则±y，否则±z(F/B色) */
const CORNER_PRIMARY = CORNERS.map(p => [0, p[1], 0]);
const EDGE_PRIMARY = EDGES.map(p => (p[1] !== 0 ? [0, p[1], 0] : [0, 0, p[2]]));
/* 棱块槽位参考轴 A(p)：槽含 y 轴取 y，否则取 z */
const EDGE_SLOT_REF_CLASS = EDGES.map(p => (p[1] !== 0 ? 0 : 2));

function eoOf(e, p, r) {
  const v = rotApply(r, EDGE_PRIMARY[e]);
  return classOf(v) === EDGE_SLOT_REF_CLASS[p] ? 0 : 1;
}
function coOf(c, r) {
  return classOf(rotApply(r, CORNER_PRIMARY[c]));
}

/* ---------- 有效旋转枚举（用于派生与重建） ---------- */
function validCornerRots(c, p) {
  const slot = new Set(CORNER_AXES[p].map(vecKey));
  const out = [];
  for (let r = 0; r < 24; r++) {
    const ks = CORNER_AXES[c].map(a => vecKey(rotApply(r, a)));
    if (ks.every(k => slot.has(k))) out.push(r);
  }
  return out;
}
function validEdgeRots(e, p) {
  const slot = new Set(EDGE_AXES[p].map(vecKey));
  const out = [];
  for (let r = 0; r < 24; r++) {
    const ks = EDGE_AXES[e].map(a => vecKey(rotApply(r, a)));
    if (ks.every(k => slot.has(k))) out.push(r);
  }
  return out;
}
/* 重建表：reconC[cubie][pos][co] = rotIdx；reconE 同理 */
const reconC = [], reconE = [];
for (let c = 0; c < 8; c++) {
  reconC.push([]);
  for (let p = 0; p < 8; p++) {
    reconC[c].push([-1, -1, -1]);
    for (const r of validCornerRots(c, p)) {
      const o = coOf(c, r);
      if (reconC[c][p][o] !== -1) throw new Error('corner recon collision');
      reconC[c][p][o] = r;
    }
  }
}
for (let e = 0; e < 12; e++) {
  reconE.push([]);
  for (let p = 0; p < 12; p++) {
    reconE[e].push([-1, -1]);
    for (const r of validEdgeRots(e, p)) {
      const o = eoOf(e, p, r);
      if (reconE[e][p][o] !== -1) throw new Error('edge recon collision');
      reconE[e][p][o] = r;
    }
  }
}

/* ---------- 走法定义 ---------- */
/* 面转：顺时针=绕面外法线 -90°。U: axis y layer +1 q-1；D: y -1 +1；
 * R: x +1 -1；L: x -1 +1；F: z +1 -1；B: z -1 +1；
 * M 同 L 方向(绕+x +90)；r=Rw(层0,1,绕+x -90)；l=Lw(层-1,0,绕+x +90) */
const BASE_ROT = [RX1, RY1, RZ1];
const FACE_DEFS = [
  ['U', 1, [1], -1], ['D', 1, [-1], 1],
  ['R', 0, [1], -1], ['L', 0, [-1], 1],
  ['F', 2, [1], -1], ['B', 2, [-1], 1],
  ['M', 0, [0], 1], ['r', 0, [0, 1], -1], ['l', 0, [-1, 0], 1],
];
function quarterRot(axis, q) { // q=+1: 绕正轴 +90；q=-1: -90
  const base = BASE_ROT[axis];
  return q > 0 ? base : RINV[base];
}
const MOVES = {};       // name -> move
const MOVE_LIST = [];   // 30 个走法
{
  for (const [name, axis, layers, q] of FACE_DEFS) {
    const r1 = quarterRot(axis, q);
    const r1i = RINV[r1];
    const r2 = RMUL[r1][r1];
    const defs = [
      [name, r1, 1], [name + "'", r1i, 1], [name + '2', r2, 2],
    ];
    for (const [n, rot, turns] of defs) {
      MOVES[n] = { name: n, base: name, axis, layers, rot, turns };
      MOVE_LIST.push(MOVES[n]);
    }
  }
  // 逆走法链接
  for (const m of MOVE_LIST) {
    m.invName = m.turns === 2 ? m.base + '2' : (m.name.endsWith("'") ? m.base : m.base + "'");
    m.inv = MOVES[m.invName];
  }
}

/* ---------- 几何引擎（真值，用于派生与校验） ---------- */
function solvedGeo() {
  return {
    corners: CORNERS.map((_, i) => ({ c: i, r: 0 })),
    edges: EDGES.map((_, i) => ({ e: i, r: 0 })),
    centers: { U: 'U', D: 'D', F: 'F', B: 'B', R: 'R', L: 'L' }, // 槽位 -> 颜色面
  };
}
function applyGeo(g, m) {
  const rot = m.rot;
  const oldC = g.corners.slice(), oldE = g.edges.slice();
  for (let p = 0; p < 8; p++) {
    if (!m.layers.includes(CORNERS[p][m.axis])) continue;
    const np = posIndexOf(rotApply(rot, CORNERS[p]));
    const piece = oldC[p];
    g.corners[np] = { c: piece.c, r: RMUL[rot][piece.r] };
  }
  for (let p = 0; p < 12; p++) {
    if (!m.layers.includes(EDGES[p][m.axis])) continue;
    const np = posIndexOf(rotApply(rot, EDGES[p]));
    const piece = oldE[p];
    g.edges[np] = { e: piece.e, r: RMUL[rot][piece.r] };
  }
  // 中心：仅 x 轴层 0 的走法(M/r/l 及其变体)旋转四个侧面中心
  if (m.axis === 0 && m.layers.includes(0)) {
    const dir = rotApply(rot, [0, 1, 0]); // U 中心去向
    const map = { '0,1,0': 'U', '0,0,1': 'F', '0,-1,0': 'D', '0,0,-1': 'B' };
    const tgt = map[vecKey(dir)];
    const order = ['U', 'F', 'D', 'B'];
    const shift = order.indexOf(tgt); // U 槽的内容移动到 tgt 槽
    const nc = {};
    for (let i = 0; i < 4; i++) nc[order[(i + shift) % 4]] = g.centers[order[i]];
    nc.R = g.centers.R; nc.L = g.centers.L;
    g.centers = nc;
  }
  return g;
}

/* ---------- 紧凑坐标 ---------- */
function solvedState() {
  return {
    cp: CORNERS.map((_, i) => i), co: new Array(8).fill(0),
    ep: EDGES.map((_, i) => i), eo: new Array(12).fill(0),
    off: 0,
  };
}
function cloneState(s) {
  return { cp: s.cp.slice(), co: s.co.slice(), ep: s.ep.slice(), eo: s.eo.slice(), off: s.off };
}
function stateToPlain(s) {
  return { cp: s.cp.slice(), co: s.co.slice(), ep: s.ep.slice(), eo: s.eo.slice(), off: s.off };
}
function stateFromPlain(p) {
  return { cp: p.cp.slice(), co: p.co.slice(), ep: p.ep.slice(), eo: p.eo.slice(), off: p.off | 0 };
}

/* ---------- 紧凑走法表：从几何引擎经验派生 + 断言 ---------- */
function classMapOf(rot) {
  return [0, 1, 2].map(c => classOf(rotApply(rot, CLASS_VEC[c])));
}
function deriveMoveTables() {
  for (const m of MOVE_LIST) {
    // 置换表
    m.cperm = new Array(8);
    for (let p = 0; p < 8; p++) {
      m.cperm[p] = m.layers.includes(CORNERS[p][m.axis])
        ? posIndexOf(rotApply(m.rot, CORNERS[p])) : p;
    }
    m.eperm = new Array(12);
    for (let p = 0; p < 12; p++) {
      m.eperm[p] = m.layers.includes(EDGES[p][m.axis])
        ? posIndexOf(rotApply(m.rot, EDGES[p])) : p;
    }
    // 角块朝向：层内块 co' = classMap[rot][co]，层外块不变（解析结论，经验断言）
    m.coShift = classMapOf(m.rot);
    m.coShiftAt = new Array(8);
    for (let p = 0; p < 8; p++) {
      m.coShiftAt[p] = m.layers.includes(CORNERS[p][m.axis]) ? m.coShift : [0, 1, 2];
    }
    for (let p = 0; p < 8; p++) {
      if (!m.layers.includes(CORNERS[p][m.axis])) continue;
      for (let c = 0; c < 8; c++) {
        for (const r of validCornerRots(c, p)) {
          const after = RMUL[m.rot][r];
          const np = posIndexOf(rotApply(m.rot, CORNERS[p]));
          const expected = coOf(c, after);
          const derived = m.coShift[coOf(c, r)];
          if (expected !== derived) throw new Error('coShift mismatch ' + m.name);
        }
      }
    }
    // 棱块翻转：eoDelta[旧位置]
    m.eoDelta = new Array(12).fill(0);
    for (let p = 0; p < 12; p++) {
      if (!m.layers.includes(EDGES[p][m.axis])) continue;
      let d = -1;
      for (let e = 0; e < 12; e++) {
        for (const r of validEdgeRots(e, p)) {
          const after = RMUL[m.rot][r];
          const np = posIndexOf(rotApply(m.rot, EDGES[p]));
          const dd = eoOf(e, p, r) ^ eoOf(e, np, after);
          if (d < 0) d = dd; else if (d !== dd) throw new Error('eoDelta mismatch ' + m.name + ' pos ' + p);
        }
      }
      m.eoDelta[p] = d;
    }
    // 中心偏移：off 累计绕 +x 的 +90 步数 (mod 4)
    m.offDelta = 0;
    if (m.axis === 0 && m.layers.includes(0)) {
      const dir = rotApply(m.rot, [0, 1, 0]); // U 中心去向
      const order = ['U', 'F', 'D', 'B'];
      const shift = order.indexOf(({ '0,1,0': 'U', '0,0,1': 'F', '0,-1,0': 'D', '0,0,-1': 'B' })[vecKey(dir)]);
      m.offDelta = shift;
    }
  }
}
deriveMoveTables();

function applyMove(s, m) { // 原地修改
  const ncp = new Array(8), nco = new Array(8);
  for (let p = 0; p < 8; p++) {
    const np = m.cperm[p];
    ncp[np] = s.cp[p]; nco[np] = m.coShiftAt[p][s.co[p]];
  }
  const nep = new Array(12), neo = new Array(12);
  for (let p = 0; p < 12; p++) {
    const np = m.eperm[p];
    nep[np] = s.ep[p]; neo[np] = s.eo[p] ^ m.eoDelta[p];
  }
  s.cp = ncp; s.co = nco; s.ep = nep; s.eo = neo;
  s.off = (s.off + m.offDelta) & 3;
  return s;
}
function applyMoveByName(s, name) { return applyMove(s, MOVES[name]); }

/* ---------- 整体旋转（用手把整个魔方转个方向） ----------
 * 绕 +x 旋转 q 个 90°：不改变局面本身，只改变它在空间中的朝向。
 * 复用几何引擎真值（全层伪走法），角/棱/中心一并旋转。
 * 用途：打乱后自动转回标准朝向（左蓝 右绿 前红 后橙 顶黄 底白）。 */
function wholeRotateX(S, q) {
  const n = ((q % 4) + 4) % 4;
  const g = solvedGeo();
  for (let p = 0; p < 8; p++) g.corners[p] = { c: S.cp[p], r: reconC[S.cp[p]][p][S.co[p]] };
  for (let p = 0; p < 12; p++) g.edges[p] = { e: S.ep[p], r: reconE[S.ep[p]][p][S.eo[p]] };
  const order = ['U', 'F', 'D', 'B'];
  const centers = { R: 'R', L: 'L' };
  for (let i = 0; i < 4; i++) centers[order[i]] = order[(i - S.off + 4) % 4];
  g.centers = centers;
  if (n !== 0) {
    const rid = n === 1 ? RX1 : (n === 2 ? RMUL[RX1][RX1] : RINV[RX1]);
    applyGeo(g, { axis: 0, layers: [-1, 0, 1], rot: rid });
  }
  return geoToState(g);
}

/* ---------- 完成/桥判定（固定设定：左蓝右绿红前黄顶） ---------- */
const FB = { corners: [5, 6], edges: [6, 9, 10] };   // 左桥 DLF DBL / DL FL BL
const SB = { corners: [4, 7], edges: [4, 8, 11] };   // 右桥 DFR DRB / DR FR BR
function blockSolved(s, blk) {
  for (const c of blk.corners) if (s.cp[c] !== c || s.co[c] !== 0) return false;
  for (const e of blk.edges) if (s.ep[e] !== e || s.eo[e] !== 0) return false;
  return true;
}
const fbSolved = s => blockSolved(s, FB);
const sbSolved = s => blockSolved(s, SB);

/* ---------- 紧凑坐标与几何引擎一致性校验 ---------- */
function geoToState(g) {
  const s = solvedState();
  for (let p = 0; p < 8; p++) { s.cp[p] = g.corners[p].c; s.co[p] = coOf(g.corners[p].c, g.corners[p].r); }
  for (let p = 0; p < 12; p++) { s.ep[p] = g.edges[p].e; s.eo[p] = eoOf(g.edges[p].e, p, g.edges[p].r); }
  // 中心偏移
  const order = ['U', 'F', 'D', 'B'];
  let off = -1;
  for (let k = 0; k < 4; k++) {
    let ok = true;
    for (let i = 0; i < 4; i++) {
      if (g.centers[order[i]] !== order[(i - k + 4) % 4]) { ok = false; break; }
    }
    if (ok) { off = k; break; }
  }
  if (off < 0) throw new Error('bad centers');
  s.off = off;
  return s;
}
function selfTest(rounds) {
  rounds = rounds || 200;
  for (let t = 0; t < rounds; t++) {
    const g = solvedGeo();
    const s = solvedState();
    const n = 5 + ((Math.random() * 20) | 0);
    let last = null;
    for (let i = 0; i < n; i++) {
      let m;
      do { m = MOVE_LIST[(Math.random() * MOVE_LIST.length) | 0]; } while (m === last);
      last = m;
      applyGeo(g, m);
      applyMove(s, m);
    }
    const s2 = geoToState(g);
    const eq = JSON.stringify(stateToPlain(s2)) === JSON.stringify(stateToPlain(s));
    if (!eq) throw new Error('state mismatch after random sequence');
  }
  return true;
}

/* ---------- 随机打乱序列（完全随机 + 去冗余） ---------- */
function randomScramble(n) {
  const seq = [];
  let last = null, last2 = null;
  const families = FACE_DEFS.map(d => d[0]);
  const commutes = (a, b) => a.axis === b.axis && !a.layers.some(l => b.layers.includes(l));
  while (seq.length < n) {
    const m = MOVE_LIST[(Math.random() * MOVE_LIST.length) | 0];
    if (last && m.base === last.base) continue;                     // 同族相邻
    if (last2 && last && m.base === last2.base && commutes(last2, last)) continue; // x y x 且 x,y 可交换
    seq.push(m.name);
    last2 = last; last = m;
  }
  return seq;
}

/* ---------- 导出 ---------- */
const CubeCore = {
  ROT, RMUL, RINV, RX1, RY1, RZ1, rotApply, rotIdxOf,
  CORNERS, EDGES, CORNER_AXES, EDGE_AXES, CORNER_PRIMARY, EDGE_PRIMARY,
  MOVES, MOVE_LIST, FACE_DEFS,
  solvedGeo, applyGeo, geoToState,
  solvedState, cloneState, stateToPlain, stateFromPlain,
  applyMove, applyMoveByName, wholeRotateX,
  FB, SB, fbSolved, sbSolved, blockSolved,
  reconC, reconE,
  selfTest, randomScramble,
};
if (typeof module !== 'undefined' && module.exports) module.exports = CubeCore;
root.CubeCore = CubeCore;
})(typeof self !== 'undefined' ? self : this);
