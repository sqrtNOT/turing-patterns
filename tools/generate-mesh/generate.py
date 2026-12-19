"""Text → 3D mesh, entirely on this machine.

    prompt ──FLUX.1-schnell──▶ picture ──cut out──▶ TripoSR ──▶ mesh.obj

The app only needs the shape (it colours the surface by the chemistry), so no
textures are generated. Writes the picture next to the mesh so you can see
what the mesh was made from.

Examples:
    python generate.py "a cat" -o out/cat.obj
    python generate.py "a cheetah with a long thin tail" --seed 7 -o out/cheetah.obj
    python generate.py --image my-drawing.png -o out/drawing.obj   # skip FLUX
"""

from __future__ import annotations

import argparse
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path[:0] = [str(HERE / "shims"), str(HERE / "vendor" / "TripoSR")]

import numpy as np  # noqa: E402
import torch  # noqa: E402
import trimesh  # noqa: E402
from PIL import Image  # noqa: E402
from skimage import measure, morphology  # noqa: E402

TRIPOSR = "stabilityai/TripoSR"

# FLUX.1-schnell (Apache-2.0), 8-bit: about 18 GB to download instead of 34, and
# none of it needs a Hugging Face login. The two big parts come from city96's GGUF
# re-packs; the configs, tokenizers, CLIP and VAE from ModelScope's mirror of the
# official repository, fetched into models/flux-schnell by fetch_models.sh.
FLUX_DIR = HERE / "models" / "flux-schnell"
FLUX_GGUF = ("city96/FLUX.1-schnell-gguf", "flux1-schnell-Q8_0.gguf")
T5_GGUF = ("city96/t5-v1_1-xxl-encoder-gguf", "t5-v1_1-xxl-encoder-Q8_0.gguf")

# What TripoSR reconstructs best: one whole object, side-on, on a plain background.
PROMPT_TEMPLATE = (
    "{subject}, full body, side view, standing, entire body in frame, centered, "
    "plain pure white background, soft even studio lighting, no shadow"
)


def text_to_image(subject: str, seed: int, size: int = 1024) -> Image.Image:
    from diffusers import FluxPipeline, FluxTransformer2DModel, GGUFQuantizationConfig
    from huggingface_hub import hf_hub_download
    from transformers import T5EncoderModel

    if not (FLUX_DIR / "model_index.json").exists():
        raise SystemExit(f"Missing {FLUX_DIR}: run fetch_models.sh first.")
    transformer = FluxTransformer2DModel.from_single_file(
        hf_hub_download(*FLUX_GGUF),
        quantization_config=GGUFQuantizationConfig(compute_dtype=torch.bfloat16),
        config=str(FLUX_DIR),
        subfolder="transformer",
        torch_dtype=torch.bfloat16,
    )
    t5 = T5EncoderModel.from_pretrained(T5_GGUF[0], gguf_file=T5_GGUF[1], torch_dtype=torch.bfloat16)
    pipe = FluxPipeline.from_pretrained(
        FLUX_DIR, transformer=transformer, text_encoder_2=t5, torch_dtype=torch.bfloat16
    )
    # The transformer and the T5 text encoder don't fit in 24 GB together;
    # offloading keeps only the part that is running on the GPU.
    pipe.enable_model_cpu_offload()
    image = pipe(
        PROMPT_TEMPLATE.format(subject=subject),
        num_inference_steps=4,  # schnell is distilled for 1–4 steps
        guidance_scale=0.0,
        height=size,
        width=size,
        max_sequence_length=256,
        generator=torch.Generator("cpu").manual_seed(seed),
    ).images[0]
    del pipe
    torch.cuda.empty_cache()
    return image


def cut_out(image: Image.Image) -> Image.Image:
    """Makes the plain white background transparent, including the gaps between legs.

    Background is pale grey or white connected to the border (pale grey takes in
    the soft shadow under the feet), plus any large patch of pure white the border
    can't reach: the gap under a belly is walled off by legs, tail and shadow, and
    left filled in it becomes a solid slab in the mesh.
    """
    rgb = np.asarray(image.convert("RGB"))
    value = rgb.max(axis=2).astype(np.float32)
    saturation = (value - rgb.min(axis=2)) / np.maximum(value, 1)
    paper = (value > 235) & (saturation < 0.08)
    floor = (value > 185) & (saturation < 0.12)

    def label_regions(mask: np.ndarray) -> np.ndarray:
        return measure.label(mask, connectivity=1)

    regions = label_regions(paper | floor)
    border = np.unique(np.concatenate([regions[0], regions[-1], regions[:, 0], regions[:, -1]]))
    background = np.isin(regions, border[border > 0])
    enclosed = label_regions(paper & ~background)
    sizes = np.bincount(enclosed.ravel())
    large = np.flatnonzero(sizes > 0.002 * paper.size)
    background |= np.isin(enclosed, large[large > 0])

    subject = morphology.remove_small_holes(~background, max_size=256)
    subject = morphology.opening(subject, morphology.disk(2))
    # Close narrow inlets: fluffy pale fur fading into the white background can
    # read as background, cutting a notch that leaves a sliver of leg or chest
    # hanging free, which TripoSR then grows into a spike.
    subject = morphology.closing(subject, morphology.disk(7))
    if subject.mean() < 0.01:
        raise SystemExit("Couldn't find the subject: the picture looks like plain background.")
    alpha = (subject * 255).astype(np.uint8)
    return Image.fromarray(np.dstack([rgb, alpha]), "RGBA")


