import { getModel, packParams } from '../models';
import { CpuSolver } from '../sim/cpuSolver';
import { createInitialState } from '../sim/initialState';
import { Simulator } from './Simulator';

export interface SelfTestResult {
  readonly model: string;
  readonly steps: number;
  readonly maxError: number;
  readonly passed: boolean;
  readonly format: string;
}

/**
 * Runs the GPU shader and the double-precision CPU reference side by side on a
 * small grid and reports the largest difference. Float32 rounding accumulates,
 * so we expect agreement to ~1e-4, not bit-for-bit.
 */
export function runGpuSelfTest(modelId: string, steps = 200, n = 32, tolerance = 1e-3): SelfTestResult {
  const model = getModel(modelId);
  const values = model.defaults.params;
  const config = {
    model,
    params: packParams(model, values),
    Du: model.defaults.Du,
    Dv: model.defaults.Dv,
    dt: model.defaults.dt,
    stencil: '9pt',
    boundary: 'periodic',
  } as const;

  const initial = createInitialState(model, values, n, 7);
  const cpu = new CpuSolver(n, initial);
  cpu.step(config, steps);

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const gpu = new Simulator(canvas);
  try {
    gpu.setModel(model);
    gpu.load(initial, n);
    gpu.step(steps, { ...config, sweep: null });
    const u = gpu.readChannel(0);
    const v = gpu.readChannel(1);
    if (!u || !v) throw new Error('This device cannot read float textures back');
    let maxError = 0;
    for (let i = 0; i < n * n; i++) {
      maxError = Math.max(maxError, Math.abs(u[i] - cpu.u[i]), Math.abs(v[i] - cpu.v[i]));
    }
    return { model: model.name, steps, maxError, passed: maxError < tolerance, format: gpu.format.label };
  } finally {
    gpu.dispose();
    gpu.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
