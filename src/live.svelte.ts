/**
 * Quantities derived from the current settings, shared by the analysis panels.
 * Everything here recomputes automatically when a slider moves.
 */
import { analyzeTuring } from './analysis/linearStability';
import { explicitEulerDtLimit } from './analysis/numerics';
import { getModel, packParams } from './models';
import { settings } from './state.svelte';

class LiveAnalysis {
  readonly model = $derived(getModel(settings.modelId));
  readonly packed = $derived(packParams(this.model, settings.params));
  readonly steadyState = $derived(this.model.steadyState(this.packed));
  readonly jacobian = $derived(this.steadyState ? this.model.jacobian(this.steadyState, this.packed) : null);
  readonly turing = $derived(this.jacobian ? analyzeTuring(this.jacobian, settings.Du, settings.Dv) : null);
  readonly dtLimit = $derived(explicitEulerDtLimit(settings.stencil, Math.max(settings.Du, settings.Dv)));

  /** True when `key` is being varied across the domain by the parameter sweep. */
  isSwept(key: string): boolean {
    return settings.sweep && (key === this.model.map.x || key === this.model.map.y);
  }
}

export const live = new LiveAnalysis();