# transformers 5 renamed the layers inside the ViT (DINO) image encoder that
# TripoSR's checkpoint was saved with; the weights themselves are unchanged.
VIT_RENAMES = [
    (".model.encoder.layer.", ".model.layers."),
    (".attention.attention.query.", ".attention.q_proj."),
    (".attention.attention.key.", ".attention.k_proj."),
    (".attention.attention.value.", ".attention.v_proj."),
    (".attention.output.dense.", ".attention.o_proj."),
    (".intermediate.dense.", ".mlp.fc1."),
    (".output.dense.", ".mlp.fc2."),
]


def load_triposr():
    from huggingface_hub import hf_hub_download
    from omegaconf import OmegaConf
    from tsr.system import TSR

    cfg = OmegaConf.load(hf_hub_download(TRIPOSR, "config.yaml"))
    OmegaConf.resolve(cfg)
    model = TSR(cfg)
    ckpt = torch.load(hf_hub_download(TRIPOSR, "model.ckpt"), map_location="cpu", weights_only=True)
    expected = model.state_dict().keys()
    renamed = {}
    for key, value in ckpt.items():
        if key not in expected and key.startswith("image_tokenizer."):
            for old, new in VIT_RENAMES:
                key = key.replace(old, new)
        renamed[key] = value
    model.load_state_dict(renamed)
    return model


def image_to_mesh(rgba: Image.Image, resolution: int, device: str) -> trimesh.Trimesh:
    from tsr.utils import resize_foreground

    model = load_triposr()
    model.renderer.set_chunk_size(8192)
    model.to(device)

    # TripoSR expects the subject filling 85% of the frame, on mid grey.
    framed = np.asarray(resize_foreground(rgba, 0.85)).astype(np.float32) / 255
    rgb = framed[:, :, :3] * framed[:, :, 3:4] + (1 - framed[:, :, 3:4]) * 0.5
    with torch.no_grad():
        codes = model([Image.fromarray((rgb * 255).astype(np.uint8))], device=device)
    mesh = model.extract_mesh(codes, False, resolution=resolution)[0]

    # Keep the main body; marching cubes can leave small floating specks.
    parts = mesh.split(only_watertight=False)
    mesh = max(parts, key=lambda p: len(p.faces)) if len(parts) > 1 else mesh

    # TripoSR puts z up and the picture's left-right along -y. Turn that into the
    # usual OBJ convention, y up, with the side view's left-right along x.
    x, y, z = mesh.vertices.T
    mesh.vertices = np.column_stack([-y, z, -x])
    return mesh


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("subject", nargs="?", help='what to make, e.g. "a cat"')
    parser.add_argument("--image", type=pathlib.Path, help="use this picture instead of generating one")
    parser.add_argument("-o", "--output", type=pathlib.Path, required=True, help="where to write the .obj")
    parser.add_argument("--seed", type=int, default=0, help="change it to get a different picture")
    parser.add_argument("--resolution", type=int, default=256, help="marching-cubes grid size; lower makes a smaller file")
    args = parser.parse_args()
    if not args.subject and not args.image:
        parser.error("give a subject to generate, or --image")

    if not torch.cuda.is_available():
        print("No GPU found; this will be very slow on the CPU.", file=sys.stderr)
    device = "cuda" if torch.cuda.is_available() else "cpu"  # ROCm builds of PyTorch also use "cuda"

    args.output.parent.mkdir(parents=True, exist_ok=True)
    picture = Image.open(args.image) if args.image else text_to_image(args.subject, args.seed)
    picture.save(args.output.with_suffix(".png"))
    rgba = picture if picture.mode == "RGBA" else cut_out(picture)
    mesh = image_to_mesh(rgba, args.resolution, device)
    # Centre it in a unit box: positions then need only four decimals.
    lo, hi = mesh.bounds
    mesh.apply_translation(-(lo + hi) / 2)
    mesh.apply_scale(1 / (hi - lo).max())
    mesh.export(args.output, digits=4, include_normals=False, include_texture=False)
    print(f"Wrote {args.output} ({len(mesh.faces):,} triangles, watertight: {mesh.is_watertight})")


if __name__ == "__main__":
    main()
