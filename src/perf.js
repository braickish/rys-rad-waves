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
  const sub = device.queue.submit.bind(device.queue);
  device.queue.submit = (bufs) => {
    const a = performance.now();
    sub(bufs);
    device.queue.onSubmittedWorkDone().then(() => { gpu += performance.now() - a; gpuN++; });
  };
  return {
    begin(now) {
      if (last) { const g = now - last; gapSum += g; gapMax = Math.max(gapMax, g); n++; }
      last = now; frameStart = performance.now(); frameSteps = 0;
      if (!t0) t0 = now;
    },
    step() { frameSteps++; },
    end() {
      js += performance.now() - frameStart; steps += frameSteps;
      const span = last - t0;
      if (span < 500 || !n) return;
      const gap = gapSum / n, capped = gap > 30 && gap < 36 && js / n < 12 && gpu / Math.max(1, gpuN) < 20;
      el.textContent = `${(1000 * n / span).toFixed(0)} fps   frame ${gap.toFixed(1)} ms (worst ${gapMax.toFixed(0)})\n`
        + `JS ${(js / n).toFixed(1)} ms   physics ${(steps / n).toFixed(1)} steps\n`
        + (gpuTimes?.ok && gpuTimes.n
          ? `GPU ${(gpuTimes.ms / gpuTimes.n).toFixed(1)} ms a frame (wait ${gpuN ? (gpu / gpuN).toFixed(0) : '?'} ms)`
          : `GPU ${gpuN ? (gpu / gpuN).toFixed(1) : '?'} ms (submit to done)`)
        + (capped ? '\nlooks capped at 30 fps: Energy Saver?' : '');
      // (running totals since the start, for tests: window.__perfTotals)
      const T = (window.__perfTotals ||= { frames: 0, span: 0, gpuMs: 0, gpuN: 0, js: 0 });
      T.frames += n; T.span += span; T.js += js; if (gpuTimes?.ok) { T.gpuMs += gpuTimes.ms; T.gpuN += gpuTimes.n; }
      if (gpuTimes) { gpuTimes.n = 0; gpuTimes.ms = 0; }
      t0 = last; n = 0; gapSum = 0; gapMax = 0; js = 0; steps = 0; gpu = 0; gpuN = 0;
    },
  };
}
