import type { EdgeSegment, Seam, Side, StageSpec } from '../../../shared/types';

export const SIDES: Side[] = ['N', 'E', 'S', 'W'];
export const sideNames: Record<Side, string> = { N: '北', E: '东', S: '南', W: '西' };
export const MAX_SEGMENTS = 8;

/** 与旧“环绕相接”完全等价的默认接缝：北↔南、东↔西同向粘接。 */
export function defaultStageSpec(size: number): StageSpec {
  return {
    segments: SIDES.map(side => ({ id: side, side, offset: 0, length: size })),
    seams: [
      { a: 'N', b: 'S', flip: false },
      { a: 'E', b: 'W', flip: false },
    ],
  };
}

export function segmentKey(segment: EdgeSegment): string {
  return segment.id;
}

export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function seamKey(seam: Seam): string {
  return pairKey(seam.a, seam.b);
}

export function findSegment(spec: StageSpec, id: string): EdgeSegment | undefined {
  return spec.segments.find(segment => segment.id === id);
}

export function seamOf(spec: StageSpec, id: string): Seam | undefined {
  return spec.seams.find(seam => seam.a === id || seam.b === id);
}

export function partnerOf(spec: StageSpec, id: string): string | null {
  const seam = seamOf(spec, id);
  if (!seam) return null;
  return seam.a === id ? seam.b : seam.a;
}

/** 结构性校验：每边的边段必须不重不漏地铺满整条边。 */
export function specProblems(spec: StageSpec, size: number): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const segment of spec.segments) {
    if (ids.has(segment.id)) problems.push(`边段编号 ${segment.id} 重复`);
    ids.add(segment.id);
    if (!Number.isInteger(segment.offset) || segment.offset < 0 || segment.offset >= size) problems.push(`边段 ${segment.id} 起点越界`);
    if (!Number.isInteger(segment.length) || segment.length < 1 || segment.offset + segment.length > size) problems.push(`边段 ${segment.id} 长度越界`);
  }
  for (const side of SIDES) {
    const parts = spec.segments.filter(segment => segment.side === side).sort((p, q) => p.offset - q.offset);
    let cursor = 0;
    for (const part of parts) {
      if (part.offset !== cursor) { problems.push(`${sideNames[side]}边在 ${cursor} 处断裂或重叠`); break; }
      cursor += part.length;
    }
    if (cursor !== size) problems.push(`${sideNames[side]}边未铺满（${cursor}/${size}）`);
  }
  const used = new Set<string>();
  for (const seam of spec.seams) {
    const a = findSegment(spec, seam.a);
    const b = findSegment(spec, seam.b);
    if (!a || !b) { problems.push(`接缝 ${seamKey(seam)} 引用了不存在的边段`); continue; }
    if (a.length !== b.length) problems.push(`接缝 ${seamKey(seam)} 两侧长度不一致`);
    for (const id of [seam.a, seam.b]) {
      if (used.has(id)) problems.push(`边段 ${id} 被多条接缝占用`);
      used.add(id);
    }
  }
  return problems;
}

function freshId(spec: StageSpec): string {
  for (let i = 1; i < 1000; i++) {
    const id = `s${i}`;
    if (!findSegment(spec, id)) return id;
  }
  return `s${Date.now() % 100000}`;
}

/** 把边段在指定位置拆成两段；位置不在内部或边段数已达上限时返回 null。 */
export function splitSegment(spec: StageSpec, id: string, at: number): StageSpec | null {
  const segment = findSegment(spec, id);
  if (!segment || spec.segments.length >= MAX_SEGMENTS) return null;
  const cut = at - segment.offset;
  if (!Number.isInteger(cut) || cut < 1 || cut > segment.length - 1) return null;
  if (seamOf(spec, id)) return null;
  const id2 = freshId(spec);
  const segments = spec.segments.flatMap(item => item.id === id
    ? [{ ...item, length: cut }, { id: id2, side: item.side, offset: item.offset + cut, length: item.length - cut }]
    : [item]);
  return { segments, seams: spec.seams };
}

/** 与同边相邻的下一段合并；两段都必须未参与接缝。 */
export function mergeSegment(spec: StageSpec, id: string): StageSpec | null {
  const segment = findSegment(spec, id);
  if (!segment || seamOf(spec, id)) return null;
  const next = spec.segments.find(item => item.side === segment.side && item.offset === segment.offset + segment.length);
  if (!next || seamOf(spec, next.id)) return null;
  return {
    segments: spec.segments
      .filter(item => item.id !== next.id)
      .map(item => item.id === id ? { ...item, length: item.length + next.length } : item),
    seams: spec.seams,
  };
}

export function addSeam(spec: StageSpec, a: string, b: string, flip: boolean): StageSpec | null {
  const segA = findSegment(spec, a);
  const segB = findSegment(spec, b);
  if (!segA || !segB || segA.length !== segB.length) return null;
  if (seamOf(spec, a) || seamOf(spec, b)) return null;
  return { segments: spec.segments, seams: [...spec.seams, { a, b, flip }] };
}

export function removeSeam(spec: StageSpec, key: string): StageSpec {
  return { segments: spec.segments, seams: spec.seams.filter(seam => seamKey(seam) !== key) };
}

export function segmentLabel(spec: StageSpec, id: string): string {
  const segment = findSegment(spec, id);
  if (!segment) return id;
  return `${sideNames[segment.side]}边 ${segment.offset}–${segment.offset + segment.length}`;
}

export function seamLabel(spec: StageSpec, seam: Seam): string {
  const self = seam.a === seam.b;
  return `${segmentLabel(spec, seam.a)} ${self ? '↻ 自粘' : '↔'} ${self ? '' : segmentLabel(spec, seam.b)}${seam.flip ? ' · 反向' : ' · 同向'}`;
}
