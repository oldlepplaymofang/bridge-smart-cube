/* ============================================================
 * solver-search.js — 桥式(Roux)求解器：只完成左桥(蓝)+右桥(绿)
 * 阶段1 FB：18面转内全局最优（IDA*，收集全部最优解）
 * 阶段2 SB：<U,R,r,M> 走法集内最优（全空间BFS距离表+贪心下降）
 * 合并：枚举全部最优FB解，取 len(FB)+dist(SB) 最小的组合，再边界化简
 * ============================================================ */
(function (root) {
'use strict';
const C = (typeof root !== 'undefined' && root.CubeCore) ? root.CubeCore
  : (typeof require !== 'undefined' ? require('./solver-core.js') : null);
if (!C) throw new Error('CubeCore not loaded');
const { MOVES, MOVE_LIST, applyMove, cloneState, solvedState, stateFromPlain, fbSolved, sbSolved, FB, SB } = C;

const FACE_NAMES = ["U", "U'", "U2", "D", "D'", "D2", "R", "R'", "R2", "L", "L'", "L2", "F", "F'", "F2", "B", "B'", "B2"];
const SB_NAMES = ["U", "U'", "U2", "R", "R'", "R2", "r", "r'", "r2", "M", "M'", "M2"];

/* ---------- 投影转移表（与块身份无关）：tC/tE[moveName][24] ---------- */
const tC = {}, tE = {};
for (const m of MOVE_LIST) {
  tC[m.name] = new Array(24);
  for (let p = 0; p < 8; p++) for (let o = 0; o < 3; o++)
    tC[m.name][p * 3 + o] = m.cperm[p] * 3 + m.coShiftAt[p][o];
  tE[m.name] = new Array(24);
  for (let p = 0; p < 12; p++) for (let o = 0; o < 2; o++)
    tE[m.name][p * 2 + o] = m.eperm[p] * 2 + (o ^ m.eoDelta[p]);
}

/* ---------- 小表 BFS（投影空间） ---------- */
function bfsPair(gens, goalA, goalB) { // 576
  const dist = new Uint8Array(576).fill(255);
  const q = [goalA * 24 + goalB];
  dist[q[0]] = 0;
  for (let h = 0; h < q.length; h++) {
    const s = q[h], a = s / 24 | 0, b = s % 24, d = dist[s] + 1;
    for (const g of gens) {
      const ns = tC[g][a] * 24 + tC[g][b];
      if (dist[ns] === 255) { dist[ns] = d; q.push(ns); }
    }
  }
  return dist;
}
function bfsTriple(gens, e1, e2, e3) { // 13824
  const dist = new Uint8Array(13824).fill(255);
  const start = (e1 * 24 + e2) * 24 + e3;
  dist[start] = 0;
  const q = [start];
  for (let h = 0; h < q.length; h++) {
    const s = q[h];
    const a = s / 576 | 0, bc = s % 576, b = bc / 24 | 0, c = bc % 24;
    const d = dist[s] + 1;
    for (const g of gens) {
      const ns = (tE[g][a] * 24 + tE[g][b]) * 24 + tE[g][c];
      if (dist[ns] === 255) { dist[ns] = d; q.push(ns); }
    }
  }
  return dist;
}

/* ---------- FB 剪枝表（18面转） ---------- */
const fbCornerPair = bfsPair(FACE_NAMES, FB.corners[0] * 3, FB.corners[1] * 3);
const fbEdgeTriple = bfsTriple(FACE_NAMES, FB.edges[0] * 2, FB.edges[1] * 2, FB.edges[2] * 2);

function fbHeuristic(s) {
  const pA = s.cp.indexOf(FB.corners[0]), pB = s.cp.indexOf(FB.corners[1]);
  const h1 = fbCornerPair[(pA * 3 + s.co[pA]) * 24 + (pB * 3 + s.co[pB])];
  const eA = s.ep.indexOf(FB.edges[0]), eB = s.ep.indexOf(FB.edges[1]), eC = s.ep.indexOf(FB.edges[2]);
  const h2 = fbEdgeTriple[((eA * 2 + s.eo[eA]) * 24 + (eB * 2 + s.eo[eB])) * 24 + (eC * 2 + s.eo[eC])];
  return h1 > h2 ? h1 : h2;
}

/* ---------- FB IDA*：收集全部最优解 ---------- */
function solveFBAll(state, maxSolutions, maxDepth) {
  maxSolutions = maxSolutions || 4000;
  maxDepth = maxDepth || 12;
  const s = cloneState(state);
  if (fbSolved(s)) return { len: 0, solutions: [[]] };
  const famAxis = { U: 1, D: 1, R: 0, L: 0, F: 2, B: 2 };
  const FACE_OBJS = FACE_NAMES.map(n => MOVES[n]);
  const solutions = [];
  for (let bound = fbHeuristic(s); bound <= maxDepth; bound++) {
    solutions.length = 0;
    const path = [];
    (function dfs(depth, lastFam, last2Fam) {
      if (solutions.length >= maxSolutions) return;
      const h = fbHeuristic(s);
      if (h > bound - depth) return;
      if (h === 0 && depth === bound) { solutions.push(path.slice()); return; }
      if (depth >= bound) return;
      for (const m of FACE_OBJS) {
        const fam = m.base;
        if (fam === lastFam) continue;
        if (fam === last2Fam && famAxis[fam] === famAxis[lastFam]) continue;
        path.push(m.name);
        applyMove(s, m);
        dfs(depth + 1, fam, lastFam);
        applyMove(s, m.inv);
        path.pop();
        if (solutions.length >= maxSolutions) return;
      }
    })(0, null, null);
    if (solutions.length > 0) return { len: bound, solutions };
  }
  return { len: -1, solutions: [] };
}

/* ---------- SB 全空间 BFS 距离表（<U,R,r,M>，含中心偏移） ---------- */
const SB_CODE_SIZE = 24 * 24 * 24 * 24 * 24 * 4; // 31,850,496
let sbTable = null;
/* 预合成转移：tcAB[576], te123[13824], offD */
const sbShift = SB_NAMES.map(n => {
  const m = MOVES[n];
  const tcAB = new Int32Array(576);
  for (let ab = 0; ab < 576; ab++) tcAB[ab] = tC[n][ab / 24 | 0] * 24 + tC[n][ab % 24];
  const te123 = new Int32Array(13824);
  for (let x = 0; x < 13824; x++) {
    const a = x / 576 | 0, bc = x % 576, b = bc / 24 | 0, c = bc % 24;
    te123[x] = (tE[n][a] * 24 + tE[n][b]) * 24 + tE[n][c];
  }
  return { name: n, tcAB, te123, od: m.offDelta };
});
function sbEncode(s) {
  const p1 = s.cp.indexOf(SB.corners[0]), p2 = s.cp.indexOf(SB.corners[1]);
  const e1 = s.ep.indexOf(SB.edges[0]), e2 = s.ep.indexOf(SB.edges[1]), e3 = s.ep.indexOf(SB.edges[2]);
  const cAB = (p1 * 3 + s.co[p1]) * 24 + (p2 * 3 + s.co[p2]);
  const e123 = ((e1 * 2 + s.eo[e1]) * 24 + (e2 * 2 + s.eo[e2])) * 24 + (e3 * 2 + s.eo[e3]);
  return (cAB * 13824 + e123) * 4 + s.off;
}
function sbStepCode(code, sh) { // code -> 新 code（应用生成元 sh）
  const off = code & 3, body = code >>> 2;
  const cAB = body / 13824 | 0, e123 = body - cAB * 13824;
  return (sh.tcAB[cAB] * 13824 + sh.te123[e123]) * 4 + ((off + sh.od) & 3);
}
function buildSBTable(onProgress) {
  const table = new Uint8Array(SB_CODE_SIZE).fill(255);
  const goal = sbEncode(solvedState());
  table[goal] = 0;
  const q = [goal];
  let nextReport = 200000;
  for (let h = 0; h < q.length; h++) {
    const code = q[h];
    const d = table[code] + 1;
    for (let i = 0; i < sbShift.length; i++) {
      const nc = sbStepCode(code, sbShift[i]);
      if (table[nc] === 255) { table[nc] = d; q.push(nc); }
    }
    if (onProgress && q.length >= nextReport) {
      nextReport += 200000;
      onProgress(q.length);
    }
  }
  sbTable = table;
  return table;
}
function sbDist(s) { return sbTable ? sbTable[sbEncode(s)] : 255; }

/* SB 贪心下降（生成元偏好顺序：U R r M 及其变体） */
function solveSBFrom(state) {
  let code = sbEncode(state);
  if (sbTable[code] === 255) return null;
  const moves = [];
  while (sbTable[code] > 0) {
    const d = sbTable[code];
    let advanced = false;
    for (const sh of sbShift) {
      const nc = sbStepCode(code, sh);
      if (sbTable[nc] === d - 1) { moves.push(sh.name); code = nc; advanced = true; break; }
    }
    if (!advanced) throw new Error('SB greedy descent stuck');
  }
  return moves;
}

/* ---------- SB IDA* 兜底（理论上用不到：全空间表已覆盖） ---------- */
const sbCornerPairSmall = bfsPair(SB_NAMES, SB.corners[0] * 3, SB.corners[1] * 3);
const sbEdgeTripleSmall = bfsTriple(SB_NAMES, SB.edges[0] * 2, SB.edges[1] * 2, SB.edges[2] * 2);
const offDist = [0, 1, 2, 1];
function sbIdaFallback(state) {
  const s = cloneState(state);
  const h = st => {
    const p1 = st.cp.indexOf(SB.corners[0]), p2 = st.cp.indexOf(SB.corners[1]);
    const h1 = sbCornerPairSmall[(p1 * 3 + st.co[p1]) * 24 + (p2 * 3 + st.co[p2])];
    const e1 = st.ep.indexOf(SB.edges[0]), e2 = st.ep.indexOf(SB.edges[1]), e3 = st.ep.indexOf(SB.edges[2]);
    const h2 = sbEdgeTripleSmall[((e1 * 2 + st.eo[e1]) * 24 + (e2 * 2 + st.eo[e2])) * 24 + (e3 * 2 + st.eo[e3])];
    const h3 = offDist[st.off];
    return Math.max(h1, h2, h3);
  };
  const goal = st => sbSolved(st) && st.off === 0;
  const gens = SB_NAMES.map(n => MOVES[n]);
  for (let bound = h(s); bound <= 20; bound++) {
    const path = [];
    const found = (function dfs(depth) {
      const hv = h(s);
      if (hv > bound - depth) return false;
      if (goal(s) && depth === bound) return true;
      if (depth >= bound) return false;
      for (const m of gens) {
        path.push(m.name);
        applyMove(s, m);
        const r = dfs(depth + 1);
        applyMove(s, m.inv);
        if (r) return true;
        path.pop();
      }
      return false;
    })(0);
    if (found) return path;
  }
  return null;
}

/* ---------- 走法序列化简（同族相邻合并） ---------- */
function simplify(names) {
  const stack = [];
  for (const n of names) {
    stack.push(n);
    while (stack.length >= 2) {
      const a = MOVES[stack[stack.length - 2]], b = MOVES[stack[stack.length - 1]];
      if (a.base !== b.base) break;
      const qa = a.quarters, qb = b.quarters;
      const q = ((qa + qb) % 4 + 4) % 4;
      stack.length -= 2;
      if (q === 1) stack.push(a.base);
      else if (q === 2) stack.push(a.base + '2');
      else if (q === 3) stack.push(a.base + "'");
    }
  }
  return stack;
}
/* quarters：base=+1, '=−1, 2=+2 */
for (const m of MOVE_LIST) {
  m.quarters = m.turns === 2 ? 2 : (m.name.endsWith("'") ? -1 : 1);
}

/* ---------- 总入口：solveRoux ---------- */
function solveRoux(state) {
  const st = cloneState(state);
  const fbRes = solveFBAll(st);
  if (fbRes.len < 0) return { error: 'FB搜索失败' };
  if (fbRes.len === 0) {
    if (sbSolved(st) && st.off === 0) return { moves: [], fbLen: 0, sbLen: 0, fbCount: 1, done: true };
  }
  let best = null;
  for (const sol of fbRes.solutions) {
    const t = cloneState(st);
    for (const n of sol) applyMove(t, MOVES[n]);
    const d = sbDist(t);
    if (d === 255) continue;
    const total = sol.length + d;
    if (!best || total < best.total) best = { fbSol: sol, sbLen: d, total };
  }
  let fbSol, sbMoves;
  if (best) {
    fbSol = best.fbSol;
    const t = cloneState(st);
    for (const n of fbSol) applyMove(t, MOVES[n]);
    sbMoves = solveSBFrom(t);
    if (!sbMoves) { sbMoves = sbIdaFallback(t); }
  } else {
    fbSol = fbRes.solutions[0];
    const t = cloneState(st);
    for (const n of fbSol) applyMove(t, MOVES[n]);
    sbMoves = sbIdaFallback(t);
  }
  if (!sbMoves) return { error: 'SB求解失败' };
  const moves = simplify(fbSol.concat(sbMoves));
  return { moves, fbLen: fbSol.length, sbLen: sbMoves.length, fbCount: fbRes.solutions.length, beforeSimplify: fbSol.length + sbMoves.length };
}

/* ---------- 教学用：当前局面的「剩余步数」报告 ----------
 * 与「一键还原」走同一套算法 ⇒ 数值就等于「现在点一键还原会走多少步」。
 *   total   = 离左右桥全部完成还差多少步（左桥 18 面转全局最优 + 第二块分阶段最优）
 *   fbLen   = 左桥还差几步（左桥未完成时 = 左桥最优长度；已完成 = 0）
 *   sbLen   = 所选方案里第二块的步数
 *   fbCount = 当前局面的左桥有多少条等价最优走法（同局面多解 —— 教学用）
 *   beforeSimplify = 分段长度之和（相邻同面转被 simplify 合并后，实际总步数可能少于它）
 * 纯函数，不修改传入状态。 */
function remainingReport(state) {
  const st = cloneState(state);
  const fbDone = fbSolved(st);
  const sbDone = sbSolved(st);
  if (fbDone && sbDone && st.off === 0) {
    return { total: 0, fbLen: 0, sbLen: 0, fbCount: 0, beforeSimplify: 0, fbDone: true, sbDone: true, solved: true };
  }
  const r = solveRoux(st);
  if (!r || r.error) return { error: (r && r.error) || '求解失败' };
  return {
    total: r.moves.length,
    fbLen: r.fbLen, sbLen: r.sbLen, fbCount: r.fbCount,
    beforeSimplify: r.beforeSimplify,
    fbDone, sbDone, solved: false,
  };
}

/* ---------- Worker / 模块导出 ---------- */
const RouxSolver = {
  FACE_NAMES, SB_NAMES,
  fbCornerPair, fbEdgeTriple, fbHeuristic, solveFBAll,
  buildSBTable, sbDist, solveSBFrom, sbEncode, sbStepCode,
  sbIdaFallback, simplify, solveRoux, remainingReport,
  get sbReady() { return !!sbTable; },
};
if (typeof module !== 'undefined' && module.exports) module.exports = RouxSolver;
root.RouxSolver = RouxSolver;

if (typeof importScripts === 'function' && typeof self.onmessage !== 'undefined') {
  self.onmessage = function (e) {
    const d = e.data || {};
    if (d.cmd === 'init') {
      try {
        buildSBTable(cnt => {
          self.postMessage({ type: 'progress', visited: cnt, pct: Math.min(95, cnt / 50000) });
        });
        self.postMessage({ type: 'ready' });
      } catch (err) {
        self.postMessage({ type: 'error', message: String(err && err.stack || err) });
      }
    } else if (d.cmd === 'solve') {
      try {
        const st = stateFromPlain(d.state);
        const r = solveRoux(st);
        self.postMessage({ type: 'solution', id: d.id, result: r });
      } catch (err) {
        self.postMessage({ type: 'error', id: d.id, message: String(err && err.stack || err) });
      }
    } else if (d.cmd === 'remaining') {
      try {
        const r = remainingReport(stateFromPlain(d.state));
        self.postMessage({ type: 'remaining', id: d.id, result: r });
      } catch (err) {
        self.postMessage({ type: 'remaining', id: d.id, result: { error: String((err && err.message) || err) } });
      }
    }
  };
}
})(typeof self !== 'undefined' ? self : this);
