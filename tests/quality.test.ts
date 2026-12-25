import { describe, expect, it } from 'vitest';
import { QUALITY_LEVELS, QualityGovernor } from '../src/gpu/quality';

const feed = (g: QualityGovernor, fps: (g: QualityGovernor) => number, samples = 40) => {
  for (let i = 0; i < samples; i++) g.sample(fps(g));
};

describe('QualityGovernor', () => {
  it('leaves a fast device alone, and ignores a single hiccup', () => {
    const g = new QualityGovernor();
    for (const fps of [60, 12, 60, 60, 20, 58]) g.sample(fps);
    expect(g.level).toBe(0);
  });

  it('steps down until a slow device keeps up, then stays', () => {
    const g = new QualityGovernor();
    // Frame time falls with the work: half drawing, half simulating.
    feed(g, ({ quality: q }) => 1000 / (40 * q.resolution ** 2 + 40 * q.steps));
    expect(1000 / (40 * g.quality.resolution ** 2 + 40 * g.quality.steps)).toBeGreaterThanOrEqual(40);
    expect(g.level).toBeGreaterThan(0);
    expect(g.level).toBeLessThan(QUALITY_LEVELS.length - 1);
  });

  it('returns to full quality when less work does not help', () => {
    const g = new QualityGovernor();
    feed(g, () => 30); // a display capped at 30 Hz
    expect(g.level).toBe(0);
  });

  it('begins low on a device known to be slow, and resets to there', () => {
    const g = new QualityGovernor();
    g.startAt(QUALITY_LEVELS.length - 1);
    feed(g, () => 5);
    g.reset();
    expect(g.level).toBe(QUALITY_LEVELS.length - 1);
  });

  it('starts over on reset', () => {
    const g = new QualityGovernor();
    feed(g, () => 25, 3);
    expect(g.level).toBe(1);
    g.reset();
    expect(g.level).toBe(0);
  });
});
