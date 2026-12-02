import { useState } from 'react';
import type { CellEvent, Grid } from '../../../shared/types';
import { population } from '../../../shared/grid';
import { GridCanvas } from './GridCanvas';
import type { ProbeInfo, StageView } from './GridCanvas';
import { SLOT_NAMES } from '../../stage/lib/compile';
import type { PatternName } from '../model/patterns';
interface Props {
  grid: Grid; size: number; generation: number; events: CellEvent[]; disabled: boolean;
  stage?: StageView | null;
  onPaint: (from: number, to: number, value: number) => void; onPattern: (pattern: PatternName) => void;
}
export function GridPanel(props: Props) {
  const [probe, setProbe] = useState<ProbeInfo | null>(null);
  const births = props.events.filter(event => event.kind === 'birth').length;
  const pan = probe ? (probe.x / (props.size - 1) * 2 - 1).toFixed(2) : '';
  return <section className="grid-panel" aria-label="网格演化">
    <div className="grid-title"><div><span className="eyebrow">CELLULAR STAGE</span><h2>网格演化</h2></div><span className="mono">{String(props.generation).padStart(4, '0')} <small>代</small></span></div>
    <div className="pattern-row"><span>初始图案</span>{([['garden', '花园'], ['gliders', '滑翔'], ['pulse', '脉冲'], ['random', '随机'], ['empty', '清空']] as [PatternName, string][]).map(([value, label]) => <button key={value} disabled={props.disabled} onClick={() => props.onPattern(value)}>{label}</button>)}</div>
    <div className="canvas-frame"><div className="region-tag tag-0">钟琴</div><div className="region-tag tag-1">拨弦</div><GridCanvas {...props} onProbe={setProbe} /><div className="region-tag tag-2">低音</div><div className="region-tag tag-3">打击</div></div>
    <div className="grid-stats"><span><i className="dot alive"/>存活 <strong data-testid="population">{population(props.grid)}</strong></span><span><i className="dot birth"/>出生 <strong data-testid="births">{births}</strong></span><span><i className="dot death"/>消亡 <strong data-testid="deaths">{props.events.length - births}</strong></span><span>24 × 24</span></div>
    {props.stage && probe && <p className="hint probe-readout" data-testid="probe">
      格 ({probe.x}, {probe.y}) · 声像 {pan}（按舞台横坐标）· {probe.links.length === 0 ? '邻格均在画布相邻位置' : `跨缝邻格：${probe.links.map(link => `${SLOT_NAMES[link.slot]}→(${link.tx}, ${link.ty})${link.mirror ? '·镜像' : ''}`).join('，')}`}
    </p>}
    <p className="hint">{props.stage ? '拖动越过边缘可跨缝作画 · 悬停查看跨缝邻格朝向（青=东向像，珊瑚=南向像）· 亮点出生 · 淡珊瑚消亡' : '点击或拖动增删细胞 · 亮点表示本代出生 · 淡珊瑚表示消亡'}</p>
  </section>;
}
