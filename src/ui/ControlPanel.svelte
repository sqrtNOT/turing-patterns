<script lang="ts">
  import { COLORMAP_IDS, colormapCss } from '../gpu/colormaps';
  import { live } from '../live.svelte';
  import { COMMON_PARAMS, MODELS, type Preset } from '../models';
  import { GRID_SIZES } from '../settings';
  import { applyPreset, restoreDefaults, selectModel, settings } from '../state.svelte';
  import Panel from './Panel.svelte';
  import ParameterMap from './ParameterMap.svelte';
  import Segmented from './Segmented.svelte';
  import Slider from './Slider.svelte';
  import SpacePanel from './SpacePanel.svelte';

  const { Du, Dv, dt, stepsPerFrame } = COMMON_PARAMS;

  const dtWarning = $derived(
    settings.dt > live.dtLimit
      ? `Above the diffusion stability limit Δt < ${live.dtLimit.toFixed(2)} for the ${live.stencil} stencil. Expect it to blow up.`
      : null,
  );
  const ratio = $derived(settings.Du > 0 ? settings.Dv / settings.Du : Infinity);
  const species = $derived(live.model.species);

  const matches = (preset: Preset) =>
    !settings.sweep && Object.entries(preset.params).every(([k, v]) => Math.abs(settings.params[k] - v) < 1e-9);

  /**
   * The preset whose guide is shown: the one last clicked, kept while the user
   * follows its "try this" and moves sliders; else whichever preset matches.
   */
  let chosen: string | null = $state(null);
  $effect(() => {
    void settings.modelId;
    chosen = null;
  });
  const shown = $derived(
    live.model.presets.find((p) => p.name === chosen) ?? live.model.presets.find(matches) ?? null,
  );

  function choose(preset: Preset) {
    applyPreset(preset);
    chosen = preset.name;
  }
</script>

<SpacePanel />

<Panel title="Model">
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
    {#each live.model.presets as preset (preset.name)}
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

<ParameterMap />

<Panel title="Reaction">
  {#each live.model.params as spec (spec.key)}
    <Slider
      label={spec.label}
      tex={spec.tex}
      min={spec.min}
      max={spec.max}
      step={spec.step}
      description={live.isSwept(spec.key) ? 'Varies across the domain while sweeping.' : spec.description}
      disabled={live.isSwept(spec.key)}
      bind:value={settings.params[spec.key]}
    />
  {/each}
</Panel>

<Panel title="Diffusion and time">
  <Slider {...Du} label="Diffusion of {species[0]}" tex="D_{species[0]}" bind:value={settings.Du} />
  <Slider {...Dv} label="Diffusion of {species[1]}" tex="D_{species[1]}" bind:value={settings.Dv} />
  <p class="ratio">
    D<sub>{species[1]}</sub> / D<sub>{species[0]}</sub> =
    <span>{Number.isFinite(ratio) ? ratio.toFixed(2) : '∞'}</span>
  </p>
  <Slider {...dt} warning={dtWarning} bind:value={settings.dt} />
  <Slider {...stepsPerFrame} bind:value={settings.stepsPerFrame} />
</Panel>

{#if settings.dimension === '2d'}
  <Panel title="Numerics">
    <div class="field">
      <span class="field-label">Laplacian stencil</span>
      <Segmented
        label="Laplacian stencil"
        options={[
          { value: '5pt', label: '5-point', title: 'Cheaper, but square-ish patterns' },
          { value: '9pt', label: '9-point', title: 'More isotropic' },
        ]}
        bind:value={settings.stencil}
      />
    </div>
    <div class="field">
      <span class="field-label">Boundary</span>
      <Segmented
        label="Boundary condition"
        options={[
          { value: 'periodic', label: 'Periodic', title: 'Edges wrap around (a torus)' },
          { value: 'neumann', label: 'No-flux', title: 'Nothing crosses the edges' },
        ]}
        bind:value={settings.boundary}
      />
    </div>
    <div class="field">
      <span class="field-label">Grid</span>
      <Segmented
        label="Grid size"
        options={GRID_SIZES.map((n) => ({ value: n, label: `${n}²` }))}
        bind:value={settings.gridSize}
      />
    </div>
  </Panel>
{/if}

<Panel title="View">
  <div class="field">
    <span class="field-label">Show</span>
    <Segmented
      label="Displayed chemical"
      options={[
        { value: 0, label: species[0] },
        { value: 1, label: species[1] },
      ]}
      bind:value={settings.channel}
    />
  </div>
  <div class="field">
    <span class="field-label">Colour map</span>
    <div class="swatches" role="radiogroup" aria-label="Colour map">
      {#each COLORMAP_IDS as id (id)}
        <button
          role="radio"
          aria-checked={settings.colormap === id}
          aria-label={id}
          title={id}
          class:active={settings.colormap === id}
          style:background-image={colormapCss(id)}
          onclick={() => (settings.colormap = id)}
        ></button>
      {/each}
    </div>
  </div>
  <Slider
    label="Brush size"
    tex="r"
    min={1}
    max={30}
    step={1}
    description={settings.dimension === '3d'
      ? 'Shift-drag on the shape to add chemical; Alt- or right-drag to erase.'
      : 'Drag on the simulation to add chemical; right- or shift-drag to erase.'}
    bind:value={settings.brushRadius}
  />
</Panel>

<style>
  .summary {
    margin: 10px 0 0;
    font-size: 0.8rem;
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
    font-size: 0.75rem;
    border-radius: 999px;
  }
  .guide {
    margin-top: 12px;
    padding: 10px 12px;
    border-radius: 8px;
    background: var(--surface-2);
    border-left: 3px solid var(--accent);
    font-size: 0.8rem;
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
    font-size: 0.68rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--accent);
  }
  .tag {
    margin-left: 6px;
    padding: 1px 6px;
    border-radius: 999px;
    border: 1px solid var(--border);
    font-size: 0.65rem;
    font-weight: 400;
    color: var(--muted);
  }
  .chip.active {
    border-color: var(--accent);
    color: var(--accent);
  }
  .field + .field {
    margin-top: 12px;
  }
  .field-label {
    display: block;
    margin-bottom: 6px;
    font-size: 0.85rem;
  }
  .field + :global(.slider) {
    margin-top: 12px;
  }
  .ratio {
    margin: 8px 0 12px;
    font-size: 0.78rem;
    color: var(--muted);
  }
  .ratio span {
    font-family: var(--mono);
    color: var(--text);
  }
  .swatches {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 6px;
  }
  .swatches button {
    height: 22px;
    padding: 0;
    border-radius: 5px;
    border: 2px solid transparent;
    /* Start the gradient under the border, or it repeats there as a stray stripe. */
    background-origin: border-box;
    cursor: pointer;
  }
  .swatches button.active {
    border-color: var(--text);
  }
  .swatches button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--muted);
    font-size: 0.72rem;
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .link:hover {
    color: var(--text);
    background: none;
  }
</style>
