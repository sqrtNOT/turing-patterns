<script lang="ts">
  import { patternOutgrowsUniform, type Regime } from '../analysis/linearStability';
  import { live } from '../live.svelte';
  import { settings } from '../state.svelte';
  import Katex from './Katex.svelte';
  import Panel from './Panel.svelte';

  const n = (x: number) => (Math.abs(x) < 1e-3 && x !== 0 ? x.toExponential(2) : x.toFixed(4));

  const VERDICTS: Record<Regime, { title: string; body: string }> = {
    turing: {
      title: 'Turing unstable',
      body: 'The uniform state is stable on its own, but diffusion destabilises a band of wavelengths. Patterns grow out of noise.',
    },
    stable: {
      title: 'Linearly stable',
      body: 'Every small perturbation decays. Any pattern you see is sustained by large seeds (a nonlinear effect), not by a Turing instability.',
    },
    oscillatory: {
      title: 'Oscillatory (Hopf) instability',
      body: 'The uniform state is unstable even without diffusion (tr J > 0), and no wavelength grows faster than the whole field moving together, so expect oscillations rather than a still pattern.',
    },
    saddle: {
      title: 'Saddle',
      body: 'The uniform state is unstable even without diffusion (det J < 0).',
    },
  };

  const PATTERN_WINS = {
    title: 'Oscillatory (Hopf), but patterns grow faster',
    body: 'The uniform state is unstable even without diffusion (tr J > 0). But with diffusion, the peak in the dispersion plot grows faster than the uniform state does, so a still pattern usually wins, perhaps after a wobble.',
  };

  const verdict = $derived.by(() => {
    const J = live.jacobian;
    if (!J || !live.turing) return null;
    const { regime } = live.turing;
    return regime === 'oscillatory' && patternOutgrowsUniform(J, settings.Du, settings.Dv)
      ? PATTERN_WINS
      : VERDICTS[regime];
  });

  const conditions = $derived.by(() => {
    const t = live.turing;
    if (!t) return [];
    const { Du, Dv } = settings;
    const [a, b] = live.model.species;
    return [
      { tex: String.raw`\operatorname{tr} J < 0`, value: n(t.trace), ok: t.conditions.traceNegative },
      { tex: String.raw`\det J > 0`, value: n(t.det), ok: t.conditions.detPositive },
      { tex: String.raw`\beta = D_${b} J_{11} + D_${a} J_{22} > 0`, value: n(t.h), ok: t.conditions.hPositive },
      {
        tex: String.raw`\beta^2 > 4 D_${a} D_${b} \det J`,
        value: `${n(t.h * t.h)} vs ${n(4 * Du * Dv * t.det)}`,
        ok: t.conditions.discriminantPositive,
      },
    ];
  });

  const jacobianTex = $derived.by(() => {
    const J = live.jacobian;
    if (!J) return '';
    return String.raw`J = \begin{pmatrix} ${n(J[0])} & ${n(J[1])} \\ ${n(J[2])} & ${n(J[3])} \end{pmatrix}`;
  });
</script>

<Panel title="The math, live" blurb="Steady state, Jacobian and the Turing conditions, as you drag." collapsible>
  {#each live.model.equations as eq, i (i)}
    <Katex tex={eq} display />
  {/each}

  {#if live.steadyState && live.turing && verdict}
    {@const [us, vs] = live.steadyState}
    <p class="label">Uniform steady state and its Jacobian</p>
    <Katex tex={String.raw`(${live.model.species[0]}^*, ${live.model.species[1]}^*) = (${n(us)},\ ${n(vs)})`} display />
    <Katex tex={jacobianTex} display />

    <p class="label">Turing conditions</p>
    <ul class="conditions">
      {#each conditions as c (c.tex)}
        <li class:ok={c.ok}>
          <span class="mark" aria-label={c.ok ? 'satisfied' : 'not satisfied'}>{c.ok ? '✓' : '✗'}</span>
          <Katex tex={c.tex} />
          <span class="value">{c.value}</span>
        </li>
      {/each}
    </ul>

    <div class="verdict" data-regime={live.turing.regime}>
      <strong>{verdict.title}.</strong>
      {verdict.body}
    </div>
  {:else}
    <div class="verdict">
      <strong>No interior steady state.</strong> Linear theory has nothing to analyse here.
    </div>
  {/if}
</Panel>

<style>
  .label {
    margin: 14px 0 0;
    font-size: 0.85rem;
    color: var(--muted);
  }
  .conditions {
    list-style: none;
    margin: 6px 0 0;
    padding: 0;
    display: grid;
    gap: 4px;
    font-size: 0.95rem;
  }
  .conditions li {
    display: grid;
    grid-template-columns: 1.2em 1fr auto;
    align-items: baseline;
    gap: 6px;
    color: var(--muted);
  }
  .conditions li.ok {
    color: var(--text);
  }
  .mark {
    color: var(--danger);
  }
  li.ok .mark {
    color: var(--accent);
  }
  .value {
    font-family: var(--mono);
    font-size: 0.8rem;
    color: var(--muted);
  }
  .verdict {
    margin-top: 12px;
    padding: 10px 12px;
    border-radius: 8px;
    background: var(--surface-2);
    border-left: 3px solid var(--muted);
    font-size: 0.9rem;
    line-height: 1.5;
    color: var(--muted);
  }
  .verdict strong {
    color: var(--text);
  }
  .verdict[data-regime='turing'] {
    border-left-color: var(--accent);
  }
  .verdict[data-regime='oscillatory'] {
    border-left-color: var(--warn);
  }
  .verdict[data-regime='saddle'] {
    border-left-color: var(--danger);
  }
</style>
