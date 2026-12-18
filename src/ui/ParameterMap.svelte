<script lang="ts">
  import { analyzeTuring, type Regime } from '../analysis/linearStability';
  import { live } from '../live.svelte';
  import { paramIndex, paramSpec } from '../models';
  import { settings } from '../state.svelte';
  import Katex from './Katex.svelte';
  import Panel from './Panel.svelte';

  const RES_X = 160;
  const RES_Y = 120;

  type Cell = Regime | 'none';
  const REGIONS: Record<Cell, { label: string; rgb: [number, number, number] }> = {
    turing: { label: 'Turing unstable', rgb: [62, 140, 120] },
    stable: { label: 'Stable', rgb: [38, 44, 58] },
    oscillatory: { label: 'Oscillatory', rgb: [150, 104, 52] },
    saddle: { label: 'Saddle', rgb: [120, 56, 70] },
    none: { label: 'No interior state', rgb: [20, 23, 30] },
  };

  let canvas: HTMLCanvasElement;
  let dragging = false;

  const axes = $derived.by(() => {
    const m = live.model;
    return {
      x: paramSpec(m, m.map.x),
      y: paramSpec(m, m.map.y),
      xi: paramIndex(m, m.map.x),
      yi: paramIndex(m, m.map.y),
    };
  });

  /** Classify every point of the map by the linear stability of its steady state. */
  const raster = $derived.by(() => {
    const { x, y, xi, yi } = axes;
    const model = live.model;
    const { Du, Dv } = settings;
    const p = [...live.packed];
    const data = new Uint8ClampedArray(RES_X * RES_Y * 4);
    for (let j = 0; j < RES_Y; j++) {
      p[yi] = y.max - ((j + 0.5) / RES_Y) * (y.max - y.min);
      for (let i = 0; i < RES_X; i++) {
        p[xi] = x.min + ((i + 0.5) / RES_X) * (x.max - x.min);
        const st = model.steadyState(p);
        const cell: Cell = st ? analyzeTuring(model.jacobian(st, p), Du, Dv).regime : 'none';
        const [r, g, b] = REGIONS[cell].rgb;
        const o = 4 * (j * RES_X + i);
        data[o] = r;
        data[o + 1] = g;
        data[o + 2] = b;
        data[o + 3] = 255;
      }
    }
    return new ImageData(data, RES_X, RES_Y);
  });

  $effect(() => {
    canvas.getContext('2d')?.putImageData(raster, 0, 0);
  });

  const toPercent = (v: number, lo: number, hi: number) => `${(100 * (v - lo)) / (hi - lo)}%`;

  function setFromPointer(e: PointerEvent) {
    const { x, y } = axes;
    const rect = canvas.getBoundingClientRect();
    const fx = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const fy = Math.min(1, Math.max(0, 1 - (e.clientY - rect.top) / rect.height));
    const snap = (f: number, s: typeof x) => Math.round((s.min + f * (s.max - s.min)) / s.step) * s.step;
    settings.params[x.key] = Number(snap(fx, x).toFixed(6));
    settings.params[y.key] = Number(snap(fy, y).toFixed(6));
    settings.sweep = false;
  }
</script>

<Panel title="Parameter map">
  {#snippet actions()}
    <button
      class="sweep"
      class:on={settings.sweep}
      aria-pressed={settings.sweep}
      onclick={() => (settings.sweep = !settings.sweep)}
      title="Vary both map parameters across the simulation, so the whole map runs at once"
    >
      {settings.sweep ? 'Sweeping' : 'Sweep'}
    </button>
  {/snippet}

  <div class="map">
    <span class="y-label"><Katex tex={axes.y.tex} /></span>
    <div class="plot">
      <!-- Pointer input is a shortcut: every value here is also reachable with the sliders. -->
      <canvas
        bind:this={canvas}
        width={RES_X}
        height={RES_Y}
        aria-label="Map of {axes.x.label} against {axes.y.label}, coloured by linear stability. Click to choose parameters."
        onpointerdown={(e) => {
          dragging = true;
          canvas.setPointerCapture(e.pointerId);
          setFromPointer(e);
        }}
        onpointermove={(e) => dragging && setFromPointer(e)}
        onpointerup={() => (dragging = false)}
      ></canvas>
      {#each live.model.presets as preset (preset.name)}
        {@const px = preset.params[axes.x.key]}
        {@const py = preset.params[axes.y.key]}
        {#if px !== undefined && py !== undefined}
          <span
            class="preset"
            style:left={toPercent(px, axes.x.min, axes.x.max)}
            style:bottom={toPercent(py, axes.y.min, axes.y.max)}
            title={preset.name}
          ></span>
        {/if}
      {/each}
      {#if !settings.sweep}
        <span
          class="current"
          style:left={toPercent(settings.params[axes.x.key], axes.x.min, axes.x.max)}
          style:bottom={toPercent(settings.params[axes.y.key], axes.y.min, axes.y.max)}
        ></span>
      {/if}
    </div>
    <span class="x-label"><Katex tex={axes.x.tex} /></span>
  </div>

  <ul class="legend">
    {#each Object.entries(REGIONS) as [id, region] (id)}
      <li><span style:background="rgb({region.rgb.join(',')})"></span>{region.label}</li>
    {/each}
  </ul>
  <p class="hint">
    {#if settings.sweep}
      The simulation now runs the whole map at once: <Katex tex={axes.x.tex} /> varies left to right and
      <Katex tex={axes.y.tex} /> bottom to top. Click the map to go back to a single point.
    {:else}
      Colours show linear theory for the uniform state; dots are presets. Click or drag to explore.
    {/if}
  </p>
</Panel>

<style>
  .map {
    display: grid;
    grid-template-columns: auto 1fr;
    grid-template-rows: 1fr auto;
    gap: 4px 6px;
  }
  .y-label {
    grid-row: 1;
    align-self: center;
    color: var(--muted);
  }
  .x-label {
    grid-column: 2;
    justify-self: center;
    color: var(--muted);
  }
  .plot {
    position: relative;
    border-radius: 6px;
    overflow: hidden;
    border: 1px solid var(--border);
  }
  canvas {
    display: block;
    width: 100%;
    aspect-ratio: 4 / 3;
    cursor: crosshair;
    touch-action: none;
  }
  .preset,
  .current {
    position: absolute;
    pointer-events: none;
    transform: translate(-50%, 50%);
    border-radius: 50%;
  }
  .preset {
    width: 5px;
    height: 5px;
    background: rgba(255, 255, 255, 0.55);
  }
  .current {
    width: 12px;
    height: 12px;
    border: 2px solid var(--text);
    box-shadow: 0 0 0 2px rgba(0, 0, 0, 0.5);
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    margin: 10px 0 0;
    padding: 0;
    list-style: none;
    font-size: 0.72rem;
    color: var(--muted);
  }
  .legend li {
    display: flex;
    align-items: center;
    gap: 5px;
  }
  .legend span {
    width: 10px;
    height: 10px;
    border-radius: 2px;
    border: 1px solid var(--border);
  }
  .hint {
    margin: 8px 0 0;
    font-size: 0.75rem;
    line-height: 1.45;
    color: var(--muted);
  }
  .sweep {
    padding: 3px 10px;
    font-size: 0.72rem;
  }
  .sweep.on {
    border-color: var(--accent);
    color: var(--accent);
  }
</style>
