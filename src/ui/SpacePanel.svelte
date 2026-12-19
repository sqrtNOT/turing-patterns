<script lang="ts">
  import { MeshError, parseMesh } from '../sim/mesh';
  import { BUILTIN_SHAPES, SHAPE_LABELS, type ShapeId } from '../sim/shapes';
  import { VOLUME_SIZES } from '../settings';
  import { runtime, selectDimension, selectModel, settings, uploads } from '../state.svelte';
  import Panel from './Panel.svelte';
  import Segmented from './Segmented.svelte';
  import Slider from './Slider.svelte';

  /** Large enough for detailed scans; anything bigger is unlikely to be a sensible upload. */
  const MAX_FILE_BYTES = 64 * 1024 * 1024;

  let uploadError: string | null = $state(null);
  let loading = $state(false);

  const shapes = $derived<{ value: ShapeId; label: string; disabled?: boolean }[]>([
    ...BUILTIN_SHAPES.map((value) => ({ value, label: SHAPE_LABELS[value] })),
    { value: 'mesh', label: SHAPE_LABELS.mesh, disabled: !uploads.mesh },
  ]);

  async function onupload(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = ''; // so choosing the same file again still fires
    if (!file) return;
    uploadError = null;
    if (file.size > MAX_FILE_BYTES) {
      uploadError = 'That file is over 64 MB. Try a simplified version of the mesh.';
      return;
    }
    loading = true;
    try {
      const triangles = parseMesh(file.name, await file.arrayBuffer());
      uploads.mesh = { name: file.name, triangles };
      settings.shape = 'mesh';
    } catch (e) {
      uploadError = e instanceof MeshError ? e.message : 'Could not read that file.';
    } finally {
      loading = false;
    }
  }

  /** Murray's demonstration: one set of parameters, spots on the body and rings on the tail. */
  function showCat() {
    selectModel('gierer-meinhardt');
    settings.shape = 'cat';
    settings.volumeSize = 128;
    settings.cut = 1;
    runtime.running = true;
  }

  const fillPercent = $derived(runtime.domainFill === null ? null : Math.round(runtime.domainFill * 100));
</script>

<Panel title="Space">
  <Segmented
    label="Dimension"
    options={[
      { value: '2d', label: '2D plane' },
      { value: '3d', label: '3D shape' },
    ]}
    value={settings.dimension}
    onchange={selectDimension}
  />

  {#if settings.dimension === '3d'}
    <div class="field">
      <span class="field-label">Shape</span>
      <Segmented label="Shape" options={shapes} bind:value={settings.shape} />
    </div>

    <div class="upload">
      <input
        id="mesh-upload"
        type="file"
        accept=".obj,.stl"
        class="visually-hidden"
        onchange={(e) => onupload(e.currentTarget)}
      />
      <label for="mesh-upload" class="button">{loading ? 'Reading…' : 'Upload a mesh (.obj, .stl)'}</label>
      {#if uploads.mesh}
        <p class="meta">
          <span class="name">{uploads.mesh.name}</span>
          {(uploads.mesh.triangles.length / 9).toLocaleString()} triangles
          {#if settings.shape === 'mesh' && fillPercent !== null}· fills {fillPercent}% of the grid{/if}
        </p>
        {#if settings.shape === 'mesh' && fillPercent === 0}
          <p class="error">
            This mesh encloses no volume. It may be a single open surface; closed (watertight) meshes work best.
          </p>
        {/if}
      {/if}
      {#if uploadError}<p class="error" role="alert">{uploadError}</p>{/if}
      <p class="note">Your mesh is processed in this browser and never uploaded anywhere.</p>
    </div>

    <div class="field">
      <span class="field-label">Grid</span>
      <Segmented
        label="Voxels per side"
        options={VOLUME_SIZES.map((n) => ({ value: n, label: `${n}³` }))}
        bind:value={settings.volumeSize}
      />
    </div>
    <Slider
      label="Cut away"
      tex="z"
      min={0}
      max={1}
      step={0.01}
      description="Slice the shape open to see the pattern inside. At 1 nothing is cut."
      bind:value={settings.cut}
    />
    <p class="tip">
      Patterns depend on size. Where the body is wide there is room for spots in every direction; where a tail's radius
      falls below about a fifth of a wavelength, nothing can grow around it and only rings fit.
      <button class="link" onclick={showCat}>Show spots and rings on the cat</button>
    </p>
  {/if}
</Panel>

<style>
  .field {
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
  .upload {
    margin-top: 12px;
  }
  .button {
    display: block;
    padding: 7px 10px;
    border-radius: 8px;
    border: 1px dashed var(--border);
    font-size: 0.8rem;
    text-align: center;
    cursor: pointer;
  }
  .button:hover {
    border-color: var(--accent);
    color: var(--accent);
  }
  input:focus-visible + .button {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  p {
    margin: 6px 0 0;
    font-size: 0.75rem;
    line-height: 1.5;
    color: var(--muted);
  }
  .name {
    color: var(--text);
    word-break: break-all;
  }
  .error {
    color: var(--warn);
  }
  .tip {
    margin-top: 12px;
  }
  .link {
    display: inline;
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent);
    font-size: inherit;
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .link:hover {
    background: none;
  }
</style>
