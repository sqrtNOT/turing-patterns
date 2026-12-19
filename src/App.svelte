<script lang="ts">
  import Explainer from './content/Explainer.svelte';
  import { decodeSettings, encodeSettings } from './settings';
  import { resetSimulation, runtime, settings } from './state.svelte';
  import ControlPanel from './ui/ControlPanel.svelte';
  import DispersionPlot from './ui/DispersionPlot.svelte';
  import MathPanel from './ui/MathPanel.svelte';
  import SelfTest from './ui/SelfTest.svelte';
  import SimCanvas from './ui/SimCanvas.svelte';
  import Toolbar from './ui/Toolbar.svelte';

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

<svelte:window {onkeydown} {onhashchange} />

<div class="app">
  <header class="masthead">
    <div class="brand">
      <img src="./favicon.svg" alt="" width="32" height="32" />
      <div>
        <h1>Turing Patterns</h1>
        <p>Reaction–diffusion on the GPU, with the mathematics alongside.</p>
      </div>
    </div>
    <a href="#learn">How it works ↓</a>
  </header>

  <main class="workspace">
    <section class="stage" aria-label="Simulation">
      <Toolbar />
      <div class="stage-body">
        <div class="viewer">
          {#if settings.dimension === '3d'}
            {#await loadVolumeCanvas() then { default: VolumeCanvas }}
              <VolumeCanvas />
            {/await}
            <p class="hint">
              Drag to rotate · scroll to zoom · <kbd>Shift</kbd>-drag to add chemical · <kbd>Alt</kbd>- or right-drag
              to erase · double-click to reset the view · <kbd>Space</kbd> play/pause · <kbd>R</kbd> reset
            </p>
          {:else}
            <SimCanvas />
            <p class="hint">
              Drag to add chemical · right-drag or <kbd>Shift</kbd> to erase · <kbd>Space</kbd> play/pause ·
              <kbd>R</kbd> reset · <kbd>.</kbd> step
            </p>
          {/if}
        </div>
        <div class="analysis">
          <DispersionPlot />
          <MathPanel />
        </div>
      </div>
    </section>
    <aside class="sidebar" aria-label="Controls">
      <ControlPanel />
    </aside>
  </main>

  <Explainer />

  <footer>
    <SelfTest />
    <p>Built with TypeScript, Svelte and raw WebGL2.</p>
  </footer>
</div>

<style>
  .app {
    max-width: 1440px;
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
    font-size: 0.85rem;
    color: var(--muted);
  }
  .masthead a {
    color: var(--muted);
    font-size: 0.85rem;
    text-decoration: none;
  }
  .masthead a:hover {
    color: var(--text);
  }
  .workspace {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 340px;
    gap: 20px;
    align-items: start;
  }
  .stage {
    min-width: 0;
  }
  .hint {
    margin: 8px 0 0;
    font-size: 0.75rem;
    color: var(--muted);
  }
  .analysis {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
    gap: 16px;
    margin-top: 16px;
    align-items: start;
  }
  /* On wide screens keep the canvas within the viewport and put the analysis beside it. */
  @media (min-width: 1280px) {
    .stage-body {
      display: grid;
      grid-template-columns: minmax(0, calc(100vh - 150px)) minmax(320px, 1fr);
      gap: 16px;
      align-items: start;
    }
    .analysis {
      grid-template-columns: 1fr;
      margin-top: 0;
    }
  }
  .sidebar {
    display: grid;
    gap: 12px;
    position: sticky;
    top: 16px;
    max-height: calc(100vh - 32px);
    overflow-y: auto;
    padding-right: 4px;
    scrollbar-width: thin;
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
    font-size: 0.8rem;
  }
  footer p {
    margin: 0;
  }
  @media (max-width: 900px) {
    .workspace {
      grid-template-columns: 1fr;
    }
    .sidebar {
      position: static;
      max-height: none;
      overflow: visible;
    }
  }
</style>
