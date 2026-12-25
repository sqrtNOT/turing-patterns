#version 300 es
// Renders the 3D domain as a lava lamp: a glass shape on a glowing foot, with
// wax wherever the displayed chemical is concentrated (above u_wax).
// The solver works on the whole volume, so the blobs are really in there.
//
// World space is the unit cube [−0.5, 0.5]³. Lengths inside the shape are in
// "units" of 1/128 of the cube, so the look is the same at every grid size.
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_state;
uniform int u_n;
uniform int u_tilesX;
uniform int u_channel;     // 0: u, 1: v
uniform vec2 u_range;      // concentration at the ends of the colour range
uniform float u_wax;       // wax begins here, as a fraction of the range
uniform bool u_filtered;   // the state texture can be sampled bilinearly
uniform vec3 u_camPos;
uniform vec3 u_camForward;
uniform vec3 u_camRight;
uniform vec3 u_camUp;
uniform float u_tanHalfFov;
uniform float u_aspect;
uniform float u_cut;       // world z beyond which the shape is cut away
uniform float u_floor;     // world y of the lamp's foot, just under the shape
uniform float u_footRadius;
uniform float u_skin;      // depth of the skin the chemistry runs in, in units; 0 if it fills the shape

in vec2 v_uv;
out vec4 outColor;

const int MAX_STEPS = 420;
const float UNIT = 1.0 / 128.0;
const float STEEPNESS = 6.5;   // units of wax depth per range of concentration

vec4 voxel(ivec3 v) {
  v = clamp(v, ivec3(0), ivec3(u_n - 1));
  return texelFetch(u_state, ivec2((v.z % u_tilesX) * u_n + v.x, (v.z / u_tilesX) * u_n + v.y), 0);
}

vec4 slice(vec2 xy, int z) {
  float n = float(u_n);
  vec2 tile = vec2(z % u_tilesX, z / u_tilesX) * n;
  vec2 p = tile + clamp(xy, vec2(0.5), vec2(n - 0.5));
  return textureLod(u_state, p / vec2(textureSize(u_state, 0)), 0.0);
}

float shown(vec4 s) {
  return ((u_channel == 0 ? s.x : s.y) - u_range.x) / (u_range.y - u_range.x);
}

float clipped(float sdf, vec3 world) {
  return max(sdf * 128.0 / float(u_n), (world.z - u_cut) * 128.0);
}

// (concentration as a fraction of the range, signed distance in units).
vec2 sampleField(vec3 world) {
  vec3 p = (world + 0.5) * float(u_n) - 0.5;
  if (u_filtered) {
    // Two bilinear fetches do, except next to the surface.
    float z = clamp(p.z, 0.0, float(u_n - 1));
    int z0 = int(floor(z));
    vec4 s = mix(slice(p.xy + 0.5, z0), slice(p.xy + 0.5, min(z0 + 1, u_n - 1)), fract(z));
    float depth = -s.z * 128.0 / float(u_n);
    if (u_skin > 0.0 && depth > u_skin + 2.0 * 128.0 / float(u_n)) return vec2(0.0, clipped(s.z, world));
    if (abs(s.z) > 1.8 && u_skin == 0.0) return vec2(shown(s), clipped(s.z, world));
  }
  // The other voxels are frozen, so average only the simulated ones.
  ivec3 b = ivec3(floor(p));
  vec3 f = p - vec3(b);
  float sum = 0.0, weight = 0.0, sdf = 0.0;
  for (int i = 0; i < 8; i++) {
    ivec3 corner = ivec3(i & 1, (i >> 1) & 1, i >> 2);
    vec3 m = mix(1.0 - f, f, vec3(corner));
    float w = m.x * m.y * m.z;
    vec4 s = voxel(b + corner);
    sdf += w * s.z;
    if (s.w > 0.5) {
      sum += w * shown(s);
      weight += w;
    }
  }
  return vec2(weight > 1e-4 ? sum / weight : 0.0, clipped(sdf, world));
}

float distanceAt(vec3 world) {
  return sampleField(world).y;
}

float smoothMin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

// Positive inside the wax, which is rounded off just before it meets the glass.
float wax(vec2 field) {
  float w = smoothMin((field.x - u_wax) * STEEPNESS, -field.y - 0.55, 1.6);
  // A skin is thin, so its wax sits on the glass as patches, with nothing behind.
  return u_skin > 0.0 ? min((field.x - u_wax) * STEEPNESS, min(-field.y - 0.1, u_skin + field.y)) : w;
}

