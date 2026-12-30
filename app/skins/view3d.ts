import { FACES, faceCorners, faceRect, LENS, PARTS, SIZE, type Camera, type Layer, type Model, type Part, type Skin } from "./engine";

const LIGHT = { top: 1, front: .96, right: .84, left: .84, back: .9, bottom: .68 };

const VERTEX = `
attribute vec3 position; attribute vec2 spot; attribute float light; attribute vec4 edge;
uniform vec3 target; uniform vec4 turn; uniform vec4 lens;
varying vec2 at; varying float glow; varying vec4 limits;
void main() {
  vec3 p = position - target;
  p = vec3(turn.x * p.x + turn.y * p.z, p.y, turn.x * p.z - turn.y * p.x);
  p = vec3(p.x, turn.z * p.y - turn.w * p.z, turn.w * p.y + turn.z * p.z);
  float away = lens.z - p.z;
  at = spot; glow = light; limits = edge;
  gl_Position = vec4(p.x * lens.x, p.y * lens.y, 1.01 * away - 2.0, away);
}`;
const FRAGMENT = `
precision mediump float;
uniform sampler2D skin; varying vec2 at; varying float glow; varying vec4 limits;
void main() {
  // Smoothed edges can reach just past a face, into whatever sits next to it in the picture.
  vec4 color = texture2D(skin, clamp(at, limits.xy, limits.zw));
  if (color.a < 0.02) discard;
  gl_FragColor = vec4(color.rgb * glow, color.a);
}`;

export type View = { camera: Camera; showOuter: boolean; parts: readonly Part[] };

/** Sets up WebGL on a canvas and returns a function that draws the figure, or null if WebGL is missing. */
export function createView(canvas: HTMLCanvasElement): ((skin: Skin, view: View) => void) | null {
  const gl = canvas.getContext("webgl", { alpha: true, antialias: true });
  if (!gl) return null;
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const target = uniform("target"), turn = uniform("turn"), lens = uniform("lens");

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  ([["position", 3, 0], ["spot", 2, 12], ["light", 1, 20], ["edge", 4, 24]] as const).forEach(([name, size, offset]) => {
    const location = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location, size, gl.FLOAT, false, 40, offset);
  });
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  let built: Model | null = null, drawn: Skin | null = null;
  return (skin, { camera, showOuter, parts }) => {
    if (built !== skin.model) { gl.bufferData(gl.ARRAY_BUFFER, buildFigure(skin.model), gl.STATIC_DRAW); built = skin.model; }
    if (drawn !== skin) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, SIZE, SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, skin.pixels); drawn = skin; }
    const { width, height } = canvas;
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform3f(target, ...camera.target);
    gl.uniform4f(turn, Math.cos(camera.yaw), Math.sin(camera.yaw), Math.cos(camera.pitch), Math.sin(camera.pitch));
    gl.uniform4f(lens, LENS * height / width, LENS, camera.distance, 0);
    LAYERS.forEach((layer, layerIndex) => {
      if (layer === "outer" && !showOuter) return;
      for (const part of parts) gl.drawArrays(gl.TRIANGLES, (layerIndex * PARTS.length + PARTS.indexOf(part)) * 36, 36);
    });
  };
}

const LAYERS: Layer[] = ["skin", "outer"];
/** Two triangles per face: position, place in the picture, and how brightly that side is lit, and the face's limits. */
function buildFigure(model: Model) {
  const numbers: number[] = [];
  for (const layer of LAYERS) for (const part of PARTS) for (const face of FACES) {
    const corners = faceCorners(part, layer, face, model), { x, y, w, h } = faceRect(part, layer, face, model);
    for (const index of [0, 1, 2, 2, 1, 3]) numbers.push(...corners[index], (x + (index % 2) * w) / SIZE, (y + (index > 1 ? h : 0)) / SIZE, LIGHT[face], (x + .1) / SIZE, (y + .1) / SIZE, (x + w - .1) / SIZE, (y + h - .1) / SIZE);
  }
  return new Float32Array(numbers);
}
