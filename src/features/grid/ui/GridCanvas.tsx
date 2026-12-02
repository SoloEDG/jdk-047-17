import { useEffect, useRef, useState } from 'react';
import type { CellEvent, Grid, StageSpec } from '../../../shared/types';
import { regionAt } from '../../../shared/grid';
import type { CompiledStage } from '../../stage/lib/compile';
import { det, foldPoint, isIdentity } from '../../stage/lib/compile';
import { seamColor, seamLetter } from '../../stage/ui/StagePanel';
import { seamKey, seamOf } from '../../stage/model/spec';

export interface StageView { spec: StageSpec; compiled: CompiledStage }
export interface ProbeLink { slot: number; target: number; tx: number; ty: number; mirror: boolean; m: number[] }
export interface ProbeInfo { index: number; x: number; y: number; links: ProbeLink[] }

interface Props {
  grid: Grid; size: number; events: CellEvent[]; disabled: boolean;
  stage?: StageView | null;
  onPaint: (from: number, to: number, value: number) => void;
  onProbe?: (probe: ProbeInfo | null) => void;
}
const colors = ['#367e89', '#d77b60', '#7472a3', '#af8d4e'];

export function GridCanvas({ grid, size, events, disabled, onPaint, stage, onProbe }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stroke = useRef<{ last: number; value: number } | null>(null);
  const [probe, setProbe] = useState<ProbeInfo | null>(null);

  function reportProbe(next: ProbeInfo | null) {
    setProbe(next);
    onProbe?.(next);
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!context || !canvas) return;
    const step = canvas.width / size;
    context.clearRect(0, 0, canvas.width, canvas.height);
    const changed = new Map(events.map(event => [event.index, event.kind]));
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const index = y * size + x;
        const region = regionAt(x, y, size);
        context.fillStyle = grid[index] ? colors[region] : changed.get(index) === 'death' ? '#dfbfb4' : '#e7e9eb';
        const inset = grid[index] ? 2.4 : 1.8;
        context.beginPath();
        context.roundRect(x * step + inset, y * step + inset, step - inset * 2, step - inset * 2, grid[index] ? 4 : 2);
        context.fill();
        if (changed.get(index) === 'birth') {
          context.fillStyle = '#fff6df';
          context.beginPath();
          context.arc(x * step + step / 2, y * step + step / 2, 2.3, 0, Math.PI * 2);
          context.fill();
        }
      }
    }
    context.strokeStyle = '#bcc4ce';
    context.setLineDash([4, 6]);
    context.beginPath();
    context.moveTo(canvas.width / 2, 0); context.lineTo(canvas.width / 2, canvas.height);
    context.moveTo(0, canvas.height / 2); context.lineTo(canvas.width, canvas.height / 2);
    context.stroke();
    context.setLineDash([]);
    if (stage) drawSeams(context, canvas.width, size, stage.spec);
    if (stage) drawConflicts(context, step, size, stage.compiled);
    if (probe && stage) drawProbe(context, step, probe);
  }, [grid, size, events, probe, stage]);

  function locate(event: React.PointerEvent<HTMLCanvasElement>): number {
    const box = event.currentTarget.getBoundingClientRect();
    let fx = (event.clientX - box.left) / box.width * size;
    let fy = (event.clientY - box.top) / box.height * size;
    if (stage) {
      const folded = foldPoint(size, stage.spec, fx, fy);
      if (folded) { fx = folded.x; fy = folded.y; }
    }
    const x = Math.min(size - 1, Math.max(0, Math.floor(fx)));
    const y = Math.min(size - 1, Math.max(0, Math.floor(fy)));
    return y * size + x;
  }

  function probeAt(index: number): ProbeInfo | null {
    if (!stage || index < 0) return null;
    const { neighbor, frame } = stage.compiled;
    const x = index % size;
    const y = Math.floor(index / size);
    const links: ProbeLink[] = [];
    for (let slot = 0; slot < 8; slot++) {
      const base = index * 8 + slot;
      const target = neighbor[base];
      if (target < 0) continue;
      const m = [frame[base * 4], frame[base * 4 + 1], frame[base * 4 + 2], frame[base * 4 + 3]];
      const tx = target % size;
      const ty = Math.floor(target / size);
      if (!isIdentity(m as [number, number, number, number]) || Math.abs(tx - x) > 1 || Math.abs(ty - y) > 1) {
        links.push({ slot, target, tx, ty, mirror: det(m as [number, number, number, number]) < 0, m });
      }
    }
    return { index, x, y, links };
  }

  function hover(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!stage) return;
    reportProbe(probeAt(locate(event)));
  }

  function apply(index: number) {
    const current = stroke.current;
    if (!current) return;
    onPaint(current.last, index, current.value);
    current.last = index;
  }

  return <canvas ref={canvasRef} width={624} height={624} aria-label="24乘24演化网格，点击或拖动绘制细胞" role="img"
    onPointerDown={event => {
      if (disabled || event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      const index = locate(event);
      stroke.current = { last: index, value: grid[index] ? 0 : 1 };
      apply(index);
      hover(event);
    }}
    onPointerMove={event => {
      if (disabled) return;
      if (stroke.current) apply(locate(event));
      hover(event);
    }}
    onPointerUp={() => { stroke.current = null; }}
    onPointerCancel={() => { stroke.current = null; }}
    onLostPointerCapture={() => { stroke.current = null; }}
    onPointerLeave={() => reportProbe(null)} />;
}

