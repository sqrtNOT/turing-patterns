import type { Boundary, Stencil } from '../analysis/numerics';
import type { ReactionModel } from '../models';

export interface StepConfig {
  readonly model: ReactionModel;
  /** Packed reaction params (see `packParams`). */
  readonly params: readonly number[];
  readonly Du: number;
  readonly Dv: number;
  readonly dt: number;
  readonly stencil: Stencil;
  readonly boundary: Boundary;
}

/**
 * A plain double-precision implementation of exactly the scheme the GPU step
 * shader runs. It is the ground truth for unit tests and for the in-browser
 * GPU ↔ CPU check, so it favours clarity over speed.
 */
export class CpuSolver {
  readonly n: number;
  u: Float64Array;
  v: Float64Array;
  private nextU: Float64Array;
  private nextV: Float64Array;

  /** @param initial n×n RGBA field, as produced by `createInitialState`. */
  constructor(n: number, initial: Float32Array) {
    this.n = n;
    this.u = new Float64Array(n * n);
    this.v = new Float64Array(n * n);
    for (let i = 0; i < n * n; i++) {
      this.u[i] = initial[4 * i];
      this.v[i] = initial[4 * i + 1];
    }
    this.nextU = new Float64Array(n * n);
    this.nextV = new Float64Array(n * n);
  }

  step(cfg: StepConfig, count = 1): void {
    const { n } = this;
    const { model, params, Du, Dv, dt, stencil, boundary } = cfg;
    const wrap = (i: number) =>
      boundary === 'periodic' ? (i + n) % n : Math.min(n - 1, Math.max(0, i));

    for (let iter = 0; iter < count; iter++) {
      const { u, v, nextU, nextV } = this;
      for (let y = 0; y < n; y++) {
        const ys = [wrap(y - 1) * n, y * n, wrap(y + 1) * n];
        for (let x = 0; x < n; x++) {
          const xs = [wrap(x - 1), x, wrap(x + 1)];
          const c = ys[1] + xs[1];
          const lap = (f: Float64Array) => {
            const edges = f[ys[1] + xs[0]] + f[ys[1] + xs[2]] + f[ys[0] + xs[1]] + f[ys[2] + xs[1]];
            if (stencil === '5pt') return edges - 4 * f[c];
            const corners = f[ys[0] + xs[0]] + f[ys[0] + xs[2]] + f[ys[2] + xs[0]] + f[ys[2] + xs[2]];
            return (4 * edges + corners - 20 * f[c]) / 6;
          };
          const [fu, fv] = model.reaction([u[c], v[c]], params);
          nextU[c] = u[c] + dt * (Du * lap(u) + fu);
          nextV[c] = v[c] + dt * (Dv * lap(v) + fv);
        }
      }
      this.u = nextU;
      this.v = nextV;
      this.nextU = u;
      this.nextV = v;
    }
  }
}
