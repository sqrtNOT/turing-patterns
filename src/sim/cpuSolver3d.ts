import type { ReactionModel } from '../models';
import { atlasIndex, voxelIndex, type VolumeLayout } from './volume';

export interface VolumeStepConfig {
  readonly model: ReactionModel;
  readonly params: readonly number[];
  readonly Du: number;
  readonly Dv: number;
  readonly dt: number;
}

/**
 * Double-precision reference for the 3D step shader: a 7-point Laplacian
 * inside the domain (sdf < 0), with no flux through its surface or the grid
 * edges (a missing neighbour is replaced by the voxel itself).
 */
export class CpuSolver3D {
  readonly n: number;
  u: Float64Array;
  v: Float64Array;
  readonly inside: Uint8Array;
  private nextU: Float64Array;
  private nextV: Float64Array;

  /** @param atlas RGBA atlas as produced by `createVolumeState`. */
  constructor(layout: VolumeLayout, atlas: Float32Array) {
    const { n } = layout;
    this.n = n;
    const size = n * n * n;
    this.u = new Float64Array(size);
    this.v = new Float64Array(size);
    this.inside = new Uint8Array(size);
    for (let z = 0; z < n; z++) {
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const a = 4 * atlasIndex(layout, x, y, z);
          const i = voxelIndex(n, x, y, z);
          this.u[i] = atlas[a];
          this.v[i] = atlas[a + 1];
          this.inside[i] = atlas[a + 2] < 0 ? 1 : 0;
        }
      }
    }
    this.nextU = Float64Array.from(this.u);
    this.nextV = Float64Array.from(this.v);
  }

  step(cfg: VolumeStepConfig, count = 1): void {
    const { n, inside } = this;
    const { model, params, Du, Dv, dt } = cfg;
    const offsets = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
    for (let iter = 0; iter < count; iter++) {
      const { u, v, nextU, nextV } = this;
      for (let z = 0; z < n; z++) {
        for (let y = 0; y < n; y++) {
          for (let x = 0; x < n; x++) {
            const c = voxelIndex(n, x, y, z);
            if (!inside[c]) {
              nextU[c] = u[c];
              nextV[c] = v[c];
              continue;
            }
            let su = 0;
            let sv = 0;
            for (const [dx, dy, dz] of offsets) {
              const [qx, qy, qz] = [x + dx, y + dy, z + dz];
              const ok = qx >= 0 && qy >= 0 && qz >= 0 && qx < n && qy < n && qz < n;
              const q = ok ? voxelIndex(n, qx, qy, qz) : c;
              const useSelf = !ok || !inside[q];
              su += useSelf ? u[c] : u[q];
              sv += useSelf ? v[c] : v[q];
            }
            const [fu, fv] = model.reaction([u[c], v[c]], params);
            nextU[c] = u[c] + dt * (Du * (su - 6 * u[c]) + fu);
            nextV[c] = v[c] + dt * (Dv * (sv - 6 * v[c]) + fv);
          }
        }
      }
      this.u = nextU;
      this.v = nextV;
      this.nextU = u;
      this.nextV = v;
    }
  }
}
