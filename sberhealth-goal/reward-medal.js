const TAU = 2 * Math.PI;
const sides = 256;
const halfDepth = 0.047;
const reliefSamples = 112;
const idleSpeed = TAU / 12000;
const spinLead = 90;
const coastDamping = 245;
const maxReleaseSpeed = 0.029;
const releaseWindow = 135;
const swipeThreshold = 6;

function smoothstep(from, to, value) {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

const vertexSource = [
  "#version 300 es",
  "layout(location=0) in vec3 position;",
  "layout(location=1) in vec3 normal;",
  "layout(location=2) in vec2 uv;",
  "uniform mat3 orientation;",
  "out vec3 surfaceNormal;",
  "out vec3 viewPosition;",
  "out vec2 texturePoint;",
  "out float depth;",
  "void main() {",
  "  vec3 p = orientation * position;",
  "  viewPosition = p;",
  "  surfaceNormal = orientation * normal;",
  "  texturePoint = uv;",
  "  depth = position.z / " + halfDepth + ";",
  "  gl_Position = vec4(p.xy, -0.4 * p.z, 1.0 + (" + halfDepth + " - p.z) / 4.3);",
  "}",
].join("\n");

const fragmentSource = [
  "#version 300 es",
  "precision highp float;",
  "uniform sampler2D faceImage;",
  "uniform bool rim;",
  "in vec3 surfaceNormal;",
  "in vec3 viewPosition;",
  "in vec2 texturePoint;",
  "in float depth;",
  "out vec4 color;",
  "float softbox(vec3 direction, vec3 light, float focus) {",
  "  return pow(max(0.0, dot(direction, normalize(light))), focus);",
  "}",
  "void main() {",
  "  vec3 n = normalize(surfaceNormal);",
  "  vec3 eye = normalize(vec3(0.0, 0.0, 4.3) - viewPosition);",
  "  vec3 reflected = reflect(-eye, n);",
  "  float primary = softbox(reflected, vec3(-0.48, 0.71, 0.58), 10.0);",
  "  float fill = softbox(reflected, vec3(0.71, -0.24, 0.66), 6.0);",
  "  if (!rim) {",
  "    vec4 face = texture(faceImage, texturePoint);",
  "    if (face.a < 0.009) discard;",
  "    float tilt = 1.0 - abs(dot(n, eye));",
  "    float glint = tilt * (0.08 * primary + 0.04 * fill);",
  "    color = vec4(face.rgb * (1.0 - 0.10 * tilt) + face.a * glint, face.a);",
  "    return;",
  "  }",
  "  float light = smoothstep(-0.9, 0.9, reflected.y);",
  "  float rail = 0.15 * exp(-pow(abs(abs(depth) - 0.75) * 7.0, 2.0));",
  "  float groove = 0.14 * exp(-pow(abs(abs(depth) - 0.50) * 16.0, 2.0));",
  "  float brush = 0.025 * cos(depth * 39.0) * (1.0 - smoothstep(0.05, 0.15, fwidth(depth)));",
  "  float metal = 0.29 + 0.33 * light + 0.36 * primary + 0.18 * fill + rail - groove + brush;",
  "  color = vec4(vec3(clamp(metal, 0.1, 0.99)) * vec3(0.98, 1.0, 0.995), 1.0);",
  "}",
].join("\n");

function pixelsOf(image, width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, width, height);
  return context.getImageData(0, 0, width, height).data;
}

function outlineOf(image, mirrored = false) {
  const { naturalWidth: width, naturalHeight: height } = image;
  const data = pixelsOf(image, width, height);

  const radii = Array.from({ length: sides }, (_, index) => {
    const angle = index * TAU / sides;
    const x = Math.cos(angle);
    const y = Math.sin(angle);
    let inside = 0;
    let outside = 0.99;
    for (let step = 0; step < 11; step++) {
      const radius = (inside + outside) / 2;
      const u = (1 + (mirrored ? -x : x) * radius) / 2;
      const v = (1 - y * radius) / 2;
      const offset = 4 * (Math.floor(v * height) * width + Math.floor(u * width));
      if (data[offset + 3] >= 112) inside = radius;
      else outside = radius;
    }
    return (inside + outside) / 2;
  });

  return radii.map((radius, index) => {
    const previous = radii[(index + sides - 1) % sides];
    const next = radii[(index + 1) % sides];
    const smoothed = (previous + 2 * radius + next) / 4;
    const angle = index * TAU / sides;
    return [Math.cos(angle) * smoothed, Math.sin(angle) * smoothed];
  });
}

