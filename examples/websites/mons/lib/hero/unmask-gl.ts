/** WebGL renderer that reveals layer B through layer A wherever the trail buffer is bright. */

import { TRAIL_H, TRAIL_W } from "./trail";

export interface UnmaskRenderer {
  setSize: (w: number, h: number) => void;
  uploadTrail: () => void;
  draw: (timeSec: number) => void;
  dispose: () => void;
}

const VERT = `
attribute vec2 p;
varying vec2 uv;
void main() {
  uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 uv;
uniform sampler2D uA;
uniform sampler2D uB;
uniform sampler2D uT;
uniform float uTime;
uniform vec2 uTpx;

float hash(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 q) {
  vec2 i = floor(q);
  vec2 f = fract(q);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float trail(vec2 q) { return texture2D(uT, q).r; }

void main() {
  vec4 A = texture2D(uA, uv);
  vec4 B = texture2D(uB, uv);
  float t = uTime;
  float nz = vnoise(uv * vec2(14.0, 9.3) + t * vec2(0.35, -0.2)) * 0.55
           + vnoise(uv * vec2(34.0, 22.0) - t * 0.5) * 0.45;
  float tr = trail(uv) + (nz - 0.5) * 0.16;
  float m = smoothstep(0.40, 0.47, tr);

  // textures are premultiplied: mix, then un-premultiply for the colour work
  vec4 P = mix(A, B, m);
  float a = P.a;
  vec3 rgb = a > 0.001 ? P.rgb / a : vec3(0.0);

  vec2 ox = vec2(uTpx.x * 1.6, 0.0);
  vec2 oy = vec2(0.0, uTpx.y * 1.6);
  float grad = length(vec2(trail(uv + ox) - trail(uv - ox), trail(uv + oy) - trail(uv - oy)));
  float edge = smoothstep(0.012, 0.07, grad);
  float glow = edge * (1.0 - smoothstep(0.0, 0.2, abs(tr - 0.43)));
  float line = edge * smoothstep(0.405, 0.43, tr) * (1.0 - smoothstep(0.43, 0.455, tr));

  vec3 red = vec3(0.878, 0.192, 0.247);
  rgb = mix(rgb, red, glow * 0.78);
  rgb = mix(rgb, vec3(1.0, 0.86, 0.87), line * 0.9);
  rgb += red * glow * glow * 0.25;
  gl_FragColor = vec4(rgb * a, a);
}`;

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.warn("[mons] shader:", gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

export function createUnmaskRenderer(
  canvas: HTMLCanvasElement,
  imgA: HTMLImageElement,
  imgB: HTMLImageElement,
  trail: HTMLCanvasElement,
): UnmaskRenderer | null {
  let gl: WebGLRenderingContext | null = null;
  try {
    gl = canvas.getContext("webgl", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
    });
  } catch {
    gl = null;
  }
  if (!gl) return null;

  const vs = compile(gl, gl.VERTEX_SHADER, VERT);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "p");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const makeTex = (unit: number, src: TexImageSource, premultiply: boolean) => {
    const g = gl!;
    const tex = g.createTexture();
    g.activeTexture(g.TEXTURE0 + unit);
    g.bindTexture(g.TEXTURE_2D, tex);
    g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, src);
    return tex;
  };

  const texA = makeTex(0, imgA, true);
  const texB = makeTex(1, imgB, true);
  const texT = makeTex(2, trail, false);

  gl.uniform1i(gl.getUniformLocation(prog, "uA"), 0);
  gl.uniform1i(gl.getUniformLocation(prog, "uB"), 1);
  gl.uniform1i(gl.getUniformLocation(prog, "uT"), 2);
  gl.uniform2f(gl.getUniformLocation(prog, "uTpx"), 1 / TRAIL_W, 1 / TRAIL_H);
  const uTime = gl.getUniformLocation(prog, "uTime");

  if (gl.getError() !== gl.NO_ERROR) return null;

  return {
    setSize(w, h) {
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    },
    uploadTrail() {
      const g = gl!;
      g.activeTexture(g.TEXTURE2);
      g.bindTexture(g.TEXTURE_2D, texT);
      g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, trail);
    },
    draw(timeSec) {
      const g = gl!;
      g.viewport(0, 0, canvas.width, canvas.height);
      g.clearColor(0, 0, 0, 0);
      g.clear(g.COLOR_BUFFER_BIT);
      g.uniform1f(uTime, timeSec);
      g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
    },
    dispose() {
      const g = gl!;
      g.deleteTexture(texA);
      g.deleteTexture(texB);
      g.deleteTexture(texT);
      g.deleteBuffer(buf);
      g.deleteProgram(prog);
      g.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
