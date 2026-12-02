import { useMemo, useState } from 'react';
import type { Side, StageSpec } from '../../../shared/types';
import {
  MAX_SEGMENTS, SIDES, sideNames, addSeam, mergeSegment, removeSeam,
  seamKey, seamLabel, seamOf, segmentLabel, specProblems, splitSegment,
} from '../model/spec';
import { compileStage, conflictText } from '../lib/compile';
import { solveCompletion } from '../lib/solve';
import type { SolveResult } from '../lib/solve';

interface Props {
  size: number;
  /** 已确认的舞台接缝。 */
  spec: StageSpec;
  disabled: boolean;
  onConfirm: (spec: StageSpec) => void;
}

export const SEAM_COLORS = ['#367e89', '#d77b60', '#7472a3', '#af8d4e', '#5d8a5e', '#a05f7d', '#4e6fa3', '#8a6d3b'];
const LETTERS = 'abcdefgh';

export function seamLetter(spec: StageSpec, key: string): string {
  const index = spec.seams.findIndex(seam => seamKey(seam) === key);
  return index >= 0 ? LETTERS[index] : '?';
}
export function seamColor(spec: StageSpec, key: string): string {
  const index = spec.seams.findIndex(seam => seamKey(seam) === key);
  return index >= 0 ? SEAM_COLORS[index % SEAM_COLORS.length] : '#b7c0c9';
}

