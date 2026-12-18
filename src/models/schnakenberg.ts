import type { Mat2, ReactionModel, Vec2 } from './types';

const reaction = ([u, v]: Vec2, [a, b, g]: readonly number[]): Vec2 => {
  const u2v = u * u * v;
  return [g * (a - u + u2v), g * (b - u2v)];
};

const jacobian = ([u, v]: Vec2, [, , g]: readonly number[]): Mat2 => [
  g * (-1 + 2 * u * v),
  g * u * u,
  g * (-2 * u * v),
  g * (-u * u),
];

/** The unique homogeneous steady state: u* = a + b, v* = b / (a + b)². */
function steadyState([a, b]: readonly number[]): Vec2 | null {
  const u = a + b;
  return u > 0 ? [u, b / (u * u)] : null;
}

export const schnakenberg: ReactionModel = {
  id: 'schnakenberg',
  name: 'Schnakenberg',
  summary:
    'The textbook activator–substrate system. Unlike Gray–Scott, its patterns grow ' +
    'straight out of noise through a genuine Turing instability, so the dispersion ' +
    'relation predicts the pattern spacing.',
  equations: [
    String.raw`\frac{\partial u}{\partial t} = D_u \nabla^2 u \;+\; \gamma\,(a - u + u^2 v)`,
    String.raw`\frac{\partial v}{\partial t} = D_v \nabla^2 v \;+\; \gamma\,(b - u^2 v)`,
  ],
  params: [
    {
      key: 'a',
      label: 'Activator supply',
      tex: 'a',
      min: 0,
      max: 0.5,
      step: 0.001,
      description: 'Constant production of the activator u.',
    },
    {
      key: 'b',
      label: 'Substrate supply',
      tex: 'b',
      min: 0,
      max: 2.5,
      step: 0.001,
      description: 'Constant production of the substrate v, which u consumes.',
    },
    {
      key: 'gamma',
      label: 'Reaction strength',
      tex: '\\gamma',
      min: 0.005,
      max: 0.3,
      step: 0.001,
      description: 'Scales reaction against diffusion; larger γ means finer patterns.',
    },
  ],
  defaults: { params: { a: 0.1, b: 0.9, gamma: 0.06 }, Du: 0.1, Dv: 2, dt: 0.1, stepsPerFrame: 40 },
  presets: [
    { name: 'Classic', params: { a: 0.1, b: 0.9 }, note: 'Inside the Turing region.' },
    { name: 'Strong spots', params: { a: 0.05, b: 1.2 } },
    { name: 'Stable', params: { a: 0.4, b: 0.6 }, note: 'Diffusion cannot destabilise this one.' },
    { name: 'Oscillating', params: { a: 0.05, b: 0.5 }, note: 'Unstable even without diffusion (Hopf).' },
  ],
  map: { x: 'a', y: 'b' },
  glslReaction: /* glsl */ `
    float u2v = s.x * s.x * s.y;
    return p.z * vec2(p.x - s.x + u2v, p.y - u2v);`,
  reaction,
  jacobian,
  steadyState,
  baseState: (p) => steadyState(p) ?? [1, 1],
  seedState: (p) => {
    const [u, v] = steadyState(p) ?? [1, 1];
    return [u * 1.5, v * 0.5];
  },
  initialCondition: 'noise',
  display: { channel: 0, ranges: [[0.2, 3], [0.35, 1.15]] },
};
