export { StagePanel } from './ui/StagePanel';
export {
  defaultStageSpec, specProblems, splitSegment, mergeSegment, addSeam, removeSeam,
  seamKey, pairKey, seamLabel, segmentLabel, sideNames, SIDES, MAX_SEGMENTS,
} from './model/spec';
export {
  compileStage, getStage, foldPoint, conflictText,
  SLOT_NAMES, SLOT_DX, SLOT_DY, det, isIdentity, applyMat, IDENTITY,
} from './lib/compile';
export type { CompiledStage, StageConflict, Mat } from './lib/compile';
export { solveCompletion } from './lib/solve';
export type { SolveResult } from './lib/solve';