export function StagePanel({ size, spec, disabled, onConfirm }: Props) {
  const [draft, setDraft] = useState<StageSpec>(() => structuredClone(spec));
  const [picked, setPicked] = useState<string[]>([]);
  const [splitAt, setSplitAt] = useState('');
  const [locked, setLocked] = useState<string[]>([]);
  const [forbidden, setForbidden] = useState<string[]>([]);
  const [proposal, setProposal] = useState<SolveResult | null>(null);
  const [note, setNote] = useState('');
  const compiled = useMemo(() => compileStage(size, draft), [size, draft]);
  const problems = useMemo(() => specProblems(draft, size), [draft, size]);
  const conflicts = compiled.conflicts;
  const ready = problems.length === 0 && conflicts.length === 0;

  function mutate(next: StageSpec | null, message: string) {
    if (!next) { setNote('操作不适用：检查边段长度、数量或接缝占用。'); return; }
    setDraft(next);
    setProposal(null);
    setNote(message);
  }

  function togglePick(id: string) {
    setPicked(current => current.includes(id) ? current.filter(item => item !== id) : [...current.slice(-1), id]);
  }

  const pickedSegments = picked.map(id => draft.segments.find(segment => segment.id === id)).filter(segment => segment !== undefined);
  const pairable = pickedSegments.length === 2
    && pickedSegments[0].length === pickedSegments[1].length
    && !seamOf(draft, pickedSegments[0].id) && !seamOf(draft, pickedSegments[1].id);
  const single = pickedSegments.length === 1 ? pickedSegments[0] : null;
  const splitTarget = single && !seamOf(draft, single.id) && single.length >= 2 && draft.segments.length < MAX_SEGMENTS ? single : null;
  const mergeTarget = single && mergeSegment(draft, single.id) ? single : null;

  function pair(flip: boolean) {
    if (!pairable) return;
    mutate(addSeam(draft, pickedSegments[0].id, pickedSegments[1].id, flip), flip ? '已反向粘接。' : '已同向粘接。');
    setPicked([]);
  }

  function suggest() {
    const result = solveCompletion({ size, spec: draft, locked, forbidden });
    if (!result) setNote('没有可行的接边组合：请减少禁止配对或解除锁定。');
    setProposal(result);
  }

  return <section className="panel stage-panel" aria-label="接缝粘接">
    <div className="section-heading"><h2>接缝粘接</h2><span className={`mono stage-status ${ready ? 'ok' : 'warn'}`}>{ready ? (compiled.orientable ? '无冲突 · 可定向' : '无冲突 · 不可定向') : `${conflicts.length + problems.length} 处待解决`}</span></div>

    <StageDiagram size={size} spec={draft} conflicts={conflicts} />

    <div className="side-strips">
      {SIDES.map(side => <div className="side-strip" key={side}>
        <span className="side-name">{sideNames[side]}</span>
        {draft.segments.filter(segment => segment.side === side).sort((a, b) => a.offset - b.offset).map(segment => {
          const seam = seamOf(draft, segment.id);
          const key = seam ? seamKey(seam) : '';
          return <button key={segment.id}
            className={`segment-chip ${picked.includes(segment.id) ? 'picked' : ''}`}
            style={seam ? { borderColor: seamColor(draft, key), boxShadow: `inset 0 -3px 0 ${seamColor(draft, key)}` } : undefined}
            aria-pressed={picked.includes(segment.id)}
            title={seam ? seamLabel(draft, seam) : '未粘接（墙）'}
            onClick={() => togglePick(segment.id)}>
            {segment.offset}–{segment.offset + segment.length}{seam ? ` ·${seamLetter(draft, key)}` : ''}
          </button>;
        })}
      </div>)}
    </div>

    <div className="stage-actions">
      <button disabled={disabled || !pairable} onClick={() => pair(true)}>反向粘接</button>
      <button disabled={disabled || !pairable} onClick={() => pair(false)}>同向粘接</button>
      <span className="stage-split">
        <input aria-label="拆分位置" type="number" min={splitTarget ? splitTarget.offset + 1 : 0} max={splitTarget ? splitTarget.offset + splitTarget.length - 1 : 0}
          placeholder={splitTarget ? String(splitTarget.offset + Math.floor(splitTarget.length / 2)) : ''}
          value={splitAt} disabled={disabled || !splitTarget} onChange={event => setSplitAt(event.target.value)} />
        <button disabled={disabled || !splitTarget} onClick={() => {
          if (!splitTarget) return;
          const at = splitAt === '' ? splitTarget.offset + Math.floor(splitTarget.length / 2) : Number(splitAt);
          mutate(splitSegment(draft, splitTarget.id, at), '已拆分边段。');
          setSplitAt('');
        }}>拆分</button>
      </span>
      <button disabled={disabled || !mergeTarget} onClick={() => mergeTarget && mutate(mergeSegment(draft, mergeTarget.id), '已合并边段。')}>合并下段</button>
    </div>
    {pickedSegments.length === 2 && !pairable && <p className="hint warn-text">两段长度不一致或已被占用，无法配对。</p>}

    {draft.seams.length > 0 && <ul className="seam-list">
      {draft.seams.map(seam => {
        const key = seamKey(seam);
        const isLocked = locked.includes(key);
        return <li key={key}>
          <i className="seam-swatch" style={{ background: seamColor(draft, key) }} />
          <span className="seam-text">{seamLetter(draft, key)} · {seamLabel(draft, seam)}</span>
          <button aria-pressed={isLocked} className={isLocked ? 'active' : ''} disabled={disabled} title="锁定后建议组合必须原样保留此接缝"
            onClick={() => setLocked(current => isLocked ? current.filter(item => item !== key) : [...current, key])}>{isLocked ? '已锁定' : '锁定'}</button>
          <button disabled={disabled} title="拆除此接缝，并禁止建议组合再次使用"
            onClick={() => { setForbidden(current => current.includes(key) ? current : [...current, key]); mutate(removeSeam(draft, key), '已拆除并加入禁止配对。'); }}>禁止</button>
          <button disabled={disabled} onClick={() => mutate(removeSeam(draft, key), '已拆除接缝。')}>拆除</button>
        </li>;
      })}
    </ul>}

    {forbidden.length > 0 && <div className="forbidden-row">
      <span>禁止配对</span>
      {forbidden.map(key => <button key={key} className="forbidden-chip" title="移出禁止名单"
        onClick={() => setForbidden(current => current.filter(item => item !== key))}>
        {key.split('|').map(id => segmentLabel(draft, id)).join(' ↔ ') || key} ×
      </button>)}
    </div>}

    <div className="stage-actions">
      <button disabled={disabled || draft.segments.length > MAX_SEGMENTS} onClick={suggest}>建议可确认组合</button>
      <span className="hint-inline">按给定边段、禁止配对与锁定方向求解，尽量保留已指定的邻格。</span>
    </div>

    {proposal && <div className="proposal-box">
      <p>建议组合：保留您指定的 {proposal.kept}/{proposal.total} 条接缝{proposal.alternatives > 0 ? `，另有 ${proposal.alternatives} 个无冲突组合` : ''}。</p>
      <ul>{proposal.seams.map(seam => <li key={seamKey(seam)}>{seamLabel(draft, seam)}</li>)}</ul>
      <div className="stage-actions">
        <button onClick={() => { setDraft({ ...draft, seams: proposal.seams.map(seam => ({ ...seam })) }); setProposal(null); setNote('已套用建议组合，请检查后确认舞台。'); }}>采用此组合</button>
        <button onClick={() => setProposal(null)}>放弃</button>
      </div>
    </div>}

    {conflicts.length > 0 && <ul className="conflict-list" aria-label="接缝冲突">
      {conflicts.map((conflict, index) => <li key={index}>{conflictText(size, conflict)}</li>)}
    </ul>}
    {problems.length > 0 && <ul className="conflict-list">{problems.map((problem, index) => <li key={index}>结构 · {problem}</li>)}</ul>}

    {ready && <p className="hint" title={compiled.witness}>{compiled.orientable
      ? '舞台可定向：任意回路走一圈左右不变。'
      : `不可定向：${compiled.witness}。方向提示按真实传播计算，声像仍按舞台横坐标，可分别核对。`}</p>}
    {!ready && <p className="hint warn-text">存在冲突或结构缺口，不能确认；邻居不会由遍历先后决定。</p>}

    <div className="stage-actions confirm-row">
      <button className="confirm-button" disabled={disabled || !ready} onClick={() => { onConfirm(structuredClone(draft)); setNote('舞台已确认，演化、画笔与录制共用此接缝。'); }}>确认舞台</button>
      <button disabled={disabled} onClick={() => { setDraft(structuredClone(spec)); setProposal(null); setPicked([]); setNote('已还原为当前确认的舞台。'); }}>还原</button>
      {note && <span className="hint-inline" role="status">{note}</span>}
    </div>
  </section>;
}

