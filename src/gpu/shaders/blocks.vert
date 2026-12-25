#version 300 es
// Covers only the listed square blocks of the state texture, one instance per
// block, so a pass can skip the empty space around a shape.
in vec2 a_block;          // a block's corner, in texels
uniform vec2 u_size;      // state texture size, in texels
uniform float u_blockSize;

void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4((a_block + corner * u_blockSize) / u_size * 2.0 - 1.0, 0.0, 1.0);
}
