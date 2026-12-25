/** A point in (u, v) state space. */
export type Vec2 = readonly [number, number];

/** A 2×2 matrix in row-major order: [a11, a12, a21, a22]. */
export type Mat2 = readonly [number, number, number, number];

export interface ParamSpec {
  readonly key: string;
  readonly label: string;
  /** LaTeX symbol shown next to the control. */
  readonly tex: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly description: string;
}

export interface Preset {
  readonly name: string;
  readonly params: Readonly<Record<string, number>>;
  /**
   * Diffusion and time step, for presets that change the wavelength. When
   * absent, choosing the preset sets the model's defaults, as it does for any
   * reaction param missing from `params`.
   */
  readonly Du?: number;
  readonly Dv?: number;
  readonly dt?: number;
  /** What the simulation should do with these params. */
  readonly expect: string;
  /** A hands-on experiment to run from this preset. */
  readonly tryThis: string;
  /**
   * The controls `tryThis` asks the user to change: keys of `params`, or
   * PRESET_CONTROLS. Choosing the preset opens their panels and points at them.
   */
  readonly adjusts?: readonly string[];
}

/** Controls other than the reaction's own parameters that a preset may point at. */
export const PRESET_CONTROLS = ['Du', 'Dv', 'dt', 'stencil', 'channel', 'cut'] as const;

export interface ModelDefaults {
  readonly params: Readonly<Record<string, number>>;
  readonly Du: number;
  readonly Dv: number;
  readonly dt: number;
  readonly stepsPerFrame: number;
}

/**
 * A two-species reaction–diffusion model
 *
 *   ∂u/∂t = D_u ∇²u + f(u, v)
 *   ∂v/∂t = D_v ∇²v + g(u, v)
 *
 * This object is the single source of truth for a model: the GPU shader, the
 * CPU reference solver, the UI controls and the linear stability analysis are
 * all derived from it. Reaction parameters travel as a packed array in the
 * order of `params` (at most four, matching the shader's `vec4 u_params`).
 */
export interface ReactionModel {
  readonly id: string;
  readonly name: string;
  /** Names of the two chemicals, e.g. ['u', 'v'] or ['a', 'h']. */
  readonly species: readonly [string, string];
  readonly summary: string;
  /** LaTeX, one equation per species. */
  readonly equations: readonly [string, string];
  readonly params: readonly ParamSpec[];
  readonly defaults: ModelDefaults;
  /**
   * Defaults inside 3D shapes. Diffusion is lower than in 2D so the pattern's
   * wavelength is short compared with an animal's body, and Δt respects the
   * 3D stability limit Δt < 1/(6D).
   */
  readonly volumeDefaults: ModelDefaults;
  readonly presets: readonly Preset[];
  /**
   * Presets for 3D shapes, where diffusion differs and the shape itself
   * matters. Models whose 2D presets work unchanged in 3D leave this out.
   */
  readonly volumePresets?: readonly Preset[];
  /** The two params spanning the parameter map and the spatial sweep (x, y). */
  readonly map: { readonly x: string; readonly y: string };
  /**
   * GLSL function body. In scope: `vec2 s` (the state u, v) and `vec4 p`
   * (packed params). Must return `vec2(f, g)`.
   */
  readonly glslReaction: string;
  reaction(s: Vec2, p: readonly number[]): Vec2;
  /** ∂(f, g)/∂(u, v) evaluated at s. */
  jacobian(s: Vec2, p: readonly number[]): Mat2;
  /** The homogeneous steady state relevant to Turing analysis, if one exists. */
  steadyState(p: readonly number[]): Vec2 | null;
  /** Background state; also what the eraser paints. */
  baseState(p: readonly number[]): Vec2;
  /** What the brush paints. */
  seedState(p: readonly number[]): Vec2;
  /** 'seeds': base state plus square seeds. 'noise': steady state plus small noise. */
  readonly initialCondition: 'seeds' | 'noise';
  /**
   * Default channel to show, and a colour range for each channel [u, v]. In
   * the 3D lava-lamp look a chemical turns to wax above its `wax` level, a
   * fraction of its colour range chosen so the pattern's blobs stay apart.
   */
  readonly display: { readonly channel: 0 | 1; readonly ranges: readonly [Vec2, Vec2]; readonly wax: Vec2 };
}
