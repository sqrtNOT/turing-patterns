import { det } from '../analysis/linearStability';
import { revisePresets } from './presets';
import type { Mat2, Preset, ReactionModel, Vec2 } from './types';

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

const presets: Preset[] = [
  {
    name: 'Mitosis',
    params: { F: 0.0367, k: 0.0649 },
    expect: 'Each seed becomes a spot that stretches and splits in two, again and again, until spots fill the domain.',
    tryThis:
      'Erase a patch (right-drag) and watch neighbouring spots divide to refill it. Then raise k a little at a time and watch division slow until spots can no longer survive.',
    adjusts: ['k'],
  },
  {
    name: 'Coral',
    params: { F: 0.0545, k: 0.062 },
    expect: 'Seeds grow branching fingers that spread until a dense, coral-like maze fills the space.',
    tryThis: 'Erase a large area, paint a single dot in the middle and watch fingertips grow and branch into the gap.',
  },
  {
    name: 'Spots',
    params: { F: 0.035, k: 0.065 },
    expect: 'Seeds break into spots that divide more slowly than in Mitosis and settle into a loose packing with gaps.',
    tryThis: 'Paint a straight line and watch it break up into a row of spots.',
  },
  {
    name: 'Labyrinth',
    params: { F: 0.029, k: 0.057 },
    expect: 'Seeds grow into stripes that wind into a maze. Once formed, the maze repairs itself.',
    tryThis:
      'Erase part of the maze and watch the stripes regrow to close the gap. Switch between 5- and 9-point stencils and look for stripes lining up with the grid.',
    adjusts: ['stencil'],
  },
  {
    name: 'Worms',
    params: { F: 0.058, k: 0.065 },
    expect: 'Seeds become short worms that lengthen and multiply until they pack the domain.',
    tryThis: 'Clear an area and paint a single dot: follow how one blob stretches into a worm and then splits.',
  },
  {
    name: 'Inverted',
    params: { F: 0.062, k: 0.0609 },
    expect: 'The roles flip: v floods the domain and the pattern is made of holes and threads that keep slowly rearranging.',
    tryThis: 'Switch the view between u and v to see the same structure in both chemicals, then right-drag to punch a new hole.',
    adjusts: ['channel'],
  },
  {
    name: 'Waves',
    params: { F: 0.014, k: 0.047 },
    expect: 'Each seed launches an expanding ring. Rings that meet annihilate instead of passing through, until the field goes quiet.',
    tryThis: 'Once it is quiet, paint a dot to launch a new ring, or draw a line to launch a flat wavefront.',
  },
  {
    name: 'Chaos',
    params: { F: 0.018, k: 0.051 },
    expect: 'Blobs keep forming, splitting and dying. The pattern never settles down.',
    tryThis: 'Press Reset a few times: each run has a different history. Then raise F to about 0.022 and watch order return as stripes.',
    adjusts: ['F'],
  },
];

/**
 * In 3D a blob loses more to diffusion in its extra dimension, so worms need a
 * slightly lower kill rate to keep growing; and 3D has only one stencil.
 */
const volumePresets = revisePresets(presets, {
  Worms: { params: { F: 0.058, k: 0.062 } },
  Labyrinth: {
    tryThis:
      'Erase part of the maze and watch the stripes regrow to close the gap. On the tail and legs the stripes wrap round as rings: there is no room to wind.',
    adjusts: [],
  },
});

export const grayScott: ReactionModel = {
  id: 'gray-scott',
  name: 'Gray–Scott',
  species: ['u', 'v'],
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
  volumeDefaults: { params: { F: 0.035, k: 0.065 }, Du: 0.0524, Dv: 0.0262, dt: 1, stepsPerFrame: 64 },
  presets,
  volumePresets,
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
  display: { channel: 1, ranges: [[0.2, 1], [0, 0.45]], wax: [0.72, 0.6] },
};
