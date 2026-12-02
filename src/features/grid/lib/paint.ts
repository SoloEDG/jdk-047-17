import type { Grid } from '../../../shared/types';

/**
 * 画线。glued 舞台传入邻域表时：首尾两格若在舞台上相邻（含跨缝），
 * 直接相连，让笔画穿过接缝；否则退回画布直线（与旧行为一致）。
 */
export function paintLine(grid: Grid, size: number, from: number, to: number, value: number, neighbor?: Int32Array | null): Grid {
  if (neighbor && from !== to && from >= 0 && to >= 0) {
    for (let slot = 0; slot < 8; slot++) {
      if (neighbor[from * 8 + slot] === to) {
        const result = [...grid];
        result[from] = value;
        result[to] = value;
        return result;
      }
    }
  }
  const result = [...grid];
  let x = from % size;
  let y = Math.floor(from / size);
  const targetX = to % size;
  const targetY = Math.floor(to / size);
  const dx = Math.abs(targetX - x);
  const dy = -Math.abs(targetY - y);
  const sx = x < targetX ? 1 : -1;
  const sy = y < targetY ? 1 : -1;
  let error = dx + dy;
  for (;;) {
    result[y * size + x] = value;
    if (x === targetX && y === targetY) return result;
    const twice = 2 * error;
    if (twice >= dy) { error += dy; x += sx; }
    if (twice <= dx) { error += dx; y += sy; }
  }
}
