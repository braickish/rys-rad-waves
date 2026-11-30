// ?perf: a small readout of where each frame's time goes (2026-11-29, the user: what else could make a laptop on battery
// smoother without lowering quality). Shows, over the last half second: frames a second, the gap between frames (average and
// worst), the game's own JavaScript per frame, physics steps per frame, and the GPU's time per frame (from handing it the
// frame until it says it's done: an upper bound, it includes any wait in its queue). A steady ~33 ms gap with little work in
// it means the browser is capping the frame rate (Chrome's Energy Saver on battery), not the game being slow.
// gpuTimes (renderer.js, with timestamp queries): the GPU's own time on each frame, shown alongside the submit-to-done wait when
// the browser offers it (that wait includes frames queued ahead, so once the GPU is the limit it reads far higher). To keep
// 60 fps it has to stay under ~16.7 ms.
export function startPerf(device, gpuTimes = null) {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:50;padding:6px 9px;border-radius:8px;background:rgba(0,0,0,.62);'
    + 'color:#fff;font:12px/1.35 ui-monospace,Menlo,monospace;white-space:pre;pointer-events:none';
  document.body.append(el);
  let last = 0, t0 = 0, n = 0, gapSum = 0, gapMax = 0, js = 0, steps = 0, gpu = 0, gpuN = 0, frameStart = 0, frameSteps = 0;
  let jsMax = 0, jsMaxSteps = 0, drops = 0, lastDrop = ''; // (worst JS frame in the window and its physics steps; frames over 20 ms apart since the start, and what the last window with one looked like)
  const sub = device.queue.submit.bind(device.queue);
  device.queue.submit = (bufs) => {
    const a = performance.now();
    sub(bufs);
    device.queue.onSubmittedWorkDone().then(() => { gpu += performance.now() - a; gpuN++; });
  };
  return {
    begin(now) {
      if (last) { const g = now - last; gapSum += g; gapMax = Math.max(gapMax, g); n++; if (g > 20) drops++; }
      last = now; frameStart = performance.now(); frameSteps = 0;
      if (!t0) t0 = now;
    },
    step() { frameSteps++; },
    end() {
      const f = performance.now() - frameStart;
      js += f; steps += frameSteps;
      if (f > jsMax) { jsMax = f; jsMaxSteps = frameSteps; }
      const span = last - t0;
      if (span < 500 || !n) return;
      const gap = gapSum / n, capped = gap > 30 && gap < 36 && js / n < 12 && gpu / Math.max(1, gpuN) < 20;
      const gpuWorst = gpuTimes?.ok && gpuTimes.n ? gpuTimes.max : 0;
      const top = gpuTimes?.maxPasses ? Object.entries(gpuTimes.maxPasses).sort((x, y) => y[1] - x[1]).slice(0, 2).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ') : '';
      // (a window with a frame over 20 ms apart: kept on screen until the next one, so a brief drop can be read off a screenshot)
      if (gapMax > 20) lastDrop = `last drop ${gapMax.toFixed(0)} ms at ${(last / 1000).toFixed(0)} s: worst JS ${jsMax.toFixed(1)} ms (${jsMaxSteps} steps), worst GPU ${gpuWorst ? gpuWorst.toFixed(1) : '?'} ms${top ? ` (${top})` : ''}`;
      el.textContent = `${(1000 * n / span).toFixed(0)} fps   frame ${gap.toFixed(1)} ms (worst ${gapMax.toFixed(0)})   drops ${drops}\n`
        + `JS ${(js / n).toFixed(1)} ms (worst ${jsMax.toFixed(1)})   physics ${(steps / n).toFixed(1)} steps\n`
        + (gpuTimes?.ok && gpuTimes.n
          ? `GPU ${(gpuTimes.ms / gpuTimes.n).toFixed(1)} ms a frame (worst ${gpuWorst.toFixed(1)}, wait ${gpuN ? (gpu / gpuN).toFixed(0) : '?'} ms)${gpuTimes.scale ? `   size ${Math.round(gpuTimes.scale() * 100)}%` : ''}`
          : `GPU ${gpuN ? (gpu / gpuN).toFixed(1) : '?'} ms (submit to done)`)
        + (capped ? '\nlooks capped at 30 fps: Energy Saver?' : '')
        + (lastDrop ? `\n${lastDrop}` : '');
      // (running totals since the start, for tests: window.__perfTotals)
      const T = (window.__perfTotals ||= { frames: 0, span: 0, gpuMs: 0, gpuN: 0, js: 0 });
      T.frames += n; T.span += span; T.js += js; if (gpuTimes?.ok) { T.gpuMs += gpuTimes.ms; T.gpuN += gpuTimes.n; }
      if (gpuTimes) { gpuTimes.n = 0; gpuTimes.ms = 0; gpuTimes.max = 0; gpuTimes.maxPasses = null; }
      T.drops = drops; (T.windows ||= []).push({ at: last, gapMax, jsMax, jsMaxSteps, gpuWorst, top, scale: gpuTimes?.scale?.() });
      t0 = last; n = 0; gapSum = 0; gapMax = 0; js = 0; steps = 0; gpu = 0; gpuN = 0; jsMax = 0; jsMaxSteps = 0;
    },
  };
}
