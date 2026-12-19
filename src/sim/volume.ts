/**
 * Storage for 3D simulations. An n×n×n grid is laid out as a 2D "atlas" of
 * n×n slices (tiles), so the GPU can update every voxel in a single
 * full-screen pass, exactly like the 2D case.
 *
 * Each texel holds (u, v, sdf, 1). `sdf` is the signed distance, in voxels, to
 * the surface of the domain: negative inside, positive outside. Voxels with
 * sdf ≥ 0 are not simulated, and no chemical flows through the surface.
 */
import { packParams, type ReactionModel } from '../models';
import { mulberry32 } from './initialState';

export interface VolumeLayout {
  /** Voxels along each axis. */
  readonly n: number;
  /** Tiles per atlas row. */
  readonly tilesX: number;
  readonly tilesY: number;
  /** Atlas size in texels. */
  readonly width: number;
  readonly height: number;
}

export function volumeLayout(n: number): VolumeLayout {
  const tilesX = Math.ceil(Math.sqrt(n));
  const tilesY = Math.ceil(n / tilesX);
  return { n, tilesX, tilesY, width: tilesX * n, height: tilesY * n };
}

/** Index of voxel (x, y, z) in a flat n³ array. */
export const voxelIndex = (n: number, x: number, y: number, z: number): number => x + n * (y + n * z);

/** Texel index of voxel (x, y, z) in the atlas. */
export function atlasIndex(layout: VolumeLayout, x: number, y: number, z: number): number {
  const { n, tilesX, width } = layout;
  const ax = (z % tilesX) * n + x;
  const ay = Math.floor(z / tilesX) * n + y;
  return ay * width + ax;
}

/** Signed distances are clamped to this many voxels; far-away values don't matter. */
export const SDF_CLAMP = 16;

/**
 * Initial atlas for a model inside the domain described by `sdf` (n³ values).
 * Mirrors `createInitialState` for 2D: seeds scattered through the inside for
 * 'seeds' models, small noise around the steady state for 'noise' models.
 */
export function createVolumeState(
  model: ReactionModel,
  values: Readonly<Record<string, number>>,
  layout: VolumeLayout,
  sdf: Float32Array,
  seed = 1,
): Float32Array {
  const { n } = layout;
  const p = packParams(model, values);
  const rand = mulberry32(seed);
  const data = new Float32Array(layout.width * layout.height * 4);
  const [ub, vb] = model.baseState(p);
  const steady = model.steadyState(p) ?? [ub, vb];
  const noisy = model.initialCondition === 'noise';

  const inside: number[] = [];
  for (let z = 0; z < n; z++) {
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const d = sdf[voxelIndex(n, x, y, z)];
        const i = 4 * atlasIndex(layout, x, y, z);
        if (noisy && d < 0) {
          data[i] = steady[0] * (1 + 0.02 * (2 * rand() - 1));
          data[i + 1] = steady[1] * (1 + 0.02 * (2 * rand() - 1));
        } else {
          data[i] = ub;
          data[i + 1] = vb;
        }
        data[i + 2] = d;
        data[i + 3] = 1;
        if (d < 0) inside.push(voxelIndex(n, x, y, z));
      }
    }
  }

  if (!noisy && inside.length > 0) {
    // Small cubic seeds, roughly one per 14³ voxels of the domain's volume.
    const [us, vs] = model.seedState(p);
    const half = 2;
    const count = Math.max(2, Math.round(inside.length / 14 ** 3));
    for (let s = 0; s < count; s++) {
      const c = inside[Math.floor(rand() * inside.length)];
      const cx = c % n;
      const cy = Math.floor(c / n) % n;
      const cz = Math.floor(c / (n * n));
      for (let dz = -half; dz <= half; dz++) {
        for (let dy = -half; dy <= half; dy++) {
          for (let dx = -half; dx <= half; dx++) {
            const [x, y, z] = [cx + dx, cy + dy, cz + dz];
            if (x < 0 || y < 0 || z < 0 || x >= n || y >= n || z >= n) continue;
            if (sdf[voxelIndex(n, x, y, z)] >= 0) continue;
            const i = 4 * atlasIndex(layout, x, y, z);
            data[i] = us * (1 + 0.05 * (2 * rand() - 1));
            data[i + 1] = vs * (1 + 0.05 * (2 * rand() - 1));
          }
        }
      }
    }
  }
  return data;
}

/**
 * Where a ray first enters the visible part of the shape, in voxel
 * coordinates, or null if it misses. Mirrors the renderer: the shape is
 * clipped by the cut plane at world z = `cut`. Origin and direction are in
 * world space (the grid spans [−0.5, 0.5]³). Used to aim the 3D brush.
 */
export function raycastVolume(
  sdf: Float32Array,
  n: number,
  origin: readonly [number, number, number],
  dir: readonly [number, number, number],
  cut: number,
): [number, number, number] | null {
  // March in quarter-voxel steps through the grid's bounding box.
  let t0 = 0;
  let t1 = Infinity;
  for (let a = 0; a < 3; a++) {
    const inv = 1 / dir[a];
    const ta = (-0.5 - origin[a]) * inv;
    const tb = (0.5 - origin[a]) * inv;
    t0 = Math.max(t0, Math.min(ta, tb));
    t1 = Math.min(t1, Math.max(ta, tb));
  }
  const step = 0.25 / n;
  for (let t = t0; t <= t1; t += step) {
    const w = [0, 1, 2].map((a) => origin[a] + t * dir[a]);
    if (w[2] > cut) continue;
    const v = w.map((c) => (c + 0.5) * n) as [number, number, number];
    const [x, y, z] = v.map((c) => Math.min(n - 1, Math.max(0, Math.floor(c))));
    if (sdf[voxelIndex(n, x, y, z)] < 0) return v;
  }
  return null;
}
