<script lang="ts" generics="T extends string | number">
  interface Props {
    label: string;
    options: readonly { value: T; label: string; title?: string; disabled?: boolean }[];
    value: T;
    onchange?: (value: T) => void;
  }
  let { label, options, value = $bindable(), onchange }: Props = $props();

  function select(next: T) {
    value = next;
    onchange?.(next);
  }
</script>

<div class="segmented" role="radiogroup" aria-label={label}>
  {#each options as option (option.value)}
    <button
      type="button"
      role="radio"
      aria-checked={value === option.value}
      class:active={value === option.value}
      title={option.title}
      disabled={option.disabled}
      onclick={() => select(option.value)}
    >
      {option.label}
    </button>
  {/each}
</div>

<style>
  .segmented {
    display: flex;
    flex-wrap: wrap; /* if the labels don't fit on one row, whole buttons move down instead of names breaking */
    padding: 3px;
    gap: 3px;
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 8px;
  }
  button {
    flex: 1 1 0;
    min-width: max-content; /* never break inside a label such as Gray–Scott */
    padding: 6px 8px;
    white-space: nowrap;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--muted);
    font: inherit;
    font-size: 0.9rem;
    cursor: pointer;
    transition:
      background 120ms,
      color 120ms;
  }
  button:hover {
    color: var(--text);
  }
  button.active {
    background: var(--surface-2);
    color: var(--text);
    box-shadow: inset 0 0 0 1px var(--border);
  }
  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
</style>
