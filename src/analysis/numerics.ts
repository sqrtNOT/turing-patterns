/**
 * Discretisation of the Laplacian on a unit grid.
 *
 * 5-point: ∇²u ≈ u_E + u_W + u_N + u_S − 4u
 * 9-point: ∇²u ≈ (4 Σ edges + Σ corners − 20u) / 6   (more isotropic)
 * 7-point: ∇²u ≈ Σ six face neighbours − 6u           (3D)
 */
export type Stencil = '5pt' | '9pt';
/** Every stencil the app uses: the user's 2D choice, or the fixed 3D one. */
export type LaplacianStencil = Stencil | '7pt';
export type Boundary = 'periodic' | 'neumann';

/**
 * Largest magnitude of a Laplacian eigenvalue on the grid, reached by the
 * checkerboard mode (k = π in every direction): 8 for the 5-point stencil,
 * 16/3 for the 9-point, and 12 for the 7-point stencil in 3D.
 */
export const LAPLACIAN_SPECTRAL_RADIUS: Record<LaplacianStencil, number> = {
  '5pt': 8,
  '9pt': 16 / 3,
  '7pt': 12,
};

/**
 * Explicit Euler on u' = D ∇²u is stable iff |1 − Δt D ρ| ≤ 1, where ρ is the
 * spectral radius above, i.e. Δt ≤ 2 / (ρ D). For the 5-point stencil that is
 * the familiar Δt ≤ Δx² / (4D). Reaction terms tighten this a little further.
 */
export function explicitEulerDtLimit(stencil: LaplacianStencil, Dmax: number): number {
  return Dmax > 0 ? 2 / (LAPLACIAN_SPECTRAL_RADIUS[stencil] * Dmax) : Infinity;
}

/**
 * Per-step amplification of the checkerboard mode under explicit Euler
 * diffusion: G = 1 − Δt D ρ. Each step multiplies its amplitude by G, so
 * |G| > 1 means it grows, flipping sign every step.
 */
export function checkerboardGain(stencil: LaplacianStencil, D: number, dt: number): number {
  return 1 - dt * D * LAPLACIAN_SPECTRAL_RADIUS[stencil];
}
