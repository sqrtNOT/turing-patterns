/**
 * The user-facing simulation settings, plus (de)serialisation to the URL hash
 * so any configuration can be shared as a link. Pure and framework-free so it
 * can be unit-tested; the reactive store lives in `state.svelte.ts`.
 */
import type { Boundary, Stencil } from './analysis/numerics';
import { COMMON_PARAMS, getModel, MODELS, type ReactionModel } from './models';
import { COLORMAP_IDS, type ColormapId } from './gpu/colormaps';

export const GRID_SIZES = [128, 256, 512, 1024] as const;
export type GridSize = (typeof GRID_SIZES)[number];

export interface Settings {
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
  channel: 0 | 1;
  colormap: ColormapId;
  brushRadius: number;
}

export function defaultSettings(model: ReactionModel = MODELS[0]): Settings {
  return {
    modelId: model.id,
    params: { ...model.defaults.params },
    Du: model.defaults.Du,
    Dv: model.defaults.Dv,
    dt: model.defaults.dt,
    stepsPerFrame: model.defaults.stepsPerFrame,
    stencil: '9pt',
    boundary: 'periodic',
    gridSize: 256,
    sweep: false,
    channel: model.display.channel,
    colormap: 'viridis',
    brushRadius: 6,
  };
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const NUMERIC_KEYS = ['Du', 'Dv', 'dt', 'stepsPerFrame'] as const;

export function encodeSettings(s: Settings): string {
  const q = new URLSearchParams();
  q.set('model', s.modelId);
  for (const [key, value] of Object.entries(s.params)) q.set(key, String(value));
  for (const key of NUMERIC_KEYS) q.set(key, String(s[key]));
  q.set('stencil', s.stencil);
  q.set('boundary', s.boundary);
  q.set('grid', String(s.gridSize));
  if (s.sweep) q.set('sweep', '1');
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
  const s = defaultSettings(model);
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
  s.sweep = q.get('sweep') === '1';
  const channel = q.get('channel');
  if (channel === 'u' || channel === 'v') s.channel = channel === 'u' ? 0 : 1;
  const cmap = q.get('cmap');
  const colormap = COLORMAP_IDS.find((c) => c === cmap);
  if (colormap) s.colormap = colormap;
  return s;
}