const PAD = 18;
const SPAN = 96;

function sideLine(side: Side, offset: number, length: number, size: number) {
  const scale = SPAN / size;
  const t0 = PAD + offset * scale;
  const t1 = PAD + (offset + length) * scale;
  switch (side) {
    case 'N': return { x1: t0, y1: PAD, x2: t1, y2: PAD, dx: 1, dy: 0, nx: 0, ny: -1 };
    case 'E': return { x1: PAD + SPAN, y1: t0, x2: PAD + SPAN, y2: t1, dx: 0, dy: 1, nx: 1, ny: 0 };
    case 'S': return { x1: t0, y1: PAD + SPAN, x2: t1, y2: PAD + SPAN, dx: 1, dy: 0, nx: 0, ny: 1 };
    case 'W': return { x1: PAD, y1: t0, x2: PAD, y2: t1, dx: 0, dy: 1, nx: -1, ny: 0 };
  }
}

/** 草稿示意图：边段着色、字母与参数方向箭头；冲突格标红点。 */
function StageDiagram({ size, spec, conflicts }: { size: number; spec: StageSpec; conflicts: { index: number }[] }) {
  return <svg className="stage-diagram" viewBox={`0 0 ${PAD * 2 + SPAN} ${PAD * 2 + SPAN}`} role="img" aria-label="接缝示意图">
    <rect x={PAD} y={PAD} width={SPAN} height={SPAN} fill="#f4f5f6" stroke="#c8ced6" />
    {spec.segments.map(segment => {
      const seam = seamOf(spec, segment.id);
      const key = seam ? seamKey(seam) : '';
      const color = seam ? seamColor(spec, key) : '#b7c0c9';
      const line = sideLine(segment.side, segment.offset, segment.length, size);
      const mx = (line.x1 + line.x2) / 2 + line.nx * 5;
      const my = (line.y1 + line.y2) / 2 + line.ny * 5;
      const lx = (line.x1 + line.x2) / 2 + line.nx * 13;
      const ly = (line.y1 + line.y2) / 2 + line.ny * 13;
      return <g key={segment.id}>
        <line x1={line.x1 + line.nx * 4} y1={line.y1 + line.ny * 4} x2={line.x2 + line.nx * 4} y2={line.y2 + line.ny * 4}
          stroke={color} strokeWidth={2.6} strokeDasharray={seam ? undefined : '3 3'} />
        <polygon points={`${mx + line.dx * 4},${my + line.dy * 4} ${mx - line.dx * 3 - line.dy * 2.6},${my - line.dy * 3 - line.dx * 2.6} ${mx - line.dx * 3 + line.dy * 2.6},${my - line.dy * 3 + line.dx * 2.6}`} fill={color} />
        {seam && <text x={lx} y={ly} fontSize="8" textAnchor="middle" dominantBaseline="middle" fill={color} fontFamily="IBM Plex Mono, monospace">{seamLetter(spec, key)}</text>}
      </g>;
    })}
    {conflicts.filter(conflict => conflict.index >= 0).map((conflict, index) => <circle key={index}
      cx={PAD + (conflict.index % size + 0.5) * (SPAN / size)}
      cy={PAD + (Math.floor(conflict.index / size) + 0.5) * (SPAN / size)}
      r={2.6} fill="#c0392b" />)}
  </svg>;
}
