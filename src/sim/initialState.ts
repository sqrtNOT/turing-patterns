import { packParams, type ReactionModel } from '../models';

/** Small, fast, seedable PRNG (mulberry32) so runs are reproducible. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Builds an n×n RGBA float field (u in R, v in G) for the model's initial
 * condition. Shared by the GPU simulator and the CPU reference solver so both
 * start from exactly the same state.
 */
export function createInitialState(
  model: ReactionModel,
  values: Readonly<Record<string, number>>,
  n: number,
  seed = 1,
): Float32Array {
  const p = packParams(model, values);
  const rand = mulberry32(seed);
  const data = new Float32Array(n * n * 4);
  const set = (x: number, y: number, u: number, v: number) => {
    const i = 4 * (((y + n) % n) * n + ((x + n) % n));
    data[i] = u;
    data[i + 1] = v;
    data[i + 3] = 1;
  };

  if (model.initialCondition === 'noise') {
    const [u0, v0] = model.steadyState(p) ?? model.baseState(p);
    const amp = 0.02;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        set(x, y, u0 * (1 + amp * (2 * rand() - 1)), v0 * (1 + amp * (2 * rand() - 1)));
      }
    }
    return data;
  }

  const [ub, vb] = model.baseState(p);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) set(x, y, ub, vb);

  // Square seeds scattered over the domain, roughly one per 24×24 cells.
  const [us, vs] = model.seedState(p);
  const half = Math.max(3, Math.round(n / 50));
  const count = Math.max(3, Math.round((n / 24) ** 2));
  for (let s = 0; s < count; s++) {
    const cx = Math.floor(rand() * n);
    const cy = Math.floor(rand() * n);
    for (let dy = -half; dy <= half; dy++) {
      for (let dx = -half; dx <= half; dx++) {
        set(cx + dx, cy + dy, us * (1 + 0.05 * (2 * rand() - 1)), vs * (1 + 0.05 * (2 * rand() - 1)));
      }
    }
  }
  return data;
}