float waxAt(vec3 world) {
  return wax(sampleField(world));
}

vec3 glassNormal(vec3 p) {
  vec2 e = vec2(1.1 * UNIT, 0.0);
  return normalize(vec3(
    distanceAt(p + e.xyy) - distanceAt(p - e.xyy),
    distanceAt(p + e.yxy) - distanceAt(p - e.yxy),
    distanceAt(p + e.yyx) - distanceAt(p - e.yyx)) + 1e-6);
}

vec3 waxNormal(vec3 p) {
  vec2 e = vec2(0.8 * UNIT, 0.0);
  return -normalize(vec3(
    waxAt(p + e.xyy) - waxAt(p - e.xyy),
    waxAt(p + e.yxy) - waxAt(p - e.yxy),
    waxAt(p + e.yyx) - waxAt(p - e.yyx)) + 1e-6);
}

// Wax colour by height above the lamp's bulb, 0 to 1.
vec3 heat(float h) {
  vec3 low = mix(vec3(1.0, 0.62, 0.10), vec3(1.0, 0.24, 0.06), smoothstep(0.0, 0.45, h));
  return mix(low, vec3(0.98, 0.08, 0.34), smoothstep(0.4, 1.0, h));
}

vec2 hitBox(vec3 ro, vec3 rd) {
  vec3 inv = 1.0 / rd;
  vec3 t0 = (-0.5 - ro) * inv;
  vec3 t1 = (0.5 - ro) * inv;
  vec3 lo = min(t0, t1);
  vec3 hi = max(t0, t1);
  return vec2(max(max(lo.x, lo.y), lo.z), min(min(hi.x, hi.y), hi.z));
}

vec3 backdrop(vec2 uv) {
  vec2 d = uv - vec2(0.0, -0.15);
  return mix(vec3(0.030, 0.010, 0.045), vec3(0.085, 0.018, 0.075), exp(-2.2 * dot(d, d)));
}

// The lamp's foot, a metal cone with a glowing top, or the backdrop. `dist` is
// how far along the ray it is. Seen from below there is no foot, so the shape
// can be inspected from there too.
vec3 foot(vec3 ro, vec3 rd, vec2 uv, out float dist) {
  dist = 1e9;
  vec3 back = backdrop(uv);
  if (ro.y < u_floor) return back;
  float R = u_footRadius;
  float t = (u_floor - ro.y) / rd.y;
  if (t > 0.0) {
    vec3 p = ro + t * rd;
    float r = length(p.xz);
    if (r < R) {
      dist = t;
      float g = exp(-3.5 * r * r / (R * R));
      vec3 glow = mix(vec3(0.55, 0.10, 0.05), vec3(1.0, 0.50, 0.14), g) * (0.18 + 0.75 * g);
      vec3 above = vec3(p.x, u_floor + 0.012, p.z);
      if (max(abs(p.x), abs(p.z)) < 0.5) glow *= mix(0.45, 1.0, smoothstep(0.0, 14.0, distanceAt(above)));
      vec3 metal = vec3(0.34, 0.25, 0.24) * (0.5 + 0.5 * pow(abs(cos(atan(p.z, p.x) * 2.0 + 0.6)), 6.0));
      return mix(glow, metal, smoothstep(R - 0.030, R - 0.024, r));
    }
  }
  const float SLOPE = 0.30;
  float ry = R + SLOPE * (u_floor - ro.y);
  float A = dot(rd.xz, rd.xz) - SLOPE * SLOPE * rd.y * rd.y;
  float B = dot(ro.xz, rd.xz) + SLOPE * rd.y * ry;
  float C = dot(ro.xz, ro.xz) - ry * ry;
  float D = B * B - A * C;
  if (D <= 0.0) return back;
  float s = (-B - sqrt(D)) / A;
  float y = ro.y + s * rd.y - u_floor;
  if (s <= 0.0 || y > 0.0 || y < -0.4) return back;
  dist = s;
  vec3 p = ro + s * rd;
  float across = dot(normalize(vec3(p.x, SLOPE * R, p.z)), u_camRight);
  float sheen = exp(-60.0 * pow(across + 0.45, 2.0)) + 0.6 * exp(-90.0 * pow(across - 0.55, 2.0)) + 0.12;
  vec3 colour = vec3(0.32, 0.23, 0.23) * sheen + vec3(0.225, 0.075, 0.02) * exp(y * 22.0);
  return max(colour * smoothstep(-0.4, -0.05, y + 0.02), back * 0.6);
}

