import type { Boundary, Stencil } from '../analysis/numerics';
import type { Vec2 } from '../models';
import type { ColormapId } from './colormaps';
import { Program } from './gl';
import { GridEngine, type SimulationEngine } from './GridEngine';
import displaySource from './shaders/display.frag?raw';
import paintSource from './shaders/paint.frag?raw';
import stepSource from './shaders/step.frag?raw';

export type { Health } from './GridEngine';

export interface SweepConfig {
  /** Packed-param index varied along x, and its range. */
  readonly xIndex: number;
  readonly xRange: Vec2;
  /** Packed-param index varied along y, and its range. */
  readonly yIndex: number;
  readonly yRange: Vec2;
}

export interface StepUniforms {
  readonly params: readonly number[];
  readonly Du: number;
  readonly Dv: number;
  readonly dt: number;
  readonly stencil: Stencil;
  readonly boundary: Boundary;
  readonly sweep: SweepConfig | null;
}

export interface RenderOptions {
  readonly channel: 0 | 1;
  readonly range: Vec2;
  readonly colormap: ColormapId;
  /** Show grid cells as hard-edged squares instead of interpolating between them. */
  readonly pixelated?: boolean;
}

const oneHot = (i: number) => [0, 1, 2, 3].map((j) => (j === i ? 1 : 0));

/**
 * Reaction–diffusion on a 2D grid. The state (u, v) lives in the RG channels
 * of an n×n float texture, and each step updates every cell in parallel.
 */
export class Simulator extends GridEngine implements SimulationEngine<StepUniforms> {
  protected readonly stepSource = stepSource;
  private readonly paintProgram: Program;
  private readonly displayProgram: Program;

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas) {
    super(canvas);
    this.paintProgram = new Program(this.gl, this.vertexSource, paintSource);
    this.displayProgram = new Program(this.gl, this.vertexSource, displaySource);
  }

  get gridSize(): number {
    return this.width;
  }

  /** Replaces the whole state with an n×n RGBA field. */
  load(data: Float32Array, n: number): void {
    this.upload(data, n, n);
  }

  step(count: number, u: StepUniforms): void {
    const program = this.stepProgram;
    if (!program || !this.loaded) return;
    program
      .use()
      .vec4('u_params', u.params)
      .vec2('u_diffusion', u.Du, u.Dv)
      .float('u_dt', u.dt)
      .int('u_stencil', u.stencil === '5pt' ? 0 : 1)
      .int('u_boundary', u.boundary === 'periodic' ? 0 : 1)
      .int('u_sweep', u.sweep ? 1 : 0);
    if (u.sweep) {
      program
        .vec4('u_sweepMaskX', oneHot(u.sweep.xIndex))
        .vec4('u_sweepMaskY', oneHot(u.sweep.yIndex))
        .vec4('u_sweepRange', [...u.sweep.xRange, ...u.sweep.yRange]);
    }
    for (let i = 0; i < count; i++) this.pass(program);
  }

  /** Paints a soft disc of `value` at texel coordinates (x, y). */
  paint(x: number, y: number, radius: number, value: Vec2, periodic: boolean): void {
    if (!this.loaded) return;
    this.paintProgram
      .use()
      .vec2('u_center', x, y)
      .float('u_radius', radius)
      .vec2('u_value', value[0], value[1])
      .int('u_periodic', periodic ? 1 : 0);
    this.pass(this.paintProgram);
  }

  render(opts: RenderOptions): void {
    if (!this.loaded) return;
    this.bindForDisplay(opts.colormap, opts.pixelated ?? false);
    this.displayProgram
      .use()
      .int('u_state', 0)
      .int('u_lut', 1)
      .int('u_channel', opts.channel)
      .vec2('u_range', opts.range[0], opts.range[1]);
    this.drawFullscreen();
    this.unbindDisplay();
  }

  /**
   * Copies one channel of the bottom-left `size`×`size` corner back to the CPU.
   * This stalls the GPU pipeline, so call it sparingly (for analysis, not per frame).
   */
  readChannel(channel: 0 | 1, size = this.width): Float32Array | null {
    const m = Math.min(size, this.width);
    const rgba = this.readRect(m, m);
    if (!rgba) return null;
    const out = new Float32Array(m * m);
    for (let i = 0; i < m * m; i++) out[i] = rgba[4 * i + channel];
    return out;
  }

  /** Side of the corner the pending `startChannelRead` asked for. */
  private channelReadSize = 0;

  /**
   * Starts reading the bottom-left `size`×`size` corner back without stalling
   * the pipeline; collect it with `pollChannelRead` on a later frame. Returns
   * false if a read is already in flight or floats can't be read back.
   */
  startChannelRead(size = this.width): boolean {
    const m = Math.min(size, this.width);
    if (!this.startRectRead(m, m)) return false;
    this.channelReadSize = m;
    return true;
  }

  /** One channel of the corner from `startChannelRead`, with its side, once the GPU has it; else null. */
  pollChannelRead(channel: 0 | 1): { field: Float32Array; size: number } | null {
    const rgba = this.pollRectRead();
    if (!rgba) return null;
    const m = this.channelReadSize;
    const field = new Float32Array(m * m);
    for (let i = 0; i < m * m; i++) field[i] = rgba[4 * i + channel];
    return { field, size: m };
  }

  override dispose(): void {
    this.paintProgram.dispose();
    this.displayProgram.dispose();
    super.dispose();
  }
}
