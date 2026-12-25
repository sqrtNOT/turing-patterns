<script lang="ts" module>
  import { runtime } from '../state.svelte';

  /**
   * Keeps a canvas's drawing buffer matched to its size on screen. `density` is
   * how many of its pixels to draw per CSS pixel. Returns a cleanup function.
   */
  export function fitCanvas(
    canvas: HTMLCanvasElement,
    density = Math.min(window.devicePixelRatio || 1, 2),
  ): () => void {
    const observer = new ResizeObserver(([entry]) => {
      const box = entry.contentBoxSize[0];
      canvas.width = Math.round(box.inlineSize * density);
      canvas.height = Math.round(box.blockSize * density);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }

  /**
   * Mirrors the canvas's WebGL context being lost and restored into
   * `runtime.contextLost`. Everything on the GPU dies with the context, so the
   * views drop their simulator on loss and build a new one on return.
   * Returns a cleanup function.
   */
  export function watchContext(canvas: HTMLCanvasElement): () => void {
    const onlost = (e: Event) => {
      e.preventDefault(); // without this the browser never gives the context back
      runtime.contextLost = true;
    };
    const onrestored = () => {
      runtime.error = null;
      runtime.contextLost = false;
    };
    canvas.addEventListener('webglcontextlost', onlost);
    canvas.addEventListener('webglcontextrestored', onrestored);
    return () => {
      canvas.removeEventListener('webglcontextlost', onlost);
      canvas.removeEventListener('webglcontextrestored', onrestored);
      runtime.contextLost = false;
    };
  }
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import BlowupNotice from './BlowupNotice.svelte';

  /** The square frame around a simulation view, with its overlays. */
  let { children }: { children: Snippet } = $props();
</script>

<div class="frame">
  {@render children()}
  {#if runtime.contextLost}
    <div class="error" role="alert">
      <strong>The graphics card stopped responding to this page.</strong>
      <p>The simulation restarts from fresh noise or seeds as soon as the browser gives it back.</p>
      <p>If nothing happens, reload the page. A smaller grid or fewer steps per frame is easier on the card.</p>
      <p><button onclick={() => location.reload()}>Reload</button></p>
    </div>
  {:else if runtime.blowup}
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
    background: var(--surface);
  }
  .error strong {
    color: var(--text);
  }
  .error p {
    margin: 0;
  }
</style>
