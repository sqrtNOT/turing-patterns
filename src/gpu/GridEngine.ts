import type { ReactionModel } from '../models';
import { colormapLut, type ColormapId } from './colormaps';
import {
  AsyncReadback,
  chooseFloatFormat,
  createRenderTarget,
  deleteRenderTarget,
  GLError,
  Program,
  type FloatFormat,
  type RenderTarget,
} from './gl';
import healthSource from './shaders/health.frag?raw';
import vertexSource from './shaders/fullscreen.vert?raw';

export interface Health {
  /** Largest |u| or |v| anywhere on the grid. */
  readonly maxAbs: number;
  /** False once any cell is NaN or infinite. */
  readonly finite: boolean;
}

/** The part of a simulator the animation loop drives, in 2D or 3D alike. */
export interface SimulationEngine<U> {
  step(count: number, uniforms: U): void;
  checkHealth(): Health | null;
  startHealthProbe(): boolean;
  pollHealthProbe(): Health | null;
  adoptProbeAsCheckpoint(): void;
  saveCheckpoint(): void;
  restoreCheckpoint(): void;
}

/** Side of the coarse grid the health check reduces the state to. */
const HEALTH_SIZE = 16;

/** Largest |u| or |v| and finiteness from the health pass's per-block statistics. */
function summariseHealth(data: Float32Array): Health {
  let maxAbs = 0;
  let finite = true;
  for (let i = 0; i < data.length; i += 4) {
    maxAbs = Math.max(maxAbs, data[i], data[i + 1]);
    if (data[i + 2] > 0) finite = false;
  }
  return { maxAbs, finite };
}

/**
 * Everything the 2D and 3D simulators share: a WebGL2 context, a pair of
 * float textures that hold the state and take turns being read and written
 * ("ping-pong"), a checkpoint copy, a cheap health check (blocking, or as an
 * asynchronous probe that never stalls the frame), and a colour LUT.
 *
 * Subclasses supply the shaders: what a step computes and how state is drawn.
 */
