<script lang="ts">
  import { closeTour, goTo, tour, TOUR } from './tour.svelte';

  const index = $derived(tour.step ?? -1);
  const step = $derived(index >= 0 ? TOUR[index] : null);
  const last = $derived(index === TOUR.length - 1);
  const done = $derived(step?.task?.done() ?? true);
</script>

{#if tour.step === -1}
  <section class="tour" aria-label="Tour">
    <p class="title">New here?</p>
    <p>A one-minute tour: grow a pattern, break it, then put it on a cat.</p>
    <div class="buttons">
      <button class="primary" onclick={() => goTo(0)}>Start the tour</button>
      <button onclick={closeTour}>No thanks</button>
    </div>
  </section>
{:else if step}
  <section class="tour active" aria-label="Tour" aria-live="polite">
    <header>
      <span class="count">Tour · {index + 1} of {TOUR.length}</span>
      <button class="close" aria-label="Close the tour" onclick={closeTour}>×</button>
    </header>
    <p class="title">{step.title}</p>
    <p>{step.text}</p>
    {#if step.task}
      <p class="task" class:done>
        <span class="box" aria-hidden="true">{done ? '✓' : ''}</span>
        {step.task.label}
      </p>
    {/if}
    <div class="buttons">
      {#if index > 0}<button onclick={() => goTo(index - 1)}>Back</button>{/if}
      {#if last}
        <button class="primary" onclick={closeTour}>Finish</button>
      {:else}
        <button class:primary={done} onclick={() => goTo(index + 1)}>Next</button>
      {/if}
    </div>
  </section>
{/if}

<style>
  .tour {
    padding: 14px 16px 16px;
    border-radius: var(--radius);
    border: 1px solid var(--accent);
    background: color-mix(in srgb, var(--accent) 8%, var(--surface));
    font-size: 0.9rem;
    line-height: 1.5;
  }
  /* Stays in sight while its steps send the reader down the panels. */
  .active {
    position: sticky;
    top: 16px;
    z-index: 1;
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.45);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .count {
    font-size: 0.8rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--accent);
  }
  .close {
    padding: 0 6px;
    border: 0;
    background: none;
    font-size: 1.2rem;
    line-height: 1;
    color: var(--muted);
  }
  .close:hover {
    color: var(--text);
    background: none;
  }
  p {
    margin: 6px 0 0;
    color: #c4c9d4;
  }
  .title {
    margin-top: 4px;
    font-weight: 600;
    color: var(--text);
  }
  .task {
    display: flex;
    gap: 8px;
    align-items: baseline;
    color: var(--text);
  }
  .box {
    flex: none;
    display: inline-grid;
    place-items: center;
    width: 1.1em;
    height: 1.1em;
    border: 1px solid var(--muted);
    border-radius: 4px;
    font-size: 0.8rem;
    transform: translateY(0.15em);
  }
  .task.done .box {
    border-color: var(--accent);
    color: var(--accent);
  }
  .buttons {
    display: flex;
    gap: 8px;
    margin-top: 12px;
  }
</style>
