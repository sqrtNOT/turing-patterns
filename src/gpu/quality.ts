/** What a device that can't keep up is asked to draw and compute, as fractions of the full amount. */
export interface Quality {
  /** Canvas resolution, per axis. */
  readonly resolution: number;
  /** Simulation steps per frame. */
  readonly steps: number;
}

export const QUALITY_LEVELS: readonly Quality[] = [
  { resolution: 1, steps: 1 },
  { resolution: 0.75, steps: 1 },
  { resolution: 0.75, steps: 0.5 },
  { resolution: 0.6, steps: 0.25 },
  { resolution: 0.5, steps: 0.125 },
  { resolution: 0.4, steps: 0.0625 },
];

/** Below this many frames a second the view no longer feels smooth. */
const TOO_SLOW = 40;
/** Below this, take the levels two at a time. */
const VERY_SLOW = 10;
/** By this level the work has at least halved, so the frame rate should have risen. */
const JUDGE_AT = 3;

/**
 * Steps the quality down while the frame rate stays low. It never steps back
 * up by itself, which would make the picture pulse; `reset` starts over when
 * the workload changes. If doing far less work doesn't help, something else is
 * limiting the frame rate (a 30 Hz display, a battery saver), so it returns to
 * full quality and stays there.
 */
export class QualityGovernor {
  level: number;
  private slowSamples = 0;
  private fpsAtFull = 0;
  private givenUp = false;

  /** @param start the level to begin at, for devices known to be slow. */
  constructor(private start = 0) {
    this.level = start;
  }

  /** Begins from another level, now and after each reset. */
  startAt(level: number): void {
    this.start = level;
    this.reset();
  }

  get quality(): Quality {
    return QUALITY_LEVELS[this.level];
  }

  reset(): void {
    this.level = this.start;
    this.slowSamples = 0;
    this.givenUp = false;
  }

  /** Takes a frame-rate reading; returns whether the level changed. */
  sample(fps: number): boolean {
    if (this.givenUp || fps >= TOO_SLOW) {
      this.slowSamples = 0;
      return false;
    }
    // One slow reading is often just a shader compiling, or the tab coming back into view.
    if (++this.slowSamples < 2) return false;
    this.slowSamples = 0;
    if (this.level === this.start) this.fpsAtFull = fps;
    if (this.start === 0 && this.level >= JUDGE_AT && fps < 1.15 * this.fpsAtFull) {
      this.level = 0;
      this.givenUp = true;
      return true;
    }
    if (this.level === QUALITY_LEVELS.length - 1) return false;
    this.level = Math.min(this.level + (fps < VERY_SLOW ? 2 : 1), QUALITY_LEVELS.length - 1);
    return true;
  }
}
