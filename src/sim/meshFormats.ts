/**
 * Reading 3D model files into a triangle soup, for mesh.ts to voxelise:
 * OBJ, STL (ASCII or binary), PLY (ASCII or binary) and glTF (.glb, or
 * .gltf with its data embedded). Only the geometry is read; materials,
 * normals and textures are ignored. Everything runs locally.
 */

/** Flat triangle soup: 9 numbers (three xyz vertices) per triangle. */
export type Triangles = Float32Array;

export class MeshError extends Error {}

/** File extensions parseMesh understands, for the file picker. */
export const MESH_EXTENSIONS = ['.obj', '.stl', '.ply', '.glb', '.gltf'] as const;

export function parseMesh(fileName: string, data: ArrayBuffer): Triangles {
  const ext = fileName.toLowerCase().split('.').pop();
  if (ext === 'obj') return parseObj(new TextDecoder().decode(data));
  if (ext === 'stl') return parseStl(data);
  if (ext === 'ply') return parsePly(data);
  if (ext === 'glb' || ext === 'gltf') return parseGltf(data);
  throw new MeshError('Unsupported file type. Use .obj, .stl, .ply or .glb.');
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
      pushFan(tris, vertices, idx);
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

// ---------------------------------------------------------------------------
// PLY

type PlyScalar = 'int8' | 'uint8' | 'int16' | 'uint16' | 'int32' | 'uint32' | 'float32' | 'float64';

const PLY_TYPES: Readonly<Record<string, PlyScalar>> = {
  char: 'int8', int8: 'int8', uchar: 'uint8', uint8: 'uint8',
  short: 'int16', int16: 'int16', ushort: 'uint16', uint16: 'uint16',
  int: 'int32', int32: 'int32', uint: 'uint32', uint32: 'uint32',
  float: 'float32', float32: 'float32', double: 'float64', float64: 'float64',
};

interface PlyProperty {
  readonly name: string;
  readonly type: PlyScalar;
  /** For a list property, the type of its length prefix. */
  readonly countType?: PlyScalar;
}

interface PlyElement {
  readonly name: string;
  readonly count: number;
  readonly properties: PlyProperty[];
}

/** Reads one number at a time from the body of a PLY file. */
type PlyReader = (type: PlyScalar) => number;

export function parsePly(data: ArrayBuffer): Triangles {
  const bytes = new Uint8Array(data);
  const marker = new TextEncoder().encode('end_header');
  const at = indexOf(bytes, marker);
  if (at < 0 || new TextDecoder().decode(bytes.subarray(0, 3)) !== 'ply') throw new MeshError('Not a PLY file.');
  let bodyStart = at + marker.length;
  while (bodyStart < bytes.length && bytes[bodyStart] !== 0x0a) bodyStart++;
  bodyStart++; // past the newline

  let format = '';
  const elements: PlyElement[] = [];
  for (const line of new TextDecoder().decode(bytes.subarray(0, at)).split(/\r?\n/)) {
    const words = line.trim().split(/\s+/);
    if (words[0] === 'format') format = words[1];
    else if (words[0] === 'element') elements.push({ name: words[1], count: Number(words[2]), properties: [] });
    else if (words[0] === 'property') {
      const element = elements.at(-1);
      if (!element) throw new MeshError('PLY property outside an element.');
      const type = (w: string) => PLY_TYPES[w] ?? fail(`Unknown PLY type "${w}".`);
      element.properties.push(
        words[1] === 'list'
          ? { name: words[4], countType: type(words[2]), type: type(words[3]) }
          : { name: words[2], type: type(words[1]) },
      );
    }
  }

  const read = plyReader(format, data, bodyStart);
  const vertices: number[][] = [];
  const tris: number[] = [];
  for (const element of elements) {
    const xyz = ['x', 'y', 'z'].map((axis) => element.properties.findIndex((p) => p.name === axis));
    for (let i = 0; i < element.count; i++) {
      const values = element.properties.map((p) => {
        if (!p.countType) return read(p.type);
        const n = read(p.countType);
        return Array.from({ length: n }, () => read(p.type));
      });
      if (element.name === 'vertex') {
        vertices.push(xyz.map((k) => (k < 0 ? 0 : (values[k] as number))));
      } else if (element.name === 'face') {
        const list = values.find(Array.isArray);
        if (list) pushFan(tris, vertices, list);
      }
    }
  }
  return validate(new Float32Array(tris));
}

function plyReader(format: string, data: ArrayBuffer, start: number): PlyReader {
  if (format === 'ascii') {
    const tokens = new TextDecoder().decode(new Uint8Array(data, start)).trim().split(/\s+/);
    let i = 0;
    return () => {
      if (i >= tokens.length) throw new MeshError('The PLY file ends early.');
      return Number(tokens[i++]);
    };
  }
  if (format !== 'binary_little_endian' && format !== 'binary_big_endian') {
    throw new MeshError(`Unknown PLY format "${format}".`);
  }
  const little = format === 'binary_little_endian';
  const view = new DataView(data);
  let offset = start;
  const size: Record<PlyScalar, number> = {
    int8: 1, uint8: 1, int16: 2, uint16: 2, int32: 4, uint32: 4, float32: 4, float64: 8,
  };
  return (type) => {
    if (offset + size[type] > data.byteLength) throw new MeshError('The PLY file ends early.');
    const at = offset;
    offset += size[type];
    switch (type) {
      case 'int8': return view.getInt8(at);
      case 'uint8': return view.getUint8(at);
      case 'int16': return view.getInt16(at, little);
      case 'uint16': return view.getUint16(at, little);
      case 'int32': return view.getInt32(at, little);
      case 'uint32': return view.getUint32(at, little);
      case 'float32': return view.getFloat32(at, little);
      case 'float64': return view.getFloat64(at, little);
    }
  };
}

// ---------------------------------------------------------------------------
// glTF 2.0

interface GltfAccessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
  normalized?: boolean;
}

