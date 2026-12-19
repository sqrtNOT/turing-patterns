<script lang="ts">
  import { analyzeTuring, type Regime } from '../analysis/linearStability';
  import { live } from '../live.svelte';
  import { paramIndex, paramSpec, type ParamSpec } from '../models';
  import { fullSweepRange } from '../settings';
  import { runtime, settings } from '../state.svelte';
  import Katex from './Katex.svelte';
  import Panel from './Panel.svelte';

  const RES_X = 160;
  const RES_Y = 120;
  /** Drags smaller than this (as a fraction of the map) count as clicks. */
  const CLICK_TOLERANCE = 0.02;

  type Cell = Regime | 'none';
  const REGIONS: Record<Cell, { label: string; rgb: [number, number, number] }> = {
    turing: { label: 'Turing unstable', rgb: [62, 140, 120] },
    stable: { label: 'Stable', rgb: [38, 44, 58] },
    oscillatory: { label: 'Oscillatory', rgb: [150, 104, 52] },
    saddle: { label: 'Saddle', rgb: [120, 56, 70] },
    none: { label: 'No interior state', rgb: [20, 23, 30] },
  };

  let canvas: HTMLCanvasElement;
  let pointing = false;
  /** Rectangle being dragged out while sweeping, in map fractions (y up). */
  let draft: { x0: number; y0: number; x1: number; y1: number } | null = $state(null);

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

  const frac = (v: number, s: ParamSpec) => (v - s.min) / (s.max - s.min);
  const value = (f: number, s: ParamSpec) => s.min + f * (s.max - s.min);
  const pct = (f: number) => `${100 * f}%`;
  const digits = (s: ParamSpec) => Math.max(0, -Math.floor(Math.log10(s.step)));
  const fmt = (v: number, s: ParamSpec) => v.toFixed(digits(s));

  /** The swept region in map fractions: the draft while dragging, else the setting. */
  const sweepBox = $derived.by(() => {
    if (draft) {
      return {
        left: Math.min(draft.x0, draft.x1),
        right: Math.max(draft.x0, draft.x1),
        bottom: Math.min(draft.y0, draft.y1),
        top: Math.max(draft.y0, draft.y1),
      };
    }
    const [x0, x1, y0, y1] = settings.sweepRange;
    return { left: frac(x0, axes.x), right: frac(x1, axes.x), bottom: frac(y0, axes.y), top: frac(y1, axes.y) };
  });

  const isFullRange = $derived(
    fullSweepRange(live.model).every((v, i) => Math.abs(v - settings.sweepRange[i]) < 1e-12),
  );

  /** Where the pointer over the simulation sits on the map. */
  const probe = $derived.by(() => {
    if (!settings.sweep || !runtime.probe) return null;
    const b = sweepBox;
    return {
      left: b.left + runtime.probe.x * (b.right - b.left),
      bottom: b.bottom + runtime.probe.y * (b.top - b.bottom),
    };
  });

  function fractions(e: PointerEvent): [number, number] {
    const rect = canvas.getBoundingClientRect();
    return [
      Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      Math.min(1, Math.max(0, 1 - (e.clientY - rect.top) / rect.height)),
    ];
  }

  function setPoint(e: PointerEvent) {
    const { x, y } = axes;
    const [fx, fy] = fractions(e);
    const snap = (f: number, s: ParamSpec) => Number((Math.round(value(f, s) / s.step) * s.step).toFixed(6));
    settings.params[x.key] = snap(fx, x);
    settings.params[y.key] = snap(fy, y);
    settings.sweep = false;
  }

  function onpointerdown(e: PointerEvent) {
    canvas.setPointerCapture(e.pointerId);
    pointing = true;
    if (settings.sweep) {
      const [fx, fy] = fractions(e);
      draft = { x0: fx, y0: fy, x1: fx, y1: fy };
    } else {
      setPoint(e);
    }
  }

  function onpointermove(e: PointerEvent) {
    if (!pointing) return;
    if (draft) {
      const [fx, fy] = fractions(e);
      draft = { ...draft, x1: fx, y1: fy };
    } else {
      setPoint(e);
    }
  }

  function onpointerup(e: PointerEvent) {
    pointing = false;
    if (!draft) return;
    const { x0, y0, x1, y1 } = draft;
    draft = null;
    if (Math.abs(x1 - x0) < CLICK_TOLERANCE && Math.abs(y1 - y0) < CLICK_TOLERANCE) {
      setPoint(e); // a click leaves sweep mode at that point
      return;
    }
    const round = (v: number) => Number(v.toFixed(6));
    settings.sweepRange = [
      round(value(Math.min(x0, x1), axes.x)),
      round(value(Math.max(x0, x1), axes.x)),
      round(value(Math.min(y0, y1), axes.y)),
      round(value(Math.max(y0, y1), axes.y)),
    ];
  }

  function toggleSweep() {
    settings.sweep = !settings.sweep;
  }
</script>

