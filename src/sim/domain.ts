/**
 * The 3D simulation domain: a signed distance field on an n³ grid, built from
 * a built-in shape or an uploaded mesh. Building one takes a noticeable
 * fraction of a second at 128³, so results are cached.
 */
import catObj from '../assets/cat.obj?raw';
import { fillFraction, signedDistance, voxelizeMesh } from './mesh';
import { parseObj, type Triangles } from './meshFormats';
import { shapeSdf, type BuiltinShape } from './shapes';

export interface Domain {
  readonly n: number;
  /** Signed distance in voxels, negative inside; n³ values. */
  readonly sdf: Float32Array;
  /** Fraction of the grid inside the shape. */
  readonly fill: number;
}

const builtinCache = new Map<string, Domain>();
const meshCache = new WeakMap<Triangles, Map<number, Domain>>();

const make = (n: number, sdf: Float32Array): Domain => ({ n, sdf, fill: fillFraction(sdf) });

/**
 * The cat: a mesh made with tools/generate-mesh, bundled as text and parsed on
 * first use. It goes through the same voxelizer as an uploaded mesh.
 */
let cat: Triangles | undefined;
export const catTriangles = (): Triangles => (cat ??= parseObj(catObj));

export function builtinDomain(shape: BuiltinShape, n: number): Domain {
  if (shape === 'cat') return meshDomain(catTriangles(), n);
  const key = `${shape}:${n}`;
  let domain = builtinCache.get(key);
  if (!domain) {
    domain = make(n, shapeSdf(shape, n));
    builtinCache.set(key, domain);
  }
  return domain;
}

export function meshDomain(triangles: Triangles, n: number): Domain {
  let bySize = meshCache.get(triangles);
  if (!bySize) {
    bySize = new Map();
    meshCache.set(triangles, bySize);
  }
  let domain = bySize.get(n);
  if (!domain) {
    domain = make(n, signedDistance(voxelizeMesh(triangles, n), n));
    bySize.set(n, domain);
  }
  return domain;
}
