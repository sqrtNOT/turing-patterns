<script lang="ts">
  import { checkerboardGain } from '../analysis/numerics';
  import { live } from '../live.svelte';
  import { resetSimulation, runtime, settings } from '../state.svelte';
  import Katex from './Katex.svelte';

  const info = $derived.by(() => {
    const blowup = runtime.blowup;
    if (!blowup) return null;
    const D = Math.max(settings.Du, settings.Dv);
    const limit = live.dtLimit;
    const diffusionCaused = blowup.dt > limit;
    const safe = diffusionCaused ? Math.floor(0.9 * limit * 100) / 100 : Math.round(blowup.dt * 50) / 100;
    return {
      step: blowup.step,
      dt: blowup.dt,
      limit,
      diffusionCaused,
      gain: checkerboardGain(settings.stencil, D, blowup.dt),
      safe: Math.max(0.01, safe),
    };
  });

  function continueSafely() {
    if (!info) return;
    settings.dt = info.safe;
    runtime.running = true;
  }
</script>

{#if info}
  <div class="notice" role="alert">
    <strong>Numerical blow-up at step {info.step.toLocaleString()}</strong>
    {#if info.diffusionCaused}
      <p>
        <Katex tex={String.raw`\Delta t = ${info.dt.toFixed(2)}`} /> is above the explicit Euler limit
        <Katex tex={String.raw`\Delta t < ${info.limit.toFixed(2)}`} />. Each step multiplies the finest pattern the grid
        can hold, a checkerboard, by
        <Katex tex={String.raw`G = 1 - \Delta t\, D\, \rho = ${info.gain.toFixed(2)}`} />. Since
        <Katex tex="|G| > 1" />, it flips sign and grows every step instead of being smoothed away. That is the speckle
        you see. The chemistry didn't do this; the time-stepping did.
      </p>
    {:else}
      <p>
        <Katex tex={String.raw`\Delta t = ${info.dt.toFixed(2)}`} /> is within the diffusion limit
        (<Katex tex={String.raw`${info.limit.toFixed(2)}`} />), so the reaction terms are changing too fast for this step
        size (they are <em>stiff</em> here). A smaller step resolves them.
      </p>
    {/if}
    <div class="buttons">
      <button class="primary" onclick={continueSafely}>Continue at Δt = {info.safe.toFixed(2)}</button>
      <button onclick={resetSimulation}>Reset</button>
    </div>
  </div>
{/if}

<style>
  .notice {
    position: absolute;
    left: 12px;
    right: 12px;
    bottom: 12px;
    padding: 12px 14px;
    border-radius: 10px;
    background: rgba(11, 13, 18, 0.92);
    border: 1px solid var(--warn);
    font-size: 0.82rem;
    line-height: 1.5;
    backdrop-filter: blur(4px);
  }
  strong {
    color: var(--warn);
  }
  p {
    margin: 4px 0 10px;
    color: #c4c9d4;
  }
  .buttons {
    display: flex;
    gap: 8px;
  }
</style>
