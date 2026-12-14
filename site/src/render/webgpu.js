const shader = `
struct Uniforms {
  resolution: vec2f,
  pointer: vec2f,
  time: f32,
  _pad: f32,
}
@group(0) @binding(0) var<uniform> uniforms: Uniforms;

@vertex
fn vertexMain(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
  var positions = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(positions[index], 0.0, 1.0);
}

fn field(point: vec2f) -> f32 {
  var p = point;
  p.x *= uniforms.resolution.x / uniforms.resolution.y;
  var m = uniforms.pointer * 2.0 - 1.0;
  m.x *= uniforms.resolution.x / uniforms.resolution.y;
  var wave = length(p - m * .56);
  wave += sin(p.x * 2.4 + uniforms.time * .24) * .09;
  wave += sin(p.y * 3.1 - uniforms.time * .19) * .06;
  wave += sin((p.x + p.y) * 4.0 + uniforms.time * .13) * .035;
  wave += sin((p.x - p.y) * 3.2 - uniforms.time * .16) * .03;
  return wave;
}

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let uv = position.xy / uniforms.resolution;
  let p = uv * 2.0 - 1.0;
  let f = field(p);
  let bands = abs(fract(f * 9.0 - uniforms.time * .045) - .5);
  let line = 1.0 - smoothstep(.2, .27, bands);
  let halo = exp(-2.2 * length(p - (uniforms.pointer * 2.0 - 1.0) * .45));
  let vignette = smoothstep(1.45, .2, length(p));
  let value = line * (.12 + halo * .24) * vignette;
  return vec4f(value, value, value, value);
}
`;

export async function createWebGPURenderer(canvas) {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: "low-power" });
  if (!adapter) throw new Error("WebGPU adapter is unavailable");
  const device = await adapter.requestDevice();
  const context = canvas.getContext("webgpu");
  if (!context) throw new Error("WebGPU context is unavailable");
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: "premultiplied" });
  const module = device.createShaderModule({ code: shader });
  const uniformBuffer = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const pipeline = device.createRenderPipeline({
    layout: "auto",
    vertex: { module, entryPoint: "vertexMain" },
    fragment: { module, entryPoint: "fragmentMain", targets: [{ format, blend: {
      color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
      alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
    } }] },
    primitive: { topology: "triangle-list" },
  });
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: uniformBuffer } }],
  });
  return {
    resize() {},
    render(time, pointer) {
      device.queue.writeBuffer(uniformBuffer, 0, new Float32Array([canvas.width, canvas.height, pointer.x, pointer.y, time * .001, 0, 0, 0]));
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginRenderPass({
        colorAttachments: [{
          view: context.getCurrentTexture().createView(),
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: "clear",
          storeOp: "store",
        }],
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.draw(3);
      pass.end();
      device.queue.submit([encoder.finish()]);
    },
    destroy() {
      uniformBuffer.destroy();
      device.destroy();
    },
  };
}
