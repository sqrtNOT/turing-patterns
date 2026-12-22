import { describe, expect, it } from 'vitest';
import { MODELS, PRESET_CONTROLS, presetsFor } from '../src/models';

describe('presets', () => {
  for (const model of MODELS) {
    for (const dimension of ['2d', '3d'] as const) {
      it(`${model.name} in ${dimension} points only at controls that exist there`, () => {
        // The stencil is a 2D setting, cutting away a 3D one.
        const controls: readonly string[] = PRESET_CONTROLS.filter((c) =>
          dimension === '3d' ? c !== 'stencil' : c !== 'cut',
        );
        const keys = new Set([...model.params.map((p) => p.key), ...controls]);
        for (const preset of presetsFor(model, dimension)) {
          for (const key of preset.adjusts ?? []) expect(keys, `${preset.name}: ${key}`).toContain(key);
        }
      });
    }
  }
});
