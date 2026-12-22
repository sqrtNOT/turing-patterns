<script lang="ts">
  import { live } from '../live.svelte';
  import { COMMON_PARAMS, MODELS, type Preset } from '../models';
  import { applyPreset, restoreDefaults, selectModel, settings } from '../state.svelte';
  import Panel from './Panel.svelte';
  import Segmented from './Segmented.svelte';
  import Slider from './Slider.svelte';
  import SpacePanel from './SpacePanel.svelte';
  import { panels, pointAt } from './spotlight.svelte';

  const { Du, Dv } = COMMON_PARAMS;

  const ratio = $derived(settings.Du > 0 ? settings.Dv / settings.Du : Infinity);
  const species = $derived(live.model.species);

  const close = (a: number, b: number | undefined) => b === undefined || Math.abs(a - b) < 1e-9;
  const matches = (preset: Preset) =>
    !settings.sweep &&
    Object.entries(preset.params).every(([k, v]) => close(settings.params[k], v)) &&
    close(settings.Du, preset.Du) &&
    close(settings.Dv, preset.Dv) &&
    close(settings.dt, preset.dt);

  /**
   * The preset whose guide is shown: the one last clicked, kept while the user
   * follows its "try this" and moves sliders; else whichever preset matches.
   */
  let chosen: string | null = $state(null);
  $effect(() => {
    void settings.modelId;
    void settings.dimension;
    chosen = null;
  });
  const shown = $derived(
    live.presets.find((p) => p.name === chosen) ?? live.presets.find(matches) ?? null,
  );

  function choose(preset: Preset) {
    applyPreset(preset);
    chosen = preset.name;
    pointAt(preset.adjusts ?? []);
  }
</script>

<SpacePanel />

<Panel title="Model" blurb="Pick a chemistry, then a preset.">
  {#snippet actions()}
    <button class="link" onclick={restoreDefaults}>Restore defaults</button>
  {/snippet}
  <Segmented
    label="Model"
    options={MODELS.map((m) => ({ value: m.id, label: m.name }))}
    value={settings.modelId}
    onchange={selectModel}
  />
  <p class="summary">{live.model.summary}</p>
  <div class="chips" role="group" aria-label="Presets">
    {#each live.presets as preset (preset.name)}
      {@const active = matches(preset)}
      <button class="chip" class:active aria-pressed={active} onclick={() => choose(preset)}>
        {preset.name}
      </button>
    {/each}
  </div>
  {#if shown}
    <div class="guide" aria-live="polite">
      <p class="guide-title">
        {shown.name}
        {#if !matches(shown)}<span class="tag">modified</span>{/if}
      </p>
      <p><span class="guide-label">What to expect</span>{shown.expect}</p>
      <p><span class="guide-label">Try this</span>{shown.tryThis}</p>
    </div>
  {:else}
    <p class="summary">Pick a preset to see what to look for and an experiment to try.</p>
  {/if}
</Panel>

<Panel title="Chemistry" blurb="Fine-tune the reaction and how fast each chemical spreads." collapsible bind:open={panels.chemistry}>
  {#each live.model.params as spec (spec.key)}
    <Slider
      label={spec.label}
      tex={spec.tex}
      min={spec.min}
      max={spec.max}
      step={spec.step}
      description={live.isSwept(spec.key) ? 'Varies across the domain while sweeping.' : spec.description}
      disabled={live.isSwept(spec.key)}
      control={spec.key}
      bind:value={settings.params[spec.key]}
    />
  {/each}
  <div class="diffusion">
    <Slider {...Du} label="Diffusion of {species[0]}" tex="D_{species[0]}" control="Du" bind:value={settings.Du} />
    <Slider {...Dv} label="Diffusion of {species[1]}" tex="D_{species[1]}" control="Dv" bind:value={settings.Dv} />
    <p class="ratio">
      D<sub>{species[1]}</sub> / D<sub>{species[0]}</sub> =
      <span>{Number.isFinite(ratio) ? ratio.toFixed(2) : '∞'}</span>
    </p>
  </div>
</Panel>


<style>
  .summary {
    margin: 10px 0 0;
    font-size: 0.9rem;
    line-height: 1.5;
    color: var(--muted);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 10px;
  }
  .chip {
    padding: 4px 10px;
    font-size: 0.85rem;
    border-radius: 999px;
  }
  .guide {
    margin-top: 12px;
    padding: 10px 12px;
    border-radius: 8px;
    background: var(--surface-2);
    border-left: 3px solid var(--accent);
    font-size: 0.9rem;
    line-height: 1.5;
  }
  .guide p {
    margin: 0;
    color: #c4c9d4;
  }
  .guide p + p {
    margin-top: 6px;
  }
  .guide-title {
    font-weight: 600;
    color: var(--text) !important;
  }
  .guide-label {
    display: block;
    font-size: 0.8rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--accent);
  }
  .tag {
    margin-left: 6px;
    padding: 1px 6px;
    border-radius: 999px;
    border: 1px solid var(--border);
    font-size: 0.8rem;
    font-weight: 400;
    color: var(--muted);
  }
  .chip.active {
    border-color: var(--accent);
    color: var(--accent);
  }
  .diffusion {
    margin-top: 16px;
    padding-top: 14px;
    border-top: 1px solid var(--border);
  }
  .ratio {
    margin: 8px 0 0;
    font-size: 0.85rem;
    color: var(--muted);
  }
  .ratio span {
    font-family: var(--mono);
    color: var(--text);
  }
  .link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--muted);
    font-size: 0.8rem;
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .link:hover {
    color: var(--text);
    background: none;
  }
</style>
