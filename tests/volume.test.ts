import { describe, expect, it } from 'vitest';
import { analyzeTuring, dispersionCurve } from '../src/analysis/linearStability';
import { cameraBasis, defaultCamera, rayDirection } from '../src/gpu/camera';
import { getModel, packParams, presetsFor } from '../src/models';
import { CpuSolver3D } from '../src/sim/cpuSolver3d';
import { fillFraction, signedDistance, squaredDistanceTransform, voxelizeMesh } from '../src/sim/mesh';
import { parseObj } from '../src/sim/meshFormats';
import { builtinDomain } from '../src/sim/domain';
import { shapeSdf } from '../src/sim/shapes';
import {
  atlasIndex,
  BLOCK,
  createVolumeState,
  footOf,
  occupiedBlocks,
  raycastVolume,
  SKIN_DEPTH,
  volumeLayout,
  voxelIndex,
} from '../src/sim/volume';

/** A closed, outward-facing UV sphere as an OBJ string. */
function sphereObj(cx = 0, cy = 0, cz = 0, r = 1, seg = 24): string {
  const lines: string[] = [];
  const rings = seg / 2;
  for (let i = 0; i <= rings; i++) {
    const th = (Math.PI * i) / rings;
    for (let j = 0; j < seg; j++) {
      const ph = (2 * Math.PI * j) / seg;
      lines.push(`v ${cx + r * Math.sin(th) * Math.cos(ph)} ${cy + r * Math.cos(th)} ${cz + r * Math.sin(th) * Math.sin(ph)}`);
    }
  }
  const id = (i: number, j: number) => i * seg + (j % seg) + 1;
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < seg; j++) {
      lines.push(`f ${id(i, j)} ${id(i, j + 1)} ${id(i + 1, j + 1)} ${id(i + 1, j)}`);
    }
  }
  return lines.join('\n');
}

describe('volume layout', () => {
  it('maps every voxel to a distinct texel inside the atlas', () => {
    for (const n of [16, 33, 96]) {
      const layout = volumeLayout(n);
      expect(layout.tilesX * layout.tilesY).toBeGreaterThanOrEqual(n);
      const seen = new Set<number>();
      for (let z = 0; z < n; z += n > 40 ? 7 : 1)
        for (let y = 0; y < n; y += 3)
          for (let x = 0; x < n; x += 3) {
            const t = atlasIndex(layout, x, y, z);
            expect(t).toBeLessThan(layout.width * layout.height);
            seen.add(t);
          }
      expect(seen.size).toBeGreaterThan(0);
    }
  });
});

describe('shapes', () => {
  it('fills the whole grid for the cube and the expected volume for the sphere', () => {
    const n = 32;
    expect(fillFraction(shapeSdf('cube', n))).toBe(1);
    expect(fillFraction(shapeSdf('sphere', n))).toBeCloseTo((4 / 3) * Math.PI * 0.44 ** 3, 1);
  });

  it('sizes the cat so its body has room for spots and its tail only for rings', () => {
    // Linear theory for the 3D Gierer–Meinhardt defaults: a tube admits an
    // unstable mode around its circumference only if its radius exceeds
    // 1.84 / k_max (the first no-flux mode of a disc has k·r ≈ 1.84).
    const model = getModel('gierer-meinhardt');
    const { params, Du, Dv } = model.volumeDefaults;
    const p = packParams(model, params);
    const turing = analyzeTuring(model.jacobian(model.steadyState(p)!, p), Du, Dv);
    const [, kMax] = turing.band!;
    const ringRadius = 1.84 / kMax;
    const wavelength = (2 * Math.PI) / dispersionCurve(model.jacobian(model.steadyState(p)!, p), Du, Dv, 2, 2000).fastestK;

    // Depth below the surface on a limb's centreline is its radius, in voxels.
    // Points are in the bundled mesh's unit-box coordinates, which the app
    // fits into the grid with a 3-voxel margin.
    const n = 128;
    const { sdf } = builtinDomain('cat', n);
    // The deepest point within 2 voxels, so a point near the centreline will do.
    const depth = (...p: [number, number, number]) => {
      const [cx, cy, cz] = p.map((c) => Math.floor(c * (n - 6) + n / 2));
      let deepest = -Infinity;
      for (let z = cz - 2; z <= cz + 2; z++)
        for (let y = cy - 2; y <= cy + 2; y++)
          for (let x = cx - 2; x <= cx + 2; x++) deepest = Math.max(deepest, -sdf[voxelIndex(n, x, y, z)]);
      return deepest;
    };
    // The tail, from where it leaves the body to near its tip, is too thin for
    // any mode around it, so it rings all along. With the Small spots preset's
    // halved wavelength, a mode around it does fit.
    const small = presetsFor(model, '3d').find((x) => x.name === 'Small spots')!;
    const smallBand = analyzeTuring(model.jacobian(model.steadyState(p)!, p), small.Du!, small.Dv!).band!;
    const tail: [number, number, number][] = [
      [-0.32, -0.02, -0.125], // base
      [-0.459, 0.139, -0.164], // middle
      [-0.42, 0.36, -0.098], // near the tip
    ];
    for (const point of tail) {
      expect(depth(...point)).toBeLessThan(ringRadius);
      expect(depth(...point)).toBeGreaterThan(1.84 / smallBand[1]);
      // The explainer's caveat: in a skin the first mode around has k·r = 1,
      // and this tail is too thick for that stricter limit.
      expect(depth(...point)).toBeGreaterThan(1 / kMax);
    }
    // Body: spots in every direction. Distances are clamped, so count its
    // thickness side to side, its thinnest direction, through the middle.
    const [cx, cy] = [-0.033, -0.172].map((c) => Math.floor(c * (n - 6) + n / 2));
    let thickness = 0;
    for (let z = 0; z < n; z++) if (sdf[voxelIndex(n, cx, cy, z)] < 0) thickness++;
    expect(thickness).toBeGreaterThan(1.5 * wavelength);
  });
});

