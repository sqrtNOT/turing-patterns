#version 300 es
// Maps one chemical's concentration through a colour lookup table.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_state;
uniform sampler2D u_lut;
uniform int u_channel;   // 0: u, 1: v
uniform vec2 u_range;    // concentration mapped to the ends of the LUT

in vec2 v_uv;
out vec4 outColor;

void main() {
  vec4 s = texture(u_state, v_uv);
  float x = u_channel == 0 ? s.x : s.y;
  float t = clamp((x - u_range.x) / (u_range.y - u_range.x), 0.0, 1.0);
  // NaN means the integration blew up: show it loudly instead of silently.
  outColor = isnan(x) ? vec4(1.0, 0.0, 0.4, 1.0) : vec4(texture(u_lut, vec2(t, 0.5)).rgb, 1.0);
}
