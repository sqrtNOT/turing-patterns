#version 300 es
// Blends a soft disc of `u_value` into the state around `u_center`.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_state;
uniform vec2 u_center;   // texel coordinates
uniform float u_radius;  // texels
uniform vec2 u_value;
uniform bool u_periodic;

out vec4 outState;

void main() {
  vec4 s = texelFetch(u_state, ivec2(gl_FragCoord.xy), 0);
  vec2 n = vec2(textureSize(u_state, 0));
  vec2 d = abs(gl_FragCoord.xy - u_center);
  if (u_periodic) d = min(d, n - d);
  float mask = 1.0 - smoothstep(u_radius - 1.0, u_radius, length(d));
  outState = vec4(mix(s.xy, u_value, mask), 0.0, 1.0);
}
