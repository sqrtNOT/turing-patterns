# Turing Patterns

An interactive, GPU-accelerated explorer for Turing patterns and the mathematics of reaction–diffusion.
Tune the chemistry in real time, paint with the cursor, and watch linear stability theory predict
(and sometimes fail to predict) the patterns that emerge.

![A see-through glass cat on a lamp base, simulated with the Gierer–Meinhardt model: glowing blobs of wax through its body and head, and rings along its thin, curled tail](docs/cat.png)

*One set of Gierer–Meinhardt parameters, run through the volume of a cat: the body has room for spots,
the thin tail only for rings. Rendered by the app's 3D mode.*

**Try it:** https://sqrtnot.github.io/turing-patterns/ - write-up on [my portfolio](https://sqrtnot.github.io/turing-patterns.html)

## Features

- **Real-time simulation** of two-species reaction–diffusion on a 128²–1024² grid, in raw WebGL2.
- **Three models:** Gray–Scott, Schnakenberg and Gierer–Meinhardt (with saturation), each with
  presets that say what to expect and suggest an experiment to try, and 3D presets where shape
  changes the story (spots, rings, bands or a plain coat on the cat). The claims those notes make are
  unit-tested against the linear theory, and choosing a preset opens the panel holding the slider
  its experiment asks you to move, and points at it.
- **A one-minute tour** for first visits: watch spots form, slow the inhibitor until they can't,
  then see the same chemistry inside a cat.
