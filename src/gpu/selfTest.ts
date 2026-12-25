import { getModel, packParams } from '../models';
import { CpuSolver } from '../sim/cpuSolver';
import { CpuSolver3D } from '../sim/cpuSolver3d';
import { createInitialState } from '../sim/initialState';
import { shapeSdf } from '../sim/shapes';
import { atlasIndex, createVolumeState, volumeLayout, voxelIndex, type Filling } from '../sim/volume';
import { Simulator } from './Simulator';
import { Simulator3D } from './Simulator3D';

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

/**
 * The same comparison for the 3D step: a model inside a sphere on an n³ grid,
 * which exercises the atlas layout and the no-flux surface as well as the
 * reaction term. The step is kept below the 7-point stability limit.
 */
export function runGpuSelfTest3D(
  modelId: string,
  filling: Filling = 'solid',
  steps = 200,
  n = 16,
  tolerance = 1e-3,
): SelfTestResult {
  const model = getModel(modelId);
  const values = model.defaults.params;
  const config = {
    model,
    params: packParams(model, values),
    Du: model.defaults.Du,
    Dv: model.defaults.Dv,
    dt: Math.min(model.defaults.dt, 0.9 / (6 * Math.max(model.defaults.Du, model.defaults.Dv))),
  };

  const layout = volumeLayout(n);
  const atlas = createVolumeState(model, values, layout, shapeSdf('sphere', n), 7, filling);
  const cpu = new CpuSolver3D(layout, atlas);
  cpu.step(config, steps);

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const gpu = new Simulator3D(canvas);
  try {
    gpu.setModel(model);
    gpu.load(atlas, layout);
    gpu.step(steps, config);
    const out = gpu.readAtlas();
    if (!out) throw new Error('This device cannot read float textures back');
    let maxError = 0;
    for (let z = 0; z < n; z++) {
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const a = 4 * atlasIndex(layout, x, y, z);
          const i = voxelIndex(n, x, y, z);
          maxError = Math.max(maxError, Math.abs(out[a] - cpu.u[i]), Math.abs(out[a + 1] - cpu.v[i]));
        }
      }
    }
    return { model: `${model.name} (${filling === 'skin' ? '3D skin' : '3D'})`, steps, maxError, passed: maxError < tolerance, format: gpu.format.label };
  } finally {
    gpu.dispose();
    gpu.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