function backVertices() {
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  return [0, 2, 1, 0, 3, 2].map(index => {
    const [x, y] = corners[index];
    return [x, y, -halfDepth, 0, 0, -1, (1 - x) / 2, (1 - y) / 2];
  });
}

function frontSurface(image) {
  const size = reliefSamples;
  const span = size - 1;
  const pixels = pixelsOf(image, size, size);
  const relief = new Float32Array(size * size);
  for (let row = 1; row < span; row++) {
    const y = 1 - 2 * row / span;
    for (let column = 1; column < span; column++) {
      const x = 2 * column / span - 1;
      const index = row * size + column;
      const offset = 4 * index;
      const red = pixels[offset];
      const green = pixels[offset + 1];
      const blue = pixels[offset + 2];
      const high = Math.max(red, green, blue);
      const low = Math.min(red, green, blue);
      const saturation = (high - low) / Math.max(1, high);
      const silver = (1 - smoothstep(0.08, 0.24, saturation)) * smoothstep(58, 158, high);
      const center = 1 - smoothstep(0.79, 1, Math.hypot(x / 0.51, y / 0.58));
      relief[index] = 0.029 * center * silver * (pixels[offset + 3] / 255);
    }
  }

  const heights = relief.slice();
  for (let row = 1; row < span; row++) {
    for (let column = 1; column < span; column++) {
      const i = row * size + column;
      heights[i] = (4 * relief[i]
        + 2 * (relief[i - 1] + relief[i + 1] + relief[i - size] + relief[i + size])
        + relief[i - size - 1] + relief[i - size + 1] + relief[i + size - 1] + relief[i + size + 1]) / 16;
    }
  }

  const vertices = [];
  const indices = [];
  for (let row = 0; row < size; row++) {
    const v = row / span;
    for (let column = 0; column < size; column++) {
      const u = column / span;
      const i = row * size + column;
      const dx = (heights[i + 1] - heights[i - 1]) * span / 4 || 0;
      const dy = (heights[i - size] - heights[i + size]) * span / 4 || 0;
      vertices.push([2 * u - 1, 1 - 2 * v, halfDepth + heights[i], -dx, -dy, 1, u, v]);
      if (row === span || column === span) continue;
      indices.push(i, i + size, i + 1, i + 1, i + size, i + size + 1);
    }
  }
  return { vertices, indices };
}

function medalMesh(front, back) {
  const { vertices, indices } = frontSurface(front);
  const frontCount = indices.length;
  const backStart = vertices.length;
  vertices.push(...backVertices());
  indices.push(...[0, 1, 2, 3, 4, 5].map(index => backStart + index));
  const rimStart = vertices.length;
  const first = outlineOf(front);
  const last = outlineOf(back, true);
  const profile = [
    [1, 0.007, 0.78],
    [0.83, 0.002, 0.48],
    [0.64, 0, 0.18],
    [0.40, 0.001, 0],
    [-0.40, 0.001, 0],
    [-0.64, 0, -0.18],
    [-0.83, 0.002, -0.48],
    [-1, 0.007, -0.78],
  ];
  const rings = profile.map(([depth, inset, normalZ]) => {
    const blend = (1 - depth) / 2;
    const path = first.map(([x, y], index) => [
      x + blend * (last[index][0] - x),
      y + blend * (last[index][1] - y),
    ]);
    return path.map(([x, y], index) => {
      const before = path[(index + sides - 2) % sides];
      const after = path[(index + 2) % sides];
      const dx = after[0] - before[0];
      const dy = after[1] - before[1];
      const length = Math.hypot(dx, dy);
      const nx = dy / length;
      const ny = -dx / length;
      const xyNormal = Math.sqrt(1 - normalZ * normalZ);
      return [x - inset * nx, y - inset * ny, depth * halfDepth, nx * xyNormal, ny * xyNormal, normalZ, 0, 0];
    });
  });

  for (const ring of rings) vertices.push(...ring);
  for (let index = 1; index < rings.length; index++) {
    const frontRim = rimStart + (index - 1) * sides;
    const backRim = rimStart + index * sides;
    for (let segment = 0; segment < sides; segment++) {
      const next = (segment + 1) % sides;
      indices.push(frontRim + segment, backRim + segment, frontRim + next);
      indices.push(frontRim + next, backRim + segment, backRim + next);
    }
  }
  return { vertices: new Float32Array(vertices.flat()), indices: new Uint16Array(indices), frontCount };
}

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const reason = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw Error(reason);
  }
  return shader;
}