- **Every parameter is live.** Sliders feed shader uniforms directly, so changes apply mid-simulation.
- **3D shapes and your own meshes.** Run any model inside a cube, sphere, torus or a cat, or open
  your own model (OBJ, STL, PLY or glTF; pick it or drop it on the view). It is read in the browser
  and never leaves it. With one set of Gierer–Meinhardt parameters the cat's body and head spot
  while its thin tail rings from base to tip: Murray's explanation of why spotted animals so often
  have ringed tails. The tail rings because its radius is below 1.84 / k₊ (k₊ is the top of the
  unstable band), as linear theory predicts; a unit test checks the cat's tail and body against
  that. (The cat is simulated as a solid; a skin-only tail would have to be thinner, see
  [Architecture](#architecture).) Orbit, zoom, slice the shape open with a cut plane, and paint chemical directly onto it.
- **See-through or opaque.** By default a 3D shape is a lava lamp: glass, with wax wherever the chemical
  is concentrated, so you see the blobs inside. Switch to opaque for the coat pattern alone, in any
  colour map.
- **Whole body or only the skin.** Run the chemistry through the whole shape, or just in a thin skin, as
  in a real coat, and compare what the tail does.
- **Paint and erase** chemical with the mouse or touch.
- **Parameter map** coloured by linear stability regime (Turing, stable, oscillatory, saddle), with
  click-to-explore and a **sweep mode** that runs the entire map at once in the simulation.
- **Theory vs. experiment:** a live dispersion relation λ(k) shows the predicted pattern wavelength;
  an FFT of the running simulation measures the actual one.
- **The math, live:** steady state, Jacobian and each Turing condition, re-evaluated as you drag.
- **Numerics you can break:** switch 5-/9-point Laplacian stencils and boundary conditions, and push
  Δt past the explicit Euler stability limit to watch it blow up.
- **Shareable state:** every setting is mirrored into the URL.
- **Record** the simulation to a video (WebM, or MP4 in Safari), optionally in slow motion, or save
  a PNG snapshot.
- **In-browser verification:** a button runs the GPU shader against a double-precision CPU reference.

## Running locally

```bash
npm install
npm run dev
```

| Script             | What it does                                    |
| ------------------ | ----------------------------------------------- |
| `npm run dev`      | Vite dev server with hot reload                 |
| `npm run build`    | Static production build in `dist/`              |
| `npm test`         | Unit tests (Vitest)                             |
| `npm run test:e2e` | Browser tests (Playwright, headless Chromium)   |
| `npm run check`    | Type-check TypeScript and Svelte, zero warnings |

## Architecture

```
src/
  models/      Model definitions: equations, params, GLSL reaction term, Jacobian, steady state
  analysis/    Pure math: linear stability, dispersion relation, FFT, numerical stability limits
  sim/         Initial conditions, CPU reference solvers (2D and 3D), 3D shapes,
               mesh parsing, voxelisation and signed distance fields
  gpu/         WebGL2 simulators (2D and 3D), shaders, orbit camera, colour maps, GPU↔CPU self-tests
  ui/          Svelte components (canvas, controls, plots, parameter map)
  content/     The educational write-up
  assets/      The cat mesh
  settings.ts  Settings schema and URL (de)serialisation
tests/         Vitest suites for everything in analysis/, sim/, models/ and settings
e2e/           Playwright tests of the running app, and reference images of known patterns
tools/
  generate-mesh/  Local text → 3D mesh generators (Python): anime SDXL + Hunyuan3D 2.1 made the cat
```

**One source of truth per model.** A `ReactionModel` object (`src/models/types.ts`) holds a model's
parameters, its reaction term (both as GLSL and as TypeScript), its analytic Jacobian and its
steady state. The shader, the CPU solver, the sliders, the parameter map and the stability analysis
are all derived from it, so adding a model means writing one file and registering it in
`src/models/index.ts`.

**GPU pipeline.** State (u, v) lives in the RG channels of an `RGBA32F` texture (falling back to
`RGBA16F`). Each step is a full-screen fragment-shader pass that computes the Laplacian with
`texelFetch` and takes an explicit Euler step into a second texture; the two then swap. Painting
is another pass over the same ping-pong pair. Display maps one channel through a 256-entry
colour lookup texture. `GridEngine` holds everything the 2D and 3D simulators share (ping-pong
targets, checkpoints, the health check, the colour LUT); each subclass adds its own shaders.
Nothing in the running loop waits on the GPU: the blow-up check and the FFT's copy of the state
come back through a pixel buffer and a fence a frame or two later (`AsyncReadback`), and the
health probe copies the state it measures so a healthy answer can still become the checkpoint.

**3D.** An n³ grid is stored as an atlas of n×n slices in one 2D texture, so a 3D step is still a
single full-screen pass. Each texel holds (u, v, sdf, live), where `sdf` is the signed distance to the
shape's surface and `live` marks the voxels that are simulated: the whole inside, or a skin two voxels
deep. The rest are frozen, and neighbours that aren't live are replaced by the voxel itself, giving a
no-flux boundary on any shape. A step draws only the 8×8 blocks of the atlas that hold live voxels, since
the cat fills just 7% of its grid. The cube, sphere and torus are analytic SDFs; the cat is a
bundled mesh, made from a text prompt on a local GPU with `tools/generate-mesh` (see its README for
how, and for the licences of the models that made it).
It and uploaded meshes are
voxelised by casting rays along all three axes (crossing parity or non-zero winding, then a 2-of-3
vote, so holes and overlapping parts don't break it) and turned into an SDF with a Felzenszwalb
distance transform. The opaque view sphere-traces the SDF with trilinear sampling and colours the
surface by the concentration just beneath it. The see-through view (`shaders/glass.frag`) refracts the ray
there and marches on until it meets wax. If the frame rate stays low, `QualityGovernor` lowers the
resolution and the steps per frame; the brush uses the same camera on the CPU to find the
voxel under the pointer.

By default the 3D view simulates the whole volume of the shape, whereas real coat patterns form in a thin skin
layer. Murray's argument holds for both, but skin has the stricter limit: the first mode around a tube
of radius r has wavenumber 1/r in a skin and 1.84/r in a solid, so clean rings are guaranteed only for
r < 1/k₊ (about 2.3 voxels at the cat's settings) rather than r < 1.84/k₊ (about 4.2). The cat's tail
lies between the two, so it rings here because it is solid; with these settings a skin-only cat's tail
would not ring as cleanly, which skin mode shows.

**Correctness.** The analysis layer is pure TypeScript with no DOM dependencies and is unit-tested:

- Closed-form Turing conditions agree with a brute-force scan of the dispersion relation on
  500 random systems.
- Analytic Jacobians match finite differences for every model.
- The FFT matches a direct DFT.
- The CPU solver conserves mass under pure diffusion for every stencil and boundary condition.
- An end-to-end test grows a Schnakenberg pattern from noise and checks that its FFT-measured
  wavelength matches the fastest-growing mode of the dispersion relation.

The GPU shaders are checked against the CPU solvers in the browser (footer button): agreement is
about 1e-6 after 200 steps in float32, in 2D and in 3D. The 3D data layer is unit-tested too: atlas
layout, OBJ/STL/PLY/glTF parsing, voxelised volumes against the analytic sphere (including overlapping and
flipped meshes), the distance transform against brute force, mass conservation inside a sphere, and
ray picking.

**In a real browser.** CI also runs the app in headless Chromium, drawing with SwiftShader (a CPU
implementation of the GPU), so it needs no graphics card. It runs the GPU self-test, plays, records,
follows the tour and opens dropped meshes, and renders known patterns (Schnakenberg spots,
Gray–Scott mitosis, spots on the cat) from a fixed seed to compare with saved images. After an
intended visual change, refresh those with `npm run test:e2e -- --update-snapshots` and look at the
new images before committing them.

## The mathematics

For ∂u/∂t = D_u∇²u + f(u,v), ∂v/∂t = D_v∇²v + g(u,v), linearising about a uniform steady state and
taking a Fourier mode e^{λt + ik·x} gives the eigenvalue problem λδ = (J − k²D)δ. A Turing
instability requires

1. tr J < 0 and det J > 0 (stable without diffusion), and
2. h = D_v J₁₁ + D_u J₂₂ > 0 and h² > 4 D_u D_v det J (diffusion destabilises a band of k).

The page explains each step; see `src/content/Explainer.svelte`.

## Roadmap

- [ ] Turn each explainer section into a small embedded simulation that isolates one idea
      (diffusion alone, reaction alone, activator–inhibitor, …).
- [ ] More models: FitzHugh–Nagumo, Brusselator.
- [ ] Overlay the measured FFT spectrum on the dispersion plot.
- [ ] WebGPU compute backend behind the same `Simulator` interface.
- [ ] Spatially varying parameters painted by the user.
- [ ] Voxelise large meshes in a Web Worker so the page stays responsive.

## References

- A. M. Turing, "The Chemical Basis of Morphogenesis," _Phil. Trans. R. Soc. B_ 237 (1952).
- J. E. Pearson, "Complex Patterns in a Simple System," _Science_ 261 (1993).
- S. Kondo, T. Miura, "Reaction-Diffusion Model as a Framework for Understanding Biological
  Pattern Formation," _Science_ 329 (2010).
- J. D. Murray, "How the Leopard Gets Its Spots," _Scientific American_ 258(3) (1988).
- J. D. Murray, _Mathematical Biology II_, Springer.
