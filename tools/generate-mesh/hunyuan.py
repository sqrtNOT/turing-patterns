"""Picture → 3D mesh with Hunyuan3D 2.1, using ComfyUI's code as a library.

    prompt ──anime SDXL──▶ picture ──BiRefNet──▶ cut out ──Hunyuan3D 2.1──▶ grid ──▶ mesh.obj

Four steps, each its own command so a bad picture or cut-out can be redone
without re-running the rest:

    draw     a prompt → pictures, one per seed, with any SDXL checkpoint
    cutout   pictures → the subject on a transparent background (BiRefNet)
    mesh     a cut-out → Hunyuan3D 2.1's occupancy grid (.npy) and a mesh
    remesh   a saved grid → a mesh, at another size, without the GPU

No ComfyUI server runs: the script imports ComfyUI's modules, so it needs a
ComfyUI checkout (--comfy, or $COMFYUI) and a Python that has its
requirements. Only the shape is made; the app colours the surface by the
chemistry. See README.md.
"""

from __future__ import annotations

import argparse
import os
import pathlib
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

# Booru-style tags for anime SDXL models: quality first, then the subject.
QUALITY = "masterpiece, best quality, amazing quality"
NEGATIVE = (
    "nsfw, (multiple cats:1.4), 2cats, kitten, mouse, other animals, toy, box, platform, food, human, "
    "catgirl, lowres, bad anatomy, worst quality, low quality, blurry, text, watermark, signature, "
    "multiple views, cropped, out of frame, shadow, ground, scenery, stripes, spots, pattern"
)

# BiRefNet runs code from its repository, so it is pinned to a reviewed revision.
BIREFNET = ("ZhengPeng7/BiRefNet", "e2bf8e4460fc8fa32bba5ea4d94b3233d367b0e4")

# Hunyuan3D wants the subject centred on white, filling most of a square.
HUNYUAN_INPUT = 518
SUBJECT_FILL = 0.85


def import_comfy(path: str | None) -> None:
    """Puts ComfyUI on the path with its defaults, ignoring this script's own arguments."""
    root = path or os.environ.get("COMFYUI")
    if not root or not (pathlib.Path(root) / "comfy").is_dir():
        raise SystemExit("Point --comfy (or $COMFYUI) at a ComfyUI checkout.")
    sys.path.insert(0, root)
    argv, sys.argv = sys.argv, sys.argv[:1]
    import comfy.options

    comfy.options.enable_args_parsing()
    import comfy.cli_args  # noqa: F401  (parses ComfyUI's defaults now, while argv is empty)

    sys.argv = argv


# ---------------------------------------------------------------------------
# draw


