<script lang="ts">
  import { BUILTIN_SHAPES, SHAPE_LABELS, type ShapeId } from '../sim/shapes';
  import { runtime, selectDimension, settings, showCat, uploads } from '../state.svelte';
  import Panel from './Panel.svelte';
  import Segmented from './Segmented.svelte';
  import { MESH_ACCEPT, meshFile, openMesh } from './meshUpload.svelte';
  import Slider from './Slider.svelte';

  const shapes = $derived<{ value: ShapeId; label: string; disabled?: boolean }[]>([
    ...BUILTIN_SHAPES.map((value) => ({ value, label: SHAPE_LABELS[value] })),
    { value: 'mesh', label: SHAPE_LABELS.mesh, disabled: !uploads.mesh },
  ]);

  function onpick(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = ''; // so choosing the same file again still fires
    if (file) void openMesh(file);
  }

  const fillPercent = $derived(runtime.domainFill === null ? null : Math.round(runtime.domainFill * 100));
</script>

<Panel title="Space" blurb="A flat sheet, or the inside of a 3D shape.">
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
        accept={MESH_ACCEPT}
        class="visually-hidden"
        onchange={(e) => onpick(e.currentTarget)}
      />
      <label for="mesh-upload" class="button">{meshFile.loading ? 'Reading…' : 'Open your own 3D model…'}</label>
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
      <p class="note">OBJ, STL, PLY or glTF (.glb), or drop the file on the view. It stays in this browser.</p>
    </div>

    <div class="field">
      <span class="field-label">View</span>
      <Segmented
        label="View"
        options={[
          { value: 'glass', label: 'See-through', title: 'A glass lava lamp, with wax wherever the chemical is concentrated' },
          { value: 'solid', label: 'Opaque', title: 'Only the pattern on the surface, in the chosen colour map' },
        ]}
        bind:value={settings.look}
      />
    </div>
    <div class="field">
      <span class="field-label">Chemistry runs in</span>
      <Segmented
        label="Chemistry runs in"
        options={[
          { value: 'solid', label: 'The whole body' },
          { value: 'skin', label: 'Only the skin' },
        ]}
        bind:value={settings.filling}
      />
      <p>
        {#if settings.filling === 'skin'}
          The inside is empty, as for a real coat. Rings now need a thinner tail, under 1 / k₊ instead of 1.84 / k₊, so
          the cat's tail rings less cleanly.
        {:else}
          Blobs form all through the body. Real coat patterns form only in the skin.
        {/if}
      </p>
    </div>

    <Slider
      label="Cut away"
      tex="z"
      min={0}
      max={1}
      step={0.01}
      description="Slice the shape open to see inside."
      control="cut"
      bind:value={settings.cut}
    />
    <p class="tip">
      Shape matters: wide parts have room for spots, thin tails only for rings.
      <button class="link" onclick={showCat}>Show spots and rings on the cat</button>
    </p>
  {:else}
    <p class="tip">Or run it inside a solid: pick 3D, or drop your own 3D model file on the view.</p>
  {/if}
  {#if meshFile.error}<p class="error" role="alert">{meshFile.error}</p>{/if}
</Panel>

<style>
  .field {
    margin-top: 12px;
  }
  .field-label {
    display: block;
    margin-bottom: 6px;
    font-size: 0.95rem;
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
    font-size: 0.9rem;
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
    font-size: 0.85rem;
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
