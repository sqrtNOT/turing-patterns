/**
 * Turning an uploaded triangle mesh into a simulation domain:
 *
 *   parseMesh      OBJ or STL (ASCII or binary) → triangle soup
 *   voxelizeMesh   triangle soup → inside/outside voxels on an n³ grid
 *   signedDistance inside/outside voxels → smooth signed distance field
 *
 * Real-world meshes are rarely perfect (holes, overlapping parts, flipped
 * faces), so voxelisation casts rays along all three axes and takes a vote.
 * Everything runs locally; the mesh never leaves the browser.
 */
import { SDF_CLAMP, voxelIndex } from './volume';

/** Flat triangle soup: 9 numbers (three xyz vertices) per triangle. */
export type Triangles = Float32Array;

export class MeshError extends Error {}

export function parseMesh(fileName: string, data: ArrayBuffer): Triangles {
  const ext = fileName.toLowerCase().split('.').pop();
  if (ext === 'obj') return parseObj(new TextDecoder().decode(data));
  if (ext === 'stl') return parseStl(data);
  throw new MeshError('Unsupported file type. Use .obj or .stl.');
}

export function parseObj(text: string): Triangles {
  const vertices: number[][] = [];
  const tris: number[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('v ')) {
      const [x, y, z] = line.slice(2).trim().split(/\s+/).map(Number);
      vertices.push([x, y, z]);
    } else if (line.startsWith('f ')) {
      // "f 1 2 3", "f 1/1/1 2/2/2 3/3/3", negative = relative to the end.
      const idx = line
        .slice(2)
        .trim()
        .split(/\s+/)
        .map((tok) => {
          const i = parseInt(tok.split('/')[0], 10);
          return i < 0 ? vertices.length + i : i - 1;
        });
      for (let k = 1; k + 1 < idx.length; k++) {
        for (const i of [idx[0], idx[k], idx[k + 1]]) {
          const v = vertices[i];
          if (!v) throw new MeshError(`Face refers to missing vertex ${i + 1}`);
          tris.push(v[0], v[1], v[2]);
        }
      }
    }
  }
  return validate(new Float32Array(tris));
}

export function parseStl(data: ArrayBuffer): Triangles {
  const view = new DataView(data);
  if (data.byteLength >= 84) {
    const count = view.getUint32(80, true);
    if (84 + count * 50 === data.byteLength) {
      const tris = new Float32Array(count * 9);
      for (let t = 0; t < count; t++) {
        for (let k = 0; k < 9; k++) tris[t * 9 + k] = view.getFloat32(84 + t * 50 + 12 + k * 4, true);
      }
      return validate(tris);
    }
  }
  // ASCII: collect every "vertex x y z" in order.
  const text = new TextDecoder().decode(data);
  const tris: number[] = [];
  for (const m of text.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) tris.push(+m[1], +m[2], +m[3]);
  return validate(new Float32Array(tris));
}

function validate(tris: Triangles): Triangles {
  if (tris.length < 9 || tris.length % 9 !== 0) throw new MeshError('No triangles found in the file.');
  if (!tris.every(Number.isFinite)) throw new MeshError('The mesh contains invalid coordinates.');
  return tris;
}

/**
 * Scales and centres the mesh into the grid, keeping its proportions and a
 * margin of `margin` voxels, and returns its vertices in voxel coordinates.
 */
export function fitToGrid(tris: Triangles, n: number, margin = 3): Triangles {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < tris.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a], tris[i + a]);
      hi[a] = Math.max(hi[a], tris[i + a]);
    }
  }
  const extent = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  if (!(extent > 0)) throw new MeshError('The mesh is flat or empty.');
  const scale = (n - 2 * margin) / extent;
  const out = new Float32Array(tris.length);
  for (let i = 0; i < tris.length; i += 3) {
    for (let a = 0; a < 3; a++) out[i + a] = (tris[i + a] - (lo[a] + hi[a]) / 2) * scale + n / 2;
  }
  return out;
}

/**
 * Inside/outside classification on an n³ grid (1 = inside).
 *
 * For each axis, a ray through every voxel column records where it crosses
 * the mesh. A voxel counts as inside along that axis if the crossing parity
 * is odd (works for any orientation) or the signed winding is non-zero
 * (handles overlapping closed parts). A voxel is inside if at least two of
 * the three axes agree, which papers over holes and stray faces.
 */
export function voxelizeMesh(tris: Triangles, n: number): Uint8Array {
  const grid = fitToGrid(tris, n);
  const votes = new Uint8Array(n * n * n);
  for (let axis = 0; axis < 3; axis++) castAxis(grid, n, axis, votes);
  const inside = new Uint8Array(n * n * n);
  for (let i = 0; i < inside.length; i++) inside[i] = votes[i] >= 2 ? 1 : 0;
  return inside;
}

