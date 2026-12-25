// WebGPU setup and drawing: sky, water mesh, solid objects (surfer), and GPU
// particles (simulated in a compute shader, drawn as soft billboards).

import { skyWGSL, waterWGSL, solidWGSL, particleComputeWGSL, particleRenderWGSL, skinnedWGSL, mistCompositeWGSL, mistDepthWGSL } from './shaders.js';
import { buildWaterTable, buildWaterIndices, slicePhases, WATER_XS, COLS, TABLE, buildLipTable, LIP, boxMesh, sphereMesh, boardMesh, cylinderMesh, coneMesh, BOARDS } from './mesh.js';
import { SCALE, WAVE, SHAPE, BEND } from './wave.js';

export const PARTICLES = 40960;
// Cap the render resolution: a Retina laptop at full 2x is ~5M pixels (x4 MSAA);
// this keeps it sharp but much cheaper.
const MAX_PIXELS = 3.2e6;
const SAMPLES = 4;
const MAX_OBJECTS = 96; // (pieces of the surfer and board drawn each frame; past this they were dropped: the rash guard's extra pieces cost Queens an arm)
const OBJ_STRIDE = 256;

// Make every triangle wind the same way relative to its normals, so the
// outline pass works for every mesh, whichever way its builder wound them.
function orientTriangles(v) {
  const out = new Float32Array(v);
  for (let i = 0; i < out.length; i += 18) {
    const a = [out[i], out[i + 1], out[i + 2]], b = [out[i + 6], out[i + 7], out[i + 8]], c = [out[i + 12], out[i + 13], out[i + 14]];
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const fn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const vn = [out[i + 3] + out[i + 9] + out[i + 15], out[i + 4] + out[i + 10] + out[i + 16], out[i + 5] + out[i + 11] + out[i + 17]];
    if (fn[0] * vn[0] + fn[1] * vn[1] + fn[2] * vn[2] < 0) {
      // swap the second and third vertices
      for (let k = 0; k < 6; k++) { const t = out[i + 6 + k]; out[i + 6 + k] = out[i + 12 + k]; out[i + 12 + k] = t; }
    }
  }
  return out;
}

