#version 300 es
// Renders the surface of the 3D domain, coloured by concentration, by
// sphere tracing its signed distance field (stored in the state's B channel).
//
// World space is the unit cube [−0.5, 0.5]³; voxel space is [0, n]³.
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_state;
uniform sampler2D u_lut;
uniform int u_n;
uniform int u_tilesX;
uniform int u_channel;     // 0: u, 1: v
uniform vec2 u_range;      // concentration mapped to the ends of the LUT
uniform vec3 u_camPos;
uniform vec3 u_camForward;
uniform vec3 u_camRight;
uniform vec3 u_camUp;
uniform float u_tanHalfFov;
uniform float u_aspect;
uniform bool u_skin;       // the chemistry runs only in a thin skin
uniform float u_cut;       // world z beyond which the shape is cut away

in vec2 v_uv;
out vec4 outColor;

const int MAX_STEPS = 320;

// One slice of the atlas, bilinearly filtered, at voxel coordinates xy.
vec4 slice(vec2 xy, int z) {
  float n = float(u_n);
  vec2 tile = vec2(z % u_tilesX, z / u_tilesX) * n;
  // Stay half a texel inside the tile so filtering never mixes in a neighbouring slice.
  vec2 p = tile + clamp(xy, vec2(0.5), vec2(n - 0.5));
  return texture(u_state, p / vec2(textureSize(u_state, 0)));
}

// Trilinear sample at a world-space point: two bilinear slices, mixed in z.
vec4 sampleVolume(vec3 world) {
  vec3 v = (world + 0.5) * float(u_n);
  float z = clamp(v.z - 0.5, 0.0, float(u_n - 1));
  int z0 = int(floor(z));
  int z1 = min(z0 + 1, u_n - 1);
  return mix(slice(v.xy, z0), slice(v.xy, z1), fract(z));
}

// Mean of the live voxels around a point; w is how much of it is live.
vec4 skinAverage(vec3 world) {
  vec3 p = (world + 0.5) * float(u_n) - 0.5;
  ivec3 b = ivec3(floor(p));
  vec3 f = p - vec3(b);
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 8; i++) {
    ivec3 corner = ivec3(i & 1, (i >> 1) & 1, i >> 2);
    vec3 m = mix(1.0 - f, f, vec3(corner));
    ivec3 v = clamp(b + corner, ivec3(0), ivec3(u_n - 1));
    vec4 s = texelFetch(u_state, ivec2((v.z % u_tilesX) * u_n + v.x, (v.z / u_tilesX) * u_n + v.y), 0);
    if (s.w > 0.5) sum += m.x * m.y * m.z * vec4(s.xyz, 1.0);
  }
  return vec4(sum.xyz / max(sum.w, 1e-6), sum.w);
}

float boxDistance(vec3 p) {
  vec3 q = abs(p) - 0.5;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}

// Distance to the visible surface in world units: the shape, clipped to the
// grid and to the cut plane.
float scene(vec3 p) {
  float shape = sampleVolume(p).z / float(u_n);
  return max(max(shape, boxDistance(p)), p.z - u_cut);
}

vec3 sceneNormal(vec3 p) {
  vec2 e = vec2(0.75 / float(u_n), 0.0);
  return normalize(vec3(
    scene(p + e.xyy) - scene(p - e.xyy),
    scene(p + e.yxy) - scene(p - e.yxy),
    scene(p + e.yyx) - scene(p - e.yyx)));
}

// Ray–box intersection with the unit cube: (entry, exit) distances.
vec2 hitBox(vec3 ro, vec3 rd) {
  vec3 inv = 1.0 / rd;
  vec3 t0 = (-0.5 - ro) * inv;
  vec3 t1 = (0.5 - ro) * inv;
  vec3 lo = min(t0, t1);
  vec3 hi = max(t0, t1);
  return vec2(max(max(lo.x, lo.y), lo.z), min(min(hi.x, hi.y), hi.z));
}

vec3 background(vec3 rd) {
  return mix(vec3(0.043, 0.051, 0.07), vec3(0.09, 0.1, 0.13), 0.5 + 0.5 * rd.y);
}

void main() {
  vec2 ndc = v_uv * 2.0 - 1.0;
  vec3 rd = normalize(u_camForward
    + ndc.x * u_aspect * u_tanHalfFov * u_camRight
    + ndc.y * u_tanHalfFov * u_camUp);
  vec3 ro = u_camPos;

  vec2 span = hitBox(ro, rd);
  if (span.x > span.y || span.y < 0.0) {
    outColor = vec4(background(rd), 1.0);
    return;
  }

  float voxel = 1.0 / float(u_n);
  float t = max(span.x, 0.0);
  bool hit = false;
  for (int i = 0; i < MAX_STEPS && t < span.y; i++) {
    float d = scene(ro + t * rd);
    if (d < 0.2 * voxel) {
      hit = true;
      break;
    }
    t += max(d * 0.9, 0.2 * voxel);
  }
  if (!hit) {
    outColor = vec4(background(rd), 1.0);
    return;
  }

  vec3 p = ro + t * rd;
  vec3 normal = sceneNormal(p);
  // Read the chemistry a little below the surface: the voxels just outside are
  // frozen and would otherwise bleed into the colour.
  vec4 s = sampleVolume(p - normal * 1.5 * voxel);
  if (u_skin) {
    // Only the skin holds any chemistry: average its voxels, and show the
    // hollow behind it, where the shape is cut open, as bare grey.
    vec4 mean = skinAverage(p - normal * voxel);
    if (mean.w < 0.05) {
      float shade = 0.4 + 0.6 * max(dot(normal, normalize(-u_camForward + 0.6 * u_camUp)), 0.0);
      outColor = vec4(vec3(0.16, 0.17, 0.20) * shade, 1.0);
      return;
    }
    s = mean;
  }
  float x = u_channel == 0 ? s.x : s.y;
  float k = clamp((x - u_range.x) / (u_range.y - u_range.x), 0.0, 1.0);
  vec3 albedo = texture(u_lut, vec2(k, 0.5)).rgb;

  vec3 light = normalize(-u_camForward + 0.6 * u_camUp + 0.3 * u_camRight);
  float diffuse = max(dot(normal, light), 0.0);
  float rim = pow(1.0 - max(dot(normal, -rd), 0.0), 3.0);
  vec3 colour = albedo * (0.35 + 0.75 * diffuse) + 0.12 * rim;
  // NaN means the integration blew up: show it loudly instead of silently.
  outColor = isnan(x) ? vec4(1.0, 0.0, 0.4, 1.0) : vec4(colour, 1.0);
}
