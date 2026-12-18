<script lang="ts">
  import { untrack } from 'svelte';
  import { dominantWavenumber, radialPowerSpectrum } from '../analysis/fft';
  import { Simulator, type RenderOptions, type StepUniforms } from '../gpu/Simulator';
  import { getModel, packParams, paramIndex, paramSpec } from '../models';
  import { createInitialState } from '../sim/initialState';
  import { runtime, settings } from '../state.svelte';
  import BlowupNotice from './BlowupNotice.svelte';

  /** Frames between FFT measurements of the running pattern. */
  const ANALYSIS_INTERVAL = 30;
  /** Side of the region read back for the FFT (power of two). */
  const ANALYSIS_SIZE = 256;
  /** Values this large (or NaN) mean the integration has unambiguously diverged. */
  const DIVERGED = 1e3;
  /** Most single steps replayed while looking for the onset of a blow-up. */
  const MAX_REPLAY = 4000;

  let canvas: HTMLCanvasElement;
  let sim: Simulator | null = $state.raw(null);
  let seed = 1;
  /** Step count at the last checkpoint (the last frame that looked healthy). */
  let checkpointSteps = 0;

  /**
   * Values beyond twice the colour range are off the scale: a physical pattern
   * never gets there, so it marks the onset of a numerical blow-up.
   */
  function onsetThreshold(): number {
    const [u, v] = getModel(settings.modelId).display.ranges;
    return 2 * Math.max(...u.map(Math.abs), ...v.map(Math.abs));
  }

  /**
   * Called once the state has diverged. Rewinds to the last healthy frame and
   * replays single steps until values first leave the physical range, then
   * pauses there, so what's on screen is the instability as it starts (a
   * growing checkerboard) rather than a field of NaNs.
   */
  function catchBlowup(s: Simulator, u: StepUniforms) {
    const onset = onsetThreshold();
    s.restoreCheckpoint();
    runtime.steps = checkpointSteps;
    for (let i = 0; i < MAX_REPLAY; i++) {
      s.step(1, u);
      runtime.steps++;
      const h = s.checkHealth();
      if (!h || !h.finite || h.maxAbs > onset) break;
    }
    runtime.running = false;
    runtime.blowup = { step: runtime.steps, dt: settings.dt };
  }

  function stepUniforms(): StepUniforms {
    const model = getModel(settings.modelId);
    const [x0, x1, y0, y1] = settings.sweepRange;
    return {
      params: packParams(model, settings.params),
      Du: settings.Du,
      Dv: settings.Dv,
      dt: settings.dt,
      stencil: settings.stencil,
      boundary: settings.boundary,
      sweep: settings.sweep
        ? {
            xIndex: paramIndex(model, model.map.x),
            xRange: [x0, x1],
            yIndex: paramIndex(model, model.map.y),
            yRange: [y0, y1],
          }
        : null,
    };
  }

  function renderOptions(): RenderOptions {
    const model = getModel(settings.modelId);
    return {
      channel: settings.channel,
      range: model.display.ranges[settings.channel],
      colormap: settings.colormap,
      // Interpolation would blur a cell-scale checkerboard into a flat colour.
      pixelated: runtime.blowup !== null,
    };
  }

  function measure(s: Simulator) {
    if (settings.sweep) return;
    const n = Math.min(ANALYSIS_SIZE, s.gridSize);
    const field = s.readChannel(settings.channel, n);
    if (!field) return;
    const spectrum = radialPowerSpectrum(field, n);
    runtime.spectrum = spectrum;
    runtime.measuredK = dominantWavenumber(spectrum);
  }

  function snapshot() {
    canvas.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `turing-${settings.modelId}-${runtime.steps}.png`;
      a.click();
      URL.revokeObjectURL(a.href);
    });
  }

  // Create the GPU simulator once the canvas exists.
  $effect(() => {
    try {
      const instance = new Simulator(canvas);
      sim = instance;
      return () => {
        sim = null;
        instance.dispose();
      };
    } catch (e) {
      runtime.error = e instanceof Error ? e.message : String(e);
    }
  });

  // Recompile the step shader when the model changes.
  $effect(() => {
    const id = settings.modelId;
    sim?.setModel(getModel(id));
  });

  // Fresh initial condition on model, grid size, sweep mode or explicit reset.
  $effect(() => {
    const s = sim;
    const model = getModel(settings.modelId);
    const n = settings.gridSize;
    // A new sweep region restarts from fresh seeds, like toggling the sweep.
    if (settings.sweep) void [...settings.sweepRange];
    void runtime.resetCount;
    if (!s) return;
    untrack(() => {
      s.load(createInitialState(model, settings.params, n, seed++), n);
      s.saveCheckpoint();
      checkpointSteps = 0;
      runtime.blowup = null;
      runtime.steps = 0;
      runtime.measuredK = null;
      runtime.spectrum = null;
    });
  });

  // Keep the drawing buffer matched to the element's size on screen.
  $effect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const box = entry.contentBoxSize[0];
      canvas.width = Math.round(box.inlineSize * dpr);
      canvas.height = Math.round(box.blockSize * dpr);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  });

  // The animation loop. Settings are read each frame, so slider changes apply live.
  $effect(() => {
    const s = sim;
    if (!s) return;
    let raf = 0;
    let frame = 0;
    let fpsFrames = 0;
    let fpsSince = performance.now();
    let handledSteps = untrack(() => runtime.stepRequests);
    let handledSnapshots = untrack(() => runtime.snapshotRequests);

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const singleStep = runtime.stepRequests !== handledSteps;
      handledSteps = runtime.stepRequests;
      if (runtime.running && runtime.blowup) runtime.blowup = null; // resumed after a blow-up
      if (runtime.running || singleStep) {
        const n = runtime.running ? settings.stepsPerFrame : 1;
        const u = stepUniforms();
        s.step(n, u);
        runtime.steps += n;
        const health = s.checkHealth();
        if (health && (!health.finite || health.maxAbs > DIVERGED)) {
          catchBlowup(s, u);
        } else {
          if (health && health.maxAbs <= onsetThreshold()) {
            s.saveCheckpoint();
            checkpointSteps = runtime.steps;
          }
          if (++frame % ANALYSIS_INTERVAL === 0 || singleStep) measure(s);
        }
      }
      s.render(renderOptions());
      if (runtime.snapshotRequests !== handledSnapshots) {
        handledSnapshots = runtime.snapshotRequests;
        snapshot(); // same task as render, so the drawing buffer is still intact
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
  });

  // ── Painting ────────────────────────────────────────────────────────────────
  let painting = false;
  let erasing = false;
  let last: [number, number] | null = null;

  function toGrid(e: PointerEvent): [number, number] {
    const rect = canvas.getBoundingClientRect();
    const n = sim?.gridSize ?? 0;
    return [((e.clientX - rect.left) / rect.width) * n, (1 - (e.clientY - rect.top) / rect.height) * n];
  }

  function paintTo(e: PointerEvent) {
    const s = sim;
    if (!s) return;
    const model = getModel(settings.modelId);
    const p = packParams(model, settings.params);
    const value = erasing ? model.baseState(p) : model.seedState(p);
    // Brush size is relative to a 256 grid so it feels the same at every resolution.
    const radius = (settings.brushRadius * s.gridSize) / 256;
    const periodic = settings.boundary === 'periodic';
    const [x, y] = toGrid(e);
    // Interpolate along fast strokes so they stay continuous.
    const [x0, y0] = last ?? [x, y];
    const dabs = Math.max(1, Math.ceil(Math.hypot(x - x0, y - y0) / (radius * 0.5)));
    for (let i = 1; i <= dabs; i++) {
      const t = i / dabs;
      s.paint(x0 + (x - x0) * t, y0 + (y - y0) * t, radius, value, periodic);
    }
    last = [x, y];
  }

  function onpointerdown(e: PointerEvent) {
    painting = true;
    erasing = e.button === 2 || e.shiftKey || e.altKey;
    last = null;
    canvas.setPointerCapture(e.pointerId);
    paintTo(e);
  }

  function onpointermove(e: PointerEvent) {
    if (painting) paintTo(e);
    updateProbe(e);
  }

  // ── Sweep probe: which parameters sit under the pointer ─────────────────────
  let hover: { left: number; top: number; flip: boolean } | null = $state(null);

  function updateProbe(e: PointerEvent) {
    if (!settings.sweep) {
      clearProbe();
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const fx = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const fy = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    runtime.probe = { x: fx, y: 1 - fy };
    hover = { left: fx * 100, top: fy * 100, flip: fx > 0.65 };
  }

  function clearProbe() {
    runtime.probe = null;
    hover = null;
  }

  const probeLabel = $derived.by(() => {
    const probe = runtime.probe;
    if (!probe || !settings.sweep) return null;
    const model = getModel(settings.modelId);
    const [x0, x1, y0, y1] = settings.sweepRange;
    const fmt = (key: string, v: number) => {
      const digits = Math.max(0, -Math.floor(Math.log10(paramSpec(model, key).step)));
      return `${key} = ${v.toFixed(digits)}`;
    };
    return [fmt(model.map.x, x0 + probe.x * (x1 - x0)), fmt(model.map.y, y0 + probe.y * (y1 - y0))];
  });

  function onpointerup() {
    painting = false;
    last = null;
  }
</script>

<div class="frame">
  <canvas
    bind:this={canvas}
    aria-label="Reaction–diffusion simulation. Drag to add chemical; right-drag or shift-drag to erase."
    {onpointerdown}
    {onpointermove}
    {onpointerup}
    onpointercancel={onpointerup}
    onpointerleave={clearProbe}
    oncontextmenu={(e) => e.preventDefault()}
  ></canvas>
  {#if hover && probeLabel}
    <div class="probe" class:flip={hover.flip} style:left="{hover.left}%" style:top="{hover.top}%" aria-hidden="true">
      {#each probeLabel as line (line)}<span>{line}</span>{/each}
    </div>
  {/if}
  {#if runtime.blowup}
    <BlowupNotice />
  {/if}
  {#if runtime.error}
    <div class="error" role="alert">
      <strong>The simulation could not start.</strong>
      <p>{runtime.error}</p>
      <p>Try a recent version of Chrome, Edge, Firefox or Safari with hardware acceleration enabled.</p>
    </div>
  {/if}
</div>

<style>
  .frame {
    position: relative;
    aspect-ratio: 1;
    width: 100%;
    border-radius: var(--radius);
    overflow: hidden;
    background: var(--surface);
    border: 1px solid var(--border);
  }
  canvas {
    display: block;
    width: 100%;
    height: 100%;
    cursor: crosshair;
    touch-action: none;
  }
  .probe {
    position: absolute;
    display: grid;
    padding: 4px 8px;
    transform: translate(14px, -50%);
    pointer-events: none;
    border-radius: 6px;
    background: rgba(11, 13, 18, 0.85);
    border: 1px solid var(--border);
    font-family: var(--mono);
    font-size: 0.72rem;
    white-space: nowrap;
    color: var(--measured);
  }
  .probe.flip {
    transform: translate(calc(-100% - 14px), -50%);
  }
  .error {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    gap: 4px;
    padding: 24px;
    text-align: center;
    color: var(--muted);
  }
  .error strong {
    color: var(--text);
  }
  .error p {
    margin: 0;
  }
</style>
