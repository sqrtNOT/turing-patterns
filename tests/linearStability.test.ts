import { describe, expect, it } from 'vitest';
import {
  analyzeTuring,
  dispersionCurve,
  eigenvalues,
  growthRate,
} from '../src/analysis/linearStability';
import { checkerboardGain, explicitEulerDtLimit } from '../src/analysis/numerics';
import { COMMON_PARAMS, getModel, MODELS, packParams, presetsFor } from '../src/models';
import type { Mat2 } from '../src/models';

describe('eigenvalues', () => {
  it('handles real and complex spectra', () => {
    expect(eigenvalues([2, 0, 0, -1]).re).toEqual([2, -1]);
    const rot = eigenvalues([0, -1, 1, 0]);
    expect(rot.re).toEqual([0, 0]);
    expect(rot.im).toEqual([1, -1]);
  });
});

describe('analyzeTuring', () => {
  it('agrees with a brute-force scan of the dispersion relation', () => {
    // Random matrices and diffusion constants: closed form vs numerics.
    let seed = 42;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    for (let trial = 0; trial < 500; trial++) {
      const J: Mat2 = [rand(), rand(), rand(), rand()];
      const Du = 0.05 + Math.abs(rand());
      const Dv = 0.05 + 10 * Math.abs(rand());
      const a = analyzeTuring(J, Du, Dv);
      if (a.regime !== 'stable' && a.regime !== 'turing') continue;
      const curve = dispersionCurve(J, Du, Dv, 20, 4000);
      const unstable = curve.fastestGrowth > 1e-9;
      expect(unstable).toBe(a.regime === 'turing');
    }
  });

  it('puts the band edges exactly where the growth rate crosses zero', () => {
    const model = getModel('schnakenberg');
    const p = packParams(model, model.defaults.params);
    const J = model.jacobian(model.steadyState(p)!, p);
    const { Du, Dv } = model.defaults;
    const { band, regime } = analyzeTuring(J, Du, Dv);
    expect(regime).toBe('turing');
    const [k0, k1] = band!;
    expect(growthRate(J, Du, Dv, k0)).toBeCloseTo(0, 9);
    expect(growthRate(J, Du, Dv, k1)).toBeCloseTo(0, 9);
    expect(growthRate(J, Du, Dv, (k0 + k1) / 2)).toBeGreaterThan(0);
  });

  it('loses the instability when the inhibitor diffuses as fast as the activator', () => {
    const model = getModel('schnakenberg');
    const p = packParams(model, model.defaults.params);
    const J = model.jacobian(model.steadyState(p)!, p);
    expect(analyzeTuring(J, 1, 1).regime).toBe('stable');
  });
});

