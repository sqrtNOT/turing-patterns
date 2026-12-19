<script lang="ts" module>
  /** Keeps a canvas's drawing buffer matched to its size on screen. Returns a cleanup function. */
  export function fitCanvas(canvas: HTMLCanvasElement): () => void {
    const observer = new ResizeObserver(([entry]) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const box = entry.contentBoxSize[0];
      canvas.width = Math.round(box.inlineSize * dpr);
      canvas.height = Math.round(box.blockSize * dpr);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { runtime } from '../state.svelte';
  import BlowupNotice from './BlowupNotice.svelte';

  /** The square frame around a simulation view, with its overlays. */
  let { children }: { children: Snippet } = $props();
</script>

<div class="frame">
  {@render children()}
  {#if runtime.blowup}
    <BlowupNotice />
  {/if}
  {#if runtime.error}
    <div class="error" role="alert">
      <strong>The simulation could not start.</strong>
      <p>{runtime.error}</p>
      <p>Try a recent version of Chrome, Edge, Firefox or Safari with hardware acceleration enabled.</p>
    </div>
  {/if}
</div>

<style>
  .frame {
    position: relative;
    aspect-ratio: 1;
    width: 100%;
    border-radius: var(--radius);
    overflow: hidden;
    background: var(--surface);
    border: 1px solid var(--border);
  }
  .frame :global(canvas) {
    display: block;
    width: 100%;
    height: 100%;
    touch-action: none;
  }
  .error {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    gap: 4px;
    padding: 24px;
    text-align: center;
    color: var(--muted);
  }
  .error strong {
    color: var(--text);
  }
  .error p {
    margin: 0;
  }
</style>
