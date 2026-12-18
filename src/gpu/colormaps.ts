/**
 * Colour maps as evenly spaced stops, expanded into a 256-entry lookup table
 * that the display shader samples. Viridis, magma and inferno are sampled from
 * the matplotlib maps (CC0) and are perceptually uniform.
 */
export const COLORMAPS = {
  viridis: ['#440154', '#482878', '#3e4989', '#31688e', '#26828e', '#1f9e89', '#35b779', '#6ece58', '#b5de2b', '#fde725'],
  magma: ['#000004', '#180f3d', '#440f76', '#721f81', '#9e2f7f', '#cd4071', '#f1605d', '#fd9668', '#feca8d', '#fcfdbf'],
  inferno: ['#000004', '#1b0c41', '#4a0c6b', '#781c6d', '#a52c60', '#cf4446', '#ed6925', '#fb9b06', '#f7d13d', '#fcffa4'],
  ink: ['#f4efe4', '#d9d0bd', '#8f8572', '#3d382f', '#16140f'],
  grey: ['#0b0c10', '#f4f4f5'],
} as const satisfies Record<string, readonly string[]>;

export type ColormapId = keyof typeof COLORMAPS;
export const COLORMAP_IDS = Object.keys(COLORMAPS) as ColormapId[];

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** 256×1 RGBA8 lookup table for the given map. */
export function colormapLut(id: ColormapId, size = 256): Uint8Array {
  const stops = COLORMAPS[id].map(hexToRgb);
  const lut = new Uint8Array(size * 4);
  for (let i = 0; i < size; i++) {
    const t = (i / (size - 1)) * (stops.length - 1);
    const j = Math.min(stops.length - 2, Math.floor(t));
    const f = t - j;
    for (let c = 0; c < 3; c++) lut[4 * i + c] = Math.round(stops[j][c] * (1 - f) + stops[j + 1][c] * f);
    lut[4 * i + 3] = 255;
  }
  return lut;
}

/** CSS gradient for UI swatches. */
export const colormapCss = (id: ColormapId): string => `linear-gradient(90deg, ${COLORMAPS[id].join(', ')})`;
