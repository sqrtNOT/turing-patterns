<script lang="ts">
  import { dispersionCurve, wavelength } from '../analysis/linearStability';
  import { live } from '../live.svelte';
  import { runtime, settings } from '../state.svelte';
  import Katex from './Katex.svelte';
  import Panel from './Panel.svelte';

  const W = 420;
  const H = 220;
  const M = { top: 12, right: 14, bottom: 34, left: 52 };
  const plotW = W - M.left - M.right;
  const plotH = H - M.top - M.bottom;

  const plot = $derived.by(() => {
    const J = live.jacobian;
    if (!J) return null;
    const band = live.turing?.band;
    const kMax = band ? Math.min(Math.PI, Math.max(0.4, Math.min(band[1], Math.PI) * 1.6)) : Math.PI / 2;
    const curve = dispersionCurve(J, settings.Du, settings.Dv, kMax, 240);

    // Frame the interesting part: the peak and the k = 0 value, not the -k² tail.
    const scale = Math.max(Math.abs(curve.fastestGrowth), Math.abs(curve.growth[0]), 1e-6);
    const yMax = Math.max(curve.fastestGrowth, 0) + 0.35 * scale;
    const yMin = Math.min(-0.5 * scale, curve.growth[0] - 0.2 * scale);
    const x = (k: number) => M.left + (k / kMax) * plotW;
    const y = (g: number) => M.top + ((yMax - g) / (yMax - yMin)) * plotH;

    let path = '';
    curve.k.forEach((k, i) => (path += `${i ? 'L' : 'M'}${x(k).toFixed(1)},${y(curve.growth[i]).toFixed(1)}`));

    const xTicks = Array.from({ length: 5 }, (_, i) => (kMax * i) / 4);
    const yTicks = [yMin, 0, yMax].filter((v, i, a) => a.indexOf(v) === i);
    return { curve, kMax, band, x, y, path, xTicks, yTicks };
  });

  const measured = $derived(
    plot && runtime.measuredK !== null && runtime.measuredK <= plot.kMax ? runtime.measuredK : null,
  );
  const unstable = $derived(plot ? plot.curve.fastestGrowth > 0 && plot.curve.fastestK > 0 : false);
  const fmt = (v: number) => (Math.abs(v) >= 0.01 || v === 0 ? v.toFixed(2) : v.toExponential(0));
</script>

<Panel title="Dispersion relation" blurb="Which wavelengths grow, and the one that wins.">
  {#if plot}
    <svg viewBox="0 0 {W} {H}" role="img" aria-labelledby="dispersion-desc">
      <defs>
        <clipPath id="plot-area"><rect x={M.left} y={M.top} width={plotW} height={plotH} /></clipPath>
      </defs>
      {#if plot.band}
        {@const [k0, k1] = plot.band}
        <rect
          class="band"
          x={plot.x(k0)}
          y={M.top}
          width={plot.x(Math.min(k1, plot.kMax)) - plot.x(k0)}
          height={plotH}
        />
      {/if}
      {#each plot.xTicks as t (t)}
        <line class="grid" x1={plot.x(t)} x2={plot.x(t)} y1={M.top} y2={M.top + plotH} />
        <text class="tick" x={plot.x(t)} y={H - M.bottom + 14} text-anchor="middle">{t.toFixed(2)}</text>
      {/each}
      {#each plot.yTicks as t (t)}
        <text class="tick" x={M.left - 6} y={plot.y(t) + 3} text-anchor="end">{fmt(t)}</text>
      {/each}
      <line class="zero" x1={M.left} x2={M.left + plotW} y1={plot.y(0)} y2={plot.y(0)} />
      <path class="curve" d={plot.path} clip-path="url(#plot-area)" />
      {#if measured !== null}
        <line class="measured" x1={plot.x(measured)} x2={plot.x(measured)} y1={M.top} y2={M.top + plotH} />
      {/if}
      {#if unstable}
        <circle class="peak" cx={plot.x(plot.curve.fastestK)} cy={plot.y(plot.curve.fastestGrowth)} r="4" />
      {/if}
      <text class="axis" x={M.left + plotW / 2} y={H - 4} text-anchor="middle">wavenumber k (radians / cell)</text>
      <text class="axis" transform="translate(12 {M.top + plotH / 2}) rotate(-90)" text-anchor="middle">growth rate Re λ</text>
    </svg>

    <dl class="readout" id="dispersion-desc">
      <div>
        <dt><span class="swatch peak-swatch"></span>Predicted wavelength</dt>
        <dd>{unstable ? `${wavelength(plot.curve.fastestK).toFixed(1)} cells` : '—'}</dd>
      </div>
      <div>
        <dt><span class="swatch measured-swatch"></span>Measured (FFT)</dt>
        <dd>
          {#if settings.dimension === '3d'}
            2D only
          {:else if settings.sweep}
            off during sweep
          {:else}
            {runtime.measuredK ? `${wavelength(runtime.measuredK).toFixed(1)} cells` : '—'}
          {/if}
        </dd>
      </div>
    </dl>
    <p class="caption">
      Each Fourier mode <Katex tex={String.raw`e^{\lambda t + i k x}`} /> of a small perturbation grows or decays at rate
      <Katex tex={String.raw`\lambda(k)`} />, the leading eigenvalue of <Katex tex={String.raw`J - k^2 D`} />.
      {#if unstable}
        The shaded band grows; the fastest mode usually sets the pattern spacing.
      {:else}
        No mode grows, so small noise dies away.
      {/if}
    </p>
  {:else}
    <p class="caption">
      There is no interior steady state at these parameters, so there is nothing for linear theory to analyse. Everything
      relaxes back to the trivial state unless it is seeded strongly enough.
    </p>
  {/if}
</Panel>

<style>
  svg {
    width: 100%;
    height: auto;
    display: block;
    font-family: var(--mono);
  }
  .band {
    fill: var(--accent);
    opacity: 0.1;
  }
  .grid {
    stroke: var(--border);
    stroke-width: 1;
  }
  .zero {
    stroke: var(--muted);
    stroke-dasharray: 3 3;
    stroke-width: 1;
  }
  .curve {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2;
    stroke-linejoin: round;
  }
  .peak {
    fill: var(--accent);
    stroke: var(--surface);
    stroke-width: 2;
  }
  .measured {
    stroke: var(--measured);
    stroke-width: 1.5;
    stroke-dasharray: 5 3;
  }
  .tick {
    font-size: 12px;
    fill: var(--muted);
  }
  .axis {
    font-size: 12.5px;
    fill: var(--muted);
    font-family: var(--sans);
  }
  .readout {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    margin: 8px 0 0;
  }
  .readout dt {
    font-size: 0.85rem;
    color: var(--muted);
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .readout dd {
    margin: 2px 0 0;
    font-family: var(--mono);
    font-size: 0.95rem;
  }
  .swatch {
    display: inline-block;
    width: 14px;
    height: 0;
    border-top: 2px solid;
  }
  .peak-swatch {
    border-color: var(--accent);
  }
  .measured-swatch {
    border-color: var(--measured);
    border-top-style: dashed;
  }
  .caption {
    margin: 10px 0 0;
    font-size: 0.9rem;
    line-height: 1.5;
    color: var(--muted);
  }
</style>
