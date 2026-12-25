/**
 * Pointing at controls. A preset's "Try this" names the sliders to move; when
 * the preset is chosen, their folded panels open and the sliders pulse, so a
 * newcomer doesn't have to hunt for them.
 */
import type { Attachment } from 'svelte/attachments';

export type FoldedPanel = 'chemistry' | 'simulation' | 'display';

/** Which folded panels are open. */
export const panels = $state<Record<FoldedPanel, boolean>>({ chemistry: false, simulation: false, display: false });

/** Where each control lives; the reaction's own parameters are all in Chemistry. `cut` is in Space, which never folds. */
const PANEL_OF: Readonly<Record<string, FoldedPanel | null>> = {
  dt: 'simulation',
  stencil: 'simulation',
  volumeSize: 'simulation',
  channel: 'display',
  cut: null,
};

const PULSE_MS = 2400;
const lit = $state({ keys: [] as readonly string[] });
let timer: ReturnType<typeof setTimeout> | undefined;

/** Opens the panels holding these controls and makes them pulse for a moment. */
export function pointAt(keys: readonly string[]): void {
  for (const key of keys) {
    const panel = key in PANEL_OF ? PANEL_OF[key] : 'chemistry';
    if (panel) panels[panel] = true;
  }
  lit.keys = keys;
  clearTimeout(timer);
  timer = setTimeout(() => (lit.keys = []), PULSE_MS);
}

/** Marks an element as the control `key`, to pulse and scroll into view when pointed at. */
export const spot =
  (key: string | undefined): Attachment<HTMLElement> =>
  (el) => {
    const on = key !== undefined && lit.keys.includes(key);
    el.classList.remove('spotlit');
    if (!on) return;
    void el.offsetWidth; // restart the animation when pointed at again
    el.classList.add('spotlit');
    const { top, bottom } = el.getBoundingClientRect();
    if (top < 0 || bottom > innerHeight) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
