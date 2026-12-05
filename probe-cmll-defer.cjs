#!/usr/bin/env node
/* probe-cmll-defer.cjs — 研究用户的想法：
 * "不背 CMLL，桥后直接把顶角做成全黄（OLL 式），角块换位公式挪到 LSE 里顺手做"
 * 本脚本用 solver-core 精确计算两条收尾公式对棱块的影响，判定这个顺序在结构上是否成立。
 */
'use strict';
const C = require('../src/solver-core.js');

const ALGS = {
  'O组·有眼睛(13步)': "R U R' F' R U R' U' R' F R2 U' R'",
  'O组·没眼睛(17步Y)': "F R U' R' U' R U R' F' R U R' U' R' F R F'",
  '对照:R U R\' U\'(触发器)': "R U R' U'",
};

/* 先确认棱块序：对复原态单发 U，看 ep 循环 */
const probe = C.solvedState();
C.applyMoveByName(probe, 'U');
console.log('== 棱序标定（复原态发一个 U）==');
console.log('ep =', probe.ep.join(','), ' eo =', probe.eo.join(','), ' off =', probe.off);
/* Kociemba 序应为 UR,UF,UL,UB,DR,DF,DL,DB,FR,FL,BL,BR：U 后 ep 应为 3,0,1,2,... */

const EDGE_NAMES = ['UR','UF','UL','UB','DR','DF','DL','DB','FR','FL','BL','BR'];
const CORNER_NAMES = ['URF','UFL','ULB','UBR','DFR','DLF','DBL','DRB'];

console.log('\n== 各公式作用在复原态上的效果 ==');
for (const [name, alg] of Object.entries(ALGS)) {
  const s = C.solvedState();
  for (const m of alg.split(' ')) C.applyMoveByName(s, m);
  const movedEdges = [];
  for (let i = 0; i < 12; i++) if (s.ep[i] !== i) movedEdges.push(EDGE_NAMES[i] + '<-' + EDGE_NAMES[s.ep[i]]);
  const movedCorners = [];
  for (let i = 0; i < 8; i++) if (s.cp[i] !== i || s.co[i] !== 0) movedCorners.push(CORNER_NAMES[i] + '<-' + CORNER_NAMES[s.cp[i]] + '(拧' + s.co[i] + ')');
  const eoFlips = s.eo.reduce((a, b) => a + b, 0);
  console.log('\n【' + name + '】');
  console.log('  动了的棱: ' + (movedEdges.length ? movedEdges.join('  ') : '（无）'));
  console.log('  动了的角: ' + movedCorners.join('  '));
  console.log('  棱朝向被翻?: ' + (eoFlips ? '是，翻了 ' + eoFlips + ' 条' : '否（EO 保持）'));
  console.log('  中层偏移 off: ' + s.off + '（复原态=0）');
  /* 验证自逆性/合法性：再做一遍应回到复原态 */
  for (const m of alg.split(' ')) C.applyMoveByName(s, m);
  const back = s.ep.every((v, i) => v === i) && s.eo.every(v => v === 0) && s.cp.every((v, i) => v === i) && s.co.every(v => v === 0) && s.off === 0;
  console.log('  两遍回到复原态: ' + (back ? '是（合法置换）' : '否！'));
}

console.log('\n== 关键判定：UL/UR（蓝黄/绿黄棱）是否被收尾公式碰到 ==');
for (const [name, alg] of Object.entries(ALGS)) {
  const s = C.solvedState();
  for (const m of alg.split(' ')) C.applyMoveByName(s, m);
  const ulOk = s.ep[2] === 2, urOk = s.ep[0] === 0;
  console.log('  ' + name + ':  UR(蓝黄或绿黄之一)原位=' + urOk + '  UL原位=' + ulOk);
}
