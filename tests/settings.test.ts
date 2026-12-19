import { describe, expect, it } from 'vitest';
import { getModel } from '../src/models';
import { decodeSettings, defaultSettings, encodeSettings } from '../src/settings';

describe('URL settings', () => {
  it('round-trips', () => {
    const s = { ...defaultSettings(getModel('schnakenberg')), sweep: true, stencil: '5pt' as const, gridSize: 512 as const };
    s.params.a = 0.123;
    s.sweepRange = [0.05, 0.2, 0.5, 1.5];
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

  it('repairs an invalid sweep range', () => {
    const s = decodeSettings('#model=gray-scott&sweep=1&range=0.07,0.04,-1,0.05')!;
    expect(s.sweepRange).toEqual([0.04, 0.07, 0, 0.05]);
    const degenerate = decodeSettings('#model=gray-scott&sweep=1&range=0.05,0.05,0,1')!;
    expect(degenerate.sweepRange.slice(0, 2)).toEqual([0.03, 0.075]);
    expect(decodeSettings('#model=gray-scott&sweep=1&range=1,2,x')!.sweepRange).toEqual([0.03, 0.075, 0, 0.1]);
  });

  it('round-trips 3D settings and starts 3D with the model\'s 3D defaults', () => {
    const s = { ...defaultSettings(getModel('gierer-meinhardt'), '3d'), shape: 'torus' as const, volumeSize: 64 as const };
    s.cut = 0.4;
    expect(decodeSettings(`#${encodeSettings(s)}`)).toEqual(s);
    expect(decodeSettings('#model=gierer-meinhardt&dim=3d')!.Dv).toBe(getModel('gierer-meinhardt').volumeDefaults.Dv);
  });

  it('falls back to a built-in shape, since an uploaded mesh cannot travel in a link', () => {
    const s = decodeSettings('#model=gray-scott&dim=3d&shape=mesh&vol=7&cut=4&sweep=1')!;
    expect(s.shape).toBe('cat');
    expect(s.volumeSize).toBe(128);
    expect(s.cut).toBe(1);
    expect(s.sweep).toBe(false); // sweeping is 2D only
  });

  it('rejects unknown models', () => {
    expect(decodeSettings('#model=nope')).toBeNull();
    expect(decodeSettings('')).toBeNull();
  });
});
