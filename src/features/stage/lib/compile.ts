import type { EdgeSegment, Side, StageSpec } from '../../../shared/types';
import { specProblems } from '../model/spec';

/** 八个邻域槽位：东、东北、北、西北、西、西南、南、东南（y 向下）。 */
export const SLOT_NAMES = ['东', '东北', '北', '西北', '西', '西南', '南', '东南'];
export const SLOT_DX = [1, 1, 0, -1, -1, -1, 0, 1];
export const SLOT_DY = [0, -1, -1, -1, 0, 1, 1, 1];

export function slotOf(dx: number, dy: number): number {
  for (let slot = 0; slot < 8; slot++) if (SLOT_DX[slot] === dx && SLOT_DY[slot] === dy) return slot;
  return -1;
}

/** 2×2 整数矩阵，记录跨缝搬运后的朝向（带符号置换矩阵）。 */
export type Mat = [number, number, number, number];
export const IDENTITY: Mat = [1, 0, 0, 1];
export function mul(p: Mat, q: Mat): Mat {
  return [
    p[0] * q[0] + p[1] * q[2], p[0] * q[1] + p[1] * q[3],
    p[2] * q[0] + p[3] * q[2], p[2] * q[1] + p[3] * q[3],
  ];
}
export function applyMat(m: Mat, x: number, y: number): [number, number] {
  return [m[0] * x + m[1] * y, m[2] * x + m[3] * y];
}
export function det(m: Mat): number {
  return m[0] * m[3] - m[1] * m[2];
}
export function isIdentity(m: Mat): boolean {
  return m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1;
}
function matKey(m: Mat): string {
  return m.join(',');
}

export interface StageConflict {
  /** -1 表示结构性问题，不对应具体格子。 */
  index: number;
  /** -1 表示不对应具体槽位。 */
  slot: number;
  kind: '结构' | '分歧' | '回程' | '路径';
  outcomes: string[];
}

export interface CompiledStage {
  size: number;
  /** 每格 8 槽位：neighbor[index*8+slot] = 邻居格编号，-1 为墙，-2 为冲突待定。 */
  neighbor: Int32Array;
  /** 每格每槽位一个 2×2 朝向矩阵：frame[(index*8+slot)*4 .. +3]。 */
  frame: Int8Array;
  conflicts: StageConflict[];
  orientable: boolean;
  /** 不可定向时的回路证人，供画面核对。 */
  witness: string;
}

const EPS = 1e-6;
const MAX_DEPTH = 24;
const SIDES: Side[] = ['N', 'E', 'S', 'W'];

interface SideFrame { ox: number; oy: number; tx: number; ty: number; nx: number; ny: number }
function sideFrame(side: Side, size: number): SideFrame {
  switch (side) {
    case 'N': return { ox: 0, oy: 0, tx: 1, ty: 0, nx: 0, ny: -1 };
    case 'E': return { ox: size, oy: 0, tx: 0, ty: 1, nx: 1, ny: 0 };
    case 'S': return { ox: 0, oy: size, tx: 1, ty: 0, nx: 0, ny: 1 };
    case 'W': return { ox: 0, oy: 0, tx: 0, ty: 1, nx: -1, ny: 0 };
  }
}

/** 跨缝线性映射：切向按 flip 决定是否反向，法向由“向外”映为“向内”。 */
function gluingMatrix(from: SideFrame, to: SideFrame, flip: boolean): Mat {
  const s = flip ? -1 : 1;
  const dft = [
    [s * from.tx, s * from.ty],
    [-from.nx, -from.ny],
  ];
  return [
    to.tx * dft[0][0] + to.nx * dft[1][0], to.tx * dft[0][1] + to.nx * dft[1][1],
    to.ty * dft[0][0] + to.ny * dft[1][0], to.ty * dft[0][1] + to.ny * dft[1][1],
  ];
}

interface SegmentInfo extends EdgeSegment {
  partner: EdgeSegment | null;
  flip: boolean;
  matrix: Mat | null;
}

function prepare(spec: StageSpec, size: number): SegmentInfo[] {
  return spec.segments.map(segment => {
    const seam = spec.seams.find(item => item.a === segment.id || item.b === segment.id);
    const partnerId = seam ? (seam.a === segment.id ? seam.b : seam.a) : null;
    const partner = partnerId ? spec.segments.find(item => item.id === partnerId) ?? null : null;
    const flip = seam?.flip ?? false;
    return {
      ...segment,
      partner,
      flip,
      matrix: partner ? gluingMatrix(sideFrame(segment.side, size), sideFrame(partner.side, size), flip) : null,
    };
  });
}

interface WalkOutcome { cell: number; m: Mat }

