# generate-mesh

Makes a 3D mesh from a text prompt, entirely on your own machine, for the app's
3D mode (open the result with **Open your own 3D model…**). There are two pipelines:

```
hunyuan.py    prompt ──anime SDXL──▶ picture ──BiRefNet──▶ cut-out ──Hunyuan3D 2.1──▶ mesh.obj
generate.py   prompt ──FLUX.1-schnell──▶ picture ──cut out──▶ TripoSR ──▶ mesh.obj
```

`hunyuan.py` made the app's cat. Hunyuan3D 2.1 builds a much better shape from
one picture than TripoSR (round paws, a clean thin tail, legs it cannot see
guessed sensibly), and an anime model draws the cute, chunky-headed cat the
app wanted. `generate.py` needs nothing but downloads with open licences.

These are developer tools, not part of the web app: the models are gigabytes
and need a desktop GPU, so the deployed site never runs them.

## hunyuan.py

It runs ComfyUI's code as a library (no server), so you need:

- a [ComfyUI](https://github.com/comfyanonymous/ComfyUI) checkout, given with
  `--comfy` or `$COMFYUI`, recent enough to have `comfy_extras/nodes_hunyuan3d.py`;
- a Python with ComfyUI's requirements plus `transformers`, `timm`, `kornia`,
  `einops`, `scikit-image` and `trimesh` (any ComfyUI or Stable Diffusion
  WebUI environment usually has most of them);
- an SDXL checkpoint for the picture: the cat used
  WAI-Illustrious-SDXL v15, but any anime SDXL model will do;
- ComfyUI's single-file Hunyuan3D 2.1 checkpoint (`hunyuan_3d_v2.1.safetensors`, which
  bundles the image encoder and the shape decoder);
- BiRefNet for the cut-out, which downloads into the Hugging Face cache on first
  use. It runs code from its repository, so the script pins it to a reviewed
  revision; set `HF_HUB_OFFLINE=1` once it is cached.

Each step needs about 14 GB of GPU memory at most. Each is its own command, so a
bad picture or cut-out can be redone without re-running the rest:

```bash
PY=/path/to/comfy-env/bin/python
export COMFYUI=/path/to/ComfyUI
$PY hunyuan.py draw "solo, no humans, (a single cat:1.2), animal focus, cute, kawaii, full body, \
standing, from side, profile, facing left, looking at viewer, very long tail, tail raised, \
curved tail, big head, big round eyes, round face, chubby body, big round paws, white fur, \
simple background, white background, soft shading, figurine" \
    --checkpoint waiIllustriousSDXL_v150.safetensors --seeds 13 -o out/anime-cat
$PY hunyuan.py cutout out/anime-cat/seed013.png -o out/anime-cat/cut
$PY hunyuan.py mesh out/anime-cat/cut/seed013.png --checkpoint hunyuan_3d_v2.1.safetensors \
    -o out/anime-cat/cat.obj
```

That is how the app's cat (`src/assets/cat.obj`) was made: seed 13 was the
best of the eight tried (`--seeds 11-18`). Ask for the animal side on, facing left, on white:
the mesh then comes out facing +x, y up, centred in a unit box. White fur keeps
the drawing free of markings that Hunyuan3D might model as bumps. Look at all
the seeds' pictures and cut-outs before meshing; the one with the thinnest,
longest tail rings best in the app.

`mesh` saves Hunyuan3D's 385³ occupancy grid next to the mesh, and `remesh`
turns a saved grid into a mesh of another size without the GPU. The defaults
(`--downsample 3 --step 3`) average 3³ blocks, smooth, and take every third
voxel in marching cubes, giving about 7,000 triangles (200 KB, 52 KB gzipped),
still finer than the app's 128³ grid can tell apart.

Rerunning gives a cat very like the bundled one, not the same file: the GPU's
sampling isn't bit-for-bit repeatable, and the diffusion model magnifies tiny
differences. The committed mesh is the reference.

If you run it through a job queue that starts a clean environment (such as
`gpu run`), pass the variables inside the job, e.g.
`gpu run … -- env HF_HUB_OFFLINE=1 COMFYUI=… $PY hunyuan.py …`.

### Licences

- **Hunyuan3D 2.1:** the Tencent Hunyuan 3D 2.1 Community License. It does
  not cover use in the European Union, the United Kingdom or South Korea.
  Read it before reusing the cat mesh, which is its output.
- **BiRefNet:** MIT.
- **WAI-Illustrious-SDXL:** a community fine-tune of Illustrious-XL; check its
  model page for the current terms before reusing the picture or the mesh
  commercially.

## generate.py

### Setup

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

### Use

```bash
.venv/bin/python generate.py "a cat" -o out/cat.obj
.venv/bin/python generate.py "a cheetah with a long thin tail" --seed 7 -o out/cheetah.obj
.venv/bin/python generate.py --image my-drawing.png -o out/drawing.obj   # skip FLUX
```

It takes about two minutes on a Radeon RX 7900 XTX, most of it loading FLUX.
The picture FLUX made is saved next to the mesh. If the mesh looks wrong,
the picture usually shows why; try another `--seed`. Meshes come out y up,
centred in a unit box, with the picture's left–right along x.

TripoSR sees only one side of the animal, so a leg hidden behind another comes
out as a guess, often a stump: try another seed.

### Notes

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
