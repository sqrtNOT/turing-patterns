<script lang="ts">
  import { resetSimulation, runtime, settings } from '../state.svelte';
  import { canRecord } from './recorder';
  import { pointAt } from './spotlight.svelte';

  let copied = $state(false);

  /** Seconds since recording started, for the button's clock. */
  let elapsed = $state(0);
  $effect(() => {
    if (!runtime.recording) return;
    const since = performance.now();
    elapsed = 0;
    const timer = setInterval(() => (elapsed = Math.floor((performance.now() - since) / 1000)), 250);
    return () => clearInterval(timer);
  });
  const clock = $derived(`${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`);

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
    <button
      aria-pressed={runtime.slowMotion}
      class:on={runtime.slowMotion}
      onclick={() => (runtime.slowMotion = !runtime.slowMotion)}
      title="Run at an eighth of the speed, to watch the pattern move"
    >
      Slow
    </button>
  </div>
  <dl class="stats" aria-live="off">
    <div><dt>steps</dt><dd>{runtime.steps.toLocaleString()}</dd></div>
    <div><dt>t</dt><dd>{(runtime.steps * settings.dt).toFixed(0)}</dd></div>
    <div><dt>fps</dt><dd>{runtime.fps}</dd></div>
    {#if runtime.eased}
      <button
        class="eased"
        title="Running at reduced speed or detail to stay smooth on this device. Click to change the grid size."
        onclick={() => pointAt(['volumeSize'])}>reduced</button
      >
    {/if}
  </dl>
  <div class="group">
    {#if canRecord}
      <button
        class="icon"
        class:recording={runtime.recording}
        aria-pressed={runtime.recording}
        aria-label={runtime.recording ? `Stop recording (${clock})` : 'Record video'}
        title={runtime.recording ? 'Stop and download the video' : 'Record the simulation as a video'}
        onclick={() => (runtime.recording = !runtime.recording)}
      >
        {#if runtime.recording}
          <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="4" width="8" height="8" rx="1" /></svg>
          <span class="clock">{clock}</span>
        {:else}
          <svg viewBox="0 0 16 16" aria-hidden="true"><circle class="ring" cx="8" cy="8" r="6" /><circle cx="8" cy="8" r="3" /></svg>
        {/if}
      </button>
    {/if}
    <button
      class="icon"
      aria-label="Snapshot"
      title="Download the current frame as PNG"
      onclick={() => runtime.snapshotRequests++}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true" class="line">
        <path d="M2 5.5h2.5L6 3.5h4l1.5 2H14v7H2z" />
        <circle cx="8" cy="9" r="2.3" />
      </svg>
    </button>
    <button
      class="icon"
      aria-label={copied ? 'Link copied' : 'Share'}
      title="Copy a link to these exact settings"
      onclick={share}
    >
      {#if copied}
        <svg viewBox="0 0 16 16" aria-hidden="true" class="line"><path d="M3 8.5l3 3 7-7" /></svg>
      {:else}
        <svg viewBox="0 0 16 16" aria-hidden="true" class="line">
          <path d="M6.5 9.5l3-3M7 4.5l1-1a2.8 2.8 0 0 1 4 4l-1 1M9 11.5l-1 1a2.8 2.8 0 0 1-4-4l1-1" />
        </svg>
      {/if}
    </button>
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
  .group button {
    padding: 6px 10px;
  }
  .on {
    border-color: var(--accent);
    color: var(--accent);
  }
  .group .icon {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 8px;
  }
  .icon svg {
    width: 16px;
    height: 16px;
    fill: currentColor;
  }
  .icon svg.line,
  .icon .ring {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.4;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .recording {
    border-color: var(--danger);
    color: var(--danger);
  }
  .clock {
    font-family: var(--mono);
    font-size: 0.85rem;
    font-variant-numeric: tabular-nums;
  }
  .stats {
    display: flex;
    gap: 12px;
    margin: 0;
    font-family: var(--mono);
    font-size: 0.85rem;
    font-variant-numeric: tabular-nums;
  }
  .stats div {
    display: flex;
    gap: 6px;
  }
  .eased {
    padding: 0;
    border: 0;
    background: none;
    color: var(--warn);
    font: inherit;
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .stats dt {
    color: var(--muted);
  }
  .stats dd {
    margin: 0;
    min-width: 3ch;
  }
</style>
