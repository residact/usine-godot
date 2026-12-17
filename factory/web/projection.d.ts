// Types de web/projection.js (module partagé usine / visionneuse).
export type Box = { min: number[]; max: number[] };
export type DepthMap = { w: number; h: number; data: Float32Array };
export const VUE_UV: Record<string, (fx: number, fy: number, fz: number) => [number, number]>;
export function depthMaps(tris: Float32Array | number[], box: Box): Record<string, DepthMap>;
export function modelColumns(m: DepthMap): Float32Array;
export function projectVertices(pos: Float32Array, nrm: Float32Array | null, box: Box, vues: Record<string, number[]>, maps?: Record<string, DepthMap> | null, colonnes?: Record<string, number[]> | null): Float32Array;
