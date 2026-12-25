<script lang="ts">
  import { untrack } from 'svelte';
  import { cameraBasis, defaultCamera, orbit, rayDirection, zoom, type Vec3 } from '../gpu/camera';
  import { Simulator3D, type VolumeStepUniforms } from '../gpu/Simulator3D';
  import { QualityGovernor, QUALITY_LEVELS } from '../gpu/quality';
  import { getModel, packParams } from '../models';
  import { builtinDomain, meshDomain, type Domain } from '../sim/domain';
  import { createVolumeState, raycastVolume, volumeLayout } from '../sim/volume';
  import { runtime, settings, touchTools, uploads } from '../state.svelte';
  import CanvasFrame, { fitCanvas, watchContext } from './CanvasFrame.svelte';
  import { SimulationLoop } from './simulationLoop';

  let canvas: HTMLCanvasElement;
  let sim: Simulator3D | null = $state.raw(null);
  let loop: SimulationLoop<VolumeStepUniforms> | null = $state.raw(null);
  let seed = 1;
  const camera = defaultCamera();

  /** Eases the work off on devices that can't keep up, until the workload changes. */
  const governor = new QualityGovernor();
  let quality = $state.raw(QUALITY_LEVELS[0]);
  function applyQuality() {
    quality = governor.quality;
    runtime.eased = governor.level > 0;
  }
  $effect(() => {
    void [domain, settings.filling, settings.modelId, settings.stepsPerFrame, settings.look, runtime.slowMotion];
    governor.reset();
    untrack(applyQuality);
    return () => (runtime.eased = false);
  });

  /** World z of the cut plane: the slider's 0…1 spans the grid, and 1 cuts nothing. */
  const cutPlane = () => settings.cut - 0.5;

  const domain: Domain = $derived.by(() => {
    const n = settings.volumeSize;
    const mesh = uploads.mesh;
    if (settings.shape === 'mesh' && mesh) return meshDomain(mesh.triangles, n);
    return builtinDomain(settings.shape === 'mesh' ? 'cat' : settings.shape, n);
  });

  $effect(() => {
    runtime.domainFill = domain.fill;
  });

  $effect(() => {
    if (runtime.contextLost) return; // runs again once the context is back
    try {
      const instance = new Simulator3D(canvas);
      governor.startAt(instance.software ? QUALITY_LEVELS.length - 1 : 0);
      untrack(applyQuality);
      sim = instance;
      loop = new SimulationLoop({
        engine: instance,
        canvas,
        stepShare: () => quality.steps,
        onFps: (fps) => {
          if (governor.sample(fps)) applyQuality();
        },
        uniforms: () => ({
          params: packParams(getModel(settings.modelId), settings.params),
          Du: settings.Du,
          Dv: settings.Dv,
          dt: settings.dt,
        }),
        render: () =>
          instance.render({
            look: settings.look,
            filling: settings.filling,
            channel: settings.channel,
            range: getModel(settings.modelId).display.ranges[settings.channel],
            wax: getModel(settings.modelId).display.wax[settings.channel],
            colormap: settings.colormap,
            camera: cameraBasis(camera),
            cut: cutPlane(),
            pixelated: runtime.blowup !== null,
          }),
      });
      return () => {
        sim = null;
        loop = null;
        instance.dispose();
      };
    } catch (e) {
      runtime.error = e instanceof Error ? e.message : String(e);
    }
  });

  $effect(() => {
    const id = settings.modelId;
    sim?.setModel(getModel(id));
  });

  // Fresh initial condition on model, shape, filling, grid size or explicit reset.
  $effect(() => {
    const s = sim;
    const l = loop;
    const d = domain;
    const filling = settings.filling;
    const model = getModel(settings.modelId);
    void runtime.resetCount;
    if (!s || !l) return;
    untrack(() => {
      const layout = volumeLayout(d.n);
      s.load(createVolumeState(model, settings.params, layout, d.sdf, seed++, filling), layout);
      l.restarted();
    });
  });

  // Drawn a little finer than the screen, which smooths the edges.
  $effect(() => fitCanvas(canvas, Math.min(Math.max(window.devicePixelRatio || 1, 1.5), 2) * quality.resolution));
  $effect(() => watchContext(canvas));

  $effect(() => {
    const l = loop;
    if (l) return untrack(() => l.start());
  });

  // Wheel zoom needs a non-passive listener so the page doesn't scroll too.
  $effect(() => {
    const onwheel = (e: WheelEvent) => {
      e.preventDefault();
      zoom(camera, Math.exp(e.deltaY * 0.001));
    };
    const el = canvas; // bind:this is cleared before cleanup runs
    el.addEventListener('wheel', onwheel, { passive: false });
    return () => el.removeEventListener('wheel', onwheel);
  });

  // ── Pointer: drag to orbit, Shift-drag to paint, Alt- or right-drag to erase (touch: the tool switch) ──
  type Gesture = 'orbit' | 'paint' | 'erase';
  let gesture: Gesture | null = $state(null);
  let lastPointer: [number, number] = [0, 0];
  let lastVoxel: Vec3 | null = null;

  /** The voxel under the pointer, using the same camera and cut as the renderer. */
  function pick(e: PointerEvent): Vec3 | null {
    const rect = canvas.getBoundingClientRect();
    const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = 1 - ((e.clientY - rect.top) / rect.height) * 2;
    const basis = cameraBasis(camera);
    const dir = rayDirection(basis, ndcX, ndcY, rect.width / rect.height);
    return raycastVolume(domain.sdf, domain.n, basis.position, dir, cutPlane());
  }

  function paintAt(e: PointerEvent) {
    const s = sim;
    const voxel = pick(e);
    if (!s || !voxel) {
      lastVoxel = null;
      return;
    }
    const model = getModel(settings.modelId);
    const p = packParams(model, settings.params);
    const value = gesture === 'erase' ? model.baseState(p) : model.seedState(p);
    // Relative to a 128³ grid so the brush covers the same part of the shape at every size.
    const radius = Math.max(1.5, (settings.brushRadius * domain.n) / 128);
    const from = lastVoxel ?? voxel;
    const dabs = Math.max(1, Math.ceil(Math.hypot(...voxel.map((c, i) => c - from[i])) / (radius * 0.5)));
    for (let i = 1; i <= dabs; i++) {
      const t = i / dabs;
      s.paint(
        voxel.map((c, k) => from[k] + (c - from[k]) * t) as Vec3,
        radius,
        value,
      );
    }
    lastVoxel = voxel;
  }

  function onpointerdown(e: PointerEvent) {
    if (e.pointerType === 'touch') {
      const tool = touchTools.volume;
      gesture = tool === 'rotate' ? 'orbit' : tool === 'add' ? 'paint' : 'erase';
    } else {
      gesture = e.button === 2 || e.altKey ? 'erase' : e.shiftKey ? 'paint' : 'orbit';
    }
    lastPointer = [e.clientX, e.clientY];
    lastVoxel = null;
    canvas.setPointerCapture(e.pointerId);
    if (gesture !== 'orbit') paintAt(e);
  }

  function onpointermove(e: PointerEvent) {
    if (gesture === 'orbit') {
      const scale = Math.PI / canvas.getBoundingClientRect().height;
      orbit(camera, (e.clientX - lastPointer[0]) * scale, (e.clientY - lastPointer[1]) * scale);
      lastPointer = [e.clientX, e.clientY];
    } else if (gesture) {
      paintAt(e);
    }
  }

  function onpointerup() {
    gesture = null;
  }

  function resetView() {
    Object.assign(camera, defaultCamera());
  }
</script>

<CanvasFrame>
  <canvas
    bind:this={canvas}
    class:grabbing={gesture === 'orbit'}
    aria-label="Reaction–diffusion inside a 3D shape. Drag to rotate, scroll to zoom, Shift-drag to add chemical, Alt- or right-drag to erase, double-click to reset the view."
    {onpointerdown}
    {onpointermove}
    {onpointerup}
    onpointercancel={onpointerup}
    ondblclick={resetView}
    oncontextmenu={(e) => e.preventDefault()}
  ></canvas>
</CanvasFrame>

<style>
  canvas {
    cursor: grab;
  }
  canvas.grabbing {
    cursor: grabbing;
  }
</style>