def draw(args: argparse.Namespace) -> None:
    import_comfy(args.comfy)
    import comfy.sd
    import nodes
    import torch

    model, clip, vae = comfy.sd.load_checkpoint_guess_config(str(args.checkpoint))[:3]
    encode = lambda text: clip.encode_from_tokens_scheduled(clip.tokenize(text))  # noqa: E731
    positive, negative = encode(f"{QUALITY}, {args.prompt}"), encode(args.negative)
    width, height = (int(v) for v in args.size.split("x"))
    args.output.mkdir(parents=True, exist_ok=True)
    for seed in parse_seeds(args.seeds):
        latent = {"samples": torch.zeros([1, 4, height // 8, width // 8])}
        (out,) = nodes.common_ksampler(
            model, seed, args.steps, args.cfg, "euler_ancestral", "normal", positive, negative, latent
        )
        pixels = vae.decode(out["samples"])[0].clamp(0, 1).mul(255).byte().cpu().numpy()
        path = args.output / f"seed{seed:03d}.png"
        Image.fromarray(pixels).save(path)
        print(f"Wrote {path}", flush=True)


def parse_seeds(text: str) -> list[int]:
    first, _, last = text.partition("-")
    return list(range(int(first), int(last or first) + 1))


# ---------------------------------------------------------------------------
# cutout


def cutout(args: argparse.Namespace) -> None:
    """BiRefNet's mask, minus anything thin (whiskers) and anything apart from the subject."""
    import torch
    import torchvision.transforms as T
    from transformers import AutoModelForImageSegmentation

    device = "cuda" if torch.cuda.is_available() else "cpu"
    repo, revision = BIREFNET
    model = AutoModelForImageSegmentation.from_pretrained(repo, revision=revision, trust_remote_code=True)
    model = model.to(device).eval().float()
    prepare = T.Compose(
        [T.Resize((1024, 1024)), T.ToTensor(), T.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225])]
    )
    args.output.mkdir(parents=True, exist_ok=True)
    for path in args.images:
        picture = Image.open(path).convert("RGB")
        with torch.no_grad():
            prediction = model(prepare(picture)[None].to(device))[-1].sigmoid()[0, 0].cpu().numpy()
        probability = Image.fromarray((prediction * 255).astype(np.uint8)).resize(picture.size, Image.BILINEAR)
        subject = np.asarray(probability) > 128
        # Whiskers are a pixel or two wide: an opening removes them and leaves legs and tail.
        subject = ndimage.binary_fill_holes(largest_part(ndimage.binary_opening(subject, np.ones((7, 7)))))
        alpha = (subject * 255).astype(np.uint8)
        out = args.output / f"{path.stem}.png"
        Image.fromarray(np.dstack([np.asarray(picture), alpha]), "RGBA").save(out)
        print(f"Wrote {out} (subject covers {subject.mean():.0%})", flush=True)


# ---------------------------------------------------------------------------
# mesh


def mesh(args: argparse.Namespace) -> None:
    import_comfy(args.comfy)
    import comfy.sd
    import nodes
    import torch
    from comfy_extras.nodes_hunyuan3d import EmptyLatentHunyuan3Dv2, Hunyuan3Dv2Conditioning, VAEDecodeHunyuan3D

    model, _, vae, clip_vision = comfy.sd.load_checkpoint_guess_config(
        str(args.checkpoint), output_clip=False, output_clipvision=True
    )[:4]
    picture = hunyuan_input(args.image)
    picture.save(args.output.with_name(f"{args.output.stem}_input.png"))
    pixels = torch.from_numpy(np.asarray(picture).astype(np.float32) / 255)[None]
    positive, negative = Hunyuan3Dv2Conditioning().encode(clip_vision.encode_image(pixels, crop=False))
    (latent,) = EmptyLatentHunyuan3Dv2().generate(args.tokens, 1)
    (out,) = nodes.common_ksampler(model, args.seed, args.steps, args.cfg, "euler", "normal", positive, negative, latent)
    (voxels,) = VAEDecodeHunyuan3D().decode(vae, out, 8000, args.octree)
    grid = voxels.data[0].float().cpu().numpy()
    grid_path = args.output.with_suffix(".npy")
    np.save(grid_path, grid.astype(np.float16))
    print(f"Wrote {grid_path} ({grid.shape[0]}³ occupancy)", flush=True)
    write_mesh(grid, args.output, args.downsample, args.step)


def hunyuan_input(path: pathlib.Path) -> Image.Image:
    """The cut-out subject on white, centred in a square that it mostly fills."""
    rgba = np.asarray(Image.open(path).convert("RGBA")).astype(np.float32) / 255
    subject = rgba[..., 3] > 0.5
    if not subject.any():
        raise SystemExit(f"{path} has no subject: run cutout first.")
    ys, xs = np.nonzero(subject)
    crop = np.where(subject[..., None], rgba[..., :3], 1.0)[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
    side = int(max(crop.shape[:2]) / SUBJECT_FILL)
    square = np.ones((side, side, 3), np.float32)
    top, left = (side - crop.shape[0]) // 2, (side - crop.shape[1]) // 2
    square[top : top + crop.shape[0], left : left + crop.shape[1]] = crop
    image = Image.fromarray((square * 255).astype(np.uint8))
    return image.resize((HUNYUAN_INPUT, HUNYUAN_INPUT), Image.LANCZOS)


# ---------------------------------------------------------------------------
# remesh


def remesh(args: argparse.Namespace) -> None:
    write_mesh(np.load(args.grid).astype(np.float32), args.output, args.downsample, args.step)


def write_mesh(grid: np.ndarray, output: pathlib.Path, downsample: int, step: int) -> None:
    """Occupancy grid → the largest solid piece as a watertight mesh, y up, in a unit box.

    Averaging blocks of `downsample`³ voxels before thresholding drops detail
    finer than the app can use (whiskers, fur tufts), and a marching-cubes
    `step` above 1 makes larger triangles: together they set the file size.
    """
    import trimesh
    from skimage import measure

    n = grid.shape[0] // downsample * downsample
    blocks = grid[:n, :n, :n].reshape(n // downsample, downsample, n // downsample, downsample, n // downsample, downsample)
    solid = largest_part(blocks.mean(axis=(1, 3, 5)) > 0.5)
    field = ndimage.gaussian_filter(np.pad(solid, 2).astype(np.float32), 0.8)
    vertices, faces, _, _ = measure.marching_cubes(field, 0.5, step_size=step)
    # Hunyuan3D's grid axes are (depth, up, the picture's left to right). Turn them so y is up
    # and the picture's left is +x: an animal drawn facing left, as draw asks, faces +x.
    x, y, z = -vertices[:, 2], vertices[:, 1], vertices[:, 0]
    shape = trimesh.Trimesh(np.stack([x, y, z], axis=1), faces[:, ::-1], process=True)
    if shape.volume < 0:
        shape.invert()
    shape.apply_translation(-(shape.bounds[0] + shape.bounds[1]) / 2)
    shape.apply_scale(1 / (shape.bounds[1] - shape.bounds[0]).max())
    output.parent.mkdir(parents=True, exist_ok=True)
    shape.export(output, digits=4, include_normals=False)
    print(f"Wrote {output} ({len(shape.faces):,} triangles, watertight: {shape.is_watertight})", flush=True)


def largest_part(mask: np.ndarray) -> np.ndarray:
    labels, count = ndimage.label(mask)
    if count == 0:
        raise SystemExit("Nothing solid found.")
    sizes = ndimage.sum(mask, labels, range(1, count + 1))
    return labels == np.argmax(sizes) + 1


# ---------------------------------------------------------------------------


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)

    p = commands.add_parser("draw", help="prompt → pictures")
    p.add_argument("prompt", help=f'the subject, as tags; "{QUALITY}" is put in front')
    p.add_argument("--checkpoint", type=pathlib.Path, required=True, help="an SDXL checkpoint (.safetensors)")
    p.add_argument("--negative", default=NEGATIVE)
    p.add_argument("--seeds", default="1-8", help="one seed, or a range such as 11-18")
    p.add_argument("--steps", type=int, default=28)
    p.add_argument("--cfg", type=float, default=6.0)
    p.add_argument("--size", default="1216x832", help="width x height; wide suits an animal side on")
    p.add_argument("--comfy", help="ComfyUI checkout (default $COMFYUI)")
    p.add_argument("-o", "--output", type=pathlib.Path, required=True, help="folder for the pictures")
    p.set_defaults(run=draw)

    p = commands.add_parser("cutout", help="pictures → subject on transparent background")
    p.add_argument("images", nargs="+", type=pathlib.Path)
    p.add_argument("-o", "--output", type=pathlib.Path, required=True, help="folder for the cut-outs")
    p.set_defaults(run=cutout)

    def size_options(p: argparse.ArgumentParser) -> None:
        p.add_argument("--downsample", type=int, default=3, help="average this many voxels per side first")
        p.add_argument("--step", type=int, default=3, help="marching-cubes step; higher makes fewer triangles")

    p = commands.add_parser("mesh", help="cut-out → grid and mesh, with Hunyuan3D 2.1")
    p.add_argument("image", type=pathlib.Path)
    p.add_argument("--checkpoint", type=pathlib.Path, required=True, help="ComfyUI's single-file Hunyuan3D 2.1")
    p.add_argument("--seed", type=int, default=0)
    p.add_argument("--steps", type=int, default=30)
    p.add_argument("--cfg", type=float, default=5.0)
    p.add_argument("--tokens", type=int, default=4096, help="shape latent length")
    p.add_argument("--octree", type=int, default=384, help="occupancy grid resolution")
    p.add_argument("--comfy", help="ComfyUI checkout (default $COMFYUI)")
    p.add_argument("-o", "--output", type=pathlib.Path, required=True, help="the .obj; the grid goes beside it")
    size_options(p)
    p.set_defaults(run=mesh)

    p = commands.add_parser("remesh", help="saved grid → mesh, no GPU")
    p.add_argument("grid", type=pathlib.Path)
    p.add_argument("-o", "--output", type=pathlib.Path, required=True)
    size_options(p)
    p.set_defaults(run=remesh)

    args = parser.parse_args()
    args.run(args)


if __name__ == "__main__":
    main()
