/**
 * The user-facing simulation settings, plus (de)serialisation to the URL hash
 * so any configuration can be shared as a link. Pure and framework-free so it
 * can be unit-tested; the reactive store lives in `state.svelte.ts`.
 */
import type { Boundary, Stencil } from './analysis/numerics';
import {
  COMMON_PARAMS,
  DEFAULT_MODEL,
  getModel,
  MODELS,
  paramSpec,
  type ParamSpec,
  type Preset,
  type ReactionModel,
} from './models';
import { COLORMAP_IDS, type ColormapId } from './gpu/colormaps';
import type { VolumeLook } from './gpu/Simulator3D';
import { BUILTIN_SHAPES, type ShapeId } from './sim/shapes';
import type { Filling } from './sim/volume';

export const GRID_SIZES = [128, 256, 512, 1024] as const;
export type GridSize = (typeof GRID_SIZES)[number];

/** Voxels per axis in 3D. 128³ is two million voxels, still real-time on most GPUs. */
export const VOLUME_SIZES = [64, 96, 128] as const;
export type VolumeSize = (typeof VOLUME_SIZES)[number];

export type Dimension = '2d' | '3d';

export interface Settings {
  dimension: Dimension;
  modelId: string;
  params: Record<string, number>;
  Du: number;
  Dv: number;
  dt: number;
  stepsPerFrame: number;
  stencil: Stencil;
  boundary: Boundary;
  gridSize: GridSize;
  /** Vary the two map params across the domain instead of using the sliders. */
  sweep: boolean;
  /** Region of the parameter map swept across the domain: [x min, x max, y min, y max]. */
  sweepRange: [number, number, number, number];
  /** 3D domain: a built-in shape or the uploaded mesh. */
  shape: ShapeId;
  volumeSize: VolumeSize;
  /** Cut plane position, 0 (everything cut away) to 1 (no cut). */
  cut: number;
  /** Whether the chemistry fills a 3D shape or runs only in its skin. */
  filling: Filling;
  /** How 3D shapes are drawn. */
  look: VolumeLook;
  channel: 0 | 1;
  colormap: ColormapId;
  brushRadius: number;
}

/** The whole parameter map: the slider ranges of the model's two map params. */
export function fullSweepRange(model: ReactionModel): [number, number, number, number] {
  const x = paramSpec(model, model.map.x);
  const y = paramSpec(model, model.map.y);
  return [x.min, x.max, y.min, y.max];
}

/** A model's defaults for 2D or for 3D. */
export const modelDefaults = (model: ReactionModel, dimension: Dimension) =>
  dimension === '3d' ? model.volumeDefaults : model.defaults;

export function defaultSettings(model: ReactionModel = DEFAULT_MODEL, dimension: Dimension = '2d'): Settings {
  const defaults = modelDefaults(model, dimension);
  return {
    dimension,
    modelId: model.id,
    params: { ...defaults.params },
    Du: defaults.Du,
    Dv: defaults.Dv,
    dt: defaults.dt,
    stepsPerFrame: defaults.stepsPerFrame,
    stencil: '9pt',
    boundary: 'periodic',
    gridSize: 256,
    sweep: false,
    sweepRange: fullSweepRange(model),
    shape: 'cat',
    volumeSize: 128,
    cut: 1,
    filling: 'solid',
    look: 'glass',
    channel: model.display.channel,
    colormap: 'viridis',
    brushRadius: 6,
  };
}

/** The complete chemistry a preset stands for: its own values over the model's defaults. */
export function presetChemistry(
  model: ReactionModel,
  dimension: Dimension,
  preset: Preset,
): Pick<Settings, 'params' | 'Du' | 'Dv' | 'dt'> {
  const defaults = modelDefaults(model, dimension);
  return {
    params: { ...defaults.params, ...preset.params },
    Du: preset.Du ?? defaults.Du,
    Dv: preset.Dv ?? defaults.Dv,
    dt: preset.dt ?? defaults.dt,
  };
}

/**
 * Everything choosing a preset changes: its whole chemistry, plus any other
 * control its "try this" experiment moves, so choosing it again undoes the
 * experiment. Settings the preset has nothing to say about stay as they are.
 */
export function withPreset(s: Settings, preset: Preset): Settings {
  const model = getModel(s.modelId);
  const fresh = defaultSettings(model, s.dimension);
  const touched = (key: string) => preset.adjusts?.includes(key) ?? false;
  return {
    ...s,
    ...presetChemistry(model, s.dimension, preset),
    sweep: false,
    stencil: touched('stencil') ? fresh.stencil : s.stencil,
    channel: touched('channel') ? fresh.channel : s.channel,
    cut: touched('cut') ? fresh.cut : s.cut,
  };
}

