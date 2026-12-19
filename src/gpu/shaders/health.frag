#version 300 es
// Reduces the state to a coarse grid of per-block statistics:
//   R = max |u|, G = max |v|, B = 1 if any value is NaN or infinite.
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_state;
uniform ivec2 u_block;   // texels per output pixel, along each axis

out vec4 outHealth;

void main() {
  ivec2 size = textureSize(u_state, 0);
  ivec2 base = ivec2(gl_FragCoord.xy) * u_block;
  float maxU = 0.0;
  float maxV = 0.0;
  float bad = 0.0;
  for (int j = 0; j < u_block.y; j++) {
    for (int i = 0; i < u_block.x; i++) {
      ivec2 p = base + ivec2(i, j);
      if (p.x >= size.x || p.y >= size.y) continue;
      vec2 s = texelFetch(u_state, p, 0).xy;
      // Comparisons with NaN are false, so this also catches NaN without isnan(),
      // which some drivers optimise away.
      if (!(abs(s.x) < 1e30) || !(abs(s.y) < 1e30)) {
        bad = 1.0;
      } else {
        maxU = max(maxU, abs(s.x));
        maxV = max(maxV, abs(s.y));
      }
    }
  }
  outHealth = vec4(maxU, maxV, bad, 1.0);
}
