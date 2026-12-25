import type { Mat2, ReactionModel, Vec2 } from './types';

/** Keeps the 1/h term finite if the inhibitor ever touches zero. */
const H_MIN = 1e-6;

/**
 * Gierer–Meinhardt activator–inhibitor model, with Meinhardt's saturation term,
 * in a scaled form:
 *
 *   f = ρ ( a² / (h (1 + κ a²)) − a + σ )
 *   g = ρ ( a² − μ h )
 *
 * ρ sets the reaction speed, μ is the inhibitor's decay rate relative to the
 * activator's, κ saturates activator production and σ is a small basal
 * production. Params are packed as [ρ, μ, κ, σ].
 */
const reaction = ([a, h]: Vec2, [rho, mu, kappa, sigma]: readonly number[]): Vec2 => {
  const a2 = a * a;
  return [rho * (a2 / (Math.max(h, H_MIN) * (1 + kappa * a2)) - a + sigma), rho * (a2 - mu * h)];
};

const jacobian = ([a, h]: Vec2, [rho, mu, kappa]: readonly number[]): Mat2 => {
  const hh = Math.max(h, H_MIN);
  const sat = 1 + kappa * a * a;
  return [rho * ((2 * a) / (hh * sat * sat) - 1), (-rho * a * a) / (hh * hh * sat), 2 * rho * a, -rho * mu];
};

/**
 * g = 0 gives h = a²/μ. Substituting into f = 0 leaves μ / (1 + κa²) = a − σ,
 * whose left side falls and right side rises in a, so there is exactly one
 * root in (σ, σ + μ]. Bisection finds it.
 */
function steadyState([, mu, kappa, sigma]: readonly number[]): Vec2 | null {
  if (mu <= 0) return null;
  const F = (a: number) => mu / (1 + kappa * a * a) - a + sigma;
  let lo = Math.max(sigma, 0);
  let hi = sigma + mu;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (F(mid) > 0) lo = mid;
    else hi = mid;
  }
  const a = (lo + hi) / 2;
  return a > 0 ? [a, (a * a) / mu] : null;
}

/**
 * The 3D defaults, tuned for the cat (src/assets/cat.obj) and checked by
 * measuring the pattern. λ ≈ 23 voxels with a narrow unstable band
 * (k ∈ [0.15, 0.43]), so a tube with radius below 1.84 / 0.43 ≈ 4.2 voxels
 * (0.18 λ) has no unstable mode around it and can only form rings: the cat's
 * tail has a radius of 2.5 to 4 voxels from base to tip. (That is for the solid
 * we simulate. In a skin the limit is 1 / 0.43 ≈ 2.3 voxels, which this tail exceeds.) The body, about two
 * wavelengths thick, forms spots. A trace of saturation makes the rings win
 * reliably from any random start.
 */
const CAT = {
  params: { rho: 0.012, mu: 2, kappa: 0.01, sigma: 0.01 },
  Du: 0.048,
  Dv: 1.44,
  dt: 0.1,
};