describe('models', () => {
  for (const model of MODELS) {
    describe(model.name, () => {
      const p = packParams(model, model.defaults.params);

      it('has a steady state where the reaction vanishes', () => {
        const s = model.steadyState(p);
        if (!s) return;
        const [f, g] = model.reaction(s, p);
        expect(Math.abs(f)).toBeLessThan(1e-12);
        expect(Math.abs(g)).toBeLessThan(1e-12);
      });

      it('has an analytic Jacobian matching finite differences', () => {
        const s = model.steadyState(p) ?? model.seedState(p);
        const J = model.jacobian(s, p);
        const h = 1e-6;
        const fd = (i: 0 | 1, j: 0 | 1) => {
          const plus: [number, number] = [s[0], s[1]];
          const minus: [number, number] = [s[0], s[1]];
          plus[j] += h;
          minus[j] -= h;
          return (model.reaction(plus, p)[i] - model.reaction(minus, p)[i]) / (2 * h);
        };
        expect(J[0]).toBeCloseTo(fd(0, 0), 6);
        expect(J[1]).toBeCloseTo(fd(0, 1), 6);
        expect(J[2]).toBeCloseTo(fd(1, 0), 6);
        expect(J[3]).toBeCloseTo(fd(1, 1), 6);
      });

      it('has 2D and 3D presets inside the slider ranges and stable in time', () => {
        for (const dimension of ['2d', '3d'] as const) {
          const defaults = dimension === '3d' ? model.volumeDefaults : model.defaults;
          for (const preset of presetsFor(model, dimension)) {
            for (const spec of [...model.params, COMMON_PARAMS.Du, COMMON_PARAMS.Dv, COMMON_PARAMS.dt]) {
              const v = preset.params[spec.key] ?? preset[spec.key as 'Du' | 'Dv' | 'dt'];
              if (v === undefined) continue;
              expect(v).toBeGreaterThanOrEqual(spec.min);
              expect(v).toBeLessThanOrEqual(spec.max);
            }
            const D = Math.max(preset.Du ?? defaults.Du, preset.Dv ?? defaults.Dv);
            expect(preset.dt ?? defaults.dt).toBeLessThan(explicitEulerDtLimit(dimension === '3d' ? '7pt' : '5pt', D));
          }
        }
      });

      it('uses a stable default time step', () => {
        const { Du, Dv, dt } = model.defaults;
        expect(dt).toBeLessThan(explicitEulerDtLimit('5pt', Math.max(Du, Dv)));
      });

      it('has 3D defaults within the slider ranges and the 7-point stability limit', () => {
        const { params, Du, Dv, dt } = model.volumeDefaults;
        for (const spec of model.params) {
          expect(params[spec.key]).toBeGreaterThanOrEqual(spec.min);
          expect(params[spec.key]).toBeLessThanOrEqual(spec.max);
        }
        expect(dt).toBeLessThan(explicitEulerDtLimit('7pt', Math.max(Du, Dv)));
      });
    });
  }

  /**
   * Linear regime of a preset in 2D or 3D, optionally with overrides, at the
   * preset's diffusion or else the defaults for that space.
   */
  const regimeOf = (
    modelId: string,
    name: string,
    overrides: Record<string, number> = {},
    dimension: '2d' | '3d' = '2d',
  ) => {
    const model = getModel(modelId);
    const defaults = dimension === '3d' ? model.volumeDefaults : model.defaults;
    const preset = presetsFor(model, dimension).find((x) => x.name === name)!;
    const { Du, Dv, ...rest } = { Du: preset.Du ?? defaults.Du, Dv: preset.Dv ?? defaults.Dv, ...overrides };
    const p = packParams(model, { ...defaults.params, ...preset.params, ...rest });
    return analyzeTuring(model.jacobian(model.steadyState(p)!, p), Du, Dv).regime;
  };

  // These pin down the claims made in the presets' "what to expect" and "try this" notes.
  it('backs up the Schnakenberg preset notes, in 2D and 3D', () => {
    for (const dim of ['2d', '3d'] as const) {
      const { Du } = dim === '3d' ? getModel('schnakenberg').volumeDefaults : getModel('schnakenberg').defaults;
      expect(regimeOf('schnakenberg', 'Classic', {}, dim)).toBe('turing');
      // "Once it is below about 8.6 times D_u, the Turing conditions fail."
      expect(regimeOf('schnakenberg', 'Classic', { Dv: 8.7 * Du }, dim)).toBe('turing');
      expect(regimeOf('schnakenberg', 'Classic', { Dv: 8.5 * Du }, dim)).toBe('stable');
      expect(regimeOf('schnakenberg', 'Near onset', {}, dim)).toBe('turing');
      expect(regimeOf('schnakenberg', 'Near onset', { b: 1.6 }, dim)).toBe('stable');
      expect(regimeOf('schnakenberg', 'Stable', {}, dim)).toBe('stable');
      expect(regimeOf('schnakenberg', 'Stable', { Dv: COMMON_PARAMS.Dv.max }, dim)).toBe('stable');
      expect(regimeOf('schnakenberg', 'Hopf', {}, dim)).toBe('oscillatory');
      expect(regimeOf('schnakenberg', 'Hopf', { Dv: Du }, dim)).toBe('oscillatory');
    }
  });

  it('backs up the Gierer–Meinhardt preset notes', () => {
    expect(regimeOf('gierer-meinhardt', 'Spots')).toBe('turing');
    expect(regimeOf('gierer-meinhardt', 'Dashes')).toBe('turing');
    expect(regimeOf('gierer-meinhardt', 'Stripes')).toBe('turing');
    expect(regimeOf('gierer-meinhardt', 'Stable')).toBe('stable');
  });

  it('backs up the Gierer–Meinhardt 3D preset notes', () => {
    const model = getModel('gierer-meinhardt');
    const band = (name: string) => {
      const preset = presetsFor(model, '3d').find((x) => x.name === name)!;
      const p = packParams(model, preset.params);
      return analyzeTuring(model.jacobian(model.steadyState(p)!, p), preset.Du!, preset.Dv!).band!;
    };
    for (const name of ['Rings', 'Small spots', 'Bands']) expect(regimeOf('gierer-meinhardt', name, {}, '3d')).toBe('turing');
    expect(regimeOf('gierer-meinhardt', 'Stable', {}, '3d')).toBe('stable');
    // Rings is the 3D default; Bands' band is narrower than Rings'.
    const { params, Du, Dv, dt } = model.volumeDefaults;
    expect(presetsFor(model, '3d')[0]).toMatchObject({ name: 'Rings', params, Du, Dv, dt });
    const [lo, hi] = band('Rings');
    const [blo, bhi] = band('Bands');
    expect(bhi - blo).toBeLessThan(hi - lo);
  });

  it('gives every preset guidance', () => {
    for (const model of MODELS) {
      for (const preset of [...presetsFor(model, '2d'), ...presetsFor(model, '3d')]) {
        expect(preset.expect.length).toBeGreaterThan(20);
        expect(preset.tryThis.length).toBeGreaterThan(20);
      }
    }
  });

  it('picks the non-saddle Gray–Scott steady state', () => {
    const model = getModel('gray-scott');
    const p = packParams(model, { F: 0.03, k: 0.055 });
    const s = model.steadyState(p)!;
    const a = analyzeTuring(model.jacobian(s, p), 0.2097, 0.105);
    expect(a.conditions.detPositive).toBe(true);
  });
});