interface GltfNode {
  mesh?: number;
  children?: number[];
  matrix?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
}

interface Gltf {
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: GltfNode[];
  meshes?: { primitives: { attributes: Record<string, number>; indices?: number; mode?: number; extensions?: object }[] }[];
  accessors?: GltfAccessor[];
  bufferViews?: { buffer: number; byteOffset?: number; byteStride?: number }[];
  buffers?: { uri?: string; byteLength: number }[];
}

const GLB_MAGIC = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

const TRIANGLES = 4;
const TRIANGLE_STRIP = 5;
const TRIANGLE_FAN = 6;

/** A .glb file, or a .gltf whose buffers are embedded as data: URIs. */
export function parseGltf(data: ArrayBuffer): Triangles {
  const view = new DataView(data);
  let json: Gltf;
  let bin: Uint8Array | null = null;
  if (data.byteLength >= 12 && view.getUint32(0, true) === GLB_MAGIC) {
    if (view.getUint32(4, true) !== 2) throw new MeshError('Only glTF 2.0 is supported.');
    json = {};
    for (let at = 12; at + 8 <= data.byteLength; ) {
      const length = view.getUint32(at, true);
      const type = view.getUint32(at + 4, true);
      const chunk = new Uint8Array(data, at + 8, Math.min(length, data.byteLength - at - 8));
      if (type === CHUNK_JSON) json = JSON.parse(new TextDecoder().decode(chunk));
      else if (type === CHUNK_BIN) bin = chunk;
      at += 8 + length;
    }
  } else {
    try {
      json = JSON.parse(new TextDecoder().decode(data));
    } catch {
      throw new MeshError('Not a glTF file.');
    }
  }

  const buffers = (json.buffers ?? []).map((b, i) => {
    if (b.uri === undefined && i === 0 && bin) return bin;
    const m = b.uri?.match(/^data:[^,]*;base64,(.*)$/);
    if (m) return Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
    throw new MeshError('This glTF keeps its data in separate files. Export it as a single .glb.');
  });

  const accessor = (index: number): number[] => {
    const a = json.accessors?.[index] ?? fail('glTF accessor missing.');
    const width = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type] ?? fail(`Unsupported accessor type ${a.type}.`);
    const component = COMPONENTS[a.componentType] ?? fail('Unsupported glTF component type.');
    if (a.bufferView === undefined) return new Array<number>(a.count * width).fill(0);
    const bv = json.bufferViews?.[a.bufferView] ?? fail('glTF buffer view missing.');
    const buffer = buffers[bv.buffer] ?? fail('glTF buffer missing.');
    const dv = new DataView(buffer.buffer, buffer.byteOffset + (bv.byteOffset ?? 0) + (a.byteOffset ?? 0));
    const stride = bv.byteStride ?? width * component.size;
    const out: number[] = [];
    for (let i = 0; i < a.count; i++) {
      for (let k = 0; k < width; k++) out.push(component.read(dv, i * stride + k * component.size));
    }
    return out;
  };

  const tris: number[] = [];
  const visit = (index: number, parent: Mat4) => {
    const node = json.nodes?.[index] ?? fail('glTF node missing.');
    const world = multiply(parent, localMatrix(node));
    for (const primitive of node.mesh === undefined ? [] : (json.meshes?.[node.mesh]?.primitives ?? [])) {
      const mode = primitive.mode ?? TRIANGLES;
      if (mode !== TRIANGLES && mode !== TRIANGLE_STRIP && mode !== TRIANGLE_FAN) continue;
      if (primitive.extensions && 'KHR_draco_mesh_compression' in primitive.extensions) {
        throw new MeshError('Draco-compressed glTF is not supported. Export without mesh compression.');
      }
      if (primitive.attributes.POSITION === undefined) continue;
      const raw = accessor(primitive.attributes.POSITION);
      const positions: number[][] = [];
      for (let i = 0; i < raw.length; i += 3) positions.push(transform(world, raw[i], raw[i + 1], raw[i + 2]));
      const indices = primitive.indices === undefined ? positions.map((_, i) => i) : accessor(primitive.indices);
      for (const [a, b, c] of triangles(indices, mode)) {
        for (const i of [a, b, c]) {
          const v = positions[i] ?? fail('glTF index out of range.');
          tris.push(v[0], v[1], v[2]);
        }
      }
    }
    for (const child of node.children ?? []) visit(child, world);
  };
  const scene = json.scenes?.[json.scene ?? 0];
  const roots = scene?.nodes ?? (json.nodes ?? []).map((_, i) => i);
  for (const root of roots) visit(root, IDENTITY);
  return validate(new Float32Array(tris));
}

