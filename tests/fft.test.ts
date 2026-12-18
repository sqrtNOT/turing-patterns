import { describe, expect, it } from 'vitest';
import { dominantWavenumber, fft, radialPowerSpectrum } from '../src/analysis/fft';

describe('fft', () => {
  it('matches a direct DFT', () => {
    const n = 16;
    const re = Float64Array.from({ length: n }, (_, i) => Math.sin(i) + 0.3 * i);
    const im = new Float64Array(n);
    const [x, y] = [Float64Array.from(re), Float64Array.from(im)];
    fft(x, y);
    for (let k = 0; k < n; k++) {
      let sr = 0;
      let si = 0;
      for (let t = 0; t < n; t++) {
        sr += re[t] * Math.cos((-2 * Math.PI * k * t) / n);
        si += re[t] * Math.sin((-2 * Math.PI * k * t) / n);
      }
      expect(x[k]).toBeCloseTo(sr, 9);
      expect(y[k]).toBeCloseTo(si, 9);
    }
  });

  it('rejects lengths that are not powers of two', () => {
    expect(() => fft(new Float64Array(6), new Float64Array(6))).toThrow();
  });
});

describe('radialPowerSpectrum', () => {
  it('finds the wavenumber of a plane wave', () => {
    const n = 128;
    const cycles = 10;
    const field = new Float64Array(n * n);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) field[y * n + x] = Math.cos((2 * Math.PI * cycles * (x + 0.5 * y)) / n);
    const k = dominantWavenumber(radialPowerSpectrum(field, n));
    const expected = ((2 * Math.PI) / n) * Math.hypot(cycles, cycles / 2);
    expect(k).not.toBeNull();
    expect(Math.abs(k! - expected) / expected).toBeLessThan(0.05);
  });

  it('reports no pattern for a uniform field', () => {
    const n = 32;
    expect(dominantWavenumber(radialPowerSpectrum(new Float64Array(n * n).fill(3), n))).toBeNull();
  });
});
