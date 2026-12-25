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
  species: ['u', 'v'],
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
  volumeDefaults: { params: { a: 0.1, b: 0.9, gamma: 0.06 }, Du: 0.05, Dv: 1, dt: 0.1, stepsPerFrame: 64 },
  presets: [
    {
      name: 'Classic',
      params: { a: 0.1, b: 0.9 },
      expect:
        'Spots grow straight out of the random noise, with a spacing close to the predicted wavelength in the dispersion panel.',
      tryThis:
        'Lower D_v slowly. Once it is below about 8.6 times D_u, the Turing conditions fail; press Reset and no pattern forms.',
      adjusts: ['Dv'],
    },
    {
      name: 'Near onset',
      params: { a: 0.1, b: 1.4 },
      expect:
        'Just inside the Turing region: the unstable band is narrow, so the pattern takes several times longer to appear.',
      tryThis: 'Raise b to 1.6, past the edge of the Turing region, and press Reset: the noise just fades away.',
      adjusts: ['b'],
    },
    {
      name: 'Stable',
      params: { a: 0.4, b: 0.6 },
      expect: 'No pattern: the noise fades, because diffusion cannot destabilise this steady state.',
      tryThis: 'Check which Turing condition fails, then push D_v to its maximum. It still is not enough.',
      adjusts: ['Dv'],
    },
    {
      name: 'Hopf',
      params: { a: 0.05, b: 0.5 },
      expect:
        'tr J > 0, so the uniform state is unstable even without diffusion. But the Turing modes grow faster, so after a brief wobble a still pattern locks in.',
      tryThis:
        'Set D_v equal to D_u and press Reset. With no Turing modes left, the whole field fires in periodic bursts.',
      adjusts: ['Du', 'Dv'],
    },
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
  display: { channel: 0, ranges: [[0.2, 3], [0.35, 1.15]], wax: [0.52, 0.68] },
};
