#version 300 es
// One explicit Euler step of  ∂s/∂t = D ∇²s + R(s),  s = (u, v).
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_state;
uniform vec4 u_params;      // packed model params
uniform vec2 u_diffusion;   // (D_u, D_v)
uniform float u_dt;
uniform int u_stencil;      // 0: 5-point, 1: 9-point
uniform int u_boundary;     // 0: periodic, 1: no-flux (Neumann)

// Parameter sweep: replace two params with values that vary across the domain.
uniform bool u_sweep;
uniform vec4 u_sweepMaskX;  // one-hot: which param varies along x
uniform vec4 u_sweepMaskY;  // one-hot: which param varies along y
uniform vec4 u_sweepRange;  // (x min, x max, y min, y max)

out vec4 outState;

ivec2 wrapCoord(ivec2 p, ivec2 n) {
  return u_boundary == 0 ? (p + n) % n : clamp(p, ivec2(0), n - 1);
}

vec2 at(ivec2 p, ivec2 n) {
  return texelFetch(u_state, wrapCoord(p, n), 0).xy;
}

vec2 reaction(vec2 s, vec4 p) {
#pragma REACTION
}

void main() {
  ivec2 n = textureSize(u_state, 0);
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec2 c = at(p, n);

  vec2 edges = at(p + ivec2(1, 0), n) + at(p + ivec2(-1, 0), n)
             + at(p + ivec2(0, 1), n) + at(p + ivec2(0, -1), n);
  vec2 lap;
  if (u_stencil == 0) {
    lap = edges - 4.0 * c;
  } else {
    vec2 corners = at(p + ivec2(1, 1), n) + at(p + ivec2(-1, 1), n)
                 + at(p + ivec2(1, -1), n) + at(p + ivec2(-1, -1), n);
    lap = (4.0 * edges + corners - 20.0 * c) / 6.0;
  }

  vec4 params = u_params;
  if (u_sweep) {
    vec2 t = (vec2(p) + 0.5) / vec2(n);
    params = mix(params, vec4(mix(u_sweepRange.x, u_sweepRange.y, t.x)), u_sweepMaskX);
    params = mix(params, vec4(mix(u_sweepRange.z, u_sweepRange.w, t.y)), u_sweepMaskY);
  }

  vec2 next = c + u_dt * (u_diffusion * lap + reaction(c, params));
  outState = vec4(next, 0.0, 1.0);
}
