import { describe, expect, it } from 'vitest';
import { getModel } from '../src/models';
import { decodeSettings, defaultSettings, encodeSettings } from '../src/settings';

describe('URL settings', () => {
  it('round-trips', () => {
    const s = { ...defaultSettings(getModel('schnakenberg')), sweep: true, stencil: '5pt' as const, gridSize: 512 as const };
    s.params.a = 0.123;
    expect(decodeSettings(`#${encodeSettings(s)}`)).toEqual(s);
  });

  it('clamps out-of-range values and ignores junk', () => {
    const s = decodeSettings('#model=gray-scott&F=9&k=abc&dt=-5&grid=333&stencil=7pt&cmap=nope&evil=1')!;
    expect(s.params.F).toBe(0.1);
    expect(s.params.k).toBe(getModel('gray-scott').defaults.params.k);
    expect(s.dt).toBe(0.01);
    expect(s.gridSize).toBe(256);
    expect(s.stencil).toBe('9pt');
    expect(s.colormap).toBe('viridis');
  });

  it('rejects unknown models', () => {
    expect(decodeSettings('#model=nope')).toBeNull();
    expect(decodeSettings('')).toBeNull();
  });
});
