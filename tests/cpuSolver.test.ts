import { describe, expect, it } from 'vitest';
import { dominantWavenumber, radialPowerSpectrum } from '../src/analysis/fft';
import { analyzeTuring, dispersionCurve } from '../src/analysis/linearStability';
import { getModel, packParams, type ReactionModel } from '../src/models';
import { CpuSolver, type StepConfig } from '../src/sim/cpuSolver';
import { createInitialState } from '../src/sim/initialState';

const diffusionOnly: ReactionModel = {
  ...getModel('schnakenberg'),
  reaction: () => [0, 0],
};

const sum = (a: Float64Array) => a.reduce((s, x) => s + x, 0);

describe('CpuSolver', () => {
  for (const stencil of ['5pt', '9pt'] as const) {
    for (const boundary of ['periodic', 'neumann'] as const) {
      it(`conserves mass under pure diffusion (${stencil}, ${boundary})`, () => {
        const n = 32;
        const init = createInitialState(getModel('gray-scott'), getModel('gray-scott').defaults.params, n, 3);
        const solver = new CpuSolver(n, init);
        const before = sum(solver.v);
        const cfg: StepConfig = { model: diffusionOnly, params: [0, 0, 0, 0], Du: 0.2, Dv: 0.2, dt: 1, stencil, boundary };
        solver.step(cfg, 50);
        expect(sum(solver.v)).toBeCloseTo(before, 8);
      });
    }
  }

  it('leaves the uniform steady state unchanged', () => {
    const model = getModel('schnakenberg');
    const p = packParams(model, model.defaults.params);
    const [u, v] = model.steadyState(p)!;
    const n = 16;
    const init = new Float32Array(n * n * 4);
    for (let i = 0; i < n * n; i++) [init[4 * i], init[4 * i + 1]] = [u, v];
    const solver = new CpuSolver(n, init);
    solver.step({ model, params: p, Du: 0.1, Dv: 2, dt: 0.1, stencil: '9pt', boundary: 'periodic' }, 100);
    expect(Math.max(...solver.u.map((x) => Math.abs(x - Math.fround(u))))).toBeLessThan(1e-6);
  });

  it('grows a Schnakenberg pattern from noise at the wavelength linear theory predicts', () => {
    const model = getModel('schnakenberg');
    const { Du, Dv, dt } = model.defaults;
    const p = packParams(model, model.defaults.params);
    const n = 64;
    const solver = new CpuSolver(n, createInitialState(model, model.defaults.params, n, 11));
    solver.step({ model, params: p, Du, Dv, dt, stencil: '9pt', boundary: 'periodic' }, 6000);

    const J = model.jacobian(model.steadyState(p)!, p);
    expect(analyzeTuring(J, Du, Dv).regime).toBe('turing');
    const predicted = dispersionCurve(J, Du, Dv, Math.PI, 2000).fastestK;
    const measured = dominantWavenumber(radialPowerSpectrum(solver.u, n));
    expect(measured).not.toBeNull();
    // Nonlinear selection and the coarse 64² FFT grid allow some drift.
    expect(Math.abs(measured! - predicted) / predicted).toBeLessThan(0.25);
  });
});
