import { describe, expect, it } from 'vitest';
import {
  analyzeTuring,
  dispersionCurve,
  eigenvalues,
  growthRate,
} from '../src/analysis/linearStability';
import { checkerboardGain, explicitEulerDtLimit } from '../src/analysis/numerics';
import { COMMON_PARAMS, getModel, MODELS, packParams } from '../src/models';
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

      it('has presets inside the slider ranges', () => {
        for (const preset of model.presets) {
          for (const spec of model.params) {
            const v = preset.params[spec.key];
            if (v === undefined) continue;
            expect(v).toBeGreaterThanOrEqual(spec.min);
            expect(v).toBeLessThanOrEqual(spec.max);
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

  /** Linear regime of a preset, optionally with overrides, at the model's default diffusion. */
  const regimeOf = (modelId: string, name: string, overrides: Record<string, number> = {}) => {
    const model = getModel(modelId);
    const preset = model.presets.find((x) => x.name === name)!;
    const { Du, Dv, ...rest } = { Du: model.defaults.Du, Dv: model.defaults.Dv, ...overrides };
    const p = packParams(model, { ...model.defaults.params, ...preset.params, ...rest });
    return analyzeTuring(model.jacobian(model.steadyState(p)!, p), Du, Dv).regime;
  };

  // These pin down the claims made in the presets' "what to expect" and "try this" notes.
  it('backs up the Schnakenberg preset notes', () => {
    expect(regimeOf('schnakenberg', 'Classic')).toBe('turing');
    expect(regimeOf('schnakenberg', 'Classic', { Dv: 0.9 })).toBe('turing');
    expect(regimeOf('schnakenberg', 'Classic', { Dv: 0.85 })).toBe('stable');
    expect(regimeOf('schnakenberg', 'Near onset')).toBe('turing');
    expect(regimeOf('schnakenberg', 'Near onset', { b: 1.6 })).toBe('stable');
    expect(regimeOf('schnakenberg', 'Stable')).toBe('stable');
    expect(regimeOf('schnakenberg', 'Stable', { Dv: COMMON_PARAMS.Dv.max })).toBe('stable');
    expect(regimeOf('schnakenberg', 'Hopf')).toBe('oscillatory');
    expect(regimeOf('schnakenberg', 'Hopf', { Dv: 0.1 })).toBe('oscillatory');
  });

  it('backs up the Gierer–Meinhardt preset notes', () => {
    expect(regimeOf('gierer-meinhardt', 'Spots')).toBe('turing');
    expect(regimeOf('gierer-meinhardt', 'Dashes')).toBe('turing');
    expect(regimeOf('gierer-meinhardt', 'Stripes')).toBe('turing');
    expect(regimeOf('gierer-meinhardt', 'Stable')).toBe('stable');
  });

  it('gives every preset guidance', () => {
    for (const model of MODELS) {
      for (const preset of model.presets) {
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
