import type { Vec2 } from '../models';
import { BLOCK, footOf, occupiedBlocks, SKIN_DEPTH, type Filling, type Foot, type VolumeLayout } from '../sim/volume';
import type { CameraBasis } from './camera';
import type { ColormapId } from './colormaps';
import { GLError, Program } from './gl';
import { GridEngine, type SimulationEngine } from './GridEngine';
import blocksSource from './shaders/blocks.vert?raw';
import glassSource from './shaders/glass.frag?raw';
import paintSource from './shaders/paint3d.frag?raw';
import stepSource from './shaders/step3d.frag?raw';
import volumeSource from './shaders/volume.frag?raw';

export interface VolumeStepUniforms {
  readonly params: readonly number[];
  readonly Du: number;
  readonly Dv: number;
  readonly dt: number;
}

/** 'glass': a lava lamp, with wax where the chemical is concentrated. 'solid': the surface, colour-mapped. */
export type VolumeLook = 'glass' | 'solid';

export interface VolumeRenderOptions {
  readonly look: VolumeLook;
  /** Where the chemistry in the loaded state runs. */
  readonly filling: Filling;
  readonly channel: 0 | 1;
  readonly range: Vec2;
  /** Where wax begins in the glass look, as a fraction of `range`. */
  readonly wax: number;
  readonly colormap: ColormapId;
  readonly camera: CameraBasis;
  /** World z (−0.5…0.5) beyond which the shape is cut away to show its inside. */
  readonly cut: number;
  /** Show voxels as hard-edged cubes instead of interpolating between them; always solid. */
  readonly pixelated?: boolean;
}

/**
 * Reaction–diffusion inside a 3D shape. The n³ voxels are stored as an atlas
 * of n×n slices (see src/sim/volume.ts), so each step is still one full-screen
 * pass; the shape's signed distance rides along in the B channel and is used
 * both to confine the chemistry and to ray-march the surface for display.
 */
export class Simulator3D extends GridEngine implements SimulationEngine<VolumeStepUniforms> {
  protected readonly stepSource = stepSource;
  protected override readonly stepVertexSource = blocksSource;
  private readonly blocks: { readonly vao: WebGLVertexArrayObject; readonly buffer: WebGLBuffer };
  private blockCount = 0;
  private readonly paintProgram: Program;
  private readonly volumeProgram: Program;
  private readonly glassProgram: Program;
  private layout: VolumeLayout | null = null;
  private foot: Foot = { y: -0.5, radius: 0.5 };

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas) {
    super(canvas);
    this.paintProgram = new Program(this.gl, this.vertexSource, paintSource);
    this.volumeProgram = new Program(this.gl, this.vertexSource, volumeSource);
    this.glassProgram = new Program(this.gl, this.vertexSource, glassSource);
    const { gl } = this;
    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    if (!vao || !buffer) throw new GLError('Could not allocate GPU resources');
    this.blocks = { vao, buffer };
  }

  get volumeSize(): number {
    return this.layout?.n ?? 0;
  }

  /** Replaces the state with an atlas built by `createVolumeState`. */
  load(atlas: Float32Array, layout: VolumeLayout): void {
    this.upload(atlas, layout.width, layout.height);
    this.layout = layout;
    this.foot = footOf(atlas, layout);
    const { gl } = this;
    const corners = occupiedBlocks(atlas, layout);
    this.blockCount = corners.length / 2;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.blocks.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
  }

  step(count: number, u: VolumeStepUniforms): void {
    const program = this.stepProgram;
    const layout = this.layout;
    if (!program || !layout) return;
    program
      .use()
      .int('u_n', layout.n)
      .int('u_tilesX', layout.tilesX)
      .vec4('u_params', u.params)
      .vec2('u_diffusion', u.Du, u.Dv)
      .float('u_dt', u.dt)
      .vec2('u_size', layout.width, layout.height)
      .float('u_blockSize', BLOCK);
    // Only the blocks that hold part of the shape: the cat fills 7% of its grid.
    const { gl } = this;
    const corner = gl.getAttribLocation(program.handle, 'a_block');
    gl.bindVertexArray(this.blocks.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.blocks.buffer);
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(corner, 1);
    const draw = () => gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.blockCount);
    for (let i = 0; i < count; i++) this.pass(program, draw);
  }

  /** Paints a soft ball of `value` centred on voxel coordinates `center`. */
  paint(center: readonly [number, number, number], radius: number, value: Vec2): void {
    const layout = this.layout;
    if (!layout) return;
    this.paintProgram
      .use()
      .int('u_n', layout.n)
      .int('u_tilesX', layout.tilesX)
      .vec3('u_center', center)
      .float('u_radius', radius)
      .vec2('u_value', value[0], value[1]);
    this.pass(this.paintProgram);
  }

  render(opts: VolumeRenderOptions): void {
    const layout = this.layout;
    if (!layout) return;
    const { gl } = this;
    const cam = opts.camera;
    const pixelated = opts.pixelated ?? false;
    const glass = opts.look === 'glass' && !pixelated;
    this.bindForDisplay(opts.colormap, pixelated);
    const program = glass ? this.glassProgram : this.volumeProgram;
    program
      .use()
      .int('u_state', 0)
      .int('u_n', layout.n)
      .int('u_tilesX', layout.tilesX)
      .int('u_channel', opts.channel)
      .vec2('u_range', opts.range[0], opts.range[1])
      .vec3('u_camPos', cam.position)
      .vec3('u_camForward', cam.forward)
      .vec3('u_camRight', cam.right)
      .vec3('u_camUp', cam.up)
      .float('u_tanHalfFov', cam.tanHalfFov)
      .float('u_aspect', gl.drawingBufferWidth / gl.drawingBufferHeight)
      .float('u_cut', opts.cut);
    if (glass) {
      program
        .int('u_filtered', this.format.filter === gl.LINEAR ? 1 : 0)
        .float('u_wax', opts.wax)
        .float('u_skin', opts.filling === 'skin' ? (SKIN_DEPTH * 128) / layout.n : 0)
        .float('u_floor', this.foot.y)
        .float('u_footRadius', this.foot.radius);
    } else {
      program.int('u_lut', 1).int('u_skin', opts.filling === 'skin' ? 1 : 0);
    }
    this.drawFullscreen();
    this.unbindDisplay();
  }

  /** The whole RGBA atlas, for tests. Stalls the GPU; returns null if floats can't be read back. */
  readAtlas(): Float32Array | null {
    return this.layout ? this.readRect(this.layout.width, this.layout.height) : null;
  }

  override dispose(): void {
    this.paintProgram.dispose();
    this.volumeProgram.dispose();
    this.glassProgram.dispose();
    this.gl.deleteVertexArray(this.blocks.vao);
    this.gl.deleteBuffer(this.blocks.buffer);
    super.dispose();
  }
}
