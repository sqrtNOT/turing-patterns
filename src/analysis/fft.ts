/**
 * Just enough Fourier analysis to measure the wavelength of a running pattern
 * and compare it against the dispersion relation.
 */

/** In-place iterative radix-2 Cooley–Tukey FFT. Length must be a power of two. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  if (n !== im.length || (n & (n - 1)) !== 0) throw new Error('FFT length must be a power of two');

  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const angle = (-2 * Math.PI) / len;
    const wRe = Math.cos(angle);
    const wIm = Math.sin(angle);
    for (let start = 0; start < n; start += len) {
      let cRe = 1;
      let cIm = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = start + k;
        const b = a + len / 2;
        const tRe = re[b] * cRe - im[b] * cIm;
        const tIm = re[b] * cIm + im[b] * cRe;
        re[b] = re[a] - tRe;
        im[b] = im[a] - tIm;
        re[a] += tRe;
        im[a] += tIm;
        const next = cRe * wRe - cIm * wIm;
        cIm = cRe * wIm + cIm * wRe;
        cRe = next;
      }
    }
  }
}

/** In-place 2D FFT of an n×n row-major field. */
export function fft2d(re: Float64Array, im: Float64Array, n: number): void {
  const rowRe = new Float64Array(n);
  const rowIm = new Float64Array(n);
  for (let y = 0; y < n; y++) {
    const o = y * n;
    rowRe.set(re.subarray(o, o + n));
    rowIm.set(im.subarray(o, o + n));
    fft(rowRe, rowIm);
    re.set(rowRe, o);
    im.set(rowIm, o);
  }
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) {
      rowRe[y] = re[y * n + x];
      rowIm[y] = im[y * n + x];
    }
    fft(rowRe, rowIm);
    for (let y = 0; y < n; y++) {
      re[y * n + x] = rowRe[y];
      im[y * n + x] = rowIm[y];
    }
  }
}

export interface RadialSpectrum {
  /** Wavenumber of each bin, in radians per grid cell. */
  readonly k: Float64Array;
  /** Mean power in each annulus. */
  readonly power: Float64Array;
}

/**
 * Azimuthally averaged power spectrum of an n×n field. The mean is removed and
 * a Hann window is applied so that cropped (non-periodic) fields don't leak.
 */
export function radialPowerSpectrum(field: ArrayLike<number>, n: number): RadialSpectrum {
  const size = n * n;
  let mean = 0;
  for (let i = 0; i < size; i++) mean += field[i];
  mean /= size;

  const hann = new Float64Array(n);
  for (let i = 0; i < n; i++) hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));

  const re = new Float64Array(size);
  const im = new Float64Array(size);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      re[y * n + x] = (field[y * n + x] - mean) * hann[x] * hann[y];
    }
  }
  fft2d(re, im, n);

  const bins = n / 2;
  const power = new Float64Array(bins);
  const counts = new Float64Array(bins);
  for (let y = 0; y < n; y++) {
    const fy = y < n / 2 ? y : y - n;
    for (let x = 0; x < n; x++) {
      const fx = x < n / 2 ? x : x - n;
      const bin = Math.round(Math.hypot(fx, fy));
      if (bin >= bins) continue;
      const i = y * n + x;
      power[bin] += re[i] * re[i] + im[i] * im[i];
      counts[bin]++;
    }
  }

  const k = new Float64Array(bins);
  for (let b = 0; b < bins; b++) {
    k[b] = (2 * Math.PI * b) / n;
    if (counts[b] > 0) power[b] /= counts[b];
  }
  return { k, power };
}

/**
 * Wavenumber of the spectral peak, refined by parabolic interpolation, or null
 * when there is no clear peak (e.g. the field is still uniform).
 */
export function dominantWavenumber(spectrum: RadialSpectrum, minBin = 2): number | null {
  const { k, power } = spectrum;
  let best = -1;
  let total = 0;
  for (let b = minBin; b < power.length; b++) {
    total += power[b];
    if (best < 0 || power[b] > power[best]) best = b;
  }
  const mean = total / Math.max(1, power.length - minBin);
  if (best < 0 || power[best] <= 1e-12 || power[best] < 4 * mean) return null;

  if (best > minBin && best < power.length - 1) {
    const [a, b, c] = [power[best - 1], power[best], power[best + 1]];
    const denom = a - 2 * b + c;
    const offset = denom !== 0 ? (0.5 * (a - c)) / denom : 0;
    return k[best] + offset * (k[1] - k[0]);
  }
  return k[best];
}
