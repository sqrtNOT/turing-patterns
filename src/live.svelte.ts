/**
 * Quantities derived from the current settings, shared by the analysis panels.
 * Everything here recomputes automatically when a slider moves.
 */
import { analyzeTuring } from './analysis/linearStability';
import { explicitEulerDtLimit, type LaplacianStencil } from './analysis/numerics';
import { getModel, packParams, presetsFor } from './models';
import { settings } from './state.svelte';

class LiveAnalysis {
  readonly model = $derived(getModel(settings.modelId));
  /** The presets for the current space: 3D has its own for some models. */
  readonly presets = $derived(presetsFor(this.model, settings.dimension));
  readonly packed = $derived(packParams(this.model, settings.params));
  readonly steadyState = $derived(this.model.steadyState(this.packed));
  readonly jacobian = $derived(this.steadyState ? this.model.jacobian(this.steadyState, this.packed) : null);
  readonly turing = $derived(this.jacobian ? analyzeTuring(this.jacobian, settings.Du, settings.Dv) : null);
  /** The Laplacian in use: the user's choice in 2D, the 7-point stencil in 3D. */
  readonly stencil: LaplacianStencil = $derived(settings.dimension === '3d' ? '7pt' : settings.stencil);
  readonly dtLimit = $derived(explicitEulerDtLimit(this.stencil, Math.max(settings.Du, settings.Dv)));

  /** True when `key` is being varied across the domain by the parameter sweep. */
  isSwept(key: string): boolean {
    return settings.sweep && settings.dimension === '2d' && (key === this.model.map.x || key === this.model.map.y);
  }
}

export const live = new LiveAnalysis();