/**
 * 沿 (dx,dy) 走一条单位路径。每次越界时，对该点的所有入射边段分别续走并收集全部分支；
 * 分支之间不做先后取舍，是否相合由调用方判定。
 */
function walk(infos: SegmentInfo[], size: number, px: number, py: number, dx: number, dy: number, m: Mat, tLeft: number, depth: number, out: WalkOutcome[]) {
  if (depth > MAX_DEPTH) { out.push({ cell: -3, m }); return; }
  if (Math.abs(px) < EPS) px = 0; else if (Math.abs(px - size) < EPS) px = size;
  if (Math.abs(py) < EPS) py = 0; else if (Math.abs(py - size) < EPS) py = size;
  let tStar = Infinity;
  if (dx > 0) tStar = Math.min(tStar, (size - px) / dx);
  else if (dx < 0) tStar = Math.min(tStar, -px / dx);
  if (dy > 0) tStar = Math.min(tStar, (size - py) / dy);
  else if (dy < 0) tStar = Math.min(tStar, -py / dy);
  if (tStar < 0 && tStar > -EPS) tStar = 0;
  if (!(tStar <= tLeft + EPS)) {
    let ex = px + tLeft * dx;
    let ey = py + tLeft * dy;
    if (Math.abs(ex) < EPS) ex = EPS; else if (Math.abs(ex - size) < EPS) ex = size - EPS;
    if (Math.abs(ey) < EPS) ey = EPS; else if (Math.abs(ey - size) < EPS) ey = size - EPS;
    const cx = Math.floor(ex);
    const cy = Math.floor(ey);
    if (cx < 0 || cy < 0 || cx >= size || cy >= size) out.push({ cell: -2, m });
    else out.push({ cell: cy * size + cx, m });
    return;
  }
  if (tStar < 0) tStar = 0;
  const qx = px + tStar * dx;
  const qy = py + tStar * dy;
  const rest = Math.max(0, tLeft - tStar);
  let branched = false;
  for (const side of SIDES) {
    const f = sideFrame(side, size);
    const onLine =
      (side === 'N' && Math.abs(qy) < EPS) || (side === 'S' && Math.abs(qy - size) < EPS) ||
      (side === 'E' && Math.abs(qx - size) < EPS) || (side === 'W' && Math.abs(qx) < EPS);
    if (!onLine) continue;
    if (dx * f.nx + dy * f.ny <= EPS) continue;
    const t = (qx - f.ox) * f.tx + (qy - f.oy) * f.ty;
    if (t < -EPS || t > size + EPS) continue;
    for (const seg of infos) {
      if (seg.side !== side) continue;
      if (t < seg.offset - EPS || t > seg.offset + seg.length + EPS) continue;
      branched = true;
      if (!seg.partner || !seg.matrix) { out.push({ cell: -1, m }); continue; }
      const local = t - seg.offset;
      const mapped = seg.flip ? seg.partner.offset + seg.partner.length - local : seg.partner.offset + local;
      const pf = sideFrame(seg.partner.side, size);
      const [ndx, ndy] = applyMat(seg.matrix, dx, dy);
      walk(infos, size, pf.ox + mapped * pf.tx, pf.oy + mapped * pf.ty, ndx, ndy, mul(seg.matrix, m), rest, depth + 1, out);
    }
  }
  if (!branched) out.push({ cell: -2, m });
}

function cellName(size: number, index: number): string {
  return `(${index % size}, ${Math.floor(index / size)})`;
}

function outcomeText(size: number, outcome: WalkOutcome): string {
  if (outcome.cell === -1) return '墙外为空';
  if (outcome.cell === -2) return '结构缺口';
  if (outcome.cell === -3) return '折叠循环';
  const flipText = det(outcome.m) < 0 ? '，朝向镜像' : isIdentity(outcome.m) ? '' : '，朝向旋转';
  return `${cellName(size, outcome.cell)}${flipText}`;
}

