<script lang="ts">
  import { untrack } from 'svelte';
  import { dominantWavenumber, radialPowerSpectrum } from '../analysis/fft';
  import { Simulator, type StepUniforms } from '../gpu/Simulator';
  import { getModel, packParams, paramIndex, paramSpec } from '../models';
  import { createInitialState } from '../sim/initialState';
  import { runtime, settings, touchTools } from '../state.svelte';
  import CanvasFrame, { fitCanvas, watchContext } from './CanvasFrame.svelte';
  import { SimulationLoop } from './simulationLoop';

  /** Frames between FFT measurements of the running pattern. */
  const ANALYSIS_INTERVAL = 30;
  /** Side of the region read back for the FFT (power of two). */
  const ANALYSIS_SIZE = 256;

  let canvas: HTMLCanvasElement;
  let sim: Simulator | null = $state.raw(null);
  let loop: SimulationLoop<StepUniforms> | null = $state.raw(null);
  let seed = 1;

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

  function showSpectrum(field: Float32Array, n: number) {
    const spectrum = radialPowerSpectrum(field, n);
    runtime.spectrum = spectrum;
    runtime.measuredK = dominantWavenumber(spectrum);
  }

  /** Measures right now, waiting for the GPU: fine for single steps while paused. */
  function measureNow(s: Simulator) {
    if (settings.sweep) return;
    const n = Math.min(ANALYSIS_SIZE, s.gridSize);
    const field = s.readChannel(settings.channel, n);
    if (field) showSpectrum(field, n);
  }

  /**
   * While running: collects a read started on an earlier frame, and every
   * ANALYSIS_INTERVAL frames starts the next, so the frame never waits on the GPU.
   */
  function measureAsync(s: Simulator, frame: number) {
    const read = s.pollChannelRead(settings.channel);
    if (read && !settings.sweep) showSpectrum(read.field, read.size);
    if (frame % ANALYSIS_INTERVAL === 0 && !settings.sweep) s.startChannelRead(ANALYSIS_SIZE);
  }

  // Create the GPU simulator once the canvas exists.
  $effect(() => {
    if (runtime.contextLost) return; // runs again once the context is back
    try {
      const instance = new Simulator(canvas);
      sim = instance;
      loop = new SimulationLoop({
        engine: instance,
        canvas,
        uniforms: stepUniforms,
        render: () =>
          instance.render({
            channel: settings.channel,
            range: getModel(settings.modelId).display.ranges[settings.channel],
            colormap: settings.colormap,
            // Interpolation would blur a cell-scale checkerboard into a flat colour.
            pixelated: runtime.blowup !== null,
          }),
        analyse: (frame, singleStep) => {
          if (singleStep && !runtime.running) measureNow(instance);
          else measureAsync(instance, frame);
        },
      });
      return () => {
        sim = null;
        loop = null;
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
    const l = loop;
    const model = getModel(settings.modelId);
    const n = settings.gridSize;
    // A new sweep region restarts from fresh seeds, like toggling the sweep.
    if (settings.sweep) void [...settings.sweepRange];
    void runtime.resetCount;
    if (!s || !l) return;
    untrack(() => {
      s.load(createInitialState(model, settings.params, n, seed++), n);
      l.restarted();
    });
  });

  $effect(() => fitCanvas(canvas));
  $effect(() => watchContext(canvas));

  $effect(() => {
    const l = loop;
    if (l) return untrack(() => l.start());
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
    erasing = e.pointerType === 'touch' ? touchTools.plane === 'erase' : e.button === 2 || e.shiftKey || e.altKey;
    last = null;
    canvas.setPointerCapture(e.pointerId);
    paintTo(e);
  }

  function onpointermove(e: PointerEvent) {
    if (painting) paintTo(e);
    updateProbe(e);
  }

  function onpointerup() {
    painting = false;
    last = null;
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
</script>

<CanvasFrame>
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
</CanvasFrame>

<style>
  canvas {
    cursor: crosshair;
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
    font-size: 0.8rem;
    white-space: nowrap;
    color: var(--measured);
  }
  .probe.flip {
    transform: translate(calc(-100% - 14px), -50%);
  }
</style>