function makeProgram(gl) {
  const program = gl.createProgram();
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const reason = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw Error(reason);
  }
  return program;
}

function textureOf(gl, image) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const anisotropy = gl.getExtension("EXT_texture_filter_anisotropic");
  if (anisotropy) {
    const maximum = gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
    gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, maximum));
  }
  gl.generateMipmap(gl.TEXTURE_2D);
  return texture;
}

function createRenderer(canvas, front, back) {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true });
  if (!gl) return null;

  const program = makeProgram(gl);
  const { vertices, indices, frontCount } = medalMesh(front, back);
  gl.bindVertexArray(gl.createVertexArray());
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  for (const [location, size, offset] of [[0, 3, 0], [1, 3, 12], [2, 2, 24]]) {
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, 32, offset);
  }
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  const frontTexture = textureOf(gl, front);
  const backTexture = textureOf(gl, back);
  const orientation = gl.getUniformLocation(program, "orientation");
  const rim = gl.getUniformLocation(program, "rim");
  gl.useProgram(program);
  gl.enable(gl.CULL_FACE);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  return (matrix, side) => {
    if (gl.isContextLost()) return false;
    if (canvas.width !== side || canvas.height !== side) {
      canvas.width = canvas.height = side;
      gl.viewport(0, 0, side, side);
    }
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix3fv(orientation, false, matrix);
    gl.uniform1i(rim, 1);
    const rimStart = frontCount + 6;
    gl.drawElements(gl.TRIANGLES, indices.length - rimStart, gl.UNSIGNED_SHORT, rimStart * 2);
    gl.uniform1i(rim, 0);
    gl.bindTexture(gl.TEXTURE_2D, frontTexture);
    gl.drawElements(gl.TRIANGLES, frontCount, gl.UNSIGNED_SHORT, 0);
    gl.bindTexture(gl.TEXTURE_2D, backTexture);
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, frontCount * 2);
    return true;
  };
}

function rotationMatrix(angle) {
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  return [
    cosine, 0, -sine,
    0, 1, 0,
    sine, 0, cosine,
  ];
}

