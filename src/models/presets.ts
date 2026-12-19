import type { Preset, ReactionModel } from './types';

/** The presets offered in 2D or in 3D. */
export const presetsFor = (model: ReactionModel, dimension: '2d' | '3d'): readonly Preset[] =>
  (dimension === '3d' && model.volumePresets) || model.presets;

/** A copy of `presets` with some of them changed, by name: for 3D sets that differ in a few places. */
export function revisePresets(
  presets: readonly Preset[],
  changes: Readonly<Record<string, Partial<Preset>>>,
): Preset[] {
  for (const name of Object.keys(changes)) {
    if (!presets.some((p) => p.name === name)) throw new Error(`No preset named ${name}`);
  }
  return presets.map((p) => ({ ...p, ...changes[p.name] }));
}
