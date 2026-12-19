import type { Vec2 } from '../models';
import type { VolumeLayout } from '../sim/volume';
import type { CameraBasis } from './camera';
import type { ColormapId } from './colormaps';
import { Program } from './gl';
import { GridEngine, type SimulationEngine } from './GridEngine';
import paintSource from './shaders/paint3d.frag?raw';
import stepSource from './shaders/step3d.frag?raw';
import volumeSource from './shaders/volume.frag?raw';

export interface VolumeStepUniforms {
  readonly params: readonly number[];
  readonly Du: number;
  readonly Dv: number;
  readonly dt: number;
}

export interface VolumeRenderOptions {
  readonly channel: 0 | 1;
  readonly range: Vec2;
  readonly colormap: ColormapId;
  readonly camera: CameraBasis;
  /** World z (−0.5…0.5) beyond which the shape is cut away to show its inside. */
  readonly cut: number;
  /** Show voxels as hard-edged cubes instead of interpolating between them. */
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
  private readonly paintProgram: Program;
  private readonly volumeProgram: Program;
  private layout: VolumeLayout | null = null;

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas) {
    super(canvas);
    this.paintProgram = new Program(this.gl, this.vertexSource, paintSource);
    this.volumeProgram = new Program(this.gl, this.vertexSource, volumeSource);
  }

  get volumeSize(): number {
    return this.layout?.n ?? 0;
  }

  /** Replaces the state with an atlas built by `createVolumeState`. */
  load(atlas: Float32Array, layout: VolumeLayout): void {
    this.upload(atlas, layout.width, layout.height);
    this.layout = layout;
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
      .float('u_dt', u.dt);
    for (let i = 0; i < count; i++) this.pass(program);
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
    this.bindForDisplay(opts.colormap, opts.pixelated ?? false);
    this.volumeProgram
      .use()
      .int('u_state', 0)
      .int('u_lut', 1)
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
    super.dispose();
  }
}