export function mountRewardMedal(medal) {
  const canvas = medal.querySelector("canvas");
  const control = medal.querySelector("button");
  const [front, back] = medal.querySelectorAll("img");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let angle = 0;
  let pointer = null;
  let yawSpeed = 0;
  let idleDirection = 1;
  let canAutoSpin = false;
  let spinTimer;
  let spin = null;
  let frame = 0;
  let render = null;

  function paint(time) {
    frame = 0;
    const size = medal.clientWidth;
    if (!size) {
      spin = null;
      return;
    }
    if (spin) {
      const elapsed = Math.max(0, time - spin.start);
      const cruisingSpeed = idleSpeed * idleDirection;
      const easingTime = -coastDamping * Math.expm1(-elapsed / coastDamping);
      angle = (spin.from + cruisingSpeed * elapsed + (spin.speed - cruisingSpeed) * easingTime) % TAU;
      schedulePaint();
    }

    const scale = Math.min(3, Math.max(2, devicePixelRatio));
    const pixels = Math.round(size * scale);
    medal.style.setProperty("--medal-orientation", `rotateY(${angle}rad)`);
    medal.classList.toggle("medal-rendered", Boolean(render?.(rotationMatrix(angle), pixels)));
  }

  function schedulePaint() {
    if (!frame) frame = requestAnimationFrame(paint);
  }

  function resumeRotation(speed = 0) {
    if (canAutoSpin && !pointer && !reducedMotion.matches) {
      spin = { from: angle, start: performance.now(), speed };
    }
    schedulePaint();
  }

  function prepareRenderer() {
    try {
      render = createRenderer(canvas, front, back);
    } catch (error) {
      console.warn("Medal WebGL renderer unavailable", error);
    }
    schedulePaint();
  }

  medal.addEventListener("animationstart", event => {
    if (event.target !== medal || event.animationName !== "reward-medal-in") return;
    const flightMs = Number.parseFloat(getComputedStyle(medal).animationDuration) * 1000;
    spinTimer = setTimeout(() => {
      canAutoSpin = true;
      resumeRotation(idleSpeed * idleDirection);
    }, Math.max(0, flightMs - spinLead - event.elapsedTime * 1000));
  });

  medal.addEventListener("animationcancel", event => {
    if (event.target === medal && event.animationName === "reward-medal-in") clearTimeout(spinTimer);
  });

  reducedMotion.addEventListener("change", () => {
    spin = null;
    resumeRotation();
  });

  control.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0 || pointer) return;
    spin = null;
    yawSpeed = 0;
    const screen = medal.offsetParent;
    const scale = screen.getBoundingClientRect().width / screen.clientWidth;
    pointer = {
      id: event.pointerId,
      x: event.clientX,
      startY: event.clientY,
      time: event.timeStamp,
      travel: 0,
      horizontal: null,
      sensitivity: TAU / Math.max(1, medal.clientWidth * scale * 0.76),
    };
    control.setPointerCapture(pointer.id);
    control.classList.add("medal-dragging");
  });

  control.addEventListener("pointermove", event => {
    if (event.pointerId !== pointer?.id) return;
    const samples = event.getCoalescedEvents?.();
    for (const sample of samples?.length ? samples : [event]) {
      const dx = sample.clientX - pointer.x;
      if (pointer.horizontal === null) {
        const dy = sample.clientY - pointer.startY;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < swipeThreshold) continue;
        pointer.horizontal = Math.abs(dx) > Math.abs(dy);
      }
      if (!pointer.horizontal) continue;
      const yaw = dx * pointer.sensitivity;
      if (!yaw) continue;
      const elapsed = Math.max(4, sample.timeStamp - pointer.time);
      const response = 1 - Math.exp(-elapsed / 28);
      angle = (angle + yaw) % TAU;
      yawSpeed += (yaw / elapsed - yawSpeed) * response;
      pointer.x = sample.clientX;
      pointer.time = sample.timeStamp;
      pointer.travel += Math.abs(yaw);
    }
    schedulePaint();
  });

  function endDrag(event) {
    if (event.pointerId !== pointer?.id) return;
    const age = Math.max(0, event.timeStamp - pointer.time);
    const swiped = event.type === "pointerup" && pointer.travel > 0.045;
    pointer = null;
    control.classList.remove("medal-dragging");
    if (swiped && yawSpeed) idleDirection = Math.sign(yawSpeed);
    const freshness = 1 - smoothstep(25, releaseWindow, age);
    const releaseSpeed = Math.min(Math.abs(yawSpeed), maxReleaseSpeed) * idleDirection * freshness;
    resumeRotation(swiped ? releaseSpeed : 0);
  }
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
    control.addEventListener(event, endDrag);
  }

  control.addEventListener("keydown", event => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    idleDirection = event.key === "ArrowLeft" ? -1 : 1;
    angle = (angle + idleDirection * Math.PI / 12) % TAU;
    resumeRotation();
  });

  control.addEventListener("click", event => {
    if (event.detail !== 0) return;
    angle = (angle + Math.PI) % TAU;
    resumeRotation();
  });

  new ResizeObserver(schedulePaint).observe(medal);
  canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
    render = null;
    schedulePaint();
  });
  canvas.addEventListener("webglcontextrestored", prepareRenderer);
  Promise.all([front.decode(), back.decode()]).then(prepareRenderer, schedulePaint);
}
