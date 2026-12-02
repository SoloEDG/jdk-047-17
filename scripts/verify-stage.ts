/**
 * 接缝舞台验证脚本：npx tsx scripts/verify-stage.ts
 * 覆盖：默认接缝≡环绕、墙、Klein 瓶、射影平面、冲突确定性、槽位分别计数、
 * 多路径相合、求解器约束、折叠点、跨缝画笔、录制校验。
 */
import { compileStage, foldPoint, det, SLOT_DX, SLOT_DY } from '../src/features/stage/lib/compile';
import { defaultStageSpec, specProblems } from '../src/features/stage/model/spec';
import { solveCompletion } from '../src/features/stage/lib/solve';
import { evolve } from '../src/features/grid/lib/evolve';
import { paintLine } from '../src/features/grid/lib/paint';
import { validatePerformance } from '../src/features/recording/lib/validate';
import { appendFrame, createTake } from '../src/features/recording/model/take';
import { frameDocument } from '../src/shared/copy';
import { gridHash } from '../src/shared/grid';
import type { StageSpec } from '../src/shared/types';

let failures = 0;
function check(name: string, condition: boolean, detail = '') {
  if (condition) console.log(`  ok  ${name}`);
  else { failures++; console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`); }
}

const SIZE = 24;

// 1. 默认接缝与环绕逐槽位一致
{
  const compiled = compileStage(SIZE, defaultStageSpec(SIZE));
  check('默认接缝无冲突', compiled.conflicts.length === 0, JSON.stringify(compiled.conflicts.slice(0, 2)));
  check('默认接缝可定向', compiled.orientable);
  let same = true;
  for (let y = 0; y < SIZE && same; y++) for (let x = 0; x < SIZE && same; x++) {
    for (let slot = 0; slot < 8; slot++) {
      const expect = ((y + SLOT_DY[slot] + SIZE) % SIZE) * SIZE + ((x + SLOT_DX[slot] + SIZE) % SIZE);
      if (compiled.neighbor[(y * SIZE + x) * 8 + slot] !== expect) { same = false; break; }
    }
  }
  check('默认接缝邻域 ≡ 环绕取模', same);
  // 演化等价
  const grid = Array.from({ length: SIZE * SIZE }, (_, i) => (i * 7 + 13) % 5 === 0 ? 1 : 0);
  const wrapped = evolve(grid, SIZE, { birth: [3], survive: [2, 3], boundary: 'wrap' });
  const glued = evolve(grid, SIZE, { birth: [3], survive: [2, 3], boundary: 'glued' }, compiled.neighbor);
  check('默认接缝演化 ≡ 环绕演化', gridHash(wrapped.grid) === gridHash(glued.grid));
}

// 2. 全部不粘接 ≡ 围墙
{
  const spec: StageSpec = { segments: defaultStageSpec(SIZE).segments, seams: [] };
  const compiled = compileStage(SIZE, spec);
  check('无接缝无冲突', compiled.conflicts.length === 0);
  const grid = Array.from({ length: SIZE * SIZE }, (_, i) => (i * 3) % 4 === 0 ? 1 : 0);
  const walled = evolve(grid, SIZE, { birth: [3], survive: [2, 3], boundary: 'wall' });
  const glued = evolve(grid, SIZE, { birth: [3], survive: [2, 3], boundary: 'glued' }, compiled.neighbor);
  check('无接缝演化 ≡ 围墙演化', gridHash(walled.grid) === gridHash(glued.grid));
}

// 3. Klein 瓶：北↔南反向，东↔西同向 —— 无冲突、不可定向、跨缝朝向镜像
{
  const spec: StageSpec = {
    segments: defaultStageSpec(SIZE).segments,
    seams: [{ a: 'N', b: 'S', flip: true }, { a: 'E', b: 'W', flip: false }],
  };
  const compiled = compileStage(SIZE, spec);
  check('Klein 无冲突', compiled.conflicts.length === 0, JSON.stringify(compiled.conflicts.slice(0, 2)));
  check('Klein 不可定向', !compiled.orientable);
  check('Klein 证人提到翻转', compiled.witness.includes('翻转'), compiled.witness);
  const base = (0 * SIZE + 5) * 8 + 2; // 格 (5,0) 向北
  check('Klein 北向跨缝反向落格', compiled.neighbor[base] === 23 * SIZE + 18, `got ${compiled.neighbor[base]}`);
  const m = [compiled.frame[base * 4], compiled.frame[base * 4 + 1], compiled.frame[base * 4 + 2], compiled.frame[base * 4 + 3]] as [number, number, number, number];
  check('Klein 北向跨缝朝向镜像', det(m) < 0);
  // 回路证人必须首尾同格
  const cells = compiled.witness.match(/\(\d+, \d+\)/g) ?? [];
  check('证人回路首尾同格', cells.length >= 2 && cells[0] === cells[cells.length - 1], compiled.witness);
  // 扭转必须改变真实传播，而非画面翻转
  const grid = Array(SIZE * SIZE).fill(0);
  grid[0 * SIZE + 5] = 1;
  grid[23 * SIZE + 18] = 1;
  const kleinOut = evolve(grid, SIZE, { birth: [], survive: [1], boundary: 'glued' }, compiled.neighbor);
  const wrapOut = evolve(grid, SIZE, { birth: [], survive: [1], boundary: 'wrap' });
  check('Klein 上跨缝邻居真实参与计数', kleinOut.grid[23 * SIZE + 18] === 1 && kleinOut.grid[0 * SIZE + 5] === 1);
  check('环绕上同样布局无法跨缝存活', wrapOut.grid[23 * SIZE + 18] === 0 && wrapOut.grid[0 * SIZE + 5] === 0);
}

// 4. 射影平面：两对都反向 —— 角落两顺序相合，无冲突
{
  const spec: StageSpec = {
    segments: defaultStageSpec(SIZE).segments,
    seams: [{ a: 'N', b: 'S', flip: true }, { a: 'E', b: 'W', flip: true }],
  };
  const compiled = compileStage(SIZE, spec);
  check('射影平面无冲突', compiled.conflicts.length === 0, JSON.stringify(compiled.conflicts.slice(0, 2)));
  check('射影平面不可定向', !compiled.orientable);
}

// 5. 交界冲突：北边两段分别接东边两段（一直一反），交界处对角线分歧；且与遍历顺序无关
{
  const spec: StageSpec = {
    segments: [
      { id: 'N1', side: 'N', offset: 0, length: 12 },
      { id: 'N2', side: 'N', offset: 12, length: 12 },
      { id: 'E1', side: 'E', offset: 0, length: 12 },
      { id: 'E2', side: 'E', offset: 12, length: 12 },
      { id: 'S', side: 'S', offset: 0, length: 24 },
      { id: 'W', side: 'W', offset: 0, length: 24 },
    ],
    seams: [{ a: 'N1', b: 'E1', flip: false }, { a: 'N2', b: 'E2', flip: true }],
  };
  check('冲突规格结构完整', specProblems(spec, SIZE).length === 0, specProblems(spec, SIZE).join(','));
  const a = compileStage(SIZE, spec);
  check('交界处标出分歧', a.conflicts.some(c => c.kind === '分歧' && c.index === 11), JSON.stringify(a.conflicts.map(c => `${c.kind}@${c.index}`)));
  check('冲突未被静默裁决', a.neighbor[11 * 8 + 1] === -2);
  const shuffled: StageSpec = { segments: [...spec.segments].reverse(), seams: [...spec.seams].reverse() };
  const b = compileStage(SIZE, shuffled);
  const key = (list: typeof a.conflicts) => list.map(c => `${c.kind}|${c.index}|${c.slot}|${[...c.outcomes].sort().join('/')}`).sort().join('\n');
  check('冲突集合与遍历先后无关', key(a.conflicts) === key(b.conflicts));
}

// 6. 槽位分别计数：2×2 环绕舞台上东/西槽位指向同一格，分别计数
{
  const tiny = compileStage(2, defaultStageSpec(2));
  check('2×2 无冲突', tiny.conflicts.length === 0);
  const grid = [0, 1, 0, 0]; // 仅 (1,0) 存活
  const out = evolve(grid, 2, { birth: [2], survive: [], boundary: 'glued' }, tiny.neighbor);
  check('同一实体经两个槽位计为 2', out.grid[0] === 1, `got ${out.grid[0]}`);
}

// 7. 求解器：遵守禁止配对与锁定方向，尽量保留用户接缝，结果确定
{
  const segments = [
    { id: 'N1', side: 'N', offset: 0, length: 12 },
    { id: 'N2', side: 'N', offset: 12, length: 12 },
    { id: 'S1', side: 'S', offset: 0, length: 12 },
    { id: 'S2', side: 'S', offset: 12, length: 12 },
    { id: 'E', side: 'E', offset: 0, length: 24 },
    { id: 'W', side: 'W', offset: 0, length: 24 },
  ] as StageSpec['segments'];
  const draft: StageSpec = { segments, seams: [{ a: 'N1', b: 'S1', flip: false }] };
  const solved = solveCompletion({ size: SIZE, spec: draft, locked: ['N1|S1'], forbidden: [] });
  check('求解成功', solved !== null);
  check('锁定接缝原样保留', !!solved && solved.seams.some(s => s.a === 'N1' && s.b === 'S1' && s.flip === false));
  check('用户接缝保留计数', solved?.kept === 1 && solved?.total === 1);
  check('求解结果无冲突', !!solved && compileStage(SIZE, { segments, seams: solved.seams }).conflicts.length === 0);
  const again = solveCompletion({ size: SIZE, spec: draft, locked: ['N1|S1'], forbidden: [] });
  check('求解结果确定', JSON.stringify(solved?.seams) === JSON.stringify(again?.seams));
  const blocked = solveCompletion({ size: SIZE, spec: draft, locked: [], forbidden: ['N1|S1', 'N1|N2', 'N1|S2', 'N1|N1', 'E|N1', 'N1|W'] });
  check('边段无可配伙伴时报告无解', blocked === null);
}

// 8. 折叠点：Klein 北缘外一点折回南缘并反向
{
  const spec: StageSpec = {
    segments: defaultStageSpec(SIZE).segments,
    seams: [{ a: 'N', b: 'S', flip: true }, { a: 'E', b: 'W', flip: false }],
  };
  const folded = foldPoint(SIZE, spec, 5, -0.5);
  check('Klein 折叠点', folded !== null && Math.abs(folded.x - 19) < 1e-9 && Math.abs(folded.y - 23.5) < 1e-9, JSON.stringify(folded));
  const wall = foldPoint(SIZE, { segments: defaultStageSpec(SIZE).segments, seams: [] }, 5, -0.5);
  check('墙外折叠返回 null', wall === null);
}

// 9. 跨缝画笔：舞台上相邻即相连，不画穿画布
{
  const compiled = compileStage(SIZE, defaultStageSpec(SIZE));
  const grid = Array(SIZE * SIZE).fill(0);
  const from = 5 * SIZE + 23;
  const to = 5 * SIZE + 0;
  const painted = paintLine(grid, SIZE, from, to, 1, compiled.neighbor);
  const count = painted.reduce((sum, v) => sum + v, 0);
  check('跨缝笔画只连两格', count === 2 && painted[from] === 1 && painted[to] === 1, `count=${count}`);
}

// 10. 录制校验：旧格式照开，glued 需合法舞台
{
  const baseFrame = {
    generation: 0, input: Array(576).fill(0), rule: { birth: [3], survive: [2, 3], boundary: 'wrap' },
    voices: [
      { name: 'a', birth: 'bell', death: 'pluck', root: 60, gain: 0.5, muted: false },
      { name: 'b', birth: 'bell', death: 'pluck', root: 60, gain: 0.5, muted: false },
      { name: 'c', birth: 'bell', death: 'pluck', root: 60, gain: 0.5, muted: false },
      { name: 'd', birth: 'bell', death: 'pluck', root: 60, gain: 0.5, muted: false },
    ],
    rhythm: { bpm: 120, gates: [Array(16).fill(true), Array(16).fill(true), Array(16).fill(true), Array(16).fill(true)] },
    outputHash: '01234567',
  };
  const take = { version: 1, id: 't', name: 'n', created: new Date().toISOString(), size: 24, frames: [baseFrame] };
  let oldOk = true;
  try { validatePerformance(JSON.parse(JSON.stringify(take))); } catch { oldOk = false; }
  check('旧环绕演出按原方式打开', oldOk);
  const gluedTake = JSON.parse(JSON.stringify(take));
  gluedTake.frames[0].rule.boundary = 'glued';
  gluedTake.frames[0].stage = defaultStageSpec(24);
  let gluedOk = true;
  try { validatePerformance(gluedTake); } catch { gluedOk = false; }
  check('接缝舞台演出可导入', gluedOk);
  const missing = JSON.parse(JSON.stringify(gluedTake));
  delete missing.frames[0].stage;
  let rejected = false;
  try { validatePerformance(missing); } catch { rejected = true; }
  check('缺舞台的 glued 演出被拒绝', rejected);
  const conflicted = JSON.parse(JSON.stringify(gluedTake));
  conflicted.frames[0].stage = {
    segments: [
      { id: 'N1', side: 'N', offset: 0, length: 12 }, { id: 'N2', side: 'N', offset: 12, length: 12 },
      { id: 'E1', side: 'E', offset: 0, length: 12 }, { id: 'E2', side: 'E', offset: 12, length: 12 },
      { id: 'S', side: 'S', offset: 0, length: 24 }, { id: 'W', side: 'W', offset: 0, length: 24 },
    ],
    seams: [{ a: 'N1', b: 'E1', flip: false }, { a: 'N2', b: 'E2', flip: true }],
  };
  let conflictRejected = false;
  try { validatePerformance(conflicted); } catch { conflictRejected = true; }
  check('含冲突舞台的演出被拒绝', conflictRejected);
}

// 11. 录制帧携带舞台并可回放校验
{
  const spec: StageSpec = {
    segments: defaultStageSpec(SIZE).segments,
    seams: [{ a: 'N', b: 'S', flip: true }, { a: 'E', b: 'W', flip: false }],
  };
  const document = {
    size: SIZE,
    seed: Array(SIZE * SIZE).fill(0),
    rule: { birth: [3], survive: [2, 3], boundary: 'glued' as const },
    stage: spec,
    voices: [
      { name: 'a', birth: 'bell' as const, death: 'pluck' as const, root: 60, gain: 0.5, muted: false },
      { name: 'b', birth: 'bell' as const, death: 'pluck' as const, root: 60, gain: 0.5, muted: false },
      { name: 'c', birth: 'bell' as const, death: 'pluck' as const, root: 60, gain: 0.5, muted: false },
      { name: 'd', birth: 'bell' as const, death: 'pluck' as const, root: 60, gain: 0.5, muted: false },
    ],
    rhythm: { bpm: 120, gates: [Array(16).fill(true), Array(16).fill(true), Array(16).fill(true), Array(16).fill(true)] },
  };
  const input = Array(SIZE * SIZE).fill(0);
  input[0] = 1; input[1] = 1; input[SIZE] = 1;
  const compiled = compileStage(SIZE, spec);
  const output = evolve(input, SIZE, document.rule, compiled.neighbor);
  const take = appendFrame(createTake(SIZE), document, input, 0, output.grid);
  check('录制帧携带舞台', JSON.stringify(take.frames[0].stage) === JSON.stringify(spec));
  const replayed = frameDocument(take.frames[0], SIZE);
  const verify = evolve(take.frames[0].input, SIZE, replayed.rule, compileStage(SIZE, replayed.stage!).neighbor);
  check('回放校验与录制一致', gridHash(verify.grid) === take.frames[0].outputHash);
  let exportOk = true;
  try { validatePerformance(JSON.parse(JSON.stringify(take))); } catch { exportOk = false; }
  check('接缝演出可导出再导入', exportOk);
}

console.log(failures === 0 ? '\n全部通过' : `\n${failures} 项失败`);
process.exit(failures === 0 ? 0 : 1);