export const giererMeinhardt: ReactionModel = {
  id: 'gierer-meinhardt',
  name: 'Gierer–Meinhardt',
  species: ['a', 'h'],
  summary:
    'The classic activator–inhibitor model (1972). The activator a amplifies itself and produces its own ' +
    'inhibitor h, which spreads much faster and shuts activation down nearby. Saturating the activator ' +
    'turns spots into stripes.',
  equations: [
    String.raw`\frac{\partial a}{\partial t} = D_a \nabla^2 a \;+\; \rho\left(\frac{a^2}{h\,(1 + \kappa a^2)} - a + \sigma\right)`,
    String.raw`\frac{\partial h}{\partial t} = D_h \nabla^2 h \;+\; \rho\,(a^2 - \mu h)`,
  ],
  params: [
    {
      key: 'rho',
      label: 'Reaction speed',
      tex: '\\rho',
      min: 0.005,
      max: 0.2,
      step: 0.001,
      description: 'Scales the whole reaction against diffusion; larger ρ means finer patterns.',
    },
    {
      key: 'mu',
      label: 'Inhibitor decay',
      tex: '\\mu',
      min: 0.5,
      max: 5,
      step: 0.01,
      description: 'How fast the inhibitor decays relative to the activator. Below 1 the uniform state is unstable even without diffusion.',
    },
    {
      key: 'kappa',
      label: 'Saturation',
      tex: '\\kappa',
      min: 0,
      max: 0.4,
      step: 0.001,
      description: 'Caps activator production at high concentration. Raise it to turn spots into stripes.',
    },
    {
      key: 'sigma',
      label: 'Basal production',
      tex: '\\sigma',
      min: 0,
      max: 0.5,
      step: 0.001,
      description: 'A small constant source of activator that keeps it from dying out entirely.',
    },
  ],
  // D_h / D_a = 100 keeps the instability alive well into the saturated (striped) regime.
  defaults: { params: { rho: 0.012, mu: 2, kappa: 0, sigma: 0.01 }, Du: 0.02, Dv: 2, dt: 0.1, stepsPerFrame: 64 },
  volumeDefaults: { params: CAT.params, Du: CAT.Du, Dv: CAT.Dv, dt: CAT.dt, stepsPerFrame: 128 },
  presets: [
    {
      name: 'Spots',
      params: { kappa: 0, mu: 2 },
      expect: 'Sharp, isolated activator peaks, each surrounded by a halo of inhibitor that keeps its neighbours away.',
      tryThis:
        'Show h to see the inhibitor halos. Then erase a few spots: the inhibitor drains away and new peaks rise in the gap, as when Hydra regrows a head.',
      adjusts: ['channel'],
    },
    {
      name: 'Dashes',
      params: { kappa: 0.05, mu: 2 },
      expect: 'Mild saturation caps the peaks, so spots widen and some stretch into short dashes.',
      tryThis: 'Raise κ in small steps and watch the dashes join into stripes.',
      adjusts: ['kappa'],
    },
    {
      name: 'Stripes',
      params: { kappa: 0.1, mu: 2 },
      expect: 'The saturated activator spreads sideways instead of up, forming stripes that wind into a labyrinth.',
      tryThis: 'Set κ back to 0 without resetting and watch the stripes pinch off into spots.',
      adjusts: ['kappa'],
    },
    {
      name: 'Stable',
      params: { kappa: 0.3, mu: 2 },
      expect: 'Too much saturation: the activator can no longer outrun its inhibitor, and the noise dies away.',
      tryThis: 'Find where the Turing region ends on the parameter map, then step κ back across that edge and press Reset.',
      adjusts: ['kappa'],
    },
  ],
  volumePresets: [
    {
      name: 'Rings',
      ...CAT,
      expect:
        'Spots on the round body and head, and rings all along the thin tail: its radius is below about a fifth of a wavelength, so nothing can grow around it.',
      tryThis:
        'Drag Cut away to slice the cat open: the spots are blobs that run through the whole body. Then try Small spots, the same chemistry with a shorter wavelength.',
      adjusts: ['cut'],
    },
    {
      name: 'Small spots',
      ...CAT,
      // A quarter of the diffusion halves every wavelength, to about 12 voxels.
      Du: 0.012,
      Dv: 0.36,
      dt: 0.2,
      expect:
        'A quarter of the diffusion halves the wavelength, to about 12 voxels. The body fills with small spots. The tail is now just wide enough for a mode around it, yet it still settles into rings, packed twice as close.',
      tryThis:
        'Raise D_a and D_h together, keeping their ratio, and press Reset each time: the spots grow, fewer fit on the body, and the rings on the tail spread apart.',
      adjusts: ['Du', 'Dv'],
    },
    {
      name: 'Bands',
      ...CAT,
      params: { ...CAT.params, kappa: 0.05 },
      expect:
        'Saturation caps the peaks so they spread sideways: the tail is ringed from base to tip, the legs are banded and the body breaks into broad patches.',
      tryThis:
        'Compare the dispersion plot with Rings: the unstable band is narrower, so fewer wavelengths compete and the rings wrap the tail more cleanly.',
    },
    {
      name: 'Stable',
      ...CAT,
      params: { ...CAT.params, kappa: 0.3 },
      expect: 'Too much saturation: the activator can no longer outrun its inhibitor, and the cat stays plain.',
      tryThis: 'Step κ back down, pressing Reset each time, to find where the pattern returns. The parameter map marks the edge.',
      adjusts: ['kappa'],
    },
  ],
  map: { x: 'kappa', y: 'mu' },
  glslReaction: /* glsl */ `
    float a2 = s.x * s.x;
    float h = max(s.y, ${H_MIN.toExponential()});
    return p.x * vec2(a2 / (h * (1.0 + p.z * a2)) - s.x + p.w, a2 - p.y * s.y);`,
  reaction,
  jacobian,
  steadyState,
  baseState: (p) => steadyState(p) ?? [1, 1],
  seedState: (p) => {
    const [a, h] = steadyState(p) ?? [1, 1];
    return [a * 2, h];
  },
  initialCondition: 'noise',
  display: { channel: 0, ranges: [[0, 5], [0, 4]], wax: [0.52, 0.6] },
};