function castAxis(tris: Triangles, n: number, axis: number, votes: Uint8Array) {
  // Ray direction is `axis`; columns are indexed by the other two coordinates.
  const [a, b] = [(axis + 1) % 3, (axis + 2) % 3];
  // Bucket triangles by the columns their projection covers.
  const buckets: number[][] = Array.from({ length: n * n }, () => []);
  const triCount = tris.length / 9;
  for (let t = 0; t < triCount; t++) {
    const o = t * 9;
    const as = [tris[o + a], tris[o + 3 + a], tris[o + 6 + a]];
    const bs = [tris[o + b], tris[o + 3 + b], tris[o + 6 + b]];
    const a0 = Math.max(0, Math.floor(Math.min(...as) - 0.5));
    const a1 = Math.min(n - 1, Math.ceil(Math.max(...as) - 0.5));
    const b0 = Math.max(0, Math.floor(Math.min(...bs) - 0.5));
    const b1 = Math.min(n - 1, Math.ceil(Math.max(...bs) - 0.5));
    for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) buckets[j * n + i].push(t);
  }

  // A tiny offset keeps rays off shared edges and vertices.
  const EPS = 1.3e-4;
  const hits: { at: number; dir: number }[] = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const pa = i + 0.5 + EPS;
      const pb = j + 0.5 + EPS * 0.7;
      hits.length = 0;
      for (const t of buckets[j * n + i]) {
        const o = t * 9;
        const [xa, ya, za] = [tris[o + a], tris[o + 3 + a], tris[o + 6 + a]];
        const [xb, yb, zb] = [tris[o + b], tris[o + 3 + b], tris[o + 6 + b]];
        // 2D barycentric test of (pa, pb) against the projected triangle.
        const det = (ya - xa) * (zb - xb) - (za - xa) * (yb - xb);
        if (Math.abs(det) < 1e-12) continue;
        const l1 = ((pa - xa) * (zb - xb) - (za - xa) * (pb - xb)) / det;
        const l2 = ((ya - xa) * (pb - xb) - (pa - xa) * (yb - xb)) / det;
        if (l1 < 0 || l2 < 0 || l1 + l2 > 1) continue;
        const [ca, cb, cc] = [tris[o + axis], tris[o + 3 + axis], tris[o + 6 + axis]];
        hits.push({ at: ca + l1 * (cb - ca) + l2 * (cc - ca), dir: Math.sign(det) });
      }
      if (hits.length === 0) continue;
      hits.sort((p, q) => p.at - q.at);
      let parity = 0;
      let winding = 0;
      let h = 0;
      for (let k = 0; k < n; k++) {
        const c = k + 0.5;
        while (h < hits.length && hits[h].at < c) {
          parity ^= 1;
          winding += hits[h].dir;
          h++;
        }
        if (parity || winding !== 0) {
          const coord = [0, 0, 0];
          coord[axis] = k;
          coord[a] = i;
          coord[b] = j;
          votes[voxelIndex(n, coord[0], coord[1], coord[2])]++;
        }
      }
    }
  }
}

/** 1D squared Euclidean distance transform (Felzenszwalb & Huttenlocher). */
function edt1d(f: Float64Array, n: number, out: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    out[q] = (q - v[k]) ** 2 + f[v[k]];
  }
}

/** Squared distance from every voxel to the nearest voxel where `feature` is true. */
export function squaredDistanceTransform(feature: (i: number) => boolean, n: number): Float64Array {
  const BIG = 1e20;
  const d = new Float64Array(n * n * n);
  for (let i = 0; i < d.length; i++) d[i] = feature(i) ? 0 : BIG;
  const f = new Float64Array(n);
  const out = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  const strides = [1, n, n * n];
  for (let axis = 0; axis < 3; axis++) {
    const s = strides[axis];
    const [s1, s2] = strides.filter((_, i) => i !== axis);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const base = i * s1 + j * s2;
        for (let q = 0; q < n; q++) f[q] = d[base + q * s];
        edt1d(f, n, out, v, z);
        for (let q = 0; q < n; q++) d[base + q * s] = out[q];
      }
    }
  }
  return d;
}

/**
 * Signed distance (voxels, negative inside) from a voxel mask, lightly
 * smoothed so the rendered surface is not stair-stepped.
 */
export function signedDistance(inside: Uint8Array, n: number): Float32Array {
  const toInside = squaredDistanceTransform((i) => inside[i] === 1, n);
  const toOutside = squaredDistanceTransform((i) => inside[i] === 0, n);
  let sdf: Float32Array = new Float32Array(n * n * n);
  for (let i = 0; i < sdf.length; i++) {
    sdf[i] = inside[i] ? -(Math.sqrt(toOutside[i]) - 0.5) : Math.sqrt(toInside[i]) - 0.5;
  }
  for (let pass = 0; pass < 2; pass++) sdf = blur(sdf, n);
  for (let i = 0; i < sdf.length; i++) sdf[i] = Math.max(-SDF_CLAMP, Math.min(SDF_CLAMP, sdf[i]));
  return sdf;
}

/** Separable [1, 2, 1] / 4 blur with clamped edges. */
function blur(src: Float32Array, n: number): Float32Array {
  let a = src;
  for (const s of [1, n, n * n]) {
    const b = new Float32Array(a.length);
    for (let i = 0; i < a.length; i++) {
      const q = Math.floor(i / s) % n;
      const lo = q > 0 ? a[i - s] : a[i];
      const hi = q < n - 1 ? a[i + s] : a[i];
      b[i] = 0.25 * lo + 0.5 * a[i] + 0.25 * hi;
    }
    a = b;
  }
  return a;
}

/** Fraction of the grid inside the domain. */
export const fillFraction = (sdf: Float32Array): number => sdf.reduce((c, d) => c + (d < 0 ? 1 : 0), 0) / sdf.length;
