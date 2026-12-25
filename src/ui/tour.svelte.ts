/**
 * A one-minute guided path for a first visit: grow a pattern, break it by
 * slowing the inhibitor, then see the same idea inside a cat.
 */
import { live } from '../live.svelte';
import { getModel, presetsFor } from '../models';
import { applyPreset, runtime, selectDimension, selectModel, settings, showCat } from '../state.svelte';
import { pointAt } from './spotlight.svelte';

export interface TourStep {
  readonly title: string;
  readonly text: string;
  /** Sets the stage for the step. */
  readonly enter?: () => void;
  /** Something for the reader to do, ticked off once `done` holds. */
  readonly task?: { readonly label: string; readonly done: () => boolean };
}

const SEEN_KEY = 'turing-patterns.tour';

/** Reset presses since the current step began. */
let resetsAtEntry = 0;
const resetSinceEntry = () => runtime.resetCount > resetsAtEntry;

export const TOUR: readonly TourStep[] = [
  {
    title: 'Watch spots form',
    text: 'Two chemicals start as random noise. u makes more of itself by using up v, and v spreads twenty times faster. Spots grow out of the noise on their own, at a spacing set by those two speeds.',
    enter() {
      selectDimension('2d');
      selectModel('schnakenberg');
      const classic = presetsFor(getModel('schnakenberg'), '2d').find((p) => p.name === 'Classic');
      if (classic) applyPreset(classic);
      runtime.running = true;
    },
  },
  {
    title: 'Slow v down',
    text: 'The pattern needs v to spread much faster than u. Slowly drag Diffusion of v down and watch the spots blur.',
    enter: () => pointAt(['Dv']),
    task: {
      label: 'Drag D_v below about 8.6 × D_u, out of the Turing region',
      done: () => settings.modelId === 'schnakenberg' && live.turing?.regime !== 'turing',
    },
  },
  {
    title: 'Start again',
    text: 'From fresh noise, nothing grows now: in the dispersion plot no wavelength rises above zero. Drag D_v back up and Reset again to bring the spots back.',
    task: { label: 'Press Reset', done: resetSinceEntry },
  },
  {
    title: 'Try a shape',
    text: 'James Murray argued that this is why spotted cats often have ringed tails. Here the chemistry runs inside a glass cat, and turns to wax where the activator is concentrated: the wide body has room for blobs, the thin tail only for rings. Drag to turn it, scroll to zoom, or drop your own mesh on it.',
    enter: showCat,
  },
];

const seen = (): boolean => {
  try {
    return localStorage.getItem(SEEN_KEY) === 'done';
  } catch {
    return false;
  }
};

/**
 * `step` is null when the tour is closed, -1 for the invitation shown on a
 * first visit. A shared link opens straight on its settings, with no invitation.
 */
export const tour = $state({ step: (seen() || location.hash.length > 1 ? null : -1) as number | null });

export function goTo(step: number): void {
  tour.step = step;
  resetsAtEntry = runtime.resetCount;
  TOUR[step].enter?.();
}

export function closeTour(): void {
  tour.step = null;
  try {
    localStorage.setItem(SEEN_KEY, 'done');
  } catch {
    // Private mode: the invitation will just come back next time.
  }
}