export function compileStage(size: number, spec: StageSpec, fast = false): CompiledStage {
  const neighbor = new Int32Array(size * size * 8).fill(-1);
  const frame = new Int8Array(size * size * 8 * 4);
  const conflicts: StageConflict[] = [];
  const structural = specProblems(spec, size);
  if (structural.length) {
    return { size, neighbor, frame, orientable: true, witness: '', conflicts: structural.map(text => ({ index: -1, slot: -1, kind: '结构' as const, outcomes: [text] })) };
  }
  const infos = prepare(spec, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const index = y * size + x;
      for (let slot = 0; slot < 8; slot++) {
        const raw: WalkOutcome[] = [];
        walk(infos, size, x + 0.5, y + 0.5, SLOT_DX[slot], SLOT_DY[slot], IDENTITY, 1, 0, raw);
        const dedup = new Map<string, WalkOutcome>();
        for (const outcome of raw) dedup.set(`${outcome.cell}|${matKey(outcome.m)}`, outcome);
        const outcomes = [...dedup.values()];
        const cells = outcomes.filter(outcome => outcome.cell >= 0);
        const walls = outcomes.filter(outcome => outcome.cell === -1);
        const broken = outcomes.filter(outcome => outcome.cell < -1);
        const base = index * 8 + slot;
        if (broken.length > 0) {
          conflicts.push({ index, slot, kind: '结构', outcomes: outcomes.map(outcome => outcomeText(size, outcome)) });
          neighbor[base] = -2;
        } else if (cells.length === 0) {
          if (walls.length > 0) {
            neighbor[base] = -1;
            frame.set(IDENTITY, base * 4);
          } else {
            conflicts.push({ index, slot, kind: '结构', outcomes: ['没有可用路径'] });
            neighbor[base] = -2;
          }
        } else if (cells.length === 1 && walls.length === 0) {
          neighbor[base] = cells[0].cell;
          frame.set(cells[0].m, base * 4);
        } else {
          conflicts.push({ index, slot, kind: '分歧', outcomes: outcomes.map(outcome => outcomeText(size, outcome)) });
          neighbor[base] = -2;
        }
        if (fast && conflicts.length) return { size, neighbor, frame, conflicts, orientable: true, witness: '' };
      }
    }
  }
  verifyStage(size, neighbor, frame, conflicts);
  if (fast && conflicts.length) return { size, neighbor, frame, conflicts, orientable: true, witness: '' };
  const { orientable, witness } = orientability(size, neighbor, frame);
  return { size, neighbor, frame, conflicts, orientable, witness };
}

function frameAt(frame: Int8Array, base: number): Mat {
  return [frame[base * 4], frame[base * 4 + 1], frame[base * 4 + 2], frame[base * 4 + 3]];
}

/** 一致性核验：回程必须还原；同一槽位的不同分解路径必须相合。 */
function verifyStage(size: number, neighbor: Int32Array, frame: Int8Array, conflicts: StageConflict[]) {
  for (let index = 0; index < size * size; index++) {
    for (let slot = 0; slot < 8; slot++) {
      const base = index * 8 + slot;
      const target = neighbor[base];
      if (target === -2) continue;
      const m = frameAt(frame, base);
      if (target >= 0) {
        const [bdx, bdy] = applyMat(m, -SLOT_DX[slot], -SLOT_DY[slot]);
        const backSlot = slotOf(bdx, bdy);
        if (backSlot >= 0) {
          const backBase = target * 8 + backSlot;
          const backTarget = neighbor[backBase];
          const round = mul(frameAt(frame, backBase), m);
          if (backTarget !== index || !isIdentity(round)) {
            conflicts.push({
              index, slot, kind: '回程',
              outcomes: [`${cellName(size, index)} —${SLOT_NAMES[slot]}→ ${cellName(size, target)}`, `回程 —${SLOT_NAMES[backSlot]}→ ${backTarget >= 0 ? cellName(size, backTarget) : '墙'}${isIdentity(round) ? '' : '，朝向未还原'}`],
            });
          }
        }
      }
      const dx = SLOT_DX[slot];
      const dy = SLOT_DY[slot];
      if (dx !== 0 && dy !== 0) {
        for (const order of [[dx, 0, 0, dy], [0, dy, dx, 0]] as const) {
          const firstSlot = slotOf(order[0], order[1]);
          const firstBase = index * 8 + firstSlot;
          const mid = neighbor[firstBase];
          const directWall = target === -1;
          if (mid === -2) continue;
          if (mid === -1) {
            if (!directWall) {
              conflicts.push({
                index, slot, kind: '路径',
                outcomes: [`直行 → ${cellName(size, target)}`, `经${SLOT_NAMES[firstSlot]}绕行 → 墙外为空`],
              });
            }
            continue;
          }
          const m1 = frameAt(frame, firstBase);
          const [sdx, sdy] = applyMat(m1, order[2], order[3]);
          const secondSlot = slotOf(sdx, sdy);
          if (secondSlot < 0) continue;
          const secondBase = mid * 8 + secondSlot;
          const end = neighbor[secondBase];
          if (end === -2) continue;
          const composed = mul(frameAt(frame, secondBase), m1);
          const agree = directWall ? end === -1 : end === target && matKey(composed) === matKey(m);
          if (!agree) {
            conflicts.push({
              index, slot, kind: '路径',
              outcomes: [
                `直行 → ${directWall ? '墙外为空' : cellName(size, target)}`,
                `先${SLOT_NAMES[firstSlot]}后${SLOT_NAMES[secondSlot]} → ${end >= 0 ? cellName(size, end) : '墙外为空'}`,
              ],
            });
          }
        }
      }
    }
  }
}

