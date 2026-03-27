(function attachGarbageDisposalRenderer() {
  const SEGMENTER = typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

  const CONFETTI_COLORS = [
    [0.99, 0.95, 0.84],
    [1.0, 0.8, 0.34],
    [0.97, 0.54, 0.2],
    [0.91, 0.29, 0.16],
    [0.85, 0.63, 0.18],
    [0.94, 0.77, 0.58]
  ];

  const DOOM_FIRE_PALETTE = new Uint8ClampedArray([
    0x07, 0x07, 0x07,
    0x1F, 0x07, 0x07,
    0x2F, 0x0F, 0x07,
    0x47, 0x0F, 0x07,
    0x57, 0x17, 0x07,
    0x67, 0x1F, 0x07,
    0x77, 0x1F, 0x07,
    0x8F, 0x27, 0x07,
    0x9F, 0x2F, 0x07,
    0xAF, 0x3F, 0x07,
    0xBF, 0x47, 0x07,
    0xC7, 0x47, 0x07,
    0xDF, 0x4F, 0x07,
    0xDF, 0x57, 0x07,
    0xDF, 0x57, 0x07,
    0xD7, 0x5F, 0x07,
    0xD7, 0x5F, 0x07,
    0xD7, 0x67, 0x0F,
    0xCF, 0x6F, 0x0F,
    0xCF, 0x77, 0x0F,
    0xCF, 0x7F, 0x0F,
    0xCF, 0x87, 0x17,
    0xC7, 0x87, 0x17,
    0xC7, 0x8F, 0x17,
    0xC7, 0x97, 0x1F,
    0xBF, 0x9F, 0x1F,
    0xBF, 0x9F, 0x1F,
    0xBF, 0xA7, 0x27,
    0xBF, 0xA7, 0x27,
    0xBF, 0xAF, 0x2F,
    0xB7, 0xAF, 0x2F,
    0xB7, 0xB7, 0x2F,
    0xB7, 0xB7, 0x37,
    0xCF, 0xCF, 0x6F,
    0xDF, 0xDF, 0x9F,
    0xEF, 0xEF, 0xC7,
    0xFF, 0xFF, 0xFF
  ]);

  const DOOM_FIRE_MAX_LEVEL = 36;
  const FIRE_SIM_WIDTH = 320;
  const FIRE_SIM_HEIGHT = 168;
  const FIRE_VISIBLE_HEIGHT_RATIO = 0.94;
  const FIRE_TRANSPARENT_LEVEL = 0;
  const FIRE_WIND_OFFSET = 0;
  const FIRE_CLEAR_LEAD_MS = 700;

  const PARTICLE_VERTEX_SHADER = `
    precision highp float;

    attribute vec2 a_origin;
    attribute vec2 a_velocity;
    attribute vec4 a_color;
    attribute float a_size;
    attribute float a_delay;
    attribute float a_life;
    attribute float a_spin;

    uniform vec2 u_resolution;
    uniform float u_time;
    uniform float u_gravity;
    uniform float u_fire_top;
    uniform float u_fire_band;

    varying vec4 v_color;
    varying float v_age;
    varying float v_angle;
    varying float v_burn;

    float easeOutQuad(float value) {
      float t = clamp(value, 0.0, 1.0);
      return 1.0 - (1.0 - t) * (1.0 - t);
    }

    void main() {
      float age = clamp((u_time - a_delay) / a_life, 0.0, 1.0);
      float burstTime = min(age, 0.14);
      float burstArc = easeOutQuad(burstTime / 0.14) * 0.11;
      vec2 burst = a_velocity * burstArc;
      float fallAge = max(age - 0.04, 0.0);
      float drag = exp(-fallAge * 5.8);
      float fall = u_gravity * fallAge * fallAge * (0.5 + a_size * 0.014);
      float lateral = a_velocity.x * 0.032 * drag;
      float flutter = sin(a_spin + age * 9.2) * mix(11.0, 2.4, age);
      vec2 position = a_origin + burst + vec2(lateral + flutter, fall);
      float fireContact = smoothstep(u_fire_top + u_fire_band * 0.22, u_fire_top + u_fire_band * 0.72, position.y);
      float burn = fireContact * smoothstep(0.14, 0.9, age);
      float emberLift = burn * (6.0 + 4.0 * sin(a_spin + age * 14.0));
      position.y -= emberLift;
      vec2 clip = (position / u_resolution) * 2.0 - 1.0;

      gl_Position = vec4(clip * vec2(1.0, -1.0), 0.0, 1.0);
      gl_PointSize = max(3.0, a_size * mix(1.58, 0.96, burn) * mix(1.0, 0.86, age));

      v_color = a_color;
      v_age = age;
      v_angle = a_spin + sin(age * 8.0 + a_spin) * 0.7 + sign(a_velocity.x + 0.001) * age * 2.4;
      v_burn = burn;
    }
  `;

  const PARTICLE_FRAGMENT_SHADER = `
    precision highp float;

    varying vec4 v_color;
    varying float v_age;
    varying float v_angle;
    varying float v_burn;

    void main() {
      vec2 local = gl_PointCoord * 2.0 - 1.0;
      float c = cos(v_angle);
      float s = sin(v_angle);
      vec2 rotated = mat2(c, -s, s, c) * local;

      float body = smoothstep(0.24, 0.1, abs(rotated.x)) * smoothstep(0.96, 0.72, abs(rotated.y));
      float roundedEnds = smoothstep(0.16, 0.0, length(vec2(rotated.x * 2.8, max(abs(rotated.y) - 0.74, 0.0) * 4.6)));
      float strip = max(body, roundedEnds);

      if (strip < 0.01) {
        discard;
      }

      float shine = 0.84 + 0.16 * cos(rotated.y * 10.0 + v_age * 13.0);
      float warm = smoothstep(0.02, 0.24, v_age);
      float fade = 1.0 - smoothstep(0.84, 0.99, v_age);
      float burn = smoothstep(0.08, 0.92, v_burn);
      vec3 color = mix(vec3(1.0, 0.72, 0.24), v_color.rgb, warm);
      color = mix(color, vec3(1.0, 0.48, 0.08), burn * 0.38);
      color *= shine;

      float alpha = strip * v_color.a * fade;
      gl_FragColor = vec4(color, alpha);
    }
  `;

  class GarbageDisposalWebGLRenderer {
    constructor({ canvas, fireCanvas, composer, text, durationMs }) {
      this.canvas = canvas;
      this.fireCanvas = fireCanvas;
      this.composer = composer;
      this.text = text;
      this.durationMs = durationMs;
      this.destroyed = false;
      this.startedAt = 0;
      this.lastFireStepAt = 0;
      this.frameHandle = 0;
      this.fireStepMs = 1000 / 27;
      this.fireRiseDurationMs = Math.max(1200, durationMs * 0.5);
      this.fireDecayDurationMs = Math.max(1800, durationMs * 0.22);
      this.currentFireTopPx = 0;
      this.currentFireBandPx = 0;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);

      this.fireCtx = this.fireCanvas?.getContext("2d");
      this.fireBufferCanvas = document.createElement("canvas");
      this.fireBufferCtx = this.fireBufferCanvas.getContext("2d");
      this.fireState = createDoomFireState();

      if (!this.fireCtx || !this.fireBufferCtx) {
        throw new Error("Unable to initialize fire canvas.");
      }

      this.fireBufferCanvas.width = this.fireState.width;
      this.fireBufferCanvas.height = this.fireState.height;
      this.fireImageData = this.fireBufferCtx.createImageData(this.fireState.width, this.fireState.height);

      this.gl = this.canvas?.getContext("webgl", {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: true,
        powerPreference: "high-performance"
      }) || null;

      this.programInfo = null;
      this.particleBuffer = null;
      this.particleCount = 0;

      this.resize();
      this.setupParticles();
    }

    setupParticles() {
      if (!this.gl) {
        return;
      }

      const gl = this.gl;
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);

      this.programInfo = createProgramInfo(gl, PARTICLE_VERTEX_SHADER, PARTICLE_FRAGMENT_SHADER, [
        "a_origin",
        "a_velocity",
        "a_color",
        "a_size",
        "a_delay",
        "a_life",
        "a_spin"
      ], [
        "u_resolution",
        "u_time",
        "u_gravity",
        "u_fire_top",
        "u_fire_band"
      ]);

      const snapshot = createParticleSnapshot({
        composer: this.composer,
        text: this.text,
        dpr: this.dpr
      });

      this.particleCount = snapshot.count;
      this.particleBuffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.particleBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, snapshot.data, gl.STATIC_DRAW);
    }

    start() {
      this.startedAt = performance.now();
      this.lastFireStepAt = this.startedAt;
      this.loop(this.startedAt);
    }

    loop = (now) => {
      if (this.destroyed) {
        return;
      }

      const elapsedMs = now - this.startedAt;
      const elapsedSeconds = elapsedMs / 1000;

      this.resize();
      this.renderFire(now);
      this.renderParticles(elapsedSeconds);

      if (elapsedMs < this.durationMs + 120) {
        this.frameHandle = window.requestAnimationFrame(this.loop);
      }
    };

    renderFire(now) {
      const elapsed = now - this.lastFireStepAt;
      const fireElapsedMs = now - this.startedAt;
      const decayStartMs = Math.max(0, this.durationMs - this.fireDecayDurationMs);
      const sourceActive = fireElapsedMs < decayStartMs;

      if (fireElapsedMs >= this.durationMs - FIRE_CLEAR_LEAD_MS) {
        this.currentFireTopPx = this.canvas.height;
        this.currentFireBandPx = 0;
        this.fireCtx.clearRect(0, 0, this.fireCanvas.width, this.fireCanvas.height);
        return;
      }

      if (elapsed >= this.fireStepMs) {
        const steps = Math.min(4, Math.floor(elapsed / this.fireStepMs));
        for (let index = 0; index < steps; index += 1) {
          if (!sourceActive) {
            coolFireSourceRows(this.fireState);
          }
          stepDoomFireState(this.fireState, sourceActive);
        }
        this.lastFireStepAt += steps * this.fireStepMs;
      }

      paintDoomFireToImageData(this.fireState, this.fireImageData.data);
      this.fireBufferCtx.putImageData(this.fireImageData, 0, 0);

      const riseProgress = clamp(fireElapsedMs / this.fireRiseDurationMs, 0, 1);
      const easedRise = 1 - Math.pow(1 - riseProgress, 2);
      const minDrawHeight = Math.max(4, Math.round(this.fireCanvas.height * 0.04));
      const drawHeight = Math.max(minDrawHeight, Math.round(this.fireCanvas.height * easedRise));
      const destY = Math.max(0, this.fireCanvas.height - drawHeight);

      this.currentFireTopPx = Math.max(0, this.canvas.height - drawHeight);
      this.currentFireBandPx = drawHeight;

      this.fireCtx.clearRect(0, 0, this.fireCanvas.width, this.fireCanvas.height);
      this.fireCtx.imageSmoothingEnabled = false;
      this.fireCtx.save();
      this.fireCtx.beginPath();
      this.fireCtx.rect(0, destY, this.fireCanvas.width, drawHeight);
      this.fireCtx.clip();
      this.fireCtx.drawImage(this.fireBufferCanvas, 0, 0, this.fireCanvas.width, this.fireCanvas.height);
      this.fireCtx.restore();
    }

    renderParticles(elapsedSeconds) {
      if (!this.gl || !this.programInfo || !this.particleBuffer || !this.particleCount) {
        return;
      }

      const gl = this.gl;
      const program = this.programInfo;
      const stride = 12 * Float32Array.BYTES_PER_ELEMENT;

      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program.program);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.particleBuffer);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

      gl.enableVertexAttribArray(program.attributes.a_origin);
      gl.vertexAttribPointer(program.attributes.a_origin, 2, gl.FLOAT, false, stride, 0);

      gl.enableVertexAttribArray(program.attributes.a_velocity);
      gl.vertexAttribPointer(program.attributes.a_velocity, 2, gl.FLOAT, false, stride, 2 * Float32Array.BYTES_PER_ELEMENT);

      gl.enableVertexAttribArray(program.attributes.a_color);
      gl.vertexAttribPointer(program.attributes.a_color, 4, gl.FLOAT, false, stride, 4 * Float32Array.BYTES_PER_ELEMENT);

      gl.enableVertexAttribArray(program.attributes.a_size);
      gl.vertexAttribPointer(program.attributes.a_size, 1, gl.FLOAT, false, stride, 8 * Float32Array.BYTES_PER_ELEMENT);

      gl.enableVertexAttribArray(program.attributes.a_delay);
      gl.vertexAttribPointer(program.attributes.a_delay, 1, gl.FLOAT, false, stride, 9 * Float32Array.BYTES_PER_ELEMENT);

      gl.enableVertexAttribArray(program.attributes.a_life);
      gl.vertexAttribPointer(program.attributes.a_life, 1, gl.FLOAT, false, stride, 10 * Float32Array.BYTES_PER_ELEMENT);

      gl.enableVertexAttribArray(program.attributes.a_spin);
      gl.vertexAttribPointer(program.attributes.a_spin, 1, gl.FLOAT, false, stride, 11 * Float32Array.BYTES_PER_ELEMENT);

      gl.uniform2f(program.uniforms.u_resolution, this.canvas.width, this.canvas.height);
      gl.uniform1f(program.uniforms.u_time, elapsedSeconds);
      gl.uniform1f(program.uniforms.u_gravity, 460.0 * this.dpr);
      gl.uniform1f(program.uniforms.u_fire_top, this.currentFireTopPx);
      gl.uniform1f(program.uniforms.u_fire_band, Math.max(this.currentFireBandPx, 1));

      gl.drawArrays(gl.POINTS, 0, this.particleCount);
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.dpr = dpr;

      if (this.canvas) {
        const width = Math.max(1, Math.round(window.innerWidth * dpr));
        const height = Math.max(1, Math.round(window.innerHeight * dpr));

        if (this.canvas.width !== width || this.canvas.height !== height) {
          this.canvas.width = width;
          this.canvas.height = height;
        }
      }

      if (this.fireCanvas) {
        const fireWidth = Math.max(1, Math.round(window.innerWidth * dpr));
        const fireHeight = Math.max(1, Math.round(window.innerHeight * FIRE_VISIBLE_HEIGHT_RATIO * dpr));

        if (this.fireCanvas.width !== fireWidth || this.fireCanvas.height !== fireHeight) {
          this.fireCanvas.width = fireWidth;
          this.fireCanvas.height = fireHeight;
        }
      }
    }

    destroy() {
      if (this.destroyed) {
        return;
      }

      this.destroyed = true;
      window.cancelAnimationFrame(this.frameHandle);

      if (this.fireCtx) {
        this.fireCtx.clearRect(0, 0, this.fireCanvas.width, this.fireCanvas.height);
      }

      if (!this.gl) {
        return;
      }

      if (this.particleBuffer) {
        this.gl.deleteBuffer(this.particleBuffer);
      }

      if (this.programInfo?.program) {
        this.gl.deleteProgram(this.programInfo.program);
      }
    }
  }

  function createDoomFireState() {
    const width = FIRE_SIM_WIDTH;
    const height = FIRE_SIM_HEIGHT;
    const pixels = new Uint8Array(width * height);

    for (let x = 0; x < width; x += 1) {
      pixels[(height - 1) * width + x] = DOOM_FIRE_MAX_LEVEL;
    }

    return {
      width,
      height,
      pixels
    };
  }

  function stepDoomFireState(state, sourceActive = true) {
    for (let x = 0; x < state.width; x += 1) {
      for (let y = 1; y < state.height; y += 1) {
        spreadFire(state, y * state.width + x);
      }
    }

    if (sourceActive) {
      // Keep the source line white-hot.
      for (let x = 0; x < state.width; x += 1) {
        state.pixels[(state.height - 1) * state.width + x] = DOOM_FIRE_MAX_LEVEL;
      }
    }
  }

  function spreadFire(state, from) {
    const pixel = state.pixels[from];
    const rand = Math.round(Math.random() * 3.0) & 3;
    const to = from - state.width - rand + 1 + FIRE_WIND_OFFSET;

    if (to < 0 || to >= state.pixels.length) {
      return;
    }

    if (pixel === 0) {
      state.pixels[to] = 0;
      return;
    }

    state.pixels[to] = Math.max(pixel - (rand & 1), 0);
  }

  function paintDoomFireToImageData(state, data) {
    for (let index = 0; index < state.pixels.length; index += 1) {
      const level = state.pixels[index];
      const paletteIndex = level * 3;
      const target = index * 4;
      const r = DOOM_FIRE_PALETTE[paletteIndex];
      const g = DOOM_FIRE_PALETTE[paletteIndex + 1];
      const b = DOOM_FIRE_PALETTE[paletteIndex + 2];
      const alpha = level <= FIRE_TRANSPARENT_LEVEL ? 0 : 255;

      data[target] = r;
      data[target + 1] = g;
      data[target + 2] = b;
      data[target + 3] = alpha;
    }
  }

  function coolFireSourceRows(state) {
    const startRow = Math.max(0, state.height - 8);
    for (let y = state.height - 1; y >= startRow; y -= 1) {
      for (let x = 0; x < state.width; x += 1) {
        const index = y * state.width + x;
        const current = state.pixels[index];
        if (current > 0) {
          state.pixels[index] = Math.max(current - ((Math.round(Math.random() * 3.0) & 3) || 1), 0);
        }
      }
    }
  }

  function createProgramInfo(gl, vertexSource, fragmentSource, attributeNames, uniformNames) {
    const vertexShader = createShader(gl, gl.VERTEX_SHADER, vertexSource);
    const fragmentShader = createShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
    const program = gl.createProgram();

    if (!program) {
      throw new Error("Unable to create WebGL program.");
    }

    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const message = gl.getProgramInfoLog(program) || "Unknown WebGL program link error.";
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);
      gl.deleteProgram(program);
      throw new Error(message);
    }

    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);

    const attributes = {};
    attributeNames.forEach((name) => {
      attributes[name] = gl.getAttribLocation(program, name);
    });

    const uniforms = {};
    uniformNames.forEach((name) => {
      uniforms[name] = gl.getUniformLocation(program, name);
    });

    return { program, attributes, uniforms };
  }

  function createShader(gl, type, source) {
    const shader = gl.createShader(type);

    if (!shader) {
      throw new Error("Unable to create WebGL shader.");
    }

    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(shader) || "Unknown shader compilation error.";
      gl.deleteShader(shader);
      throw new Error(message);
    }

    return shader;
  }

  function createParticleSnapshot({ composer, text, dpr }) {
    const rect = composer.getBoundingClientRect();
    const style = window.getComputedStyle(composer);
    const fontSize = parseFloat(style.fontSize) || 20;
    const lineHeight = normalizeLineHeight(style.lineHeight, fontSize);
    const paddingX = 18;
    const paddingY = 18;
    const scale = Math.min(dpr, 2);
    const drawWidth = Math.max(220, rect.width);
    const maxTextWidth = Math.max(80, drawWidth - paddingX * 2);
    const textCanvas = document.createElement("canvas");
    const ctx = textCanvas.getContext("2d", { willReadFrequently: true });

    if (!ctx) {
      return {
        data: new Float32Array(0),
        count: 0
      };
    }

    const font = buildCanvasFont(style, fontSize);
    ctx.font = font;

    const lines = wrapTextForCanvas(ctx, text, maxTextWidth);
    const drawHeight = Math.max(rect.height, paddingY * 2 + lines.length * lineHeight);

    textCanvas.width = Math.max(1, Math.ceil(drawWidth * scale));
    textCanvas.height = Math.max(1, Math.ceil(drawHeight * scale));

    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, drawWidth, drawHeight);
    ctx.font = font;
    ctx.textBaseline = "top";
    ctx.fillStyle = "#fff7e4";

    lines.forEach((line, index) => {
      ctx.fillText(line, paddingX, paddingY + index * lineHeight);
    });

    const imageData = ctx.getImageData(0, 0, textCanvas.width, textCanvas.height).data;
    const sampleStep = chooseParticleSampleStep(text.length, scale);
    const particles = [];
    const centerX = (rect.left + rect.width / 2) * dpr;
    const centerY = (rect.top + Math.min(drawHeight * 0.52, rect.height * 0.58)) * dpr;

    for (let y = 0; y < textCanvas.height; y += sampleStep) {
      for (let x = 0; x < textCanvas.width; x += sampleStep) {
        const pixelIndex = (y * textCanvas.width + x) * 4;
        const alpha = imageData[pixelIndex + 3];

        if (alpha < 24) {
          continue;
        }

        const positionX = (rect.left + x / scale) * dpr;
        const positionY = (rect.top + y / scale) * dpr;
        const deltaX = positionX - centerX;
        const deltaY = positionY - centerY;
        const distance = Math.hypot(deltaX, deltaY) || 1;
        const normalX = deltaX / distance;
        const normalY = deltaY / distance;
        const spread = randomBetween(220, 520) * dpr;
        const velocityX = normalX * spread + randomBetween(-120, 120) * dpr;
        const velocityY = normalY * spread - randomBetween(200, 420) * dpr;
        const size = (sampleStep / scale) * dpr * randomBetween(2.2, 4.6);
        const delay = Math.min(0.16, distance / Math.max(rect.width, rect.height, 120) * 0.1) + Math.random() * 0.08;
        const life = 3.0 + Math.random() * 1.15;
        const color = CONFETTI_COLORS[Math.floor(hashParticleSeed(x, y) * CONFETTI_COLORS.length) % CONFETTI_COLORS.length];

        particles.push(
          positionX,
          positionY,
          velocityX,
          velocityY,
          color[0],
          color[1],
          color[2],
          clamp(alpha / 255 * 0.95, 0, 1),
          size,
          delay,
          life,
          Math.random() * Math.PI * 2
        );
      }
    }

    const downsampled = downsampleParticles(particles, 5200);

    return {
      data: new Float32Array(downsampled),
      count: downsampled.length / 12
    };
  }

  function downsampleParticles(particles, maxParticles) {
    const particleSize = 12;
    const count = particles.length / particleSize;

    if (count <= maxParticles) {
      return particles;
    }

    const stride = Math.ceil(count / maxParticles);
    const downsampled = [];

    for (let index = 0; index < count; index += stride) {
      const offset = index * particleSize;
      for (let cursor = 0; cursor < particleSize; cursor += 1) {
        downsampled.push(particles[offset + cursor]);
      }
    }

    return downsampled;
  }

  function buildCanvasFont(style, fontSize) {
    const fontStyle = style.fontStyle || "normal";
    const fontWeight = style.fontWeight || "700";
    const fontFamily = style.fontFamily || '"Segoe UI", sans-serif';

    return `${fontStyle} ${fontWeight} ${fontSize}px ${fontFamily}`;
  }

  function wrapTextForCanvas(ctx, text, maxWidth) {
    const graphemes = splitGraphemes(text);
    const lines = [];
    let line = "";

    graphemes.forEach((glyph) => {
      if (glyph === "\r") {
        return;
      }

      if (glyph === "\n") {
        lines.push(line);
        line = "";
        return;
      }

      const candidate = line + glyph;
      if (line && ctx.measureText(candidate).width > maxWidth) {
        lines.push(line);
        line = /\s/.test(glyph) ? "" : glyph;
        return;
      }

      line = candidate;
    });

    lines.push(line);

    return lines.length ? lines : [""];
  }

  function chooseParticleSampleStep(textLength, scale) {
    if (textLength > 220) {
      return Math.max(7, Math.round(scale * 3.5));
    }

    if (textLength > 140) {
      return Math.max(6, Math.round(scale * 3));
    }

    return Math.max(5, Math.round(scale * 2.5));
  }

  function normalizeLineHeight(rawLineHeight, fontSize) {
    const numeric = parseFloat(rawLineHeight);
    return Number.isFinite(numeric) && numeric > fontSize
      ? numeric
      : fontSize * 1.32;
  }

  function splitGraphemes(text) {
    if (SEGMENTER) {
      return Array.from(SEGMENTER.segment(text), ({ segment }) => segment);
    }

    return Array.from(text);
  }

  function randomBetween(min, max) {
    return Math.random() * (max - min) + min;
  }

  function hashParticleSeed(x, y) {
    return fract(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function fract(value) {
    return value - Math.floor(value);
  }

  globalThis.GarbageDisposalWebGLRenderer = GarbageDisposalWebGLRenderer;
})();