/** 接缝标记：同色同字母为一对，箭头为各边段自身参数方向。 */
function drawSeams(context: CanvasRenderingContext2D, width: number, size: number, spec: StageSpec) {
  const step = width / size;
  const inset = 3;
  for (const segment of spec.segments) {
    const seam = seamOf(spec, segment.id);
    if (!seam) continue;
    const key = seamKey(seam);
    const color = seamColor(spec, key);
    const t0 = segment.offset * step;
    const t1 = (segment.offset + segment.length) * step;
    let x1 = 0; let y1 = 0; let x2 = 0; let y2 = 0; let dx = 0; let dy = 0; let nx = 0; let ny = 0;
    if (segment.side === 'N') { x1 = t0; x2 = t1; y1 = y2 = inset; dx = 1; nx = 0; ny = 1; }
    if (segment.side === 'S') { x1 = t0; x2 = t1; y1 = y2 = width - inset; dx = 1; nx = 0; ny = -1; }
    if (segment.side === 'E') { y1 = t0; y2 = t1; x1 = x2 = width - inset; dy = 1; nx = -1; ny = 0; }
    if (segment.side === 'W') { y1 = t0; y2 = t1; x1 = x2 = inset; dy = 1; nx = 1; ny = 0; }
    context.strokeStyle = color;
    context.lineWidth = 2.4;
    context.beginPath();
    context.moveTo(x1, y1);
    context.lineTo(x2, y2);
    context.stroke();
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    context.fillStyle = color;
    context.beginPath();
    context.moveTo(mx + dx * 5, my + dy * 5);
    context.lineTo(mx - dx * 3.4 - dy * 3, my - dy * 3.4 - dx * 3);
    context.lineTo(mx - dx * 3.4 + dy * 3, my - dy * 3.4 + dx * 3);
    context.closePath();
    context.fill();
    context.font = '600 10px "IBM Plex Mono", monospace';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(seamLetter(spec, key), mx + nx * 9, my + ny * 9);
  }
  context.lineWidth = 1;
}

/** 冲突格：红色虚线框 + 槽位方向刻度。 */
function drawConflicts(context: CanvasRenderingContext2D, step: number, size: number, compiled: CompiledStage) {
  for (const conflict of compiled.conflicts) {
    if (conflict.index < 0) continue;
    const x = conflict.index % size;
    const y = Math.floor(conflict.index / size);
    context.strokeStyle = '#c0392b';
    context.setLineDash([3, 3]);
    context.strokeRect(x * step + 1.5, y * step + 1.5, step - 3, step - 3);
    context.setLineDash([]);
    if (conflict.slot >= 0) {
      const dx = [1, 1, 0, -1, -1, -1, 0, 1][conflict.slot];
      const dy = [0, -1, -1, -1, 0, 1, 1, 1][conflict.slot];
      context.beginPath();
      context.moveTo(x * step + step / 2, y * step + step / 2);
      context.lineTo(x * step + step / 2 + dx * step * 0.42, y * step + step / 2 + dy * step * 0.42);
      context.stroke();
    }
  }
}

/** 悬停探针：本格与跨缝邻格的朝向标记（青=东向像，珊瑚=南向像）。 */
function drawProbe(context: CanvasRenderingContext2D, step: number, probe: ProbeInfo) {
  const ring = (x: number, y: number, color: string) => {
    context.strokeStyle = color;
    context.lineWidth = 1.6;
    context.strokeRect(x * step + 1, y * step + 1, step - 2, step - 2);
    context.lineWidth = 1;
  };
  const glyph = (x: number, y: number, m: number[]) => {
    const cx = x * step + step / 2;
    const cy = y * step + step / 2;
    const scale = step * 0.34;
    arrow(context, cx, cy, cx + m[0] * scale, cy + m[2] * scale, '#367e89');
    arrow(context, cx, cy, cx + m[1] * scale, cy + m[3] * scale, '#d77b60');
  };
  ring(probe.x, probe.y, '#314b66');
  glyph(probe.x, probe.y, [1, 0, 0, 1]);
  for (const link of probe.links) {
    ring(link.tx, link.ty, link.mirror ? '#a05f7d' : '#5d8a5e');
    glyph(link.tx, link.ty, link.m);
  }
}

function arrow(context: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, color: string) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  context.strokeStyle = color;
  context.fillStyle = color;
  context.lineWidth = 1.4;
  context.beginPath();
  context.moveTo(x1, y1);
  context.lineTo(x2, y2);
  context.stroke();
  context.beginPath();
  context.moveTo(x2, y2);
  context.lineTo(x2 - 4.2 * Math.cos(angle - 0.5), y2 - 4.2 * Math.sin(angle - 0.5));
  context.lineTo(x2 - 4.2 * Math.cos(angle + 0.5), y2 - 4.2 * Math.sin(angle + 0.5));
  context.closePath();
  context.fill();
  context.lineWidth = 1;
}
