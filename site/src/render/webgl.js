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
  wave += sin(q.x * 2.4 + time * .36) * .09;
  wave += sin(q.y * 3.1 - time * .29) * .06;
  wave += sin((q.x + q.y) * 4.0 + time * .22) * .035;
  wave += sin((q.x - q.y) * 3.2 - time * .26) * .03;
  return wave;
}

void main() {
  vec2 p = (gl_FragCoord.xy / resolution) * 2.0 - 1.0;
  float f = field(p);
  float bands = abs(fract(f * 9.0 - time * .075) - .5);
  float line = 1.0 - smoothstep(.2, .27, bands);
  float halo = exp(-2.2 * length(p - (pointer * 2.0 - 1.0) * .45));
  float vignette = smoothstep(1.45, .2, length(p));
  float value = line * (.12 + halo * .24) * vignette;
  gl_FragColor = vec4(vec3(value), value);
}
`;

function shader(gl, type, source) {
  const result = gl.createShader(type);
  gl.shaderSource(result, source);
  gl.compileShader(result);
  if (!gl.getShaderParameter(result, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(result);
    gl.deleteShader(result);
    throw new Error(`WebGL shader failed: ${message}`);
  }
  return result;
}

export function createWebGLRenderer(canvas) {
  const gl = canvas.getContext("webgl", { alpha: true, antialias: false, powerPreference: "low-power" });
  if (!gl) throw new Error("WebGL is unavailable");
  const program = gl.createProgram();
  const vertex = shader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = shader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`WebGL program failed: ${gl.getProgramInfoLog(program)}`);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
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
    resize(width, height) { gl.viewport(0, 0, width, height); },
    render(time, pointer) {
      gl.useProgram(program);
      gl.uniform2f(uniforms.resolution, canvas.width, canvas.height);
      gl.uniform2f(uniforms.pointer, pointer.x, pointer.y);
      gl.uniform1f(uniforms.time, time * .001);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    destroy() {
      gl.deleteBuffer(buffer);
      gl.deleteShader(vertex);
      gl.deleteShader(fragment);
      gl.deleteProgram(program);
      const lose = gl.getExtension("WEBGL_lose_context");
      lose?.loseContext();
    },
  };
}
