#version 300 es
// Blends a soft ball of `u_value` into the voxels around `u_center`,
// touching only voxels where the chemistry runs.
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_state;
uniform int u_n;
uniform int u_tilesX;
uniform vec3 u_center;   // voxel coordinates
uniform float u_radius;  // voxels
uniform vec2 u_value;

out vec4 outState;

void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  vec4 s = texelFetch(u_state, t, 0);
  vec3 v = vec3(t.x % u_n, t.y % u_n, t.x / u_n + (t.y / u_n) * u_tilesX) + 0.5;
  float mask = s.w > 0.5 ? 1.0 - smoothstep(u_radius - 1.0, u_radius, length(v - u_center)) : 0.0;
  outState = vec4(mix(s.xy, u_value, mask), s.zw);
}
