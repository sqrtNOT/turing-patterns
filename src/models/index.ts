import { giererMeinhardt } from './giererMeinhardt';
import { grayScott } from './grayScott';
import { schnakenberg } from './schnakenberg';
import type { ParamSpec, ReactionModel } from './types';

export { presetsFor } from './presets';
export { PRESET_CONTROLS } from './types';
export type { Mat2, ParamSpec, Preset, ReactionModel, Vec2 } from './types';

/** Every model the app knows about. Adding one here is all it takes to ship it. */
export const MODELS: readonly ReactionModel[] = [grayScott, schnakenberg, giererMeinhardt];

/** What a first visit opens on: Schnakenberg grows a true Turing pattern from noise, so the theory panels have something to show. */
export const DEFAULT_MODEL: ReactionModel = schnakenberg;

export function getModel(id: string): ReactionModel {
  return MODELS.find((m) => m.id === id) ?? MODELS[0];
}

/** Packs named params into the fixed-size array used by the shader and solvers. */
export function packParams(model: ReactionModel, values: Readonly<Record<string, number>>): number[] {
  const packed = [0, 0, 0, 0];
  model.params.forEach((spec, i) => {
    packed[i] = values[spec.key] ?? model.defaults.params[spec.key] ?? 0;
  });
  return packed;
}

export function paramIndex(model: ReactionModel, key: string): number {
  const i = model.params.findIndex((p) => p.key === key);
  if (i < 0) throw new Error(`Model "${model.id}" has no param "${key}"`);
  return i;
}

export function paramSpec(model: ReactionModel, key: string): ParamSpec {
  return model.params[paramIndex(model, key)];
}

/** Controls shared by every model. */
export const COMMON_PARAMS = {
  Du: {
    key: 'Du',
    label: 'Diffusion of u',
    tex: 'D_u',
    min: 0,
    max: 1,
    step: 0.0001,
    description: 'How fast u spreads, in grid cells² per unit time.',
  },
  Dv: {
    key: 'Dv',
    label: 'Diffusion of v',
    tex: 'D_v',
    min: 0,
    max: 4,
    step: 0.0001,
    description: 'How fast v spreads, in grid cells² per unit time.',
  },
  dt: {
    key: 'dt',
    label: 'Time step',
    tex: '\\Delta t',
    min: 0.01,
    max: 2,
    step: 0.01,
    description: 'Explicit Euler step. Too large and the simulation blows up.',
  },
  stepsPerFrame: {
    key: 'stepsPerFrame',
    label: 'Steps per frame',
    tex: 'N',
    min: 1,
    max: 128,
    step: 1,
    description: 'Simulation speed: integration steps per rendered frame.',
  },
} as const satisfies Record<string, ParamSpec>;
