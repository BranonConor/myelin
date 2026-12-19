const webgpuShader = `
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
  wave += sin(p.x * 2.4 + uniforms.time * .55) * .09;
  wave += sin(p.y * 3.1 - uniforms.time * .43) * .06;
  wave += sin((p.x + p.y) * 4.0 + uniforms.time * .34) * .035;
  wave += sin((p.x - p.y) * 3.2 - uniforms.time * .4) * .03;
  return wave;
}

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let uv = position.xy / uniforms.resolution;
  let p = uv * 2.0 - 1.0;
  let f = field(p);
  let bands = abs(fract(f * 9.0 - uniforms.time * .14) - .5);
  let line = 1.0 - smoothstep(.2, .27, bands);
  let halo = exp(-2.2 * length(p - (uniforms.pointer * 2.0 - 1.0) * .45));
  let vignette = smoothstep(1.45, .2, length(p));
  let value = line * (.12 + halo * .24) * vignette;
  return vec4f(value, value, value, value);
}
`;

const vertexSource = `
attribute vec2 position;
void main() { gl_Position = vec4(position, 0.0, 1.0); }
`;

const fragmentSource = `
precision highp float;
uniform vec2 resolution;
uniform vec2 pointer;
uniform float time;

float field(vec2 p) {
  vec2 q = p;
  q.x *= resolution.x / resolution.y;
  vec2 m = (pointer * 2.0 - 1.0);
  m.x *= resolution.x / resolution.y;
  float wave = length(q - m * .56);
  wave += sin(q.x * 2.4 + time * .55) * .09;
  wave += sin(q.y * 3.1 - time * .43) * .06;
  wave += sin((q.x + q.y) * 4.0 + time * .34) * .035;
  wave += sin((q.x - q.y) * 3.2 - time * .4) * .03;
  return wave;
}

void main() {
  vec2 p = (gl_FragCoord.xy / resolution) * 2.0 - 1.0;
  float f = field(p);
  float bands = abs(fract(f * 9.0 - time * .14) - .5);
  float line = 1.0 - smoothstep(.2, .27, bands);
  float halo = exp(-2.2 * length(p - (pointer * 2.0 - 1.0) * .45));
  float vignette = smoothstep(1.45, .2, length(p));
  float value = line * (.12 + halo * .24) * vignette;
  gl_FragColor = vec4(vec3(value), value);
}
`;

function createShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`shader-${String(message).slice(0, 48)}`);
  }
  return shader;
}

export async function createWebGPURenderer(canvas) {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: "low-power" });
  if (!adapter) throw new Error("webgpu-adapter-unavailable");
  const device = await adapter.requestDevice();
  const context = canvas.getContext("webgpu");
  if (!context) throw new Error("webgpu-context-unavailable");
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: "premultiplied" });
  const module = device.createShaderModule({ code: webgpuShader });
  const uniformBuffer = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const pipeline = device.createRenderPipeline({
    layout: "auto",
    vertex: { module, entryPoint: "vertexMain" },
    fragment: {
      module,
      entryPoint: "fragmentMain",
      targets: [{
        format,
        blend: {
          color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
          alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
        },
      }],
    },
    primitive: { topology: "triangle-list" },
  });
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: uniformBuffer } }],
  });
  return {
    renderer: "webgpu",
    resize() {},
    render(input) {
      const { viewport, pointer, time } = normalizeInput(input, canvas);
      device.queue.writeBuffer(uniformBuffer, 0, new Float32Array([
        viewport.width, viewport.height, pointer.x, pointer.y, time * .001, 0, 0, 0,
      ]));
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
    pause() {},
    resume() {},
    destroy() {
      uniformBuffer.destroy();
      device.destroy();
    },
  };
}

export function createWebGLRenderer(canvas) {
  const gl = canvas.getContext("webgl", { alpha: true, antialias: false, powerPreference: "low-power" });
  if (!gl) throw new Error("webgl-unavailable");
  const program = gl.createProgram();
  const vertex = createShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = createShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("webgl-link-failed");
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "position");
  const uniforms = {
    resolution: gl.getUniformLocation(program, "resolution"),
    pointer: gl.getUniformLocation(program, "pointer"),
    time: gl.getUniformLocation(program, "time"),
  };
  gl.useProgram(program);
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  return {
    renderer: "webgl",
    resize(input) {
      const width = Number(input?.width ?? canvas.width);
      const height = Number(input?.height ?? canvas.height);
      gl.viewport(0, 0, width, height);
    },
    render(input) {
      const { viewport, pointer, time } = normalizeInput(input, canvas);
      gl.useProgram(program);
      gl.uniform2f(uniforms.resolution, viewport.width, viewport.height);
      gl.uniform2f(uniforms.pointer, pointer.x, pointer.y);
      gl.uniform1f(uniforms.time, time * .001);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    pause() {},
    resume() {},
    destroy() {
      gl.deleteBuffer(buffer);
      gl.deleteShader(vertex);
      gl.deleteShader(fragment);
      gl.deleteProgram(program);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}

export async function createContourAttachment({ canvas, fallback, resources }) {
  let lastError;
  for (const renderer of fallback) {
    try {
      if (renderer === "webgpu" && resources.includes("webgpu")) return await createWebGPURenderer(canvas);
      if (renderer === "webgl" && resources.includes("webgl")) return createWebGLRenderer(canvas);
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(lastError ? "renderer-initialization-failed" : "no-permitted-renderer");
}

function normalizeInput(input, canvas) {
  const viewport = input?.viewport ?? { width: canvas.width, height: canvas.height };
  return {
    viewport: {
      width: Math.max(1, Number(viewport.width) || 1),
      height: Math.max(1, Number(viewport.height) || 1),
    },
    pointer: {
      x: Math.min(1, Math.max(0, Number(input?.pointer?.x) || 0)),
      y: Math.min(1, Math.max(0, Number(input?.pointer?.y) || 0)),
    },
    time: Math.max(0, Number(input?.time) || 0),
  };
}
