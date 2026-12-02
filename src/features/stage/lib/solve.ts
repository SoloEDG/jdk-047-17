import type { Seam, StageSpec } from '../../../shared/types';
import { compileStage } from './compile';
import { pairKey, seamKey } from '../model/spec';

export interface SolveRequest {
  size: number;
  /** 当前草稿：segments 为给定边段，seams 为用户已指定的邻格关系。 */
  spec: StageSpec;
  /** 锁定的接缝（pairKey）：配对与方向都必须原样保留。 */
  locked: string[];
  /** 禁止的配对（pairKey）。 */
  forbidden: string[];
}

export interface SolveResult {
  seams: Seam[];
  /** 原样保留的用户接缝数（配对与方向都一致）。 */
  kept: number;
  /** 用户已指定的接缝总数。 */
  total: number;
  /** 除推荐组合外，其余同样无冲突的组合数。 */
  alternatives: number;
}

interface Candidate {
  a: string;
  b: string;
  flip: boolean;
}

/**
 * 在给定边段、禁止配对与锁定方向的约束下，搜索无冲突的完整接边组合。
 * 评分优先保留用户指定的邻格关系；同分时按确定性的字典序，与遍历先后无关。
 */
export function solveCompletion(request: SolveRequest): SolveResult | null {
  const { size, spec } = request;
  const segments = [...spec.segments].sort((p, q) => p.id < q.id ? -1 : p.id > q.id ? 1 : 0);
  if (segments.length === 0 || segments.length > 8) return null;
  const locked = new Set(request.locked);
  const forbidden = new Set(request.forbidden);
  const lockedSeams = spec.seams.filter(seam => locked.has(seamKey(seam)));
  const lockedIds = new Set<string>();
  for (const seam of lockedSeams) {
    if (lockedIds.has(seam.a) || lockedIds.has(seam.b)) return null;
    lockedIds.add(seam.a);
    lockedIds.add(seam.b);
  }
  const byId = new Map(segments.map(segment => [segment.id, segment]));
  for (const seam of lockedSeams) {
    const a = byId.get(seam.a);
    const b = byId.get(seam.b);
    if (!a || !b || a.length !== b.length) return null;
    if (forbidden.has(pairKey(seam.a, seam.b))) return null;
  }
  const userPairs = new Map<string, boolean>();
  for (const seam of spec.seams) userPairs.set(seamKey(seam), seam.flip);

  const pool = segments.filter(segment => !lockedIds.has(segment.id));
  const all: Candidate[] = [];
  for (let i = 0; i < pool.length; i++) {
    for (let j = i; j < pool.length; j++) {
      const a = pool[i];
      const b = pool[j];
      if (a.length !== b.length) continue;
      if (forbidden.has(pairKey(a.id, b.id))) continue;
      all.push({ a: a.id, b: b.id, flip: true });
      all.push({ a: a.id, b: b.id, flip: false });
    }
  }
  all.sort((p, q) => pairKey(p.a, p.b).localeCompare(pairKey(q.a, q.b)) || Number(p.flip) - Number(q.flip));
  const available = (id: string) => all.filter(candidate => candidate.a === id || candidate.b === id);

  type Best = { seams: Seam[]; kept: number; order: string };
  let best: Best | null = null;
  let alternatives = 0;
  const used = new Set<string>();
  const chosen: Candidate[] = [];

  function search() {
    let pivot: string | null = null;
    let pivotOptions: Candidate[] = [];
    for (const segment of pool) {
      if (used.has(segment.id)) continue;
      const options = available(segment.id).filter(candidate => {
        const other = candidate.a === segment.id ? candidate.b : candidate.a;
        return other === segment.id || !used.has(other);
      });
      if (options.length === 0) return;
      if (!pivot || options.length < pivotOptions.length) {
        pivot = segment.id;
        pivotOptions = options;
      }
    }
    if (!pivot) {
      const seams: Seam[] = [...lockedSeams, ...chosen.map(candidate => ({ a: candidate.a, b: candidate.b, flip: candidate.flip }))];
      const compiled = compileStage(size, { segments: spec.segments, seams }, true);
      if (compiled.conflicts.length > 0) return;
      let kept = 0;
      for (const seam of seams) if (userPairs.get(seamKey(seam)) === seam.flip) kept++;
      const order = seams.map(seam => `${seamKey(seam)}:${seam.flip ? 1 : 0}`).sort().join(',');
      if (!best || kept > best.kept || (kept === best.kept && order < best.order)) {
        if (best) alternatives++;
        best = { seams, kept, order };
      } else {
        alternatives++;
      }
      return;
    }
    const id = pivot;
    used.add(id);
    for (const candidate of pivotOptions) {
      const other = candidate.a === id ? candidate.b : candidate.a;
      const self = other === id;
      used.add(other);
      chosen.push(candidate);
      search();
      chosen.pop();
      if (!self) used.delete(other);
    }
    used.delete(id);
  }

  search();
  const found = best as Best | null;
  if (!found) return null;
  return { seams: found.seams, kept: found.kept, total: spec.seams.length, alternatives };
}