const COMPONENTS: Readonly<Record<number, { size: number; read: (v: DataView, at: number) => number }>> = {
  5120: { size: 1, read: (v, at) => v.getInt8(at) },
  5121: { size: 1, read: (v, at) => v.getUint8(at) },
  5122: { size: 2, read: (v, at) => v.getInt16(at, true) },
  5123: { size: 2, read: (v, at) => v.getUint16(at, true) },
  5125: { size: 4, read: (v, at) => v.getUint32(at, true) },
  5126: { size: 4, read: (v, at) => v.getFloat32(at, true) },
};

function* triangles(indices: readonly number[], mode: number): Generator<[number, number, number]> {
  if (mode === TRIANGLES) {
    for (let i = 0; i + 2 < indices.length; i += 3) yield [indices[i], indices[i + 1], indices[i + 2]];
  } else if (mode === TRIANGLE_STRIP) {
    for (let i = 0; i + 2 < indices.length; i++) {
      yield i % 2 ? [indices[i + 1], indices[i], indices[i + 2]] : [indices[i], indices[i + 1], indices[i + 2]];
    }
  } else {
    for (let i = 1; i + 1 < indices.length; i++) yield [indices[0], indices[i], indices[i + 1]];
  }
}

/** 4×4 matrix, column-major as in glTF. */
type Mat4 = readonly number[];
const IDENTITY: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function localMatrix(node: GltfNode): Mat4 {
  if (node.matrix) return node.matrix;
  const [tx, ty, tz] = node.translation ?? [0, 0, 0];
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale ?? [1, 1, 1];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}

function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[col * 4 + k];
      out[col * 4 + row] = sum;
    }
  }
  return out;
}

const transform = (m: Mat4, x: number, y: number, z: number): number[] => [
  m[0] * x + m[4] * y + m[8] * z + m[12],
  m[1] * x + m[5] * y + m[9] * z + m[13],
  m[2] * x + m[6] * y + m[10] * z + m[14],
];

// ---------------------------------------------------------------------------

/** Appends a polygon, as a fan of triangles, from vertex indices. */
function pushFan(tris: number[], vertices: readonly number[][], idx: readonly number[]): void {
  for (let k = 1; k + 1 < idx.length; k++) {
    for (const i of [idx[0], idx[k], idx[k + 1]]) {
      const v = vertices[i];
      if (!v) throw new MeshError(`Face refers to missing vertex ${i + 1}`);
      tris.push(v[0], v[1], v[2]);
    }
  }
}

function indexOf(haystack: Uint8Array, needle: Uint8Array): number {
  // The header is short; it is always near the start.
  const end = Math.min(haystack.length, 64 * 1024) - needle.length;
  outer: for (let i = 0; i <= end; i++) {
    for (let k = 0; k < needle.length; k++) if (haystack[i + k] !== needle[k]) continue outer;
    return i;
  }
  return -1;
}

function fail(message: string): never {
  throw new MeshError(message);
}

function validate(tris: Triangles): Triangles {
  if (tris.length < 9 || tris.length % 9 !== 0) throw new MeshError('No triangles found in the file.');
  if (!tris.every(Number.isFinite)) throw new MeshError('The mesh contains invalid coordinates.');
  return tris;
}
