<script lang="ts">
  import { runGpuSelfTest, runGpuSelfTest3D, type SelfTestResult } from '../gpu/selfTest';
  import { MODELS } from '../models';

  let results: SelfTestResult[] = $state([]);
  let error: string | null = $state(null);

  function run() {
    error = null;
    try {
      results = MODELS.flatMap((m) => [runGpuSelfTest(m.id), runGpuSelfTest3D(m.id), runGpuSelfTest3D(m.id, 'skin')]);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
</script>

<div class="selftest">
  <button onclick={run}>Verify GPU against CPU reference</button>
  {#if error}
    <span class="fail">{error}</span>
  {/if}
  {#each results as r (r.model)}
    <span class:pass={r.passed} class:fail={!r.passed}>
      {r.passed ? '✓' : '✗'}
      {r.model}: max |Δ| = {r.maxError.toExponential(1)} after {r.steps} steps ({r.format})
    </span>
  {/each}
</div>

<style>
  .selftest {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
    font-family: var(--mono);
    font-size: 0.85rem;
  }
  .pass {
    color: var(--accent);
  }
  .fail {
    color: var(--danger);
  }
</style>