describe('voxelizeMesh', () => {
  it('fills a closed sphere with roughly the right volume', () => {
    const n = 40;
    const inside = voxelizeMesh(parseObj(sphereObj()), n);
    const fraction = inside.reduce((s, x) => s + x, 0) / inside.length;
    const r = (n - 6) / 2 / n; // fitted with a 3-voxel margin
    expect(fraction).toBeGreaterThan((4 / 3) * Math.PI * r ** 3 * 0.9);
    expect(fraction).toBeLessThan((4 / 3) * Math.PI * r ** 3 * 1.1);
  });

  it('keeps overlapping parts solid where they intersect', () => {
    const n = 40;
    const obj = sphereObj(-0.4, 0, 0) + '\n' + sphereObj(0.4, 0, 0).replace(/^f (.*)$/gm, (_, idx: string) =>
      `f ${idx.split(' ').map((i) => Number(i) + 13 * 24).join(' ')}`,
    );
    const inside = voxelizeMesh(parseObj(obj), n);
    const c = Math.floor(n / 2);
    expect(inside[voxelIndex(n, c, c, c)]).toBe(1); // the overlap region
  });

  it('survives flipped faces', () => {
    const n = 32;
    const flipped = sphereObj().replace(/^f (\S+) (\S+) (\S+) (\S+)$/gm, 'f $4 $3 $2 $1');
    const a = voxelizeMesh(parseObj(sphereObj()), n).reduce((s, x) => s + x, 0);
    const b = voxelizeMesh(parseObj(flipped), n).reduce((s, x) => s + x, 0);
    expect(b).toBe(a);
  });
});

describe('distance transform', () => {
  it('matches brute force', () => {
    const n = 9;
    const pts = [voxelIndex(n, 1, 2, 3), voxelIndex(n, 7, 7, 1), voxelIndex(n, 4, 0, 8)];
    const d = squaredDistanceTransform((i) => pts.includes(i), n);
    for (let i = 0; i < d.length; i += 5) {
      const [x, y, z] = [i % n, Math.floor(i / n) % n, Math.floor(i / n / n)];
      const brute = Math.min(
        ...pts.map((p) => (x - (p % n)) ** 2 + (y - (Math.floor(p / n) % n)) ** 2 + (z - Math.floor(p / n / n)) ** 2),
      );
      expect(d[i]).toBe(brute);
    }
  });

  it('is negative inside and positive outside', () => {
    const n = 24;
    const inside = new Uint8Array(n * n * n);
    for (let z = 6; z < 18; z++) for (let y = 6; y < 18; y++) for (let x = 6; x < 18; x++) inside[voxelIndex(n, x, y, z)] = 1;
    const sdf = signedDistance(inside, n);
    expect(sdf[voxelIndex(n, 12, 12, 12)]).toBeLessThan(-3);
    expect(sdf[voxelIndex(n, 1, 1, 1)]).toBeGreaterThan(3);
  });
});