/** 定向性：从 0 号格搬运标架做广度优先搜索，异号重访即不可定向，并给出回路证人。 */
function orientability(size: number, neighbor: Int32Array, frame: Int8Array): { orientable: boolean; witness: string } {
  const sign = new Int8Array(size * size);
  const parent = new Int32Array(size * size).fill(-1);
  const parentSlot = new Int8Array(size * size).fill(-1);
  sign[0] = 1;
  const queue = [0];
  for (let head = 0; head < queue.length; head++) {
    const index = queue[head];
    for (let slot = 0; slot < 8; slot++) {
      const base = index * 8 + slot;
      const target = neighbor[base];
      if (target < 0) continue;
      const next = det(frameAt(frame, base)) < 0 ? -sign[index] : sign[index];
      if (sign[target] === 0) {
        sign[target] = next;
        parent[target] = index;
        parentSlot[target] = slot;
        queue.push(target);
      } else if (sign[target] !== next) {
        return { orientable: false, witness: witnessLoop(size, frame, parent, parentSlot, index, target, slot) };
      }
    }
  }
  return { orientable: true, witness: '' };
}

function witnessLoop(size: number, frame: Int8Array, parent: Int32Array, parentSlot: Int8Array, from: number, to: number, slot: number): string {
  const chain = (end: number): { from: number; to: number; slot: number }[] => {
    const steps: { from: number; to: number; slot: number }[] = [];
    for (let cursor = end; cursor !== 0 && cursor >= 0;) {
      steps.push({ from: parent[cursor], to: cursor, slot: parentSlot[cursor] });
      cursor = parent[cursor];
    }
    return steps.reverse();
  };
  const forward = chain(from);
  const backward = chain(to);
  const parts: string[] = [cellName(size, 0)];
  for (const step of forward) parts.push(`—${SLOT_NAMES[step.slot]}→ ${cellName(size, step.to)}`);
  parts.push(`—${SLOT_NAMES[slot]}→ ${cellName(size, to)}`);
  for (let i = backward.length - 1; i >= 0; i--) {
    const step = backward[i];
    parts.push(`—${SLOT_NAMES[reverseSlot(frame, step.from, step.slot)]}→ ${cellName(size, step.from)}`);
  }
  return `沿 ${parts.join(' ')} 走一圈回到同格，左右翻转`;
}

/** 已知从 index 经 slot 到达邻居，求从该邻居回到 index 所用的槽位。 */
function reverseSlot(frame: Int8Array, index: number, slot: number): number {
  const base = index * 8 + slot;
  const m = frameAt(frame, base);
  const [bdx, bdy] = applyMat(m, -SLOT_DX[slot], -SLOT_DY[slot]);
  return slotOf(bdx, bdy);
}

/** 供画笔与悬停使用：把画布外一点按接缝折回舞台；落在未粘接边（墙）时返回 null。 */
export function foldPoint(size: number, spec: StageSpec, x: number, y: number): { x: number; y: number } | null {
  if (specProblems(spec, size).length) return null;
  const infos = prepare(spec, size);
  let px = x;
  let py = y;
  for (let round = 0; round < 16; round++) {
    const overs: [Side, number][] = [['E', px - size], ['W', -px], ['S', py - size], ['N', -py]];
    overs.sort((a, b) => b[1] - a[1]);
    const [side, over] = overs[0];
    if (over <= EPS) return { x: px, y: py };
    const f = sideFrame(side, size);
    const t = (px - f.ox) * f.tx + (py - f.oy) * f.ty;
    const seg = infos.find(item => item.side === side && t >= item.offset - EPS && t <= item.offset + item.length + EPS);
    if (!seg || !seg.partner) return null;
    const local = t - seg.offset;
    const mapped = seg.flip ? seg.partner.offset + seg.partner.length - local : seg.partner.offset + local;
    const pf = sideFrame(seg.partner.side, size);
    const normal = (px - f.ox) * f.nx + (py - f.oy) * f.ny;
    px = pf.ox + mapped * pf.tx - normal * pf.nx;
    py = pf.oy + mapped * pf.ty - normal * pf.ny;
  }
  return null;
}

const cache = new Map<string, CompiledStage>();
export function getStage(size: number, spec: StageSpec): CompiledStage {
  const key = `${size}|${JSON.stringify(spec)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const compiled = compileStage(size, spec);
  if (cache.size >= 8) cache.clear();
  cache.set(key, compiled);
  return compiled;
}

export function conflictText(size: number, conflict: StageConflict): string {
  const where = conflict.index >= 0
    ? `${cellName(size, conflict.index)}${conflict.slot >= 0 ? ` 向${SLOT_NAMES[conflict.slot]}` : ''}`
    : '舞台';
  return `${conflict.kind} · ${where}：${conflict.outcomes.join(' ／ ')}`;
}
