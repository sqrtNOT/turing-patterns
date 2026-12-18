<script lang="ts">
  import katex from 'katex';

  let { tex, display = false }: { tex: string; display?: boolean } = $props();

  const html = $derived(katex.renderToString(tex, { displayMode: display, throwOnError: false }));
</script>

{#if display}
  <div class="math-display">{@html html}</div>
{:else}
  <span class="math-inline">{@html html}</span>
{/if}

<style>
  .math-display {
    overflow-x: auto;
    overflow-y: hidden;
  }
  .math-display :global(.katex-display) {
    margin: 0.4em 0;
  }
</style>