describe('explicitEulerDtLimit', () => {
  it('reduces to dx²/(4D) for the 5-point stencil and dx²/(6D) in 3D', () => {
    expect(explicitEulerDtLimit('5pt', 0.5)).toBeCloseTo(0.5, 12);
    expect(explicitEulerDtLimit('9pt', 0.5)).toBeCloseTo(0.75, 12);
    expect(explicitEulerDtLimit('7pt', 0.5)).toBeCloseTo(1 / 3, 12);
  });
});

describe('3D defaults', () => {
  it('keep the noise-driven models Turing-unstable', () => {
    for (const id of ['schnakenberg', 'gierer-meinhardt']) {
      const model = getModel(id);
      const { params, Du, Dv } = model.volumeDefaults;
      const p = packParams(model, params);
      const J = model.jacobian(model.steadyState(p)!, p);
      expect(analyzeTuring(J, Du, Dv).regime).toBe('turing');
    }
  });
});

describe('checkerboardGain', () => {
  it('crosses -1 exactly at the stability limit', () => {
    for (const stencil of ['5pt', '9pt', '7pt'] as const) {
      const limit = explicitEulerDtLimit(stencil, 0.3);
      expect(checkerboardGain(stencil, 0.3, limit)).toBeCloseTo(-1, 12);
      expect(Math.abs(checkerboardGain(stencil, 0.3, 0.9 * limit))).toBeLessThan(1);
      expect(Math.abs(checkerboardGain(stencil, 0.3, 1.1 * limit))).toBeGreaterThan(1);
    }
  });
});
