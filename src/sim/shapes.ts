/**
 * Built-in 3D domains. The simple ones are signed distance functions (SDFs) in
 * normalised coordinates p ∈ [−0.5, 0.5]³, sampled onto the voxel grid; the cat
 * is a bundled mesh (see domain.ts). An uploaded mesh produces the same kind of
 * field (see mesh.ts), so every shape, the cube included, is handled
 * identically by the simulation.
 */
import { SDF_CLAMP, voxelIndex } from './volume';

export const BUILTIN_SHAPES = ['cube', 'sphere', 'torus', 'cat'] as const;
export type BuiltinShape = (typeof BUILTIN_SHAPES)[number];
export type ShapeId = BuiltinShape | 'mesh';
/** The built-in shapes defined by a formula rather than a mesh. */
export type SdfShape = Exclude<BuiltinShape, 'cat'>;

type V3 = [number, number, number];
type Sdf = (p: V3) => number;

const len = (x: number, y: number, z: number) => Math.hypot(x, y, z);

const box =
  (half: number): Sdf =>
  ([x, y, z]) => {
    const [qx, qy, qz] = [Math.abs(x) - half, Math.abs(y) - half, Math.abs(z) - half];
    return len(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0);
  };

const sphere =
  (c: V3, r: number): Sdf =>
  ([x, y, z]) =>
    len(x - c[0], y - c[1], z - c[2]) - r;

const torus =
  (major: number, minor: number): Sdf =>
  ([x, y, z]) =>
    len(Math.hypot(x, z) - major, y, 0) - minor;

const SHAPES: Record<SdfShape, Sdf> = {
  cube: box(0.5),
  sphere: sphere([0, 0, 0], 0.44),
  torus: torus(0.28, 0.12),
};

export const SHAPE_LABELS: Record<ShapeId, string> = {
  cube: 'Cube',
  sphere: 'Sphere',
  torus: 'Torus',
  cat: 'Cat',
  mesh: 'Mesh',
};

/** Samples a formula shape onto an n³ grid, in voxel units, clamped to ±SDF_CLAMP. */
export function shapeSdf(shape: SdfShape, n: number): Float32Array {
  const f = SHAPES[shape];
  const out = new Float32Array(n * n * n);
  for (let z = 0; z < n; z++) {
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const p: V3 = [(x + 0.5) / n - 0.5, (y + 0.5) / n - 0.5, (z + 0.5) / n - 0.5];
        // The cube fills the grid exactly, so it needs no shrinking.
        const d = shape === 'cube' ? f(p) * n - 0.5 : f(p) * n;
        out[voxelIndex(n, x, y, z)] = Math.max(-SDF_CLAMP, Math.min(SDF_CLAMP, d));
      }
    }
  }
  return out;
}
