(() => {
  const canvas = document.getElementById("wallpaper");
  const hud = document.getElementById("hud");
  const bgm = document.getElementById("bgm");
  const musicBtn = document.getElementById("music-btn");
  const ctx = canvas.getContext("2d", { alpha: false });
  const data = window.PORTRAIT_DATA;

  if (!data || !ctx) return;

  const { cols, rows, ramp, lines, intensities, colors, eyes = [], faceCenter } = data;
  const rampLen = ramp.length - 1;

  // Precompute per-cell falling-assembly physics, eye membership, and hair sway mask
  const totalCells = cols * rows;
  const cellPhase = new Float32Array(totalCells);
  const cellSpeed = new Float32Array(totalCells);
  const cellDelay = new Float32Array(totalCells);
  const cellFallDur = new Float32Array(totalCells);
  const cellStartXDrift = new Float32Array(totalCells);
  const hairWeight = new Float32Array(totalCells);
  const eyeLidWeight = new Float32Array(totalCells);
  const eyeCenterDist = new Float32Array(totalCells);

  const fcx = faceCenter ? faceCenter.x : cols * 0.425;
  const fcy = faceCenter ? faceCenter.y : rows * 0.42;

  for (let y = 0; y < rows; y++) {
    const rowInt = intensities[y];
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      const h = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
      const frac = h - Math.floor(h);
      const h2 = Math.sin(i * 93.989 + 19.13) * 24634.6345;
      const frac2 = h2 - Math.floor(h2);

      cellPhase[i] = frac * Math.PI * 2;
      cellSpeed[i] = 1.2 + frac * 2.0;

      // Bottom-to-top staggered release so falling characters stack & join into the portrait
      const bottomFirst = 1.0 - y / rows;
      cellDelay[i] = bottomFirst * 5.8 + frac * 1.4;
      cellFallDur[i] = 1.25 + frac2 * 0.65;
      cellStartXDrift[i] = (frac2 - 0.5) * 48;

      // Hair sway mask
      const val = rowInt[x];
      const dxFace = (x - fcx) / (cols * 0.16);
      const dyFace = (y - fcy) / (rows * 0.16);
      const faceDist = Math.hypot(dxFace, dyFace);
      if (val > 0 && val < 155 && faceDist > 1.05 && y < rows * 0.78 && x < cols * 0.72) {
        hairWeight[i] = Math.min(1, (faceDist - 1.05) * 0.9) * (1 - val / 170);
      }

      // Rotated eye ellipse membership for natural blinking
      for (let e = 0; e < eyes.length; e++) {
        const eye = eyes[e];
        const dx = x - eye.cx;
        const dy = y - eye.cy;
        const cosA = Math.cos(eye.angle);
        const sinA = Math.sin(eye.angle);
        const rx = dx * cosA + dy * sinA;
        const ry = -dx * sinA + dy * cosA;
        const normDist = Math.hypot(rx / eye.rx, ry / eye.ry);
        if (normDist <= 1.0) {
          eyeLidWeight[i] = 1.0 - normDist;
          eyeCenterDist[i] = Math.abs(ry / eye.ry);
        }
      }
    }
  }

  const state = {
    width: 0,
    height: 0,
    dpr: 1,
    mouseX: 0.5,
    mouseY: 0.5,
    targetMouseX: 0.5,
    targetMouseY: 0.5,
    mouseActive: false,
    zoom: 1,
    targetZoom: 1,
    panX: 0,
    panY: 0,
    targetPanX: 0,
    targetPanY: 0,
    dragging: false,
    lastDragX: 0,
    lastDragY: 0,
    colorMode: false,
    autoZoom: true,
    manualCamera: false,
    animStart: performance.now(),
    nextBlinkAt: 10.5,
    blinkStart: -1,
  };

  let hudTimer = setTimeout(() => hud && hud.classList.add("hidden"), 6000);
  function showHudBriefly() {
    if (!hud) return;
    hud.classList.remove("hidden");
    clearTimeout(hudTimer);
    hudTimer = setTimeout(() => hud.classList.add("hidden"), 4500);
  }

  function resize() {
    state.dpr = Math.min(window.devicePixelRatio || 1, 2);
    state.width = window.innerWidth;
    state.height = window.innerHeight;
    canvas.width = Math.floor(state.width * state.dpr);
    canvas.height = Math.floor(state.height * state.dpr);
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  }

  window.addEventListener("resize", resize);
  resize();

  function replayAnimation() {
    state.animStart = performance.now();
    state.nextBlinkAt = 10.5;
    state.blinkStart = -1;
  }

  // Music & optional Web Audio reactivity (safe fallback if browser blocks autoplay)
  let audioCtx = null;
  let analyser = null;
  let freqData = null;

  function initAnalyser() {
    if (audioCtx || !bgm) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audioCtx = new AC();
      const src = audioCtx.createMediaElementSource(bgm);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
      analyser.connect(audioCtx.destination);
      freqData = new Uint8Array(analyser.frequencyBinCount);
    } catch (_) {
      analyser = null;
    }
  }

  function updateMusicUI() {
    if (!musicBtn || !bgm) return;
    const playing = !bgm.paused;
    musicBtn.textContent = playing ? "♪ Playing" : "♪ Play Music";
    musicBtn.classList.toggle("playing", playing);
  }

  async function startMusic() {
    if (!bgm) return;
    initAnalyser();
    if (audioCtx && audioCtx.state === "suspended") {
      try {
        await audioCtx.resume();
      } catch (_) {}
    }
    try {
      await bgm.play();
    } catch (_) {}
    updateMusicUI();
  }

  function toggleMusic() {
    if (!bgm) return;
    if (bgm.paused) {
      startMusic();
    } else {
      bgm.pause();
      updateMusicUI();
    }
  }

  if (musicBtn) {
    musicBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleMusic();
    });
  }

  // Attempt immediate autoplay; if blocked, start seamlessly on first user interaction
  startMusic();
  const unlockOnce = () => {
    if (bgm && bgm.paused) startMusic();
    window.removeEventListener("pointerdown", unlockOnce);
    window.removeEventListener("keydown", unlockOnce);
  };
  window.addEventListener("pointerdown", unlockOnce);
  window.addEventListener("keydown", unlockOnce);

  window.addEventListener("mousemove", (e) => {
    state.mouseActive = true;
    state.targetMouseX = e.clientX / Math.max(1, state.width);
    state.targetMouseY = e.clientY / Math.max(1, state.height);

    if (state.dragging) {
      state.manualCamera = true;
      const dx = e.clientX - state.lastDragX;
      const dy = e.clientY - state.lastDragY;
      state.lastDragX = e.clientX;
      state.lastDragY = e.clientY;
      state.targetPanX += dx;
      state.targetPanY += dy;
    }
  });

  window.addEventListener("mouseleave", () => {
    state.mouseActive = false;
  });

  canvas.addEventListener("mousedown", (e) => {
    state.dragging = true;
    state.lastDragX = e.clientX;
    state.lastDragY = e.clientY;
  });

  window.addEventListener("mouseup", () => {
    state.dragging = false;
  });

  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      state.manualCamera = true;
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      const nextZoom = Math.min(6.0, Math.max(0.8, state.targetZoom * factor));

      const cx = e.clientX - state.width * 0.5;
      const cy = e.clientY - state.height * 0.5;
      const ratio = nextZoom / state.targetZoom;
      state.targetPanX = cx - (cx - state.targetPanX) * ratio;
      state.targetPanY = cy - (cy - state.targetPanY) * ratio;
      state.targetZoom = nextZoom;
    },
    { passive: false }
  );

  canvas.addEventListener("dblclick", () => {
    state.manualCamera = false;
    state.targetZoom = 1;
    state.targetPanX = 0;
    state.targetPanY = 0;
  });

  window.addEventListener("keydown", (e) => {
    showHudBriefly();
    if (e.code === "Space") {
      e.preventDefault();
      replayAnimation();
    } else if (e.key === "m" || e.key === "M") {
      toggleMusic();
    } else if (e.key === "c" || e.key === "C") {
      state.colorMode = !state.colorMode;
    } else if (e.key === "z" || e.key === "Z") {
      state.autoZoom = !state.autoZoom;
      if (!state.autoZoom && !state.manualCamera) {
        state.targetZoom = 1;
        state.targetPanX = 0;
        state.targetPanY = 0;
      }
    } else if (e.key === "r" || e.key === "R") {
      state.manualCamera = false;
      state.targetZoom = 1;
      state.targetPanX = 0;
      state.targetPanY = 0;
    } else if (e.key === "h" || e.key === "H") {
      if (hud) hud.classList.toggle("hidden");
    }
  });

  function getBlinkAmount(elapsed) {
    if (elapsed < 9.5) return 0;
    if (state.blinkStart < 0 && elapsed >= state.nextBlinkAt) {
      state.blinkStart = elapsed;
    }
    if (state.blinkStart >= 0) {
      const dt = elapsed - state.blinkStart;
      const dur = 0.24;
      if (dt < dur) {
        return Math.sin((dt / dur) * Math.PI);
      }
      state.blinkStart = -1;
      const jitter = Math.abs(Math.sin(elapsed * 19.7)) * 2.8;
      state.nextBlinkAt = elapsed + 3.2 + jitter;
    }
    return 0;
  }

  // Gravity-drop curve with subtle settle bounce right at landing
  function easeFallWithSettle(p) {
    if (p < 0.86) {
      const t = p / 0.86;
      return t * t; // accelerating gravity fall
    }
    const b = (p - 0.86) / 0.14; // 0..1 settle bounce
    return 1.0 - Math.sin(b * Math.PI) * 0.018;
  }

  function render(now) {
    const elapsed = (now - state.animStart) * 0.001;

    // Gentle cinematic auto-zoom after all characters have landed (~10s)
    if (state.autoZoom && !state.manualCamera && elapsed > 10.2) {
      const cycle = (Math.sin((elapsed - 10.2) * 0.24 - Math.PI / 2) + 1) * 0.5;
      const baseScale = Math.min((state.width * 0.9) / cols, (state.height * 0.94) / (rows * 1.75));
      const zoomLevel = 1 + cycle * 0.48;
      state.targetZoom = zoomLevel;
      state.targetPanX = (cols * 0.5 - fcx) * baseScale * (zoomLevel - 1);
      state.targetPanY = (rows * 0.5 - fcy) * baseScale * 1.75 * (zoomLevel - 1);
    }

    state.mouseX += (state.targetMouseX - state.mouseX) * 0.08;
    state.mouseY += (state.targetMouseY - state.mouseY) * 0.08;
    state.zoom += (state.targetZoom - state.zoom) * 0.08;
    state.panX += (state.targetPanX - state.panX) * 0.08;
    state.panY += (state.targetPanY - state.panY) * 0.08;

    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, state.width, state.height);

    // Subtle music-reactive beat pulse when audio is playing
    let audioPulse = 0;
    if (analyser && freqData && bgm && !bgm.paused) {
      analyser.getByteFrequencyData(freqData);
      let sum = 0;
      for (let k = 0; k < 8; k++) sum += freqData[k];
      audioPulse = (sum / (8 * 255)) * 0.04;
    }

    const breathe = 1 + Math.sin(elapsed * 0.75) * 0.007 + audioPulse;
    const baseScale = Math.min((state.width * 0.9) / cols, (state.height * 0.94) / (rows * 1.75));
    const cellW = baseScale * state.zoom * breathe;
    const cellH = cellW * 1.75;

    const idleX = Math.sin(elapsed * 0.5) * 5;
    const idleY = Math.cos(elapsed * 0.4) * 3;
    const parallaxX = (state.mouseX - 0.5) * -20 + idleX;
    const parallaxY = (state.mouseY - 0.5) * -14 + idleY;

    const gridW = cols * cellW;
    const gridH = rows * cellH;
    const originX = (state.width - gridW) * 0.5 + state.panX + parallaxX;
    const originY = (state.height - gridH) * 0.5 + state.panY + parallaxY;

    const fontSize = Math.max(4.5, cellH * 0.94);
    ctx.font = `600 ${fontSize.toFixed(2)}px "SF Mono", "JetBrains Mono", Menlo, Monaco, Consolas, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (!state.colorMode) ctx.fillStyle = "#ffffff";

    const pointerPxX = state.mouseX * state.width;
    const pointerPxY = state.mouseY * state.height;
    const rippleRadius = Math.min(state.width, state.height) * 0.16;
    const blink = getBlinkAmount(elapsed);

    for (let y = 0; y < rows; y++) {
      const basePy = originY + y * cellH + cellH * 0.5;
      const rowStr = lines[y];
      const rowInt = intensities[y];
      const rowCol = colors ? colors[y] : null;

      for (let x = 0; x < cols; x++) {
        const baseVal = rowInt[x];
        if (baseVal === 0) continue;

        const idx = y * cols + x;
        const t = elapsed - cellDelay[idx];
        if (t <= 0) continue;

        const basePx = originX + x * cellW + cellW * 0.5;
        const fallProg = Math.min(1, t / cellFallDur[idx]);
        const fallEase = easeFallWithSettle(fallProg);

        // Start from above the top of the screen (-30px) and fall to target basePy
        const startY = -30 - (cellPhase[idx] / (Math.PI * 2)) * 90;
        let px = basePx + (1 - fallEase) * cellStartXDrift[idx];
        let py = startY + (basePy - startY) * fallEase;

        if (py < -cellH * 2 || py > state.height + cellH * 2) continue;
        if (px < -cellW * 2 || px > state.width + cellW * 2) continue;

        // Flowing hair breeze (active once landed)
        const hw = hairWeight[idx];
        if (hw > 0 && fallProg > 0.9) {
          const sway = Math.sin(elapsed * 1.45 + y * 0.12 + x * 0.05) * 3.8 * hw;
          px += sway;
          py += Math.cos(elapsed * 1.1 + x * 0.09) * 1.4 * hw;
        }

        const phase = cellPhase[idx];
        const wave = Math.sin(elapsed * cellSpeed[idx] + phase);

        // Cursor ripple & spotlight
        let cursorBoost = 0;
        if (state.mouseActive && fallProg >= 1) {
          const dx = px - pointerPxX;
          const dy = py - pointerPxY;
          const dist = Math.hypot(dx, dy);
          if (dist < rippleRadius && dist > 0.001) {
            const falloff = 1 - dist / rippleRadius;
            const push = falloff * falloff * 12;
            px += (dx / dist) * push;
            py += (dy / dist) * push;
            cursorBoost = falloff * 0.32;
          }
        }

        const targetCharIdx = Math.round((baseVal / 255) * rampLen);
        let ch = rowStr[x];
        let valScale = 1.0;

        // Natural eye blink
        const ew = eyeLidWeight[idx];
        if (ew > 0 && blink > 0.15 && fallProg >= 1) {
          if (eyeCenterDist[idx] < 0.28) {
            ch = blink > 0.55 ? "-" : "=";
            valScale = 0.75;
          } else {
            valScale = 1.0 - blink * 0.72 * ew;
          }
        } else if (fallProg >= 1 && wave > 0.8 && baseVal > 22 && baseVal < 225) {
          const dir = Math.sin(elapsed * 2.8 + phase) > 0 ? 1 : -1;
          const shifted = Math.min(rampLen, Math.max(1, targetCharIdx + dir));
          ch = ramp[shifted];
        }

        // Brief bright flash right when each character lands & joins
        const landFlash = fallProg > 0.82 && fallProg < 1.0 ? Math.sin(((fallProg - 0.82) / 0.18) * Math.PI) * 0.35 : 0;
        const norm = Math.min(
          1,
          (baseVal / 255) * valScale * (0.87 + wave * 0.13 + cursorBoost) + landFlash
        );
        if (norm <= 0.03) continue;

        if (state.colorMode && rowCol) {
          ctx.fillStyle = rowCol[x];
        }
        ctx.globalAlpha = Math.min(1, Math.pow(norm, 0.82));
        ctx.fillText(ch, px, py);
      }
    }

    ctx.globalAlpha = 1;
    requestAnimationFrame(render);
  }

  requestAnimationFrame(render);
})();
