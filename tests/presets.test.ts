import { describe, expect, it } from 'vitest';
import { analyzeTuring, patternOutgrowsUniform } from '../src/analysis/linearStability';
import { getModel, MODELS, packParams, PRESET_CONTROLS, presetsFor } from '../src/models';
import { defaultSettings, matchesPreset, withPreset } from '../src/settings';
import { CpuSolver } from '../src/sim/cpuSolver';
import { createInitialState } from '../src/sim/initialState';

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

  for (const model of MODELS) {
    for (const dimension of ['2d', '3d'] as const) {
      it(`${model.name} in ${dimension}: choosing a preset undoes every change to its chemistry`, () => {
        const start = defaultSettings(model, dimension);
        for (const preset of presetsFor(model, dimension)) {
          const fresh = withPreset(start, preset);
          expect(matchesPreset(fresh, preset), preset.name).toBe(true);
          const changes = [
            { Du: fresh.Du / 2 },
            { Dv: fresh.Dv / 2 },
            { dt: fresh.dt / 2 },
            ...model.params.map(({ key }) => ({ params: { ...fresh.params, [key]: fresh.params[key] + 0.001 } })),
          ];
          for (const change of changes) {
            const changed = { ...fresh, ...change };
            const label = `${preset.name} after ${JSON.stringify(change)}`;
            expect(matchesPreset(changed, preset), label).toBe(false);
            expect(withPreset(changed, preset), label).toEqual(fresh);
          }
        }
      });
    }
  }

  it("undoes the preset's own experiment but keeps unrelated view settings", () => {
    const model = getModel('gray-scott');
    const preset = (name: string) => presetsFor(model, '2d').find((p) => p.name === name)!;
    const s = { ...defaultSettings(model), stencil: '5pt' as const, colormap: 'magma' as const, gridSize: 512 as const };
    expect(withPreset(s, preset('Labyrinth'))).toMatchObject({ stencil: '9pt', colormap: 'magma', gridSize: 512 });
    expect(withPreset(s, preset('Coral')).stencil).toBe('5pt'); // says nothing about the stencil
  });
});

describe('the Hopf preset', () => {
  const model = getModel('schnakenberg');
  const preset = presetsFor(model, '2d').find((p) => p.name === 'Hopf')!;
  const s = withPreset(defaultSettings(model), preset);
  const p = packParams(model, s.params);
  const J = model.jacobian(model.steadyState(p)!, p);

  /** How much u still changes over 250 time units late in the run, relative to its spread over the grid. */
  const lateChange = (Dv: number) => {
    const n = 48;
    const cpu = new CpuSolver(n, createInitialState(model, s.params, n, 3));
    const config = { model, params: p, Du: s.Du, Dv, dt: 0.1, stencil: '9pt', boundary: 'periodic' } as const;
    const rms = (f: (i: number) => number) => Math.sqrt(cpu.u.reduce((sum, _, i) => sum + f(i) ** 2, 0) / (n * n));
    cpu.step(config, 15_000);
    const before = cpu.u.slice();
    const mean = before.reduce((a, b) => a + b, 0) / (n * n);
    const spread = rms((i) => before[i] - mean);
    cpu.step(config, 2_500);
    return rms((i) => cpu.u[i] - before[i]) / spread;
  };

  it('settles into a still pattern, as both its guide and the math panel say', () => {
    expect(analyzeTuring(J, s.Du, s.Dv).regime).toBe('oscillatory');
    expect(patternOutgrowsUniform(J, s.Du, s.Dv)).toBe(true);
    expect(lateChange(s.Dv)).toBeLessThan(0.25);
  });

  it('keeps firing once D_v equals D_u', () => {
    expect(patternOutgrowsUniform(J, s.Du, s.Du)).toBe(false);
    expect(lateChange(s.Du)).toBeGreaterThan(0.5);
  });
});
