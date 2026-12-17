// Decode and upload the bounded, single-frame transport without reading
// pixels into JS. The public image path remains available after context loss.
export function nativePreviewCanvas() {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true, failIfMajorPerformanceCaveat: true });
  if (!gl) return;
  const program = gl.createProgram();
  const dispose = () => {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    canvas.remove();
  };
  if (!program) { dispose(); return; }
  for (const [type, source] of [
    [gl.VERTEX_SHADER, `#version 300 es
    out vec2 uv;
    void main() {
      vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
      uv = vec2(p.x, 1.0 - p.y);
      gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
    }`],
    [gl.FRAGMENT_SHADER, `#version 300 es
    precision mediump float;
    in vec2 uv; uniform sampler2D frame; out vec4 pixel;
    void main() { pixel = texture(frame, uv); }`],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) { dispose(); return; }
    gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader); gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  const texture = gl.createTexture();
  if (!texture || !gl.getProgramParameter(program, gl.LINK_STATUS)) { dispose(); return; }
  gl.useProgram(program); gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  canvas.className = 'flower-computer-stage-frame';
  canvas.setAttribute('role', 'img');
  canvas.dataset.nativePreview = 'webgl2';
  return { canvas, dispose, paint(bitmap: ImageBitmap) {
    if (gl.isContextLost()) return false;
    if (canvas.width !== bitmap.width) canvas.width = bitmap.width;
    if (canvas.height !== bitmap.height) canvas.height = bitmap.height;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return gl.getError() === gl.NO_ERROR && !gl.isContextLost();
  } };
}
