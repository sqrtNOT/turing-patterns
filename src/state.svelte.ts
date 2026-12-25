/**
 * Reactive application state. `settings` is what the user controls (and what
 * goes into the shareable URL); `runtime` is transient status from the
 * simulation loop.
 */
import type { RadialSpectrum } from "./analysis/fft";
import { getModel, type Preset } from "./models";
import {
  decodeSettings,
  defaultSettings,
  type Dimension,
  type Settings,
  withPreset,
} from "./settings";
import type { Triangles } from "./sim/meshFormats";

export const settings: Settings = $state(
  decodeSettings(location.hash) ?? defaultSettings(),
);

export const runtime = $state({
  running: true,
  /** Bumped to request a fresh initial condition. */
  resetCount: 0,
  /** Bumped to request a single step while paused. */
  stepRequests: 0,
  /** Bumped to request a PNG snapshot. */
  snapshotRequests: 0,
  /** While true the canvas is recorded to video; it downloads when this turns false. */
  recording: false,
  /** Runs at an eighth of the steps per frame, for watching (or recording) the pattern move. */
  slowMotion: false,
  steps: 0,
  fps: 0,
  /** The 3D view is drawing or computing less than asked, to stay smooth on this device. */
  eased: false,
  /** Measured from the running pattern by FFT; null until a pattern emerges. */
  measuredK: null as number | null,
  spectrum: null as RadialSpectrum | null,
  error: null as string | null,
  /** The browser took the GPU away (a driver reset, say); the views rebuild when it comes back. */
  contextLost: false,
  /** Pointer position over the simulation as fractions of its width and height (y up). */
  probe: null as { x: number; y: number } | null,
  /** Set when the integration diverged; the simulation is paused at its onset. */
  blowup: null as { step: number; dt: number } | null,
  /** Fraction of the 3D grid inside the current shape. */
  domainFill: null as number | null,
});

/** A mesh the user uploaded. It never leaves the browser. */
export interface UploadedMesh {
  readonly name: string;
  readonly triangles: Triangles;
}

/** Touchscreens have no right button or modifier keys, so touch input follows these tool switches instead. */
export const touchTools = $state({
  plane: "add" as "add" | "erase",
  volume: "rotate" as "rotate" | "add" | "erase",
});

/** True when the main input is a finger, which is when the tool switches are shown. */
export const coarsePointer =
  typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

/** The uploaded mesh, if any; kept out of `settings` because it can't go in a URL. */
export const uploads = $state({ mesh: null as UploadedMesh | null });

/** Switches model or dimension, resetting the model's settings but keeping view preferences. */
function switchTo(id: string, dimension: Dimension): void {
  const {
    gridSize,
    colormap,
    stencil,
    boundary,
    brushRadius,
    shape,
    volumeSize,
    cut,
    filling,
    look,
  } = settings;
  Object.assign(settings, defaultSettings(getModel(id), dimension), {
    gridSize,
    colormap,
    stencil,
    boundary,
    brushRadius,
    shape,
    volumeSize,
    cut,
    filling,
    look,
  });
  resetSimulation();
}

export function selectModel(id: string): void {
  switchTo(id, settings.dimension);
}

/** 2D and 3D need different diffusion and time steps, so this applies the model's defaults for the new space. */
export function selectDimension(dimension: Dimension): void {
  if (dimension !== settings.dimension) switchTo(settings.modelId, dimension);
}

/**
 * Starts the preset's experiment from a fresh initial state. Its notes describe
 * what grows from that start, and without a restart Gray–Scott can't recover
 * from a run that died out: its plain state is stable for every F and k.
 */
export function applyPreset(preset: Preset): void {
  Object.assign(settings, withPreset(settings, preset));
  resetSimulation();
}

/** Murray's demonstration: one set of parameters, spots on the cat's body and rings on its tail. */
export function showCat(): void {
  switchTo('gierer-meinhardt', '3d');
  settings.shape = 'cat';
  settings.volumeSize = 128;
  settings.cut = 1;
  settings.filling = 'solid';
  runtime.running = true;
}

export function resetSimulation(): void {
  runtime.resetCount++;
}

export function restoreDefaults(): void {
  selectModel(settings.modelId);
}
