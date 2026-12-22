import { describe, expect, it } from 'vitest';
import { MeshError, parseGltf, parseMesh, parseObj, parsePly, parseStl } from '../src/sim/meshFormats';

const TRIANGLE = [0, 0, 0, 1, 0, 0, 0, 1, 0];
const encode = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;

describe('OBJ', () => {
  it('reads quads, slashed indices and negative indices', () => {
    const tris = parseObj('v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf 1/1/1 2/2/2 3/3/3 4/4/4\nf -4 -3 -2');
    expect(tris.length).toBe(27);
  });
});

describe('STL', () => {
  it('reads ASCII and binary', () => {
    const ascii = encode(
      'solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid t',
    );
    expect(Array.from(parseStl(ascii))).toEqual(TRIANGLE);
    const bin = new ArrayBuffer(84 + 50);
    const view = new DataView(bin);
    view.setUint32(80, 1, true);
    TRIANGLE.forEach((v, k) => view.setFloat32(84 + 12 + k * 4, v, true));
    expect(Array.from(parseStl(bin))).toEqual(TRIANGLE);
  });
});

describe('PLY', () => {
  const header = (format: string) =>
    [
      'ply',
      `format ${format} 1.0`,
      'comment a unit square, as one quad',
      'element vertex 4',
      'property float x',
      'property float y',
      'property float z',
      'property uchar red',
      'element face 1',
      'property list uchar int vertex_indices',
      'element edge 0',
      'property int vertex1',
      'end_header',
      '',
    ].join('\n');

  it('reads ASCII, splitting polygons and skipping other properties', () => {
    const ply = header('ascii') + '0 0 0 255\n1 0 0 255\n1 1 0 255\n0 1 0 255\n4 0 1 2 3\n';
    expect(Array.from(parsePly(encode(ply)))).toEqual([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0]);
  });

  it('reads binary in either byte order', () => {
    for (const little of [true, false]) {
      const head = new Uint8Array(encode(header(little ? 'binary_little_endian' : 'binary_big_endian')));
      // Four vertices of xyz floats and a colour byte, then a triangle: a count byte and three ints.
      const body = new DataView(new ArrayBuffer(4 * 13 + 1 + 3 * 4));
      let at = 0;
      for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        body.setFloat32(at, x, little);
        body.setFloat32(at + 4, y, little);
        body.setFloat32(at + 8, 0, little);
        body.setUint8(at + 12, 255);
        at += 13;
      }
      body.setUint8(at++, 3);
      [0, 1, 2].forEach((i) => body.setInt32(at + i * 4, i, little));
      const file = new Uint8Array(head.length + body.byteLength);
      file.set(head);
      file.set(new Uint8Array(body.buffer), head.length);
      expect(Array.from(parsePly(file.buffer))).toEqual([0, 0, 0, 1, 0, 0, 1, 1, 0]);
    }
  });

  it('reports a truncated file', () => {
    expect(() => parsePly(encode(header('ascii') + '0 0 0 255\n'))).toThrow(/ends early/);
  });
});

describe('glTF', () => {
  /** A .glb holding one triangle, under a node moved by +5 in x and doubled in size. */
  function glb(): ArrayBuffer {
    const bin = new ArrayBuffer(36 + 8); // three float vec3s, then three uint16 indices padded to 4 bytes
    const view = new DataView(bin);
    TRIANGLE.forEach((v, k) => view.setFloat32(k * 4, v, true));
    [0, 1, 2].forEach((i) => view.setUint16(36 + i * 2, i, true));
    const json = {
      asset: { version: '2.0' },
      scenes: [{ nodes: [0] }],
      nodes: [{ translation: [5, 0, 0], children: [1] }, { scale: [2, 2, 2], mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
        { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
      ],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: 36 },
        { buffer: 0, byteOffset: 36, byteLength: 6 },
      ],
      buffers: [{ byteLength: bin.byteLength }],
    };
    let text = JSON.stringify(json);
    while (text.length % 4) text += ' ';
    const jsonBytes = new TextEncoder().encode(text);
    const out = new DataView(new ArrayBuffer(12 + 8 + jsonBytes.length + 8 + bin.byteLength));
    out.setUint32(0, 0x46546c67, true);
    out.setUint32(4, 2, true);
    out.setUint32(8, out.byteLength, true);
    out.setUint32(12, jsonBytes.length, true);
    out.setUint32(16, 0x4e4f534a, true);
    new Uint8Array(out.buffer).set(jsonBytes, 20);
    const binAt = 20 + jsonBytes.length;
    out.setUint32(binAt, bin.byteLength, true);
    out.setUint32(binAt + 4, 0x004e4942, true);
    new Uint8Array(out.buffer).set(new Uint8Array(bin), binAt + 8);
    return out.buffer;
  }

  it('reads a .glb and applies the node transforms', () => {
    expect(Array.from(parseMesh('model.glb', glb()))).toEqual([5, 0, 0, 7, 0, 0, 5, 2, 0]);
  });

  it('reads a .gltf with its buffer embedded', () => {
    const positions = new Float32Array(TRIANGLE);
    const base64 = btoa(String.fromCharCode(...new Uint8Array(positions.buffer)));
    const gltf = {
      asset: { version: '2.0' },
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
      bufferViews: [{ buffer: 0, byteLength: 36 }],
      buffers: [{ byteLength: 36, uri: `data:application/octet-stream;base64,${base64}` }],
    };
    expect(Array.from(parseGltf(encode(JSON.stringify(gltf))))).toEqual(TRIANGLE);
  });

  it('explains what it cannot read', () => {
    const external = { buffers: [{ byteLength: 36, uri: 'model.bin' }] };
    expect(() => parseGltf(encode(JSON.stringify(external)))).toThrow(/single \.glb/);
  });
});

it('rejects unsupported or empty files', () => {
  expect(() => parseMesh('cat.fbx', new ArrayBuffer(4))).toThrow(MeshError);
  expect(() => parseObj('# nothing here')).toThrow(MeshError);
  expect(() => parsePly(encode('not a ply'))).toThrow(MeshError);
});
