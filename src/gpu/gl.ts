/** Thin, typed helpers over raw WebGL2. */

export class GLError extends Error {}

function compile(gl: WebGL2RenderingContext, type: GLenum, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new GLError('Could not create shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    const numbered = source
      .split('\n')
      .map((line, i) => `${String(i + 1).padStart(3)}  ${line}`)
      .join('\n');
    throw new GLError(`Shader compilation failed:\n${log}\n${numbered}`);
  }
  return shader;
}

/** A linked program with cached uniform locations. */
export class Program {
  private readonly locations = new Map<string, WebGLUniformLocation | null>();
  readonly handle: WebGLProgram;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    vertexSource: string,
    fragmentSource: string,
  ) {
    const vs = compile(gl, gl.VERTEX_SHADER, vertexSource);
    const fs = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
    const program = gl.createProgram();
    if (!program) throw new GLError('Could not create program');
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new GLError(`Program link failed:\n${gl.getProgramInfoLog(program)}`);
    }
    this.handle = program;
  }

  use(): this {
    this.gl.useProgram(this.handle);
    return this;
  }

  private loc(name: string): WebGLUniformLocation | null {
    if (!this.locations.has(name)) this.locations.set(name, this.gl.getUniformLocation(this.handle, name));
    return this.locations.get(name) ?? null;
  }

  int(name: string, x: number): this {
    this.gl.uniform1i(this.loc(name), x);
    return this;
  }
  float(name: string, x: number): this {
    this.gl.uniform1f(this.loc(name), x);
    return this;
  }
  vec2(name: string, x: number, y: number): this {
    this.gl.uniform2f(this.loc(name), x, y);
    return this;
  }
  ivec2(name: string, x: number, y: number): this {
    this.gl.uniform2i(this.loc(name), x, y);
    return this;
  }
  vec3(name: string, v: ArrayLike<number>): this {
    this.gl.uniform3f(this.loc(name), v[0], v[1], v[2]);
    return this;
  }
  vec4(name: string, v: ArrayLike<number>): this {
    this.gl.uniform4f(this.loc(name), v[0], v[1], v[2], v[3]);
    return this;
  }

  dispose(): void {
    this.gl.deleteProgram(this.handle);
  }
}

/** A texture plus a framebuffer that renders into it. */
export interface RenderTarget {
  readonly texture: WebGLTexture;
  readonly framebuffer: WebGLFramebuffer;
}

export interface FloatFormat {
  readonly internalFormat: GLenum;
  readonly filter: GLenum;
  readonly label: string;
}

/**
 * Picks the best renderable float format. Simulations need more precision
 * than 8-bit colour, so float render targets are required.
 */
export function chooseFloatFormat(gl: WebGL2RenderingContext): FloatFormat {
  if (gl.getExtension('EXT_color_buffer_float')) {
    const linear = !!gl.getExtension('OES_texture_float_linear');
    return { internalFormat: gl.RGBA32F, filter: linear ? gl.LINEAR : gl.NEAREST, label: 'float32' };
  }
  if (gl.getExtension('EXT_color_buffer_half_float')) {
    return { internalFormat: gl.RGBA16F, filter: gl.LINEAR, label: 'float16' };
  }
  throw new GLError('This device cannot render to floating-point textures.');
}

export function createRenderTarget(
  gl: WebGL2RenderingContext,
  format: FloatFormat,
  width: number,
  height: number,
  data: Float32Array | null,
): RenderTarget {
  const texture = gl.createTexture();
  const framebuffer = gl.createFramebuffer();
  if (!texture || !framebuffer) throw new GLError('Could not allocate a render target');
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, format.internalFormat, width, height, 0, gl.RGBA, gl.FLOAT, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, format.filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, format.filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (status !== gl.FRAMEBUFFER_COMPLETE) throw new GLError(`Framebuffer incomplete (0x${status.toString(16)})`);
  return { texture, framebuffer };
}

export function deleteRenderTarget(gl: WebGL2RenderingContext, t: RenderTarget): void {
  gl.deleteFramebuffer(t.framebuffer);
  gl.deleteTexture(t.texture);
}
