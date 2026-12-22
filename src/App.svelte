<script lang="ts">
  import Explainer from './content/Explainer.svelte';
  import { decodeSettings, encodeSettings } from './settings';
  import { coarsePointer, resetSimulation, runtime, settings, touchTools } from './state.svelte';
  import ControlPanel from './ui/ControlPanel.svelte';
  import DispersionPlot from './ui/DispersionPlot.svelte';
  import MathPanel from './ui/MathPanel.svelte';
  import ParameterMap from './ui/ParameterMap.svelte';
  import SelfTest from './ui/SelfTest.svelte';
  import Segmented from './ui/Segmented.svelte';
  import SettingsPanels from './ui/SettingsPanels.svelte';
  import SimCanvas from './ui/SimCanvas.svelte';
  import { openMesh } from './ui/meshUpload.svelte';
  import Toolbar from './ui/Toolbar.svelte';
  import Tour from './ui/Tour.svelte';
  import { goTo } from './ui/tour.svelte';

  // The 3D view, and the cat mesh it bundles, load the first time they're needed.
  const loadVolumeCanvas = () => import('./ui/VolumeCanvas.svelte');

  // Mirror the settings into the URL so every configuration is a shareable link.
  $effect(() => {
    const hash = `#${encodeSettings($state.snapshot(settings))}`;
    const timer = setTimeout(() => history.replaceState(null, '', hash), 200);
    return () => clearTimeout(timer);
  });

  function onhashchange() {
    const next = decodeSettings(location.hash);
    if (next) {
      Object.assign(settings, next);
      resetSimulation();
    }
  }

  /** True while a file is dragged over the view: dropping a 3D model runs the simulation inside it. */
  let dropping = $state(false);
  const carriesFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;

  function ondragenter(e: DragEvent) {
    if (carriesFiles(e)) dropping = true;
  }

  function ondrop(e: DragEvent) {
    e.preventDefault();
    dropping = false;
    const file = e.dataTransfer?.files[0];
    if (file) void openMesh(file);
  }

  function onkeydown(e: KeyboardEvent) {
    const target = e.target as HTMLElement | null;
    if (e.metaKey || e.ctrlKey || e.altKey || target?.closest('input, select, textarea, button')) return;
    if (e.key === ' ') {
      e.preventDefault();
      runtime.running = !runtime.running;
    } else if (e.key === 'r' || e.key === 'R') {
      resetSimulation();
    } else if (e.key === '.' && !runtime.running) {
      runtime.stepRequests++;
    }
  }
</script>

<!-- A file dropped beside the view must not make the browser navigate away to it. -->
<svelte:window
  {onkeydown}
  {onhashchange}
  ondragover={(e) => carriesFiles(e) && e.preventDefault()}
  ondrop={(e) => carriesFiles(e) && e.preventDefault()}
/>

