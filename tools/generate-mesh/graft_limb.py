"""Replaces the lower part of a badly reconstructed limb with a mirror image of a good one.

TripoSR builds the whole mesh from one picture, so a leg hidden behind another
comes out as a guess, often a stump. This copies the part of a good limb below
a cut height, mirrors it front to back (across z) so a left paw becomes a
right paw, moves it onto the bad limb and remeshes. Everything else keeps its
shape.

Boxes are in the mesh's own coordinates (y up), as x0,x1,z0,z1. Example, the
inner front leg of src/assets/cat.obj:
    python graft_limb.py ../../src/assets/cat.obj -o out/cat.obj --cut -0.36 \\
        --source 0.12,0.30,-0.20,-0.09 --target 0.16,0.30,-0.08,0.05
"""

from __future__ import annotations

import argparse
import pathlib

import numpy as np
import trimesh
from scipy import ndimage
from skimage import measure


def parse_box(text: str) -> tuple[float, float, float, float]:
    x0, x1, z0, z1 = (float(v) for v in text.split(","))
    return x0, x1, z0, z1


def graft(mesh: trimesh.Trimesh, source, target, cut: float, pitch: float, step: int) -> trimesh.Trimesh:
    grid = mesh.voxelized(pitch=pitch).fill()
    solid = grid.matrix.copy()
    origin = grid.transform[:3, 3]
    lo, hi = mesh.bounds

    def index(value: float, axis: int) -> int:
        return int(round((value - origin[axis]) / pitch))

    def region(box) -> tuple[slice, slice, slice]:
        x0, x1, z0, z1 = box
        return slice(index(x0, 0), index(x1, 0)), slice(0, index(cut, 1)), slice(index(z0, 2), index(z1, 2))

    def centre_at_cut(box) -> np.ndarray:
        rx, ry, rz = region(box)
        xs, zs = np.nonzero(solid[rx, ry.stop, rz])
        if len(xs) == 0:
            raise SystemExit(f"Nothing inside {box} at y = {cut}: check the box and the cut height.")
        return np.array([xs.mean() + rx.start, zs.mean() + rz.start])

    src_centre, dst_centre = centre_at_cut(source), centre_at_cut(target)
    rx, ry, rz = region(source)
    xs, ys, zs = np.nonzero(solid[rx, ry, rz])
    xs = xs + rx.start - src_centre[0] + dst_centre[0]
    zs = src_centre[1] - (zs + rz.start) + dst_centre[1]  # mirrored across z

    solid[region(target)] = False
    keep = (xs >= 0) & (xs < solid.shape[0]) & (zs >= 0) & (zs < solid.shape[2])
    solid[np.round(xs[keep]).astype(int), ys[keep], np.round(zs[keep]).astype(int)] = True

    # Blur before meshing so the voxel steps don't show; then trim the
    # grafted part's join and any specks by keeping the largest piece.
    field = ndimage.gaussian_filter(np.pad(solid, 2).astype(np.float32), 1.0)
    verts, faces, _, _ = measure.marching_cubes(field, 0.5, step_size=step)
    verts = (verts - 2) * pitch + origin
    out = trimesh.Trimesh(verts, faces[:, ::-1], process=True)
    parts = out.split(only_watertight=False)
    out = max(parts, key=lambda p: len(p.faces))

    # Back into the original's box, so nothing else moves.
    out.apply_translation(-(out.bounds[0] + out.bounds[1]) / 2)
    out.apply_scale((hi - lo).max() / (out.bounds[1] - out.bounds[0]).max())
    out.apply_translation((lo + hi) / 2)
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("mesh", type=pathlib.Path)
    parser.add_argument("-o", "--output", type=pathlib.Path, required=True)
    parser.add_argument("--source", type=parse_box, required=True, help="box around the good limb: x0,x1,z0,z1")
    parser.add_argument("--target", type=parse_box, required=True, help="box around the bad limb: x0,x1,z0,z1")
    parser.add_argument("--cut", type=float, required=True, help="replace everything below this height")
    parser.add_argument("--pitch", type=float, default=1 / 256, help="voxel size for the remesh")
    parser.add_argument("--step", type=int, default=5, help="marching-cubes step; higher makes a smaller file")
    args = parser.parse_args()

    mesh = trimesh.load(args.mesh, process=False)
    out = graft(mesh, args.source, args.target, args.cut, args.pitch, args.step)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    out.export(args.output, digits=4, include_normals=False, include_texture=False)
    print(f"Wrote {args.output} ({len(out.faces):,} triangles, watertight: {out.is_watertight})")


if __name__ == "__main__":
    main()