/** Whether the simulation is running exactly the chemistry the preset stands for. */
export function matchesPreset(s: Settings, preset: Preset): boolean {
  const want = presetChemistry(getModel(s.modelId), s.dimension, preset);
  const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;
  return (
    !s.sweep &&
    Object.entries(want.params).every(([key, value]) => close(s.params[key], value)) &&
    close(s.Du, want.Du) &&
    close(s.Dv, want.Dv) &&
    close(s.dt, want.dt)
  );
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const NUMERIC_KEYS = ['Du', 'Dv', 'dt', 'stepsPerFrame'] as const;

export function encodeSettings(s: Settings): string {
  const q = new URLSearchParams();
  q.set('model', s.modelId);
  if (s.dimension === '3d') {
    q.set('dim', '3d');
    q.set('shape', s.shape);
    q.set('vol', String(s.volumeSize));
    q.set('cut', String(s.cut));
    q.set('fill', s.filling);
    q.set('look', s.look);
  }
  for (const [key, value] of Object.entries(s.params)) q.set(key, String(value));
  for (const key of NUMERIC_KEYS) q.set(key, String(s[key]));
  q.set('stencil', s.stencil);
  q.set('boundary', s.boundary);
  q.set('grid', String(s.gridSize));
  if (s.sweep && s.dimension === '2d') {
    q.set('sweep', '1');
    q.set('range', s.sweepRange.join(','));
  }
  q.set('channel', s.channel === 0 ? 'u' : 'v');
  q.set('cmap', s.colormap);
  return q.toString();
}

/**
 * Parses a hash produced by `encodeSettings`. Unknown keys are ignored and
 * every value is validated and clamped, so a hand-edited or stale link can
 * never put the simulation into an invalid state.
 */
export function decodeSettings(hash: string): Settings | null {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const modelId = q.get('model');
  if (!modelId || !MODELS.some((m) => m.id === modelId)) return null;

  const model = getModel(modelId);
  const s = defaultSettings(model, q.get('dim') === '3d' ? '3d' : '2d');
  const num = (key: string) => {
    const raw = q.get(key);
    const x = raw === null ? NaN : Number(raw);
    return Number.isFinite(x) ? x : null;
  };

  for (const spec of model.params) {
    const x = num(spec.key);
    if (x !== null) s.params[spec.key] = clamp(x, spec.min, spec.max);
  }
  for (const key of NUMERIC_KEYS) {
    const x = num(key);
    const spec = COMMON_PARAMS[key];
    if (x !== null) s[key] = clamp(x, spec.min, spec.max);
  }
  s.stepsPerFrame = Math.round(s.stepsPerFrame);

  const stencil = q.get('stencil');
  if (stencil === '5pt' || stencil === '9pt') s.stencil = stencil;
  const boundary = q.get('boundary');
  if (boundary === 'periodic' || boundary === 'neumann') s.boundary = boundary;
  const grid = num('grid');
  const size = GRID_SIZES.find((g) => g === grid);
  if (size) s.gridSize = size;
  s.sweep = s.dimension === '2d' && q.get('sweep') === '1';
  // An uploaded mesh stays on the device that loaded it, so a shared link can
  // only name a built-in shape.
  const shape = BUILTIN_SHAPES.find((b) => b === q.get('shape'));
  if (shape) s.shape = shape;
  const vol = VOLUME_SIZES.find((v) => v === num('vol'));
  if (vol) s.volumeSize = vol;
  const cut = num('cut');
  if (cut !== null) s.cut = clamp(cut, 0, 1);
  const filling = q.get('fill');
  if (filling === 'solid' || filling === 'skin') s.filling = filling;
  const look = q.get('look');
  if (look === 'glass' || look === 'solid') s.look = look;
  const range = q.get('range')?.split(',').map(Number);
  if (range?.length === 4 && range.every(Number.isFinite)) {
    const fit = (a: number, b: number, spec: ParamSpec): [number, number] => {
      const lo = clamp(Math.min(a, b), spec.min, spec.max);
      const hi = clamp(Math.max(a, b), spec.min, spec.max);
      return hi > lo ? [lo, hi] : [spec.min, spec.max];
    };
    s.sweepRange = [
      ...fit(range[0], range[1], paramSpec(model, model.map.x)),
      ...fit(range[2], range[3], paramSpec(model, model.map.y)),
    ];
  }
  const channel = q.get('channel');
  if (channel === 'u' || channel === 'v') s.channel = channel === 'u' ? 0 : 1;
  const cmap = q.get('cmap');
  const colormap = COLORMAP_IDS.find((c) => c === cmap);
  if (colormap) s.colormap = colormap;
  return s;
}
