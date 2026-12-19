#version 300 es
// One explicit Euler step of  ∂s/∂t = D ∇²s + R(s)  on a 3D grid of voxels.
//
// The n×n×n grid is stored as an atlas of n×n slices (see src/sim/volume.ts).
// Each texel holds (u, v, sdf, 1); only voxels inside the shape (sdf < 0) are
// simulated. A neighbour outside the shape or the grid is replaced by the
// voxel itself, so nothing flows through the surface (no-flux boundary).
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_state;
uniform int u_n;           // voxels per axis
uniform int u_tilesX;      // slices per atlas row
uniform vec4 u_params;     // packed model params
uniform vec2 u_diffusion;  // (D_u, D_v)
uniform float u_dt;

out vec4 outState;

ivec3 voxelOf(ivec2 t) {
  return ivec3(t.x % u_n, t.y % u_n, t.x / u_n + (t.y / u_n) * u_tilesX);
}

ivec2 texelOf(ivec3 v) {
  return ivec2((v.z % u_tilesX) * u_n + v.x, (v.z / u_tilesX) * u_n + v.y);
}

vec2 neighbour(ivec3 q, vec2 self) {
  if (any(lessThan(q, ivec3(0))) || any(greaterThanEqual(q, ivec3(u_n)))) return self;
  vec4 s = texelFetch(u_state, texelOf(q), 0);
  return s.z < 0.0 ? s.xy : self;
}

vec2 reaction(vec2 s, vec4 p) {
#pragma REACTION
}

void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  vec4 c = texelFetch(u_state, t, 0);
  ivec3 v = voxelOf(t);
  if (c.z >= 0.0 || v.z >= u_n) {
    outState = c;  // outside the shape, or a spare tile: frozen
    return;
  }
  vec2 sum = neighbour(v + ivec3(1, 0, 0), c.xy) + neighbour(v - ivec3(1, 0, 0), c.xy)
           + neighbour(v + ivec3(0, 1, 0), c.xy) + neighbour(v - ivec3(0, 1, 0), c.xy)
           + neighbour(v + ivec3(0, 0, 1), c.xy) + neighbour(v - ivec3(0, 0, 1), c.xy);
  vec2 lap = sum - 6.0 * c.xy;
  vec2 next = c.xy + u_dt * (u_diffusion * lap + reaction(c.xy, u_params));
  outState = vec4(next, c.zw);
}
