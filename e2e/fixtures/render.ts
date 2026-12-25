/**
 * Runs in the page (served by the Vite dev server): simulates a preset off
 * screen from a fixed seed for a fixed number of steps and returns the picture
 * as a PNG data URL. Unlike the live canvas, nothing depends on frame timing,
 * so the result can be compared against a saved image.
 */
import { cameraBasis } from '../../src/gpu/camera';
import { Simulator } from '../../src/gpu/Simulator';
import { Simulator3D, type VolumeLook } from '../../src/gpu/Simulator3D';
import { getModel, packParams, presetsFor, type ReactionModel } from '../../src/models';
import { builtinDomain } from '../../src/sim/domain';
import { createInitialState } from '../../src/sim/initialState';
import type { BuiltinShape } from '../../src/sim/shapes';
import { createVolumeState, volumeLayout, type Filling } from '../../src/sim/volume';

const BATCH = 500;
const SEED = 1;

function presetSettings(model: ReactionModel, name: string, dimension: '2d' | '3d') {
  const preset = presetsFor(model, dimension).find((p) => p.name === name);
  if (!preset) throw new Error(`${model.name} has no ${dimension} preset called ${name}`);
  const d = (dimension === '3d' && model.volumeDefaults) || model.defaults;
  const values = { ...d.params, ...preset.params };
  return {
    values,
    uniforms: {
      params: packParams(model, values),
      Du: preset.Du ?? d.Du,
      Dv: preset.Dv ?? d.Dv,
      dt: preset.dt ?? d.dt,
    },
  };
}

/** Steps in batches, yielding between them so the page stays responsive. */
async function run(step: (count: number) => void, steps: number): Promise<void> {
  for (let done = 0; done < steps; done += BATCH) {
    step(Math.min(BATCH, steps - done));
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

export async function renderPlane(modelId: string, presetName: string, steps: number, n = 128): Promise<string> {
  const model = getModel(modelId);
  const { values, uniforms } = presetSettings(model, presetName, '2d');
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const sim = new Simulator(canvas);
  try {
    sim.setModel(model);
    sim.load(createInitialState(model, values, n, SEED), n);
    const u = { ...uniforms, stencil: '9pt', boundary: 'periodic', sweep: null } as const;
    await run((count) => sim.step(count, u), steps);
    const channel = model.display.channel;
    sim.render({ channel, range: model.display.ranges[channel], colormap: 'viridis', pixelated: true });
    return canvas.toDataURL('image/png');
  } finally {
    sim.dispose();
  }
}

export async function renderShape(
  modelId: string,
  presetName: string,
  shape: BuiltinShape,
  steps: number,
  look: VolumeLook = 'solid',
  filling: Filling = 'solid',
  n = 64,
): Promise<string> {
  const model = getModel(modelId);
  const { values, uniforms } = presetSettings(model, presetName, '3d');
  const layout = volumeLayout(n);
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 360;
  const sim = new Simulator3D(canvas);
  try {
    sim.setModel(model);
    sim.load(createVolumeState(model, values, layout, builtinDomain(shape, n).sdf, SEED, filling), layout);
    await run((count) => sim.step(count, uniforms), steps);
    const channel = model.display.channel;
    sim.render({
      look,
      filling,
      channel,
      range: model.display.ranges[channel],
      wax: model.display.wax[channel],
      colormap: 'viridis',
      camera: cameraBasis({ yaw: -0.85, pitch: 0.2, distance: 1.6, fov: (40 * Math.PI) / 180 }),
      cut: 1,
    });
    return canvas.toDataURL('image/png');
  } finally {
    sim.dispose();
  }
}