export abstract class GridEngine {
  readonly gl: WebGL2RenderingContext;
  readonly format: FloatFormat;
  /** Drawn by the CPU, for want of a graphics card (or permission to use it): tens of times slower. */
  readonly software: boolean;
  protected readonly vertexSource = vertexSource;
  /** Samples texels as hard-edged cells, to show grid-scale artefacts as they are. */
  protected readonly nearestSampler: WebGLSampler;
  private readonly vao: WebGLVertexArrayObject;
  private readonly lut: WebGLTexture;
  private readonly healthProgram: Program;
  private healthTarget: RenderTarget | null = null;
  private checkpointTarget: RenderTarget | null = null;
  /** Copy of the state a health probe is measuring; becomes the checkpoint if it is healthy. */
  private probeTarget: RenderTarget | null = null;
  /** The probe's statistics, read back without waiting for the GPU. */
  private readonly probeRead: AsyncReadback;
  /** A rectangle of state on its way back for analysis; see `startRectRead`. */
  private readonly rectRead: AsyncReadback;
  /** The last finished probe was healthy enough to adopt; cleared once adopted. */
  private probeReady = false;
  private readFloats: boolean | null = null;
  private targets: [RenderTarget, RenderTarget] | null = null;
  private lutId: ColormapId | null = null;
  private current = 0;
  protected stepProgram: Program | null = null;
  /** State texture size in texels. */
  protected width = 0;
  protected height = 0;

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
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    this.software = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);
    this.healthProgram = new Program(gl, vertexSource, healthSource);
    this.probeRead = new AsyncReadback(gl);
    this.rectRead = new AsyncReadback(gl);
    const vao = gl.createVertexArray();
    const lut = gl.createTexture();
    const sampler = gl.createSampler();
    if (!vao || !lut || !sampler) throw new GLError('Could not allocate GPU resources');
    gl.samplerParameteri(sampler, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.samplerParameteri(sampler, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    this.nearestSampler = sampler;
    this.vao = vao;
    this.lut = lut;
  }

  /** The step shader's source, with `#pragma REACTION` where the model's term goes. */
  protected abstract readonly stepSource: string;
  /** The vertex shader that decides which texels a step covers: by default, all of them. */
  protected readonly stepVertexSource: string = vertexSource;

  /** Compiles the step shader for a model by splicing in its reaction term. */
  setModel(model: ReactionModel): void {
    const source = this.stepSource.replace('#pragma REACTION', model.glslReaction);
    const program = new Program(this.gl, this.stepVertexSource, source);
    this.stepProgram?.dispose();
    this.stepProgram = program;
  }

  /** Replaces the whole state with a width×height RGBA field. */
  protected upload(data: Float32Array, width: number, height: number): void {
    const { gl } = this;
    if (data.length !== width * height * 4) throw new RangeError('State size does not match grid size');
    if (width !== this.width || height !== this.height || !this.targets) {
      this.targets?.forEach((t) => deleteRenderTarget(gl, t));
      if (this.checkpointTarget) deleteRenderTarget(gl, this.checkpointTarget);
      if (this.probeTarget) deleteRenderTarget(gl, this.probeTarget);
      const make = () => createRenderTarget(gl, this.format, width, height, null);
      this.targets = [make(), make()];
      this.checkpointTarget = make();
      this.probeTarget = make();
      this.width = width;
      this.height = height;
    }
    this.cancelHealthProbe();
    this.rectRead.cancel();
    this.current = 0;
    gl.bindTexture(gl.TEXTURE_2D, this.targets[0].texture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.FLOAT, data);
    // Steps may skip texels that never change, so those must be right in both.
    this.blit(this.targets[0], this.targets[1]);
  }

  protected get loaded(): boolean {
    return this.targets !== null;
  }

  /** The texture holding the current state. */
  protected get stateTexture(): WebGLTexture {
    return this.targets![this.current].texture;
  }

  /** Runs `program` over every texel, reading the current state and writing the other target. */
  protected pass(program: Program, draw = () => this.drawFullscreen()): void {
    const { gl } = this;
    const targets = this.targets!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets[1 - this.current].framebuffer);
    gl.viewport(0, 0, this.width, this.height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, targets[this.current].texture);
    program.int('u_state', 0);
    draw();
    this.current = 1 - this.current;
  }

  protected drawFullscreen(): void {
    this.gl.bindVertexArray(this.vao);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }

  /** Binds the state to texture unit 0 and the colour LUT to unit 1, ready to draw to the screen. */
  protected bindForDisplay(colormap: ColormapId, pixelated: boolean): void {
    const { gl } = this;
    if (this.lutId !== colormap) {
      gl.bindTexture(gl.TEXTURE_2D, this.lut);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, colormapLut(colormap));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.lutId = colormap;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.stateTexture);
    gl.bindSampler(0, pixelated ? this.nearestSampler : null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.lut);
  }

  protected unbindDisplay(): void {
    this.gl.bindSampler(0, null);
  }

  /** Copies the current state into the checkpoint texture. */
  saveCheckpoint(): void {
    if (this.targets && this.checkpointTarget) this.blit(this.targets[this.current], this.checkpointTarget);
  }

  /** Replaces the current state with the last checkpoint, dropping any probe of the state it replaces. */
  restoreCheckpoint(): void {
    this.cancelHealthProbe();
    if (this.targets && this.checkpointTarget) this.blit(this.checkpointTarget, this.targets[this.current]);
  }

  private blit(from: RenderTarget, to: RenderTarget): void {
    const { gl, width: w, height: h } = this;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from.framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.framebuffer);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  }

  /**
   * Whether float state can be read back. Asked once, since getParameter can
   * itself stall; the answer depends on the bound framebuffer, so call it with
   * a float target bound.
   */
  private get canReadFloats(): boolean {
    const { gl } = this;
    this.readFloats ??=
      gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) === gl.FLOAT || this.format.label === 'float32';
    return this.readFloats;
  }

  /** Reduces the current state to HEALTH_SIZE² blocks, leaving the health target bound for reading. */
  private drawHealth(): void {
    const { gl } = this;
    this.healthTarget ??= createRenderTarget(gl, this.format, HEALTH_SIZE, HEALTH_SIZE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.healthTarget.framebuffer);
    gl.viewport(0, 0, HEALTH_SIZE, HEALTH_SIZE);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.stateTexture);
    this.healthProgram
      .use()
      .int('u_state', 0)
      .ivec2('u_block', Math.ceil(this.width / HEALTH_SIZE), Math.ceil(this.height / HEALTH_SIZE));
    this.drawFullscreen();
  }

  /**
   * Largest magnitude anywhere in the state, and whether everything is finite,
   * right now. Waits for the GPU to finish everything queued, so use it only
   * where that doesn't matter (single steps, replaying a blow-up); the frame
   * loop uses the probe below. Returns null if this device cannot read float
   * textures back.
   */
  checkHealth(): Health | null {
    const { gl } = this;
    if (!this.targets) return null;
    this.drawHealth();
    if (!this.canReadFloats) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return null;
    }
    const data = new Float32Array(HEALTH_SIZE * HEALTH_SIZE * 4);
    gl.readPixels(0, 0, HEALTH_SIZE, HEALTH_SIZE, gl.RGBA, gl.FLOAT, data);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return summariseHealth(data);
  }

  /**
   * Starts a health check of the current state without waiting for it, and
   * copies that state aside so it can become the checkpoint if it turns out
   * healthy. The answer comes from `pollHealthProbe` on a later frame.
   * Returns false (and does nothing) if a probe is already in flight or this
   * device cannot read floats back.
   */
  startHealthProbe(): boolean {
    const { gl } = this;
    if (this.probeRead.pending || !this.targets || !this.probeTarget || this.readFloats === false) return false;
    this.probeReady = false;
    this.blit(this.targets[this.current], this.probeTarget);
    this.drawHealth();
    if (!this.canReadFloats) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return false;
    }
    this.probeRead.start(HEALTH_SIZE, HEALTH_SIZE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return true;
  }

  /**
   * The result of the probe in flight once the GPU has finished it, else null
   * (still running, or no probe). Never waits. Each result is returned once.
   */
  pollHealthProbe(): Health | null {
    const data = this.probeRead.poll();
    if (!data) return null;
    this.probeReady = true;
    return summariseHealth(data);
  }

  /**
   * Makes the state the last finished probe measured the checkpoint. Swaps
   * textures rather than copying. Does nothing if that probe was cancelled or
   * already adopted.
   */
  adoptProbeAsCheckpoint(): void {
    if (!this.probeReady || !this.probeTarget || !this.checkpointTarget) return;
    [this.checkpointTarget, this.probeTarget] = [this.probeTarget, this.checkpointTarget];
    this.probeReady = false;
  }

  /** Drops the probe in flight, whose copy no longer belongs to the current run. */
  private cancelHealthProbe(): void {
    this.probeRead.cancel();
    this.probeReady = false;
  }

  /**
   * Copies the RGBA state in the rectangle starting at the origin back to the
   * CPU. This stalls the GPU pipeline, so call it sparingly (for analysis or
   * tests, not every frame). Returns null if this device can't read floats back.
   */
  protected readRect(width: number, height: number): Float32Array | null {
    const { gl } = this;
    if (!this.targets) return null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.targets[this.current].framebuffer);
    if (!this.canReadFloats) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return null;
    }
    const rgba = new Float32Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, rgba);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return rgba;
  }

  /**
   * Starts copying the RGBA state in the rectangle at the origin back to the
   * CPU without waiting; `pollRectRead` returns it on a later frame. Returns
   * false if a read is already in flight or this device can't read floats back.
   */
  protected startRectRead(width: number, height: number): boolean {
    const { gl } = this;
    if (!this.targets || this.rectRead.pending) return false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.targets[this.current].framebuffer);
    if (this.canReadFloats) this.rectRead.start(width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return this.rectRead.pending;
  }

  /** The rectangle from `startRectRead` once the GPU has finished, else null. Never waits. */
  protected pollRectRead(): Float32Array | null {
    return this.rectRead.poll();
  }

  dispose(): void {
    const { gl } = this;
    this.targets?.forEach((t) => deleteRenderTarget(gl, t));
    if (this.checkpointTarget) deleteRenderTarget(gl, this.checkpointTarget);
    if (this.probeTarget) deleteRenderTarget(gl, this.probeTarget);
    if (this.healthTarget) deleteRenderTarget(gl, this.healthTarget);
    this.probeRead.dispose();
    this.rectRead.dispose();
    this.stepProgram?.dispose();
    this.healthProgram.dispose();
    gl.deleteSampler(this.nearestSampler);
    gl.deleteVertexArray(this.vao);
    gl.deleteTexture(this.lut);
  }
}
