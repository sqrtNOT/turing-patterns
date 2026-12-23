/**
 * Linear stability analysis of a homogeneous steady state (u*, v*).
 *
 * Perturb the steady state by δ e^{λt + i k·x}. Linearising the PDE gives the
 * eigenvalue problem
 *
 *   λ δ = (J − k² D) δ,   D = diag(D_u, D_v),
 *
 * so every wavenumber k has its own growth rate λ(k): the dispersion relation.
 * A Turing instability is the case where the state is stable at k = 0 (no
 * diffusion) but some band of k > 0 has Re λ > 0.
 */
import type { Mat2 } from '../models/types';

export const trace = (m: Mat2): number => m[0] + m[3];
export const det = (m: Mat2): number => m[0] * m[3] - m[1] * m[2];

/** Eigenvalues of a real 2×2 matrix, leading (largest real part) first. */
export function eigenvalues(m: Mat2): { re: [number, number]; im: [number, number] } {
  const t = trace(m);
  const disc = (t * t) / 4 - det(m);
  if (disc >= 0) {
    const r = Math.sqrt(disc);
    return { re: [t / 2 + r, t / 2 - r], im: [0, 0] };
  }
  const w = Math.sqrt(-disc);
  return { re: [t / 2, t / 2], im: [w, -w] };
}

/** Re λ of the leading eigenvalue of J − k²D. */
export function growthRate(J: Mat2, Du: number, Dv: number, k: number): number {
  const k2 = k * k;
  return eigenvalues([J[0] - Du * k2, J[1], J[2], J[3] - Dv * k2]).re[0];
}

export interface DispersionCurve {
  readonly k: Float64Array;
  readonly growth: Float64Array;
  /** Wavenumber with the largest growth rate (the mode expected to win). */
  readonly fastestK: number;
  readonly fastestGrowth: number;
}

export function dispersionCurve(J: Mat2, Du: number, Dv: number, kMax: number, samples = 256): DispersionCurve {
  const k = new Float64Array(samples);
  const growth = new Float64Array(samples);
  let fastestK = 0;
  let fastestGrowth = -Infinity;
  for (let i = 0; i < samples; i++) {
    k[i] = (kMax * i) / (samples - 1);
    growth[i] = growthRate(J, Du, Dv, k[i]);
    if (growth[i] > fastestGrowth) {
      fastestGrowth = growth[i];
      fastestK = k[i];
    }
  }
  return { k, growth, fastestK, fastestGrowth };
}

/**
 * Whether some pattern (k > 0) grows faster than the uniform state (k = 0)
 * does, among the wavelengths a grid can hold (k ≤ π). It tells apart the two
 * outcomes of an oscillatory state: a pattern that outruns the oscillation, or
 * the whole field oscillating.
 */
export function patternOutgrowsUniform(J: Mat2, Du: number, Dv: number): boolean {
  const { fastestK, fastestGrowth } = dispersionCurve(J, Du, Dv, Math.PI, 512);
  return fastestK > 0 && fastestGrowth > 0;
}

/**
 * - stable:      every mode decays; no pattern can grow from small noise.
 * - turing:      stable without diffusion, but a band of k > 0 grows.
 * - oscillatory: tr J > 0, unstable even without diffusion (Hopf). A pattern
 *                can still outgrow it; see `patternOutgrowsUniform`.
 * - saddle:      det J < 0, unstable even without diffusion.
 */
export type Regime = 'stable' | 'turing' | 'oscillatory' | 'saddle';

export interface TuringConditions {
  /** tr J < 0 */
  readonly traceNegative: boolean;
  /** det J > 0 */
  readonly detPositive: boolean;
  /** h = D_v J₁₁ + D_u J₂₂ > 0: the activator must self-enhance and diffuse slower. */
  readonly hPositive: boolean;
  /** h² > 4 D_u D_v det J: the dip of det(J − k²D) must cross zero. */
  readonly discriminantPositive: boolean;
}

export interface TuringAnalysis {
  readonly trace: number;
  readonly det: number;
  readonly h: number;
  readonly conditions: TuringConditions;
  readonly regime: Regime;
  /** The band [k₋, k₊] of unstable wavenumbers when regime is 'turing'. */
  readonly band: readonly [number, number] | null;
}

/**
 * Closed-form Turing conditions. Since tr(J − k²D) = tr J − (D_u + D_v) k² < 0
 * whenever tr J < 0, instability can only come from det(J − k²D) < 0. That
 * determinant is a quadratic in q = k²:
 *
 *   det(q) = D_u D_v q² − h q + det J,   h = D_v J₁₁ + D_u J₂₂,
 *
 * which dips below zero iff h > 0 and h² > 4 D_u D_v det J.
 */
export function analyzeTuring(J: Mat2, Du: number, Dv: number): TuringAnalysis {
  const tr = trace(J);
  const d = det(J);
  const h = Dv * J[0] + Du * J[3];
  const a = Du * Dv;
  const conditions: TuringConditions = {
    traceNegative: tr < 0,
    detPositive: d > 0,
    hPositive: h > 0,
    discriminantPositive: h * h > 4 * a * d,
  };

  let regime: Regime;
  if (!conditions.detPositive) regime = 'saddle';
  else if (!conditions.traceNegative) regime = 'oscillatory';
  else if (conditions.hPositive && conditions.discriminantPositive) regime = 'turing';
  else regime = 'stable';

  let band: [number, number] | null = null;
  if (regime === 'turing') {
    if (a > 0) {
      const r = Math.sqrt(h * h - 4 * a * d);
      band = [Math.sqrt(Math.max(0, (h - r) / (2 * a))), Math.sqrt((h + r) / (2 * a))];
    } else {
      // One species does not diffuse: det(q) is linear and the band is unbounded.
      band = [Math.sqrt(d / h), Infinity];
    }
  }

  return { trace: tr, det: d, h, conditions, regime, band };
}

/** Pattern wavelength (in grid cells) of wavenumber k (in radians per cell). */
export const wavelength = (k: number): number => (2 * Math.PI) / k;
