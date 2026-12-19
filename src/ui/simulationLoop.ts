/**
 * The animation loop shared by the 2D and 3D views: steps the simulation,
 * watches its health, catches blow-ups at their onset, renders, takes
 * snapshots and measures the frame rate. Settings are read every frame, so
 * slider changes apply live.
 */
import type { SimulationEngine } from '../gpu/GridEngine';
import { getModel } from '../models';
import { runtime, settings } from '../state.svelte';

/** Values this large (or NaN) mean the integration has unambiguously diverged. */
const DIVERGED = 1e3;
/** Most single steps replayed while looking for the onset of a blow-up. */
const MAX_REPLAY = 4000;

export interface LoopHooks<U> {
  readonly engine: SimulationEngine<U>;
  readonly canvas: HTMLCanvasElement;
  /** Step uniforms from the current settings. */
  uniforms(): U;
  render(): void;
  /** Runs after each frame that stepped without trouble. */
  analyse?(frame: number, singleStep: boolean): void;
}

/**
 * Values beyond twice the colour range are off the scale: a physical pattern
 * never gets there, so it marks the onset of a numerical blow-up.
 */
function onsetThreshold(): number {
  const [u, v] = getModel(settings.modelId).display.ranges;
  return 2 * Math.max(...u.map(Math.abs), ...v.map(Math.abs));
}

export class SimulationLoop<U> {
  /** Step count at the last checkpoint (the last frame that looked healthy). */
  private checkpointSteps = 0;

  constructor(private readonly hooks: LoopHooks<U>) {}

  /** Call after loading a fresh state. */
  restarted(): void {
    this.hooks.engine.saveCheckpoint();
    this.checkpointSteps = 0;
    runtime.blowup = null;
    runtime.steps = 0;
    runtime.measuredK = null;
    runtime.spectrum = null;
  }

  /** Starts the loop; returns a function that stops it. */
  start(): () => void {
    const { engine, render, analyse } = this.hooks;
    let raf = 0;
    let frame = 0;
    let fpsFrames = 0;
    let fpsSince = performance.now();
    let handledSteps = runtime.stepRequests;
    let handledSnapshots = runtime.snapshotRequests;

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const singleStep = runtime.stepRequests !== handledSteps;
      handledSteps = runtime.stepRequests;
      if (runtime.running && runtime.blowup) runtime.blowup = null; // resumed after a blow-up
      if (runtime.running || singleStep) {
        const n = runtime.running ? settings.stepsPerFrame : 1;
        const u = this.hooks.uniforms();
        engine.step(n, u);
        runtime.steps += n;
        const health = engine.checkHealth();
        if (health && (!health.finite || health.maxAbs > DIVERGED)) {
          this.catchBlowup(u);
        } else {
          if (health && health.maxAbs <= onsetThreshold()) {
            engine.saveCheckpoint();
            this.checkpointSteps = runtime.steps;
          }
          analyse?.(++frame, singleStep);
        }
      }
      render();
      if (runtime.snapshotRequests !== handledSnapshots) {
        handledSnapshots = runtime.snapshotRequests;
        this.snapshot(); // same task as render, so the drawing buffer is still intact
      }
      fpsFrames++;
      if (now - fpsSince > 500) {
        runtime.fps = Math.round((1000 * fpsFrames) / (now - fpsSince));
        fpsFrames = 0;
        fpsSince = now;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }

  /**
   * Called once the state has diverged. Rewinds to the last healthy frame and
   * replays single steps until values first leave the physical range, then
   * pauses there, so what's on screen is the instability as it starts (a
   * growing checkerboard) rather than a field of NaNs.
   */
  private catchBlowup(u: U): void {
    const { engine } = this.hooks;
    const onset = onsetThreshold();
    engine.restoreCheckpoint();
    runtime.steps = this.checkpointSteps;
    for (let i = 0; i < MAX_REPLAY; i++) {
      engine.step(1, u);
      runtime.steps++;
      const h = engine.checkHealth();
      if (!h || !h.finite || h.maxAbs > onset) break;
    }
    runtime.running = false;
    runtime.blowup = { step: runtime.steps, dt: settings.dt };
  }

  private snapshot(): void {
    this.hooks.canvas.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `turing-${settings.modelId}-${settings.dimension}-${runtime.steps}.png`;
      a.click();
      URL.revokeObjectURL(a.href);
    });
  }
}
