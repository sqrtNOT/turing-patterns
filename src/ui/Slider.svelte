<script lang="ts">
  import Katex from './Katex.svelte';
  import { spot } from './spotlight.svelte';

  interface Props {
    label: string;
    tex: string;
    min: number;
    max: number;
    step: number;
    value: number;
    description?: string;
    warning?: string | null;
    disabled?: boolean;
    /** The control's name, so a preset's guide can point at it. */
    control?: string;
  }
  let {
    label,
    tex,
    min,
    max,
    step,
    value = $bindable(),
    description = '',
    warning = null,
    disabled = false,
    control,
  }: Props = $props();

  const id = $props.id();
  const decimals = $derived(Math.max(0, -Math.floor(Math.log10(step))));
  const fill = $derived(`${(100 * (value - min)) / (max - min)}%`);
</script>

<div class="slider" class:disabled {@attach spot(control)}>
  <div class="head">
    <label for={id}>{label} <Katex {tex} /></label>
    <output for={id}>{value.toFixed(decimals)}</output>
  </div>
  <input
    {id}
    type="range"
    {min}
    {max}
    {step}
    {disabled}
    bind:value
    style:--fill={fill}
    aria-describedby={warning || description ? `${id}-hint` : undefined}
  />
  {#if warning}
    <p class="hint warn" id="{id}-hint">{warning}</p>
  {:else if description}
    <p class="hint" id="{id}-hint">{description}</p>
  {/if}
</div>

<style>
  .slider + :global(.slider) {
    margin-top: 12px;
  }
  .head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    font-size: 0.95rem;
  }
  label {
    color: var(--text);
  }
  label :global(.katex) {
    color: var(--muted);
    margin-left: 4px;
    font-size: 1em;
  }
  output {
    font-family: var(--mono);
    font-size: 0.9rem;
    color: var(--accent);
    font-variant-numeric: tabular-nums;
  }
  input {
    width: 100%;
    margin: 6px 0 0;
    appearance: none;
    height: 18px;
    background: transparent;
    cursor: pointer;
  }
  input::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: 2px;
    background: linear-gradient(90deg, var(--accent) var(--fill), var(--track) var(--fill));
  }
  input::-moz-range-track {
    height: 4px;
    border-radius: 2px;
    background: linear-gradient(90deg, var(--accent) var(--fill), var(--track) var(--fill));
  }
  input::-webkit-slider-thumb {
    appearance: none;
    width: 14px;
    height: 14px;
    margin-top: -5px;
    border-radius: 50%;
    background: var(--text);
    border: 2px solid var(--bg);
    box-shadow: 0 0 0 1px var(--accent);
  }
  input::-moz-range-thumb {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--text);
    border: 2px solid var(--bg);
  }
  input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: 4px;
  }
  .hint {
    margin: 2px 0 0;
    font-size: 0.85rem;
    line-height: 1.35;
    color: var(--muted);
  }
  .hint.warn {
    color: var(--warn);
  }
  .disabled {
    opacity: 0.45;
  }
  .disabled input {
    cursor: not-allowed;
  }
</style>
