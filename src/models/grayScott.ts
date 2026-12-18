import { det } from '../analysis/linearStability';
import type { Mat2, ReactionModel, Vec2 } from './types';

const reaction = ([u, v]: Vec2, [F, k]: readonly number[]): Vec2 => {
  const uvv = u * v * v;
  return [-uvv + F * (1 - u), uvv - (F + k) * v];
};

const jacobian = ([u, v]: Vec2, [F, k]: readonly number[]): Mat2 => [
  -v * v - F,
  -2 * u * v,
  v * v,
  2 * u * v - (F + k),
];

/**
 * Besides the trivial state (1, 0), which is always linearly stable, Gray–Scott
 * has two interior steady states when F ≥ 4(F + k)². Setting g = 0 gives
 * u v = F + k; substituting into f = 0 gives
 *
 *   (F + k) v² − F v + F (F + k) = 0.
 *
 * One root is always a saddle (det J < 0); the other is the one that can be
 * stable, oscillatory or Turing-unstable, so that is the one we analyse.
 */
function steadyState(p: readonly number[]): Vec2 | null {
  const [F, k] = p;
  const s = F + k;
  const disc = F * F - 4 * F * s * s;
  if (F <= 0 || s <= 0 || disc < 0) return null;
  const roots = [(F + Math.sqrt(disc)) / (2 * s), (F - Math.sqrt(disc)) / (2 * s)];
  const states = roots.map((v): Vec2 => [s / v, v]);
  return states.find((st) => det(jacobian(st, p)) > 0) ?? states[0];
}

export const grayScott: ReactionModel = {
  id: 'gray-scott',
  name: 'Gray–Scott',
  summary:
    'The autocatalytic reaction U + 2V → 3V, fed with fresh U and drained of V. ' +
    'Famous for a whole zoo of spots, stripes and self-replicating "mitosis" patterns.',
  equations: [
    String.raw`\frac{\partial u}{\partial t} = D_u \nabla^2 u \;-\; u v^2 \;+\; F\,(1 - u)`,
    String.raw`\frac{\partial v}{\partial t} = D_v \nabla^2 v \;+\; u v^2 \;-\; (F + k)\,v`,
  ],
  params: [
    {
      key: 'F',
      label: 'Feed rate',
      tex: 'F',
      min: 0,
      max: 0.1,
      step: 0.0001,
      description: 'How quickly fresh U is supplied (and everything is diluted).',
    },
    {
      key: 'k',
      label: 'Kill rate',
      tex: 'k',
      min: 0.03,
      max: 0.075,
      step: 0.0001,
      description: 'The extra rate at which V is removed.',
    },
  ],
  // Pearson's (1993) scaling: D_u / D_v = 2 on a unit grid.
  defaults: { params: { F: 0.0367, k: 0.0649 }, Du: 0.2097, Dv: 0.105, dt: 1, stepsPerFrame: 16 },
  presets: [
    { name: 'Mitosis', params: { F: 0.0367, k: 0.0649 }, note: 'Spots grow and divide like cells.' },
    { name: 'Coral', params: { F: 0.0545, k: 0.062 }, note: 'Branching growth that fills space.' },
    { name: 'Spots', params: { F: 0.035, k: 0.065 } },
    {
      name: 'Labyrinth',
      params: { F: 0.029, k: 0.057 },
      note: 'A self-repairing maze: erase part of it and the stripes grow back.',
    },
    { name: 'Worms', params: { F: 0.078, k: 0.061 } },
    { name: 'Solitons', params: { F: 0.03, k: 0.062 }, note: 'Stable spots that neither grow nor divide.' },
    { name: 'Waves', params: { F: 0.014, k: 0.045 }, note: 'Travelling pulses.' },
    { name: 'Chaos', params: { F: 0.026, k: 0.051 } },
  ],
  map: { x: 'k', y: 'F' },
  glslReaction: /* glsl */ `
    float uvv = s.x * s.y * s.y;
    return vec2(-uvv + p.x * (1.0 - s.x), uvv - (p.x + p.y) * s.y);`,
  reaction,
  jacobian,
  steadyState,
  baseState: () => [1, 0],
  seedState: () => [0.5, 0.25],
  initialCondition: 'seeds',
  display: { channel: 1, ranges: [[0.2, 1], [0, 0.45]] },
};