// opts.mistLayer (on by default at a quarter resolution, ?mistlayer=2 half, ?mistlayer=0 off): draw the whitewater mist into a lower-resolution layer and lay it back over the frame (2026-11-29:
// the mist's thousands of overlapping soft blobs were nearly all the GPU's time on a laptop on battery).
// opts.timing (?perf): measure each pass on the GPU itself (timestamp queries, where the browser offers them), in gpuTimes.
// (mistLayer: false, or how many of the scene's pixels each of the layer's spans across and down: 2 half resolution, 4 quarter)
// opts.adaptive (on unless ?fixedres): draw smaller when the GPU's own frame times run over budget, and back up when there's room
// (2026-11-29: the laptop on battery dropped frames when a lot of whitewater was on screen; see adapt() below).
export async function createRenderer(canvas, { mistLayer = false, timing = false, adaptive = true } = {}) {
  const DIV = mistLayer ? (mistLayer === 4 ? 4 : 2) : 0;
  if (!navigator.gpu) throw new Error('no-webgpu');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('no-webgpu');
  const canTime = (timing || adaptive) && adapter.features.has('timestamp-query');
  const device = await adapter.requestDevice(canTime ? { requiredFeatures: ['timestamp-query'] } : undefined);
  // The GPU's time on a frame (ms, summed over the frames measured since perf.js last read it): from the start of its first
  // pass to the end of its last. (Not per pass: the GPU overlaps one pass with the next, so each pass's own start-to-end time
  // includes waiting on the one before, and they added up to far more than the frame.) One frame measured at a time: while its
  // numbers are being read back, frames go unmeasured.
  const PASSES = ['sim', 'main', 'mistDepth', 'mist', 'composite'];
  const gpuTimes = { ok: canTime, n: 0, ms: 0, max: 0, maxPasses: null };
  const qs = canTime ? device.createQuerySet({ type: 'timestamp', count: PASSES.length * 2 }) : null;
  const qResolve = canTime ? device.createBuffer({ size: PASSES.length * 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC }) : null;
  const qRead = canTime ? device.createBuffer({ size: PASSES.length * 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }) : null;
  let qBusy = false;
  const ctx = canvas.getContext('webgpu');
  const format = navigator.gpu.getPreferredCanvasFormat();
  ctx.configure({ device, format, alphaMode: 'opaque' });

  const frameBuf = device.createBuffer({ size: 304, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const camBuf = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const objBuf = device.createBuffer({ size: OBJ_STRIDE * MAX_OBJECTS, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

  const upload = (data, usage) => {
    const b = device.createBuffer({ size: Math.ceil(data.byteLength / 4) * 4, usage: usage | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(b, 0, data);
    return b;
  };

  // Geometry.
  // Water: a cross-section table (rebuilt per wave), each slice's phase
  // (every frame), and the grid's triangles (fixed).
  const waterIdx = buildWaterIndices();
  const waterIB = upload(waterIdx, GPUBufferUsage.INDEX);
  let waterTable = upload(buildWaterTable(), GPUBufferUsage.STORAGE);
  const slicePhaseData = slicePhases();
  const sliceBuf = upload(slicePhaseData, GPUBufferUsage.STORAGE);
  const waterInfoBuf = device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const writeWaterInfo = () => {
    const b = new ArrayBuffer(64), u = new Uint32Array(b), f = new Float32Array(b);
    u[0] = COLS; u[1] = WATER_XS.length; u[2] = TABLE.rows; u[3] = SHAPE.a; u[10] = SHAPE.b; f[9] = SHAPE.w; // (shape sets: wave.js SHAPE)
    f[4] = TABLE.sMin; f[5] = TABLE.sMax; f[6] = SCALE; f[7] = WAVE.turquoise || 0; // (clear, shallow water: Queens)
    f[8] = WAVE.green || 0; // (cold, green water: Raglan)
    f[13] = WAVE.navy || 0; // (deep navy water: Haleiwa)
    f[15] = WAVE.slate || 0; // (Hazards: cold slate-blue Central Coast water, shaders.js)
    f[14] = WAVE.pipe || 0; // (Pipe's water from photos: a deep teal face, a soft aqua window under the lip, shaders.js)
    f[11] = WAVE.ridges ? 1 : 0; // (Raglan+: the shape blends per slice by the reef ridge, shaders.js tableAt)
    f[12] = WAVE.tubeScale ? 2 : WAVE.tube ? 1 : 0; // (a barrel: lumpy whitewater only once its tube has collapsed; 2: per slice, a built wave's shape)
    device.queue.writeBuffer(waterInfoBuf, 0, b);
  };
  writeWaterInfo();
  // Solid meshes for the surfer and board, by name.
  const solids = {};
  for (const [name, data] of Object.entries({
    box: boxMesh(), sphere: sphereMesh(12, 18), cyl: cylinderMesh(), cone: coneMesh(),
    // every board: 'board-<name>' and its colored nose 'boardNose-<name>'
    // (a board with a rail color also gets 'boardRail-<name>', its edge band, finer round the ring)
    ...Object.fromEntries(Object.entries(BOARDS).flatMap(([k, b]) => b.colors && b.colors.rail
      ? [[`board-${k}`, boardMesh(b, -1, b.noseFrom, 28, 32, 'body')], [`boardNose-${k}`, boardMesh(b, b.noseFrom, 1, 8, 32, 'body')], [`boardRail-${k}`, boardMesh(b, -1, 1, 48, 32, 'rail')]]
      : [[`board-${k}`, boardMesh(b, -1, b.noseFrom)], [`boardNose-${k}`, boardMesh(b, b.noseFrom, 1, 8)]])),
  })) solids[name] = { vb: upload(orientTriangles(data), GPUBufferUsage.VERTEX), count: data.length / 6 };
  const lipData = buildLipTable(); let lipTick = 1; // (lipTick: the table is rebuilt every other frame, render)
  const lipBuf = upload(lipData, GPUBufferUsage.STORAGE);

  // Particles start dead with staggered negative life so they trickle in.
  const pInit = new Float32Array(PARTICLES * 12);
  for (let i = 0; i < PARTICLES; i++) { pInit[i * 12 + 1] = -10; pInit[i * 12 + 3] = Math.random() * 2.5; } // staggered first spawns
  const partBuf = upload(pInit, GPUBufferUsage.STORAGE);
  // (a new ride starts them over: the demo wave's spray, its mist and the plume, simulated on, stayed in the frame after DROP IN, by
  // where the demo's curl had been; the user, 2026-12-09)
  const resetParticles = () => device.queue.writeBuffer(partBuf, 0, pInit);

  const ms = { count: SAMPLES };
  const depth = { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' };
  const mod = (code) => device.createShaderModule({ code });

  const skyMod = mod(skyWGSL);
  const skyPipe = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module: skyMod, entryPoint: 'vs' },
    fragment: { module: skyMod, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'triangle-list' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'always' },
    multisample: ms,
  });

  const waterMod = mod(waterWGSL);
  const waterPipe = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module: waterMod, entryPoint: 'vs' },
    fragment: { module: waterMod, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: depth,
    multisample: ms,
  });

  const solidMod = mod(solidWGSL);
  const frameLayout = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
  ] });
  const objLayout = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 96 } },
  ] });
  const solidPipe = device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [frameLayout, objLayout] }),
    vertex: {
      module: solidMod, entryPoint: 'vs',
      buffers: [{ arrayStride: 24, attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'float32x3' },
      ] }],
    },
    fragment: { module: solidMod, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: depth,
    multisample: ms,
  });
  // Ink outlines (inverted hull: the inside of each part, pushed out along
  // its normals). A mirrored (left-handed) model matrix flips which side of
  // a triangle faces the camera, so there's a pipeline for each.
  const makeOutlinePipe = (cullMode) => device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [frameLayout, objLayout] }),
    vertex: {
      module: solidMod, entryPoint: 'vsOutline',
      buffers: [{ arrayStride: 24, attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'float32x3' },
      ] }],
    },
    fragment: { module: solidMod, entryPoint: 'fsOutline', targets: [{ format }] },
    primitive: { topology: 'triangle-list', cullMode },
    depthStencil: depth,
    multisample: ms,
  });
  const outlinePipe = makeOutlinePipe('front'), outlinePipeMirrored = makeOutlinePipe('back');
  const mirrored = (m) => // determinant of the 3x3 part < 0
    m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]) < 0;

  const pcMod = mod(particleComputeWGSL);
  const pcPipe = device.createComputePipeline({ layout: 'auto', compute: { module: pcMod, entryPoint: 'cs' } });
  const prMod = mod(particleRenderWGSL);
  const premult = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' } };
  const MIST_FORMAT = 'rgba16float'; // (many faint layers: 8 bits a channel would band)
  const mistPipe = mistLayer ? device.createRenderPipeline({
    layout: 'auto',
    vertex: { module: prMod, entryPoint: 'vs', constants: { MIST_MODE: 2 } },
    fragment: { module: prMod, entryPoint: 'fs', constants: { MIST_MODE: 2 }, targets: [{ format: MIST_FORMAT, blend: premult }] },
    primitive: { topology: 'triangle-list' },
    depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'less' },
  }) : null;
  const mdMod = mistLayer ? mod(mistDepthWGSL) : null;
  const mistDepthPipe = mistLayer ? device.createRenderPipeline({
    layout: 'auto',
    vertex: { module: mdMod, entryPoint: 'vs' },
    fragment: { module: mdMod, entryPoint: 'fs', constants: { DIV }, targets: [] },
    primitive: { topology: 'triangle-list' },
    depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'always' },
  }) : null;
  const compMod = mistLayer ? mod(mistCompositeWGSL) : null;
  const compPipe = mistLayer ? device.createRenderPipeline({
    layout: 'auto',
    vertex: { module: compMod, entryPoint: 'vs' },
    fragment: { module: compMod, entryPoint: 'fs', constants: { DIV }, targets: [{ format, blend: premult }] },
    primitive: { topology: 'triangle-list' },
  }) : null;
  const mistSampler = mistLayer ? device.createSampler({ magFilter: 'linear', minFilter: 'linear' }) : null;
  const prPipe = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module: prMod, entryPoint: 'vs', constants: { MIST_MODE: mistLayer ? 1 : 0 } },
    fragment: {
      module: prMod, entryPoint: 'fs',
      targets: [{ format, blend: {
        color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
        alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
      } }],
    },
    primitive: { topology: 'triangle-list' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less' },
    multisample: ms,
  });

  const bg = (pipe, entries) => device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries });
  const skyBG = bg(skyPipe, [{ binding: 0, resource: { buffer: frameBuf } }]);
  const makeWaterBG = () => bg(waterPipe, [
    { binding: 0, resource: { buffer: frameBuf } },
    { binding: 1, resource: { buffer: waterInfoBuf } },
    { binding: 2, resource: { buffer: waterTable } },
    { binding: 3, resource: { buffer: sliceBuf } },
  ]);
  let waterBG = makeWaterBG();
  const frameBG = device.createBindGroup({ layout: frameLayout, entries: [{ binding: 0, resource: { buffer: frameBuf } }] });
  const objBG = device.createBindGroup({ layout: objLayout, entries: [{ binding: 0, resource: { buffer: objBuf, size: 96 } }] });
  const pcBG = bg(pcPipe, [
    { binding: 0, resource: { buffer: frameBuf } },
    { binding: 1, resource: { buffer: partBuf } },
    { binding: 2, resource: { buffer: lipBuf } },
  ]);
  const prBG = bg(prPipe, [
    { binding: 0, resource: { buffer: frameBuf } },
    { binding: 1, resource: { buffer: partBuf } },
    { binding: 2, resource: { buffer: camBuf } },
  ]);

  // Adaptive resolution: renderScale multiplies the pixel ratio (1 = as sharp as the screen and MAX_PIXELS allow; the GPU's cost
  // goes with its square). The GPU's frame times (timestamp queries) are averaged over a few frames; over BUDGET it steps down one
  // notch, at most every half second. It steps back up only after two seconds where the next notch up would still fit
  // (the average scaled by the pixel count), so it doesn't flicker between two sizes.
  const SCALES = [1, 0.92, 0.84, 0.77, 0.7], BUDGET = 14.5, ROOM = 13;
  let notch = 0, recent = [], lastChange = 0, roomSince = 0;
  function adapt(f) {
    recent.push(f); if (recent.length > 8) recent.shift();
    const now = performance.now();
    if (recent.length < 8 || now - lastChange < 500) return;
    const avg = recent.reduce((a, b) => a + b, 0) / recent.length;
    if (avg > BUDGET && notch < SCALES.length - 1) { notch++; lastChange = now; recent = []; roomSince = 0; return; }
    const up = notch > 0 && avg * (SCALES[notch - 1] / SCALES[notch]) ** 2 < ROOM;
    if (!up) { roomSince = 0; return; }
    if (!roomSince) roomSince = now;
    else if (now - roomSince > 2000) { notch--; lastChange = now; recent = []; roomSince = 0; }
  }
  gpuTimes.scale = () => SCALES[notch];

  let msTex = null, depthTex = null, size = [0, 0];
  let mistTex = null, mistDepth = null, mistBG = null, mdBG = null, compBG = null;
  function resize() {
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    const css = canvas.clientWidth * canvas.clientHeight;
    if (css * dpr * dpr > MAX_PIXELS) dpr = Math.sqrt(MAX_PIXELS / css);
    dpr *= SCALES[notch];
    const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (w === size[0] && h === size[1]) return;
    size = [w, h];
    canvas.width = w; canvas.height = h;
    msTex?.destroy(); depthTex?.destroy();
    msTex = device.createTexture({ size: [w, h], sampleCount: SAMPLES, format, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    depthTex = device.createTexture({ size: [w, h], sampleCount: SAMPLES, format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT | (mistLayer ? GPUTextureUsage.TEXTURE_BINDING : 0) });
    if (mistLayer) {
      mistTex?.destroy(); mistDepth?.destroy();
      const half = [Math.ceil(w / DIV), Math.ceil(h / DIV)];
      mistTex = device.createTexture({ size: half, format: MIST_FORMAT, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
      mistDepth = device.createTexture({ size: half, format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING }); // (read back laying the layer over, the edges)
      mistBG = device.createBindGroup({ layout: mistPipe.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: frameBuf } },
        { binding: 1, resource: { buffer: partBuf } },
        { binding: 2, resource: { buffer: camBuf } },
      ] });
      mdBG = device.createBindGroup({ layout: mistDepthPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: depthTex.createView() }] });
      compBG = device.createBindGroup({ layout: compPipe.getBindGroupLayout(0), entries: [
        { binding: 0, resource: mistTex.createView() },
        { binding: 1, resource: mistSampler },
        { binding: 2, resource: mistDepth.createView() },
        { binding: 3, resource: depthTex.createView() },
      ] });
    }
  }

  const frameData = new Float32Array(76);
  const objData = new Float32Array((OBJ_STRIDE / 4) * MAX_OBJECTS);

  // f: { viewProj, invViewProj, camPos, time, sunDir, peel, rider, spray, riderVel, dt, sprayDir, frame, burst, camRight, camUp }
  // objects: [{ mesh: 'box'|'sphere'|'board'|'boardNose', model: Float32Array(16), color: [r,g,b] }]
  function render(f, objects, opts = {}) {
    resize();
    // The wave changes over time (sections, set sizes): each slice's phase,
    // the size, and where spray comes off.
    device.queue.writeBuffer(sliceBuf, 0, slicePhases(slicePhaseData));
    writeWaterInfo();
    // (the lip table every other frame: it only says where spray and mist spawn, and a frame old it's ~0.2 m behind at Pipe's speed,
    // under its 0.5 m spacing; ~0.6 ms a frame on a built wave's barrels. The user, 2026-12-01: Pipe at 25 fps)
    if ((lipTick = (lipTick + 1) & 1) === 0) device.queue.writeBuffer(lipBuf, 0, buildLipTable(lipData));
    frameData.set(f.viewProj, 0);
    frameData.set(f.invViewProj, 16);
    frameData.set([...f.camPos, f.time], 32);
    frameData.set([...f.sunDir, f.peel], 36);
    frameData.set([...f.rider, f.spray], 40);
    frameData.set([...f.riderVel, f.dt], 44);
    frameData.set([...f.sprayDir, f.frame], 48);
    frameData.set([LIP.x0, LIP.step, LIP.count, f.burst], 52);
    frameData.set([Math.min(1, Math.max(0.3, WAVE.scale / 1.25)), WAVE.rippleK || 1, WAVE.dir < 0 ? -1 : 1, opts.look ? (opts.shadow === false ? 0.75 : 1) : 0], 56); // (w: the real look; 1 with the surfer's shadow, 0.75 without) // particle scale: smaller spray on small waves (Queens); ripple scale (finer on Queens)
    frameData.set([f.flow ?? 0, f.flowDev ?? 0, f.flowIn ?? 0, f.flowX ?? 0], 60); // (flow: how far the water texture has flowed; flowDev: peel speed beyond its smoothed value; flowIn: how far it has flowed in toward the wave, up its face: both faster on a bigger wave, main.js / rider.js waterFlowK)
    frameData.set(f.hand || [0, 0, 0, 0], 64); // (a hand dragging in the face: where, how much)
    frameData.set([...BEND.k, BEND.k.some((v) => v !== 0) ? 1 : 0], 68); // (the shoulder's curve, wave.js updateBend)
    frameData.set([f.spit ?? 0, Math.min(2.5, Math.max(0.4, WAVE.sizeK || 1)), f.spitXs ?? 0, 0], 72); // (the barrel's spit, main.js spitLevel, and its mouth, m along the wave; the wave's size, for where the tube is)
    device.queue.writeBuffer(frameBuf, 0, frameData);
    device.queue.writeBuffer(camBuf, 0, new Float32Array([...f.camRight, 0, ...f.camUp, 0]));
    const n = Math.min(objects.length, MAX_OBJECTS);
    for (let i = 0; i < n; i++) {
      objData.set(objects[i].model, i * 64);
      objData.set([...objects[i].color, objects[i].outline ?? 0.018], i * 64 + 16); // w = outline thickness
      objData.set([objects[i].spec ?? 0.1, 0, 0, 0], i * 64 + 20); // material: x = shine (the real look)
    }
    if (n) device.queue.writeBuffer(objBuf, 0, objData, 0, n * 64);

    const enc = device.createCommandEncoder();
    const timed = canTime && !qBusy, ran = new Set();
    const tw = (name) => { if (!timed) return undefined; ran.add(name); const k = PASSES.indexOf(name) * 2; return { querySet: qs, beginningOfPassWriteIndex: k, endOfPassWriteIndex: k + 1 }; };
    const cp = enc.beginComputePass({ timestampWrites: tw('sim') });
    cp.setPipeline(pcPipe);
    cp.setBindGroup(0, pcBG);
    cp.dispatchWorkgroups(Math.ceil(PARTICLES / 64));
    cp.end();

    const pass = enc.beginRenderPass({
      colorAttachments: [{ view: msTex.createView(), resolveTarget: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'discard', clearValue: [0.7, 0.84, 0.92, 1] }],
      depthStencilAttachment: { view: depthTex.createView(), depthLoadOp: 'clear', depthStoreOp: mistLayer ? 'store' : 'discard', depthClearValue: 1 }, // (the mist layer tests against it)
      timestampWrites: tw('main'),
    });
    pass.setPipeline(skyPipe);
    pass.setBindGroup(0, skyBG);
    pass.draw(3);

    pass.setPipeline(waterPipe);
    pass.setBindGroup(0, waterBG);
    pass.setIndexBuffer(waterIB, 'uint32');
    pass.drawIndexed(waterIdx.length);

    pass.setBindGroup(0, frameBG);
    for (let i = 0; i < n && opts.outlines !== false && !opts.look; i++) { // (no ink in the real look)
      if ((objects[i].outline ?? 0.018) <= 0) continue;
      pass.setPipeline(mirrored(objects[i].model) ? outlinePipeMirrored : outlinePipe);
      pass.setBindGroup(1, objBG, [i * OBJ_STRIDE]);
      const m = solids[objects[i].mesh] || solids.box;
      pass.setVertexBuffer(0, m.vb);
      pass.draw(m.count);
    }
    pass.setPipeline(solidPipe);
    pass.setBindGroup(0, frameBG);
    for (let i = 0; i < n; i++) {
      const o = objects[i];
      pass.setBindGroup(1, objBG, [i * OBJ_STRIDE]);
      const m = solids[o.mesh] || solids.box;
      pass.setVertexBuffer(0, m.vb);
      pass.draw(m.count);
    }

    if (opts.body && skinned) {
      device.queue.writeBuffer(skinned.bones, 0, opts.body);
      pass.setPipeline(skinned.pipe);
      pass.setBindGroup(0, frameBG);
      pass.setBindGroup(1, skinned.bg);
      skinned.vbs.forEach((b, i) => pass.setVertexBuffer(i, b));
      pass.setIndexBuffer(skinned.ib, skinned.indexFormat);
      pass.drawIndexed(skinned.count);
    }

    if (opts.particles !== false) {
      pass.setPipeline(prPipe);
      pass.setBindGroup(0, prBG);
      pass.draw(24, PARTICLES); // (an octagon each, shaders.js)
    }
    pass.end();
    if (mistLayer && opts.particles !== false) {
      // The mist at half resolution, then laid back over the frame.
      const dp = enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: mistDepth.createView(), depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 1 }, timestampWrites: tw('mistDepth') });
      dp.setPipeline(mistDepthPipe);
      dp.setBindGroup(0, mdBG);
      dp.draw(3);
      dp.end();
      const mp = enc.beginRenderPass({
        colorAttachments: [{ view: mistTex.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }],
        depthStencilAttachment: { view: mistDepth.createView(), depthLoadOp: 'load', depthStoreOp: 'store', depthReadOnly: false }, // (kept: the composite reads it)
        timestampWrites: tw('mist'),
      });
      mp.setPipeline(mistPipe);
      mp.setBindGroup(0, mistBG);
      mp.draw(24, PARTICLES);
      mp.end();
      const cp2 = enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'load', storeOp: 'store' }], timestampWrites: tw('composite') });
      cp2.setPipeline(compPipe);
      cp2.setBindGroup(0, compBG);
      cp2.draw(3);
      cp2.end();
    }
    if (timed) { enc.resolveQuerySet(qs, 0, PASSES.length * 2, qResolve, 0); enc.copyBufferToBuffer(qResolve, 0, qRead, 0, PASSES.length * 16); }
    device.queue.submit([enc.finish()]);
    if (timed) {
      qBusy = true;
      qRead.mapAsync(GPUMapMode.READ).then(() => {
        const t = new BigInt64Array(qRead.getMappedRange());
        let a = null, b = null;
        const each = {};
        PASSES.forEach((k, i) => { if (ran.has(k)) { const s0 = t[i * 2], s1 = t[i * 2 + 1]; if (a === null || s0 < a) a = s0; if (b === null || s1 > b) b = s1; if (s1 > s0) each[k] = Number(s1 - s0) / 1e6; } });
        if (a !== null && b > a) {
          const f = Number(b - a) / 1e6;
          gpuTimes.ms += f; gpuTimes.n++;
          if (f > gpuTimes.max) { gpuTimes.max = f; gpuTimes.maxPasses = each; } // (the slowest timed frame since perf.js last read it, and its passes)
          if (adaptive) adapt(f);
        }
        qRead.unmap(); qBusy = false;
      }).catch(() => { qBusy = false; });
    }
  }

  // The skinned body (body.js): set once its model has loaded; drawn when render() gets opts.body.
  let skinned = null;
  const skinMod = mod(skinnedWGSL);
  const bonesLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }] });
  function setBody(model, colors) {
    const pad4 = (a) => { const bytes = a.byteLength, out = new Uint8Array(Math.ceil(bytes / 4) * 4); out.set(new Uint8Array(a.buffer, a.byteOffset, bytes)); return out; };
    const mk = (a, usage) => { const d = pad4(a); const b = device.createBuffer({ size: d.byteLength, usage: usage | GPUBufferUsage.COPY_DST }); device.queue.writeBuffer(b, 0, d); return b; };
    const V = GPUBufferUsage.VERTEX;
    const j8 = model.jointFormat === 'uint8x4';
    const pipe = device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [frameLayout, bonesLayout] }),
      vertex: { module: skinMod, entryPoint: 'vs', buffers: [
        { arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] },
        { arrayStride: 12, attributes: [{ shaderLocation: 1, offset: 0, format: 'float32x3' }] },
        { arrayStride: j8 ? 4 : 8, attributes: [{ shaderLocation: 2, offset: 0, format: model.jointFormat }] },
        { arrayStride: 16, attributes: [{ shaderLocation: 3, offset: 0, format: 'float32x4' }] },
        { arrayStride: 16, attributes: [{ shaderLocation: 4, offset: 0, format: 'float32x4' }] },
      ] },
      fragment: { module: skinMod, entryPoint: 'fs', targets: [{ format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: depth,
      multisample: ms,
    });
    const bones = device.createBuffer({ size: model.boneNames.length * 64, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    skinned?.bufs.forEach((b) => b.destroy());
    const bufs = [mk(model.pos, V), mk(model.nrm, V), mk(model.joints, V), mk(model.weights, V), mk(colors, V)];
    const ib = mk(model.index, GPUBufferUsage.INDEX);
    skinned = { pipe, bufs: [...bufs, ib, bones], vbs: bufs, ib, bones, count: model.index.length, indexFormat: model.indexFormat,
      bg: device.createBindGroup({ layout: bonesLayout, entries: [{ binding: 0, resource: { buffer: bones } }] }) };
  }

  // Rebuild everything that depends on the active wave (after useWave()).
  function rebuildWave() {
    waterTable.destroy();
    waterTable = upload(buildWaterTable(), GPUBufferUsage.STORAGE);
    waterBG = makeWaterBG();
  }

  return { render, device, rebuildWave, setBody, gpuTimes, resetParticles };
}