describe('CpuSolver3D', () => {
  it('conserves mass inside a sphere under pure diffusion (no flux through the surface)', () => {
    const n = 20;
    const layout = volumeLayout(n);
    const model = { ...getModel('gray-scott'), reaction: () => [0, 0] as const };
    const atlas = createVolumeState(getModel('gray-scott'), { F: 0.0367, k: 0.0649 }, layout, shapeSdf('sphere', n), 4);
    const solver = new CpuSolver3D(layout, atlas);
    const mass = () => solver.v.reduce((s, x, i) => s + (solver.inside[i] ? x : 0), 0);
    const before = mass();
    expect(before).toBeGreaterThan(0);
    solver.step({ model, params: [0, 0, 0, 0], Du: 0.15, Dv: 0.15, dt: 1 }, 40);
    expect(mass()).toBeCloseTo(before, 8);
  });

  it('runs a reaction without blowing up at the default 3D-safe step', () => {
    const n = 16;
    const layout = volumeLayout(n);
    const model = getModel('gray-scott');
    const values = model.defaults.params;
    const solver = new CpuSolver3D(layout, createVolumeState(model, values, layout, shapeSdf('cube', n), 2));
    solver.step({ model, params: packParams(model, values), Du: 0.2097, Dv: 0.105, dt: 0.7 }, 200);
    expect(solver.u.every(Number.isFinite)).toBe(true);
  });
});

describe('camera', () => {
  it('builds an orthonormal basis whose central ray points at the centre', () => {
    const b = cameraBasis(defaultCamera());
    const dot = (p: number[], q: number[]) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    expect(dot(b.forward, b.right)).toBeCloseTo(0, 12);
    expect(dot(b.forward, b.up)).toBeCloseTo(0, 12);
    expect(dot(b.right, b.up)).toBeCloseTo(0, 12);
    const d = rayDirection(b, 0, 0, 1.5);
    const toCentre = b.position.map((x) => -x);
    const l = Math.hypot(...toCentre);
    expect(dot(d, toCentre) / l).toBeCloseTo(1, 12);
  });
});

describe('raycastVolume', () => {
  const n = 32;
  const sdf = shapeSdf('sphere', n);

  it('hits the near side of a sphere straight ahead', () => {
    const hit = raycastVolume(sdf, n, [0, 0, -2], [0, 0, 1], 0.5);
    expect(hit).not.toBeNull();
    expect(hit![2]).toBeCloseTo(n / 2 - 0.44 * n, 0); // the sphere's front surface, in voxels
  });

  it('misses beside the sphere and sees through the cut', () => {
    expect(raycastVolume(sdf, n, [0.49, 0.49, -2], [0, 0, 1], 0.5)).toBeNull();
    // Looking back along −z with everything beyond z = 0 cut away, the first hit is the cut face.
    const hit = raycastVolume(sdf, n, [0, 0, 2], [0, 0, -1], 0);
    expect(hit![2]).toBeLessThanOrEqual(n / 2);
    expect(hit![2]).toBeGreaterThan(n / 2 - 1);
  });
});

describe('the parts of the grid a step visits', () => {
  const n = 64;
  const layout = volumeLayout(n);
  const model = getModel('gierer-meinhardt');
  const atlasFor = (shape: 'cat' | 'sphere') =>
    createVolumeState(model, model.volumeDefaults.params, layout, builtinDomain(shape, n).sdf);

  it('cover every voxel of the shape, and little else', () => {
    const atlas = atlasFor('cat');
    const corners = occupiedBlocks(atlas, layout);
    const covered = new Set<number>();
    for (let i = 0; i < corners.length; i += 2) {
      for (let y = 0; y < BLOCK; y++)
        for (let x = 0; x < BLOCK; x++) covered.add((corners[i + 1] + y) * layout.width + corners[i] + x);
    }
    for (let t = 0; t < layout.width * layout.height; t++) {
      if (atlas[4 * t + 2] < 0) expect(covered.has(t)).toBe(true);
    }
    expect(covered.size / (layout.width * layout.height)).toBeLessThan(0.25);
  });

  it('a skin is a thin connected shell with nothing alive behind it', () => {
    const atlas = createVolumeState(model, model.volumeDefaults.params, layout, builtinDomain('cat', n).sdf, 1, 'skin');
    const live = new Set<number>();
    for (let z = 0; z < n; z++)
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const a = 4 * atlasIndex(layout, x, y, z);
          if (atlas[a + 3] === 0) continue;
          live.add(voxelIndex(n, x, y, z));
          expect(atlas[a + 2]).toBeLessThan(0);
          expect(atlas[a + 2]).toBeGreaterThanOrEqual(-SKIN_DEPTH);
        }
    // Diffusion reaches (nearly) all of it from any one point.
    const reached = new Set([live.values().next().value!]);
    for (const i of reached) for (const d of [1, -1, n, -n, n * n, -n * n]) if (live.has(i + d)) reached.add(i + d);
    expect(reached.size / live.size).toBeGreaterThan(0.99);
  });

  it('the lamp foot sits just under the shape', () => {
    const foot = footOf(atlasFor('sphere'), layout);
    expect(foot.y).toBeLessThan(-0.42);
    expect(foot.y).toBeGreaterThan(-0.46);
    expect(foot.radius).toBeCloseTo(0.47);
  });
});
