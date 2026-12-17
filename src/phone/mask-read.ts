// Reads MediaPipe's silhouette out of the graphics chip as plain 8-bit colour.
// MediaPipe's own read asks the chip for decimal numbers, which many Android
// chips refuse silently (every value comes back 0). Every WebGL chip can hand
// out 8-bit colour, so the silhouette is first drawn into an 8-bit picture.
// The picture is also made smaller on the way (the edge is blurred anyway).

import type { MaskFrame } from './pose';

/** Whether a silhouette has anything in it (some value above 0.1, sampled). */
export function maskHasContent(data: Float32Array): boolean {
  const step = Math.max(1, Math.floor(data.length / 20000));
  for (let i = 0; i < data.length; i += step) if (data[i] > 0.1) return true;
  return false;
}

/** Long side of the silhouette read back (smaller is faster; it is scaled up and blurred when drawn). */
const READ_LONG_SIDE = 320;

const VERT = `#version 300 es
void main() {
  // one triangle that covers the whole picture, without vertex buffers
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
uniform highp sampler2D u_mask;
uniform vec2 u_scale;
out vec4 color;
void main() {
  float v = texelFetch(u_mask, ivec2(floor(gl_FragCoord.xy * u_scale)), 0).r;
  color = vec4(v, v, v, 1.0);
}`;

interface GlParts {
  prog: WebGLProgram;
  uScale: WebGLUniformLocation | null;
  uMask: WebGLUniformLocation | null;
  vao: WebGLVertexArrayObject;
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
  bytes: Uint8Array;
}

const partsFor = new WeakMap<WebGL2RenderingContext, GlParts>();

function build(gl: WebGL2RenderingContext): GlParts {
  const shader = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('program: ' + gl.getProgramInfoLog(prog));
  return {
    prog,
    uScale: gl.getUniformLocation(prog, 'u_scale'),
    uMask: gl.getUniformLocation(prog, 'u_mask'),
    vao: gl.createVertexArray()!,
    fbo: gl.createFramebuffer()!,
    tex: gl.createTexture()!,
    w: 0,
    h: 0,
    bytes: new Uint8Array(0),
  };
}

/**
 * The silhouette in `texture` (on `gl`, `width` x `height`), read back as 8-bit
 * values. MediaPipe's own drawing state is saved and put back afterwards.
 */
export function readMaskTexture(gl: WebGL2RenderingContext, texture: WebGLTexture, width: number, height: number): MaskFrame {
  let parts = partsFor.get(gl);
  if (!parts) {
    parts = build(gl);
    partsFor.set(gl, parts);
  }
  const k = Math.min(1, READ_LONG_SIDE / Math.max(width, height));
  const w = Math.max(1, Math.round(width * k));
  const h = Math.max(1, Math.round(height * k));

  // MediaPipe's state, put back at the end
  const saved = {
    fbo: gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null,
    readFbo: gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null,
    viewport: gl.getParameter(gl.VIEWPORT) as Int32Array,
    prog: gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram | null,
    vao: gl.getParameter(gl.VERTEX_ARRAY_BINDING) as WebGLVertexArrayObject | null,
    unit: gl.getParameter(gl.ACTIVE_TEXTURE) as number,
    packBuffer: gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING) as WebGLBuffer | null,
    packAlign: gl.getParameter(gl.PACK_ALIGNMENT) as number,
    colorMask: gl.getParameter(gl.COLOR_WRITEMASK) as boolean[],
    caps: [gl.BLEND, gl.DEPTH_TEST, gl.SCISSOR_TEST, gl.STENCIL_TEST, gl.CULL_FACE].map((c) => [c, gl.isEnabled(c)] as const),
  };
  gl.activeTexture(gl.TEXTURE0);
  const savedTex0 = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null;
  let maskFilters: [number, number] | null = null;
  try {
    if (parts.w !== w || parts.h !== h) {
      gl.bindTexture(gl.TEXTURE_2D, parts.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, parts.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, parts.tex, 0);
      parts.w = w;
      parts.h = h;
      parts.bytes = new Uint8Array(w * h * 4);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, parts.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(parts.prog);
    gl.bindVertexArray(parts.vao);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    // a decimal-number texture with smooth filtering may count as unusable: read it pixel by pixel
    maskFilters = [gl.getTexParameter(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER) as number, gl.getTexParameter(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER) as number];
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.uniform1i(parts.uMask, 0);
    gl.uniform2f(parts.uScale, width / w, height / h);
    for (const [cap] of saved.caps) gl.disable(cap);
    gl.colorMask(true, true, true, true);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.pixelStorei(gl.PACK_ALIGNMENT, 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, parts.bytes);
  } finally {
    if (maskFilters) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, maskFilters[0]);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, maskFilters[1]);
    }
    gl.bindTexture(gl.TEXTURE_2D, savedTex0);
    gl.activeTexture(saved.unit);
    gl.bindFramebuffer(gl.FRAMEBUFFER, saved.fbo);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, saved.readFbo);
    gl.viewport(saved.viewport[0], saved.viewport[1], saved.viewport[2], saved.viewport[3]);
    gl.useProgram(saved.prog);
    gl.bindVertexArray(saved.vao);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, saved.packBuffer);
    gl.pixelStorei(gl.PACK_ALIGNMENT, saved.packAlign);
    gl.colorMask(saved.colorMask[0], saved.colorMask[1], saved.colorMask[2], saved.colorMask[3]);
    for (const [cap, on] of saved.caps) {
      if (on) gl.enable(cap);
      else gl.disable(cap);
    }
  }
  const data = new Float32Array(w * h);
  const b = parts.bytes;
  for (let i = 0, j = 0; i < data.length; i++, j += 4) data[i] = b[j] / 255;
  return { data, width: w, height: h };
}
