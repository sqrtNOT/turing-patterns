<script lang="ts">
  import { COLORMAP_IDS, colormapCss } from '../gpu/colormaps';
  import { live } from '../live.svelte';
  import { COMMON_PARAMS } from '../models';
  import { GRID_SIZES, VOLUME_SIZES } from '../settings';
  import { runtime, settings } from '../state.svelte';
  import Panel from './Panel.svelte';
  import Segmented from './Segmented.svelte';
  import Slider from './Slider.svelte';
  import { panels, spot } from './spotlight.svelte';

  const { dt, stepsPerFrame } = COMMON_PARAMS;
  const species = $derived(live.model.species);
  const dtWarning = $derived(
    settings.dt > live.dtLimit
      ? `Above the diffusion stability limit Δt < ${live.dtLimit.toFixed(2)} for the ${live.stencil} stencil. Expect it to blow up.`
      : null,
  );
</script>

<Panel title="Simulation" blurb="Speed, time step and how space is discretised." collapsible bind:open={panels.simulation}>
  <Slider {...stepsPerFrame} bind:value={settings.stepsPerFrame} />
  <Slider {...dt} warning={dtWarning} control="dt" bind:value={settings.dt} />
  {#if settings.dimension === '2d'}
    <div class="field" {@attach spot('stencil')}>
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
  {:else}
    <div class="field" {@attach spot('volumeSize')}>
      <span class="field-label">Grid</span>
      <Segmented
        label="Voxels per side"
        options={VOLUME_SIZES.map((n) => ({ value: n, label: `${n}³` }))}
        bind:value={settings.volumeSize}
      />
      {#if runtime.eased}
        <p class="eased">Running at reduced speed or detail to stay smooth on this device. Fewer voxels helps most.</p>
      {/if}
    </div>
  {/if}
</Panel>

<Panel title="Display" blurb="Colours, which chemical to show, brush size." collapsible bind:open={panels.display}>
  <div class="field" {@attach spot('channel')}>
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
  {#if settings.dimension === '2d' || settings.look === 'solid'}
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
  {/if}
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
  .field {
    margin-top: 14px;
  }
  .eased {
    margin: 6px 0 0;
    font-size: 0.85rem;
    line-height: 1.5;
    color: var(--muted);
  }
  .field-label {
    display: block;
    margin-bottom: 6px;
    font-size: 0.95rem;
  }
  .field + :global(.slider) {
    margin-top: 12px;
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
</style>
