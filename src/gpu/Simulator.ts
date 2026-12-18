import type { Boundary, Stencil } from '../analysis/numerics';
import type { ReactionModel, Vec2 } from '../models';
import { colormapLut, type ColormapId } from './colormaps';
import {
  chooseFloatFormat,
  createRenderTarget,
  deleteRenderTarget,
  GLError,
  Program,
  type FloatFormat,
  type RenderTarget,
} from './gl';
import displaySource from './shaders/display.frag?raw';
import vertexSource from './shaders/fullscreen.vert?raw';
import paintSource from './shaders/paint.frag?raw';
import stepSource from './shaders/step.frag?raw';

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
}

const oneHot = (i: number) => [0, 1, 2, 3].map((j) => (j === i ? 1 : 0));

/**
 * Reaction–diffusion on the GPU. The state (u, v) lives in the RG channels of
 * a float texture; each step renders the update into a second texture and
 * swaps them ("ping-pong"), so the whole grid advances in parallel.
 */
export class Simulator {
  readonly gl: WebGL2RenderingContext;
  readonly format: FloatFormat;
  private readonly paintProgram: Program;
  private readonly displayProgram: Program;
  private readonly vao: WebGLVertexArrayObject;
  private readonly lut: WebGLTexture;
  private stepProgram: Program | null = null;
  private targets: [RenderTarget, RenderTarget] | null = null;
  private lutId: ColormapId | null = null;
  private current = 0;
  private size = 0;

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      powerPreference: 'high-performance',
    }) as WebGL2RenderingContext | null;
    if (!gl) throw new GLError('WebGL2 is not available in this browser.');
    this.gl = gl;
    this.format = chooseFloatFormat(gl);
    this.paintProgram = new Program(gl, vertexSource, paintSource);
    this.displayProgram = new Program(gl, vertexSource, displaySource);
    const vao = gl.createVertexArray();
    const lut = gl.createTexture();
    if (!vao || !lut) throw new GLError('Could not allocate GPU resources');
    this.vao = vao;
    this.lut = lut;
  }

  get gridSize(): number {
    return this.size;
  }

  /** Compiles the step shader for a model by splicing in its reaction term. */
  setModel(model: ReactionModel): void {
    const source = stepSource.replace('#pragma REACTION', model.glslReaction);
    const program = new Program(this.gl, vertexSource, source);
    this.stepProgram?.dispose();
    this.stepProgram = program;
  }

  /** Replaces the whole state with an n×n RGBA field. */
  load(data: Float32Array, n: number): void {
    const { gl } = this;
    if (data.length !== n * n * 4) throw new RangeError('State size does not match grid size');
    if (n !== this.size || !this.targets) {
      this.targets?.forEach((t) => deleteRenderTarget(gl, t));
      this.targets = [createRenderTarget(gl, this.format, n, null), createRenderTarget(gl, this.format, n, null)];
      this.size = n;
    }
    this.current = 0;
    gl.bindTexture(gl.TEXTURE_2D, this.targets[0].texture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, n, n, gl.RGBA, gl.FLOAT, data);
  }

  step(count: number, u: StepUniforms): void {
    const program = this.stepProgram;
    if (!program || !this.targets) return;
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
    if (!this.targets) return;
    this.paintProgram
      .use()
      .vec2('u_center', x, y)
      .float('u_radius', radius)
      .vec2('u_value', value[0], value[1])
      .int('u_periodic', periodic ? 1 : 0);
    this.pass(this.paintProgram);
  }

  /** Reads the state from `this.current` and writes it into the other target. */
  private pass(program: Program): void {
    const { gl } = this;
    const targets = this.targets!;
    const src = targets[this.current];
    const dst = targets[1 - this.current];
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.framebuffer);
    gl.viewport(0, 0, this.size, this.size);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src.texture);
    program.int('u_state', 0);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.current = 1 - this.current;
  }

  render(opts: RenderOptions): void {
    const { gl } = this;
    if (!this.targets) return;
    if (this.lutId !== opts.colormap) {
      gl.bindTexture(gl.TEXTURE_2D, this.lut);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, colormapLut(opts.colormap));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.lutId = opts.colormap;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.targets[this.current].texture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.lut);
    this.displayProgram
      .use()
      .int('u_state', 0)
      .int('u_lut', 1)
      .int('u_channel', opts.channel)
      .vec2('u_range', opts.range[0], opts.range[1]);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /**
   * Copies one channel of the bottom-left `size`×`size` corner back to the CPU.
   * This stalls the GPU pipeline, so call it sparingly (for analysis, not per frame).
   */
  readChannel(channel: 0 | 1, size = this.size): Float32Array | null {
    const { gl } = this;
    if (!this.targets) return null;
    const m = Math.min(size, this.size);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.targets[this.current].framebuffer);
    if (gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) !== gl.FLOAT && this.format.label !== 'float32') {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return null;
    }
    const rgba = new Float32Array(m * m * 4);
    gl.readPixels(0, 0, m, m, gl.RGBA, gl.FLOAT, rgba);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const out = new Float32Array(m * m);
    for (let i = 0; i < m * m; i++) out[i] = rgba[4 * i + channel];
    return out;
  }

  dispose(): void {
    const { gl } = this;
    this.targets?.forEach((t) => deleteRenderTarget(gl, t));
    this.stepProgram?.dispose();
    this.paintProgram.dispose();
    this.displayProgram.dispose();
    gl.deleteVertexArray(this.vao);
    gl.deleteTexture(this.lut);
  }
}
