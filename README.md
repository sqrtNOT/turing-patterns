# Turing Patterns

An interactive, GPU-accelerated explorer for Turing patterns and the mathematics of reaction–diffusion.
Tune the chemistry in real time, paint with the cursor, and watch linear stability theory predict
(and sometimes fail to predict) the patterns that emerge.

<!-- TODO: add a GIF of the app and a link to the live GitHub Pages deployment. -->

## Features

- **Real-time simulation** of two-species reaction–diffusion on a 128²–1024² grid, in raw WebGL2.
- **Three models:** Gray–Scott, Schnakenberg and Gierer–Meinhardt (with saturation), each with
  presets that say what to expect and suggest an experiment to try. The claims those notes make are
  unit-tested against the linear theory.
- **Every parameter is live.** Sliders feed shader uniforms directly, so changes apply mid-simulation.
- **Paint and erase** chemical with the mouse or touch.
- **Parameter map** coloured by linear stability regime (Turing, stable, oscillatory, saddle), with
  click-to-explore and a **sweep mode** that runs the entire map at once in the simulation.
- **Theory vs. experiment:** a live dispersion relation λ(k) shows the predicted pattern wavelength;
  an FFT of the running simulation measures the actual one.
- **The math, live:** steady state, Jacobian and each Turing condition, re-evaluated as you drag.
- **Numerics you can break:** switch 5-/9-point Laplacian stencils and boundary conditions, and push
  Δt past the explicit Euler stability limit to watch it blow up.
- **Shareable state:** every setting is mirrored into the URL.
- **In-browser verification:** a button runs the GPU shader against a double-precision CPU reference.

## Running locally

```bash
npm install
npm run dev
```

| Script          | What it does                                    |
| --------------- | ----------------------------------------------- |
| `npm run dev`   | Vite dev server with hot reload                 |
| `npm run build` | Static production build in `dist/`              |
| `npm test`      | Unit tests (Vitest)                             |
| `npm run check` | Type-check TypeScript and Svelte, zero warnings |

## Architecture

```
src/
  models/      Model definitions: equations, params, GLSL reaction term, Jacobian, steady state
  analysis/    Pure math: linear stability, dispersion relation, FFT, numerical stability limits
  sim/         Initial conditions and the CPU reference solver
  gpu/         WebGL2 simulator, shaders, colour maps, GPU↔CPU self-test
  ui/          Svelte components (canvas, controls, plots, parameter map)
  content/     The educational write-up
  settings.ts  Settings schema and URL (de)serialisation
tests/         Vitest suites for everything in analysis/, sim/, models/ and settings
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
colour lookup texture.

**Correctness.** The analysis layer is pure TypeScript with no DOM dependencies and is unit-tested:

- Closed-form Turing conditions agree with a brute-force scan of the dispersion relation on
  500 random systems.
- Analytic Jacobians match finite differences for every model.
- The FFT matches a direct DFT.
- The CPU solver conserves mass under pure diffusion for every stencil and boundary condition.
- An end-to-end test grows a Schnakenberg pattern from noise and checks that its FFT-measured
  wavelength matches the fastest-growing mode of the dispersion relation.

The GPU shader is checked against the CPU solver in the browser (footer button): agreement is
about 1e-6 after 200 steps in float32.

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
- [ ] Headless browser test (Playwright) running the GPU self-test in CI.
- [ ] Spatially varying parameters painted by the user.

## References

- A. M. Turing, "The Chemical Basis of Morphogenesis," _Phil. Trans. R. Soc. B_ 237 (1952).
- J. E. Pearson, "Complex Patterns in a Simple System," _Science_ 261 (1993).
- S. Kondo, T. Miura, "Reaction-Diffusion Model as a Framework for Understanding Biological
  Pattern Formation," _Science_ 329 (2010).
- J. D. Murray, _Mathematical Biology II_, Springer.
