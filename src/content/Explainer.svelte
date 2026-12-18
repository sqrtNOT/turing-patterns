<script lang="ts">
  import Katex from '../ui/Katex.svelte';
</script>

<!--
  The educational write-up. Each section is meant to grow into its own
  interactive explainer with a small embedded simulation (see README roadmap).
-->
<article id="learn" class="explainer">
  <header>
    <p class="eyebrow">How it works</p>
    <h2>Where do the patterns come from?</h2>
  </header>

  <section>
    <h3>1. Turing's surprising idea</h3>
    <p>
      In 1952 Alan Turing published <em>The Chemical Basis of Morphogenesis</em>, asking how a ball of nearly identical
      cells could organise itself into stripes, spots and limbs. His answer was counterintuitive. Diffusion, the process
      that normally smooths everything out, can <strong>create</strong> structure when it is coupled to the right chemical
      reactions.
    </p>
  </section>

  <section>
    <h3>2. Reaction plus diffusion</h3>
    <p>Track two chemicals with concentrations <Katex tex="u" /> and <Katex tex="v" />. Each one reacts and spreads:</p>
    <Katex
      display
      tex={String.raw`\frac{\partial u}{\partial t} = D_u \nabla^2 u + f(u, v), \qquad \frac{\partial v}{\partial t} = D_v \nabla^2 v + g(u, v)`}
    />
    <p>
      The Laplacian <Katex tex={String.raw`\nabla^2`} /> measures how a point differs from its neighbours, so diffusion
      moves material from high to low concentration. The reaction terms <Katex tex="f" /> and <Katex tex="g" /> are local
      chemistry.
    </p>
  </section>

  <section>
    <h3>3. Short-range activation, long-range inhibition</h3>
    <p>
      The recipe for a pattern: an <em>activator</em> that amplifies itself and also produces its own
      <em>inhibitor</em>, where the inhibitor diffuses much faster (<Katex tex={String.raw`D_v \gg D_u`} />). A small bump
      of activator grows, but the inhibitor it makes escapes into the surroundings and suppresses activation there. The
      result is peaks separated by a characteristic distance. Set <Katex tex="D_v" /> close to <Katex tex="D_u" /> in the
      Schnakenberg model and watch the pattern disappear.
    </p>
  </section>

  <section>
    <h3>4. Predicting the wavelength</h3>
    <p>
      Linearise around the uniform steady state and look at one Fourier mode
      <Katex tex={String.raw`\delta \propto e^{\lambda t + i k x}`} />. The growth rate is an eigenvalue of
    </p>
    <Katex display tex={String.raw`J - k^2 D, \qquad D = \begin{pmatrix} D_u & 0 \\ 0 & D_v \end{pmatrix}`} />
    <p>
      where <Katex tex="J" /> is the Jacobian of the reaction terms. A Turing instability needs the uniform state to be
      stable without diffusion (<Katex tex={String.raw`\operatorname{tr} J < 0,\ \det J > 0`} />) while
      <Katex tex={String.raw`\det(J - k^2 D)`} /> turns negative for some band of <Katex tex="k" />. The fastest-growing
      mode predicts the spacing <Katex tex={String.raw`2\pi / k_{\max}`} />. The <em>Dispersion relation</em> panel draws
      this curve live and compares it with the spacing measured from the running simulation by FFT.
    </p>
  </section>

  <section>
    <h3>5. Not every pattern is a Turing pattern</h3>
    <p>
      Gray–Scott's most famous patterns (mitosis, solitons, worms) mostly live where the uniform state is
      <em>linearly stable</em>. They need a large enough seed to get going and are sustained by nonlinear effects. That is
      why its dispersion plot often shows nothing growing even while spots happily divide on screen. Schnakenberg, by
      contrast, grows its pattern straight out of noise, just as the linear theory predicts.
    </p>
  </section>

  <section>
    <h3>6. How the simulation works</h3>
    <p>
      The grid lives in a floating-point GPU texture. Every step a fragment shader computes the Laplacian with a 5- or
      9-point stencil and takes an explicit Euler step, rendering into a second texture. Then the two swap. Explicit
      Euler is only stable for <Katex tex={String.raw`\Delta t \lesssim \Delta x^2 / (4 D)`} />: push the time step past
      the limit shown under the slider and the simulation blows up (NaNs are drawn in magenta).
    </p>
  </section>

  <section class="reading">
    <h3>Further reading</h3>
    <ul>
      <li>A. M. Turing, “The Chemical Basis of Morphogenesis,” <em>Phil. Trans. R. Soc. B</em> 237 (1952).</li>
      <li>J. E. Pearson, “Complex Patterns in a Simple System,” <em>Science</em> 261 (1993).</li>
      <li>
        V. Castets, E. Dulos, J. Boissonade, P. De Kepper, “Experimental evidence of a sustained standing Turing-type
        nonequilibrium chemical pattern,” <em>Phys. Rev. Lett.</em> 64 (1990).
      </li>
      <li>
        S. Kondo, T. Miura, “Reaction-Diffusion Model as a Framework for Understanding Biological Pattern Formation,”
        <em>Science</em> 329 (2010).
      </li>
      <li>J. D. Murray, <em>Mathematical Biology II: Spatial Models and Biomedical Applications</em>, Springer.</li>
    </ul>
  </section>
</article>

<style>
  .explainer {
    max-width: 720px;
    margin: 72px auto 0;
    padding: 0 24px;
    line-height: 1.7;
  }
  .eyebrow {
    margin: 0;
    font-size: 0.75rem;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--accent);
  }
  h2 {
    margin: 4px 0 32px;
    font-size: 1.9rem;
    letter-spacing: -0.02em;
  }
  h3 {
    margin: 0 0 8px;
    font-size: 1.1rem;
  }
  section + section {
    margin-top: 36px;
  }
  p {
    margin: 0 0 12px;
    color: #c4c9d4;
  }
  .reading ul {
    padding-left: 20px;
    color: var(--muted);
    font-size: 0.9rem;
  }
  .reading li + li {
    margin-top: 6px;
  }
</style>