<Panel title="Parameter map" blurb="Where patterns can form. Click anywhere to go there.">
  {#snippet actions()}
    <div class="actions">
      {#if settings.sweep && !isFullRange}
        <button class="small" onclick={() => (settings.sweepRange = fullSweepRange(live.model))}>Full map</button>
      {/if}
      {#if settings.dimension === '2d'}
        <button
          class="small"
          class:on={settings.sweep}
          aria-pressed={settings.sweep}
          onclick={toggleSweep}
          title="Vary both map parameters across the simulation, so a whole region of the map runs at once"
        >
          {settings.sweep ? 'Sweeping' : 'Sweep'}
        </button>
      {/if}
    </div>
  {/snippet}

  <div class="map">
    <div class="y-axis">
      <span>{fmt(axes.y.max, axes.y)}</span>
      <Katex tex={axes.y.tex} />
      <span>{fmt(axes.y.min, axes.y)}</span>
    </div>
    <div class="plot" class:sweeping={settings.sweep}>
      <!-- Pointer input is a shortcut: every value here is also reachable with the sliders. -->
      <canvas
        bind:this={canvas}
        width={RES_X}
        height={RES_Y}
        aria-label="Map of {axes.x.label} against {axes.y.label}, coloured by linear stability. Click to choose parameters; while sweeping, drag to choose the swept region."
        {onpointerdown}
        {onpointermove}
        {onpointerup}
        onpointercancel={() => {
          pointing = false;
          draft = null;
        }}
      ></canvas>
      {#each live.presets as preset (preset.name)}
        {@const px = preset.params[axes.x.key]}
        {@const py = preset.params[axes.y.key]}
        {#if px !== undefined && py !== undefined}
          <span
            class="preset"
            style:left={pct(frac(px, axes.x))}
            style:bottom={pct(frac(py, axes.y))}
            title={preset.name}
          ></span>
        {/if}
      {/each}
      {#if settings.sweep}
        <span
          class="sweep-box"
          class:draft={!!draft}
          style:left={pct(sweepBox.left)}
          style:bottom={pct(sweepBox.bottom)}
          style:width={pct(sweepBox.right - sweepBox.left)}
          style:height={pct(sweepBox.top - sweepBox.bottom)}
        ></span>
        {#if probe}
          <span class="probe" style:left={pct(probe.left)} style:bottom={pct(probe.bottom)}></span>
        {/if}
      {:else}
        <span
          class="current"
          style:left={pct(frac(settings.params[axes.x.key], axes.x))}
          style:bottom={pct(frac(settings.params[axes.y.key], axes.y))}
        ></span>
      {/if}
    </div>
    <div class="x-axis">
      <span>{fmt(axes.x.min, axes.x)}</span>
      <Katex tex={axes.x.tex} />
      <span>{fmt(axes.x.max, axes.x)}</span>
    </div>
  </div>

  <ul class="legend">
    {#each Object.entries(REGIONS) as [id, region] (id)}
      <li><span style:background="rgb({region.rgb.join(',')})"></span>{region.label}</li>
    {/each}
  </ul>
  {#if settings.sweep}
    {@const [x0, x1, y0, y1] = settings.sweepRange}
    <p class="hint sweep-hint">
      The simulation is running the outlined region:
      <Katex tex={axes.x.tex} /> from {fmt(x0, axes.x)} to {fmt(x1, axes.x)} (left → right),
      <Katex tex={axes.y.tex} /> from {fmt(y0, axes.y)} to {fmt(y1, axes.y)} (bottom → top). Point at the simulation to
      see where you are; drag on the map to sweep a smaller region, or click it to leave sweep mode.
    </p>
  {:else}
    <p class="hint">Colours are linear theory for the uniform state; dots are the presets.</p>
  {/if}
</Panel>

<style>
  .actions {
    display: flex;
    gap: 6px;
  }
  .small {
    padding: 3px 10px;
    font-size: 0.8rem;
  }
  .small.on {
    border-color: var(--accent);
    color: var(--accent);
  }
  .map {
    display: grid;
    grid-template-columns: auto 1fr;
    grid-template-rows: auto auto;
    gap: 4px 6px;
  }
  .y-axis,
  .x-axis {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-family: var(--mono);
    font-size: 0.8rem;
    color: var(--muted);
  }
  .y-axis {
    flex-direction: column;
    align-items: flex-end;
  }
  .x-axis {
    grid-column: 2;
  }
  .y-axis :global(.katex),
  .x-axis :global(.katex) {
    font-size: 1.2rem;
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
  .current,
  .probe {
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
  .sweep-box {
    position: absolute;
    pointer-events: none;
    border: 1.5px solid var(--accent);
    /* Dim everything outside the swept region. */
    box-shadow: 0 0 0 999px rgba(5, 7, 10, 0.55);
  }
  .sweep-box.draft {
    border-style: dashed;
  }
  .probe {
    width: 10px;
    height: 10px;
    border: 2px solid var(--measured);
    box-shadow: 0 0 0 2px rgba(0, 0, 0, 0.6);
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    margin: 10px 0 0;
    padding: 0;
    list-style: none;
    font-size: 0.8rem;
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
    font-size: 0.85rem;
    line-height: 1.45;
    color: var(--muted);
  }
  .sweep-hint {
    padding-left: 8px;
    border-left: 2px solid var(--accent);
  }
</style>