float dither(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

vec3 trace(vec3 ro, vec3 rd, vec2 uv) {
  float footDistance;
  vec3 back = foot(ro, rd, uv, footDistance);
  vec2 span = hitBox(ro, rd);
  if (span.x > span.y || span.y < 0.0) return back;

  vec3 colour = vec3(0.0);
  float through = 1.0;      // light still coming from further along the ray
  bool inside = false;
  bool refracted = false;
  float travelled = 0.0;    // before the ray was bent
  float t = max(span.x, 0.0) + dither(gl_FragCoord.xy) * 0.2 * UNIT;

  for (int i = 0; i < MAX_STEPS; i++) {
    if (t > span.y || t + travelled > footDistance || through < 0.02) break;
    vec3 p = ro + t * rd;
    vec2 field = sampleField(p);

    if (!inside) {
      if (field.y > 0.0) {
        t += max(field.y * 0.75, 0.22) * UNIT;
        continue;
      }
      inside = true;
      vec3 n = glassNormal(p);
      float fresnel = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
      vec3 r = reflect(rd, n);
      vec3 key = normalize(0.8 * u_camUp - 0.55 * u_camRight - 0.45 * u_camForward);
      vec3 fill = normalize(0.25 * u_camUp + 0.9 * u_camRight - 0.2 * u_camForward);
      float glint = 0.75 * pow(max(dot(r, key), 0.0), 70.0) + 0.18 * pow(max(dot(r, fill), 0.0), 30.0);
      vec3 rim = mix(vec3(1.0, 0.36, 0.20), vec3(0.62, 0.30, 0.95), smoothstep(-0.3, 0.4, p.y));
      colour += through * (rim * fresnel * 0.55 + vec3(1.0, 0.93, 0.88) * glint
        + vec3(0.10, 0.04, 0.01) * max(-n.y, 0.0));
      through *= 1.0 - 0.55 * fresnel;
      vec3 bent = refract(rd, n, 1.0 / 1.13);
      if (!refracted && dot(bent, bent) > 0.1) {
        refracted = true;
        ro = p;
        rd = bent;
        travelled = t;
        t = 0.0;
        span = vec2(0.0, hitBox(ro, rd).y);
      }
    } else if (field.y > 0.25) {
      inside = false;
      t += 0.3 * UNIT;
      continue;
    }

    float w = wax(field);
    float h = clamp((p.y - u_floor) / 0.92, 0.0, 1.0);
    vec3 warm = heat(h);
    if (w > 0.0) {
      vec3 n = waxNormal(p);
      float facing = max(dot(n, -rd), 0.0);
      vec3 lit = warm * (0.48 + 0.60 * (0.5 - 0.5 * n.y) + 0.42 * facing);
      lit += vec3(0.22, 0.12, 0.04) * facing * facing * facing;
      vec3 key = normalize(0.8 * u_camUp - 0.5 * u_camRight - 0.4 * u_camForward);
      lit += 0.22 * pow(max(dot(reflect(rd, n), key), 0.0), 24.0);
      return colour + through * lit;
    }
    // Liquid: faintly tinted, and lit up by the wax near it.
    float ds = clamp(-0.35 * w, 0.35, 0.9);
    vec3 tint = mix(vec3(0.55, 0.09, 0.05), vec3(0.26, 0.05, 0.34), smoothstep(0.0, 0.6, h));
    colour += through * ds * (tint * 0.0065 + warm * 0.030 * exp(1.1 * w));
    through *= exp(-0.013 * ds);
    t += ds * UNIT;
  }
  return colour + through * back;
}

void main() {
  vec2 ndc = v_uv * 2.0 - 1.0;
  vec3 rd = normalize(u_camForward
    + ndc.x * u_aspect * u_tanHalfFov * u_camRight
    + ndc.y * u_tanHalfFov * u_camUp);
  vec3 c = trace(u_camPos, rd, vec2(ndc.x * u_aspect, ndc.y));
  c = pow(1.0 - exp(-1.35 * c), vec3(1.0 / 1.12));
  outColor = vec4(c + (dither(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