<div class="app">
  <header class="masthead">
    <div class="brand">
      <img src="./favicon.svg" alt="" width="32" height="32" />
      <div>
        <h1>Turing Patterns</h1>
        <p>Reaction–diffusion on the GPU, with the mathematics alongside.</p>
      </div>
    </div>
    <nav>
      <button class="link" onclick={() => goTo(0)}>Take the tour</button>
      <a href="#learn">How it works ↓</a>
    </nav>
  </header>

  <main class="workspace">
    <section class="stage" aria-label="Simulation" {ondragenter}>
      <Toolbar />
      {#if settings.dimension === '3d'}
        {#await loadVolumeCanvas() then { default: VolumeCanvas }}
          <VolumeCanvas />
        {/await}
        {#if coarsePointer}
          <div class="touch-tools">
            <Segmented
              label="What dragging does"
              options={[
                { value: 'rotate', label: 'Rotate' },
                { value: 'add', label: 'Add' },
                { value: 'erase', label: 'Erase' },
              ]}
              bind:value={touchTools.volume}
            />
            <p class="hint">Drag to {touchTools.volume === 'rotate' ? 'rotate the shape' : touchTools.volume === 'add' ? 'add chemical' : 'erase'}</p>
          </div>
        {:else}
          <p class="hint">
            Drag to rotate · scroll to zoom · <kbd>Shift</kbd>-drag to add chemical · <kbd>Alt</kbd>- or right-drag to
            erase · double-click to reset the view · drop a 3D model file to use it · <kbd>Space</kbd> play/pause ·
            <kbd>R</kbd> reset
          </p>
        {/if}
      {:else}
        <SimCanvas />
        {#if coarsePointer}
          <div class="touch-tools">
            <Segmented
              label="What dragging does"
              options={[
                { value: 'add', label: 'Add chemical' },
                { value: 'erase', label: 'Erase' },
              ]}
              bind:value={touchTools.plane}
            />
          </div>
        {:else}
          <p class="hint">
            Drag to add chemical · right-drag or <kbd>Shift</kbd> to erase · <kbd>Space</kbd> play/pause ·
            <kbd>R</kbd> reset · <kbd>.</kbd> step
          </p>
        {/if}
      {/if}
      {#if dropping}
        <div
          class="drop"
          role="region"
          aria-label="Drop a 3D model"
          ondragover={(e) => e.preventDefault()}
          ondragleave={() => (dropping = false)}
          {ondrop}
        >
          <p>Drop a 3D model to run the pattern inside it</p>
          <p class="formats">OBJ · STL · PLY · glTF</p>
        </div>
      {/if}
    </section>
    <div class="panels">
      <aside class="column" aria-label="Controls">
        <Tour />
        <ControlPanel />
        <SettingsPanels />
      </aside>
      <section class="column" aria-label="Analysis">
        <DispersionPlot />
        <ParameterMap />
        <MathPanel />
      </section>
    </div>
  </main>

  <Explainer />

  <footer>
    <SelfTest />
    <p>
      <a href="https://sqrtnot.github.io/">sqrtNOT</a> ·
      <a href="https://github.com/sqrtNOT/turing-patterns">source</a> · built with TypeScript, Svelte and raw WebGL2
    </p>
  </footer>
</div>

<style>
  .app {
    max-width: 2200px;
    margin: 0 auto;
    padding: 20px 24px 48px;
  }
  .masthead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 20px;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .brand img {
    border-radius: 8px;
  }
  h1 {
    margin: 0;
    font-size: 1.25rem;
    letter-spacing: -0.01em;
  }
  .brand p {
    margin: 2px 0 0;
    font-size: 0.95rem;
    color: var(--muted);
  }
  .masthead nav {
    display: flex;
    gap: 20px;
    align-items: baseline;
  }
  .masthead .link {
    padding: 0;
    border: 0;
    background: none;
  }
  .masthead a,
  .masthead .link {
    color: var(--muted);
    font-size: 0.95rem;
    text-decoration: none;
  }
  .masthead a:hover,
  .masthead .link:hover {
    color: var(--text);
    background: none;
  }
  /*
   * The canvas stays in view, as large as the window's height allows, while
   * the panels beside it scroll with the page: in two columns where there is
   * room, else one.
   */
  .workspace {
    --canvas: calc(100vh - 175px);
    display: grid;
    grid-template-columns: minmax(0, var(--canvas)) minmax(320px, 1fr);
    gap: 20px;
    align-items: start;
  }
  .stage {
    position: sticky;
    top: 16px;
    min-width: 0;
  }
  .touch-tools {
    margin-top: 8px;
  }
  .drop {
    position: absolute;
    inset: 0;
    z-index: 2;
    display: grid;
    place-content: center;
    gap: 4px;
    border: 2px dashed var(--accent);
    border-radius: var(--radius);
    background: color-mix(in srgb, var(--bg) 85%, transparent);
    text-align: center;
  }
  .drop p {
    margin: 0;
    font-size: 1.1rem;
    pointer-events: none;
  }
  .drop .formats {
    font-size: 0.9rem;
    color: var(--muted);
  }
  .hint {
    margin: 8px 0 0;
    font-size: 0.85rem;
    color: var(--muted);
  }
  .panels {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
    gap: 12px;
    align-items: start;
  }
  .column {
    display: grid;
    gap: 12px;
    min-width: 0;
  }
  footer {
    margin-top: 72px;
    padding-top: 20px;
    border-top: 1px solid var(--border);
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 12px;
    color: var(--muted);
    font-size: 0.9rem;
  }
  footer p {
    margin: 0;
  }
  @media (max-width: 900px) {
    .workspace {
      grid-template-columns: 1fr;
    }
    .stage {
      position: static;
    }
  }
</style>
