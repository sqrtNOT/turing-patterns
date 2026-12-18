/**
 * Reactive application state. `settings` is what the user controls (and what
 * goes into the shareable URL); `runtime` is transient status from the
 * simulation loop.
 */
import type { RadialSpectrum } from './analysis/fft';
import { getModel, type Preset } from './models';
import { decodeSettings, defaultSettings, type Settings } from './settings';

export const settings: Settings = $state(decodeSettings(location.hash) ?? defaultSettings());

export const runtime = $state({
  running: true,
  /** Bumped to request a fresh initial condition. */
  resetCount: 0,
  /** Bumped to request a single step while paused. */
  stepRequests: 0,
  /** Bumped to request a PNG snapshot. */
  snapshotRequests: 0,
  steps: 0,
  fps: 0,
  /** Measured from the running pattern by FFT; null until a pattern emerges. */
  measuredK: null as number | null,
  spectrum: null as RadialSpectrum | null,
  error: null as string | null,
  /** Pointer position over the simulation as fractions of its width and height (y up). */
  probe: null as { x: number; y: number } | null,
  /** Set when the integration diverged; the simulation is paused at its onset. */
  blowup: null as { step: number; dt: number } | null,
});

export function selectModel(id: string): void {
  const { gridSize, colormap, stencil, boundary, brushRadius } = settings;
  Object.assign(settings, defaultSettings(getModel(id)), { gridSize, colormap, stencil, boundary, brushRadius });
  resetSimulation();
}

export function applyPreset(preset: Preset): void {
  Object.assign(settings.params, preset.params);
  settings.sweep = false;
}

export function resetSimulation(): void {
  runtime.resetCount++;
}

export function restoreDefaults(): void {
  selectModel(settings.modelId);
}
