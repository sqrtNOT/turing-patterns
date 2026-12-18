<script lang="ts">
  import { resetSimulation, runtime, settings } from '../state.svelte';

  let copied = $state(false);

  async function share() {
    await navigator.clipboard.writeText(location.href);
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }
</script>

<div class="toolbar">
  <div class="group">
    <button class="primary" onclick={() => (runtime.running = !runtime.running)} aria-keyshortcuts="Space">
      {runtime.running ? 'Pause' : 'Play'}
    </button>
    <button onclick={() => runtime.stepRequests++} disabled={runtime.running} aria-keyshortcuts=".">Step</button>
    <button onclick={resetSimulation} aria-keyshortcuts="R">Reset</button>
  </div>
  <dl class="stats" aria-live="off">
    <div><dt>steps</dt><dd>{runtime.steps.toLocaleString()}</dd></div>
    <div><dt>t</dt><dd>{(runtime.steps * settings.dt).toFixed(0)}</dd></div>
    <div><dt>fps</dt><dd>{runtime.fps}</dd></div>
  </dl>
  <div class="group">
    <button onclick={() => runtime.snapshotRequests++} title="Download the current frame as PNG">Snapshot</button>
    <button onclick={share} title="Copy a link to these exact settings">{copied ? 'Copied ✓' : 'Share'}</button>
  </div>
</div>

<style>
  .toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    margin-bottom: 10px;
  }
  .group {
    display: flex;
    gap: 6px;
  }
  .stats {
    display: flex;
    gap: 16px;
    margin: 0;
    font-family: var(--mono);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }
  .stats div {
    display: flex;
    gap: 6px;
  }
  .stats dt {
    color: var(--muted);
  }
  .stats dd {
    margin: 0;
    min-width: 3ch;
  }
</style>
