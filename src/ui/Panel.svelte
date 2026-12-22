<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    title: string;
    children: Snippet;
    actions?: Snippet;
    /** One plain sentence saying what the panel is for, shown under the title. */
    blurb?: string;
    /** Folds the panel away behind its title until it is opened. */
    collapsible?: boolean;
    open?: boolean;
  }
  let { title, children, actions, blurb, collapsible = false, open = $bindable(false) }: Props = $props();
</script>

{#if collapsible}
  <details class="panel" bind:open>
    <summary>
      <span class="title">
        <h2>{title}</h2>
        {#if blurb}<span class="blurb">{blurb}</span>{/if}
      </span>
      <span class="chevron" aria-hidden="true"></span>
    </summary>
    <div class="body">{@render children()}</div>
  </details>
{:else}
  <section class="panel">
    <header>
      <span class="title">
        <h2>{title}</h2>
        {#if blurb}<span class="blurb">{blurb}</span>{/if}
      </span>
      {@render actions?.()}
    </header>
    {@render children()}
  </section>
{/if}

<style>
  .panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 16px 18px 18px;
  }
  header,
  summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  header {
    margin-bottom: 12px;
  }
  .title {
    display: grid;
    gap: 2px;
  }
  h2 {
    margin: 0;
    font-size: 0.95rem;
    font-weight: 600;
    color: var(--text);
  }
  .blurb {
    font-size: 0.85rem;
    color: var(--muted);
  }
  details.panel {
    padding: 0;
  }
  summary {
    padding: 14px 18px;
    list-style: none;
    cursor: pointer;
    border-radius: var(--radius);
  }
  summary::-webkit-details-marker {
    display: none;
  }
  summary:hover h2 {
    color: var(--accent);
  }
  summary:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .chevron {
    flex: none;
    width: 8px;
    height: 8px;
    margin-right: 4px;
    border-right: 2px solid var(--muted);
    border-bottom: 2px solid var(--muted);
    transform: rotate(45deg);
    transition: transform 150ms;
  }
  details[open] .chevron {
    transform: rotate(-135deg);
  }
  .body {
    padding: 2px 18px 18px;
  }
</style>
