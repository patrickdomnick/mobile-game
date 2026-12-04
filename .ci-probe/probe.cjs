// TEMPORARY CI diagnostic: which Chromium flags let WebGPU submit on SwiftShader.
const { chromium } = require('@playwright/test');
const base = ['--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const variants = {
  angle_vulkan: ['--use-gl=angle', '--use-angle=vulkan', '--enable-features=Vulkan', '--use-vulkan=swiftshader'],
  angle_vulkan_fromangle: ['--use-angle=vulkan', '--use-vulkan=swiftshader', '--enable-features=Vulkan,DefaultANGLEVulkan,VulkanFromANGLE'],
  angle_swiftshader: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-features=Vulkan', '--use-vulkan=swiftshader'],
  graphite_off: ['--use-angle=vulkan', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--disable-features=SkiaGraphite'],
  graphite_on: ['--use-angle=vulkan', '--enable-features=Vulkan,SkiaGraphite', '--use-vulkan=swiftshader'],
  graphite_dawn_ss: ['--enable-features=SkiaGraphite', '--skia-graphite-backend=dawn-swiftshader', '--use-angle=swiftshader'],
  swiftshader_webgl: ['--use-angle=swiftshader-webgl'],
  minimal: [],
};
(async () => {
  console.log('platform', process.platform);
  for (const [name, extra] of Object.entries(variants)) {
    for (const channel of ['chromium', undefined]) {
      const errs = [];
      let b;
      try {
        b = await chromium.launch({ args: [...base, ...extra, '--enable-logging=stderr', '--v=0'], headless: true, ...(channel ? { channel } : {})});
        const p = await b.newPage();
        await p.route('http://localhost:9/**', (r) => r.fulfill({ contentType: 'text/html', body: '<canvas id=c width=64 height=64></canvas>' }));
        await p.goto('http://localhost:9/');
        const r = await p.evaluate(async () => {
          const steps = [];
          try {
            const a = await navigator.gpu.requestAdapter();
            steps.push(a ? JSON.stringify(a.info) : 'no-adapter');
            const d = await a.requestDevice();
            const ctx = document.getElementById('c').getContext('webgpu');
            ctx.configure({ device: d, format: navigator.gpu.getPreferredCanvasFormat(), alphaMode: 'opaque' });
            const e = d.createCommandEncoder();
            const pass = e.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), clearValue: { r: 1, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' }] });
            pass.end();
            d.queue.submit([e.finish()]);
            await d.queue.onSubmittedWorkDone();
            steps.push('OK');
          } catch (e) { steps.push(String(e)); }
          return steps;
        });
        console.log(`[${name}] ${channel ?? 'shell'} v${b.version()} => ${r.join(' | ')}`);
      } catch (e) { console.log(`[${name}] ${channel ?? 'shell'} launch failed ${e}`); }
      for (const l of [...new Set(errs)].slice(0, 4)) console.log('    ', l);
      await b?.close();
    }
  }
})();
