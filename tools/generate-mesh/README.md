# generate-mesh

Makes a 3D mesh from a text prompt, entirely on your own machine, for the app's
3D mode (load the result with **Upload a mesh**).

```
prompt ──FLUX.1-schnell──▶ picture ──cut out──▶ TripoSR ──▶ mesh.obj
```

This is a developer tool, not part of the web app: the models are tens of
gigabytes and need a desktop GPU, so the deployed site never runs them.

## Setup

You need Python 3.10 or newer and a GPU with about 24 GB of memory (NVIDIA with
CUDA, or AMD with ROCm). Install the PyTorch build for your GPU first, then the rest:

```bash
cd tools/generate-mesh
uv venv .venv
# PyTorch for your GPU, e.g. ROCm 7.14 (see pytorch.org for other builds):
uv pip install --python .venv/bin/python --index-url https://download.pytorch.org/whl/rocm7.14 \
  --extra-index-url https://pypi.org/simple --index-strategy unsafe-best-match torch
# Everything else. The overrides stop other packages from swapping in a different PyTorch build:
uv pip install --python .venv/bin/python -r requirements.txt --override overrides.txt
# TripoSR's code (its weights download on first run):
git clone --depth 1 https://github.com/VAST-AI-Research/TripoSR.git vendor/TripoSR

# FLUX.1-schnell's configs, tokenizers, CLIP and VAE (about 0.4 GB):
./fetch_models.sh
```

Nothing needs a login. FLUX.1-schnell is Apache-2.0, so it can be re-hosted:
the official repository asks you to sign in, so the tool takes 8-bit (Q8_0) re-packs of the
two big parts from [city96](https://huggingface.co/city96/FLUX.1-schnell-gguf)
instead, and the small parts from
[ModelScope's mirror](https://modelscope.cn/models/black-forest-labs/FLUX.1-schnell).
8-bit is about half the size of the original and looks nearly the same.

These download on first run, then stay in the Hugging Face cache:

| Part | Size |
|---|---|
| FLUX.1-schnell image model, 8-bit | 12.7 GB |
| T5 text encoder, 8-bit | 5.1 GB |
| TripoSR (MIT) | 1.7 GB |

## Use

```bash
.venv/bin/python generate.py "a cat" -o out/cat.obj
.venv/bin/python generate.py "a cheetah with a long thin tail" --seed 7 -o out/cheetah.obj
.venv/bin/python generate.py --image my-drawing.png -o out/drawing.obj   # skip FLUX
```

It takes about two minutes on a Radeon RX 7900 XTX, most of it loading FLUX.
The picture FLUX made is saved next to the mesh. If the mesh looks wrong,
the picture usually shows why; try another `--seed`. Meshes come out y up,
centred in a unit box, with the picture's left–right along x.

The app's cat (`src/assets/cat.obj`) was made with

```bash
.venv/bin/python generate.py "a cat with a long tail" --seed 0 --resolution 80 -o out/cat.obj
```

`--resolution 80` (the marching-cubes grid; default 256) keeps it small, still
finer than the app's 128³ grid needs.

TripoSR sees only one side of the animal, so a leg hidden behind another comes
out as a guess. The cat's inner front leg came out as a stump, and
`graft_limb.py` replaced it below the wrist with a mirror image of the other
front leg:

```bash
.venv/bin/python graft_limb.py out/cat.obj -o out/cat.obj --cut -0.36 \
    --source 0.12,0.30,-0.20,-0.09 --target 0.16,0.30,-0.08,0.05
```

The boxes (x0,x1,z0,z1, in the mesh's coordinates) pick out the good and bad
limbs, and everything below `--cut` in the bad one is replaced. The result is
about 10,700 triangles and 300 KB (80 KB gzipped).

## Notes

- TripoSR needs two packages with no AMD build, so `shims/` stands in for them:
  `torchmcubes` (marching cubes; scikit-image does the same on the CPU) and
  `rembg` (background removal; the prompt asks for a white background, which
  `generate.py` cuts away itself).
- The background is cut out by colour: white or pale grey reached from the
  picture's edge, plus large white patches enclosed by the body (the gap under a
  belly), then narrow notches are closed so pale fur can't leave a loose sliver
  that TripoSR would turn into a spike.
- Only the shape is generated. The app colours the surface by the chemistry.
- For ringed tails, the shape matters: a tail only rings where its radius is
  below about a fifth of the pattern's wavelength (see the explainer). Animals
  drawn from a single picture tend to come out with chunky tails, so ask for a
  long thin one.
