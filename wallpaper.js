(() => {
  const canvas = document.getElementById("wallpaper");
  const hud = document.getElementById("hud");
  const bgm = document.getElementById("bgm");
  const musicBtn = document.getElementById("music-btn");
  const startOverlay = document.getElementById("start-overlay");
  const ctx = canvas.getContext("2d", { alpha: false });
  const data = window.PORTRAIT_DATA;

  if (!data || !ctx) return;

  const { cols, rows, ramp, lines, intensities, colors, eyes = [], faceCenter } = data;
  const rampLen = ramp.length - 1;

  // Precompute per-cell slow falling-assembly physics, eye membership, and hair breeze mask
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

      // Slow, gentle bottom-to-top staggered release (~18s total assembly)
      const bottomFirst = 1.0 - y / rows;
      cellDelay[i] = bottomFirst * 12.0 + frac * 2.6;
      cellFallDur[i] = 3.2 + frac2 * 1.6;
      cellStartXDrift[i] = (frac2 - 0.5) * 42;

      // Hair breeze mask: covers left wavy hair, top crown, and right hair while keeping face still
      const val = rowInt[x];
      const dxFace = (x - fcx) / (cols * 0.14);
      const dyFace = (y - fcy) / (rows * 0.145);
      const faceDist = Math.hypot(dxFace, dyFace);
      const inHairZone = y < rows * 0.78 && x < cols * 0.72 && !(x > cols * 0.36 && y > rows * 0.56);
      if (val > 0 && val < 175 && faceDist > 1.02 && inHairZone) {
        hairWeight[i] = Math.min(1, (faceDist - 1.02) * 0.85) * (1 - val / 190);
      }

      // Rotated eye ellipse membership for periodic blinking
      for (let e = 0; e < eyes.length; e++) {
        const eye = eyes[e];
        const dx = x - eye.cx;
        const dy = y - eye.cy;
        const cosA = Math.cos(eye.angle);
        const sinA = Math.sin(eye.angle);
        const rx = dx * cosA + dy * sinA;
        const ry = -dx * sinA + dy * cosA;
        const normDist = Math.hypot(rx / (eye.rx * 1.1), ry / (eye.ry * 1.15));
        if (normDist <= 1.0) {
          eyeLidWeight[i] = 1.0 - normDist;
          eyeCenterDist[i] = Math.abs(ry / (eye.ry * 1.15));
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
    pinchDist: 0,
    colorMode: false,
    autoZoom: true,
    manualCamera: false,
    started: false,
    animStart: performance.now(),
    nextBlinkAt: 15.0,
    blinkStart: -1,
  };

  let hudTimer = null;
  function showHudBriefly() {
    if (!hud) return;
    hud.classList.remove("hidden");
    clearTimeout(hudTimer);
    hudTimer = setTimeout(() => hud.classList.add("hidden"), 5000);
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

  function beginExperience() {
    if (!state.started) {
      state.started = true;
      state.animStart = performance.now();
      state.nextBlinkAt = 15.0;
      state.blinkStart = -1;
      if (startOverlay) startOverlay.classList.add("hidden");
      showHudBriefly();
    }
  }

  function replayAnimation() {
    state.started = true;
    state.animStart = performance.now();
    state.nextBlinkAt = 15.0;
    state.blinkStart = -1;
  }

  function updateMusicUI() {
    if (!musicBtn || !bgm) return;
    const playing = !bgm.paused && !bgm.ended;
    musicBtn.textContent = playing ? "♪ Playing" : "♪ Play Music";
    musicBtn.classList.toggle("playing", playing);
  }

  function tryStartMusicAndShow() {
    if (!bgm) {
      beginExperience();
      return;
    }
    bgm.volume = 0.85;
    const p = bgm.play();
    if (p && typeof p.then === "function") {
      p.then(() => {
        updateMusicUI();
        beginExperience();
      }).catch(() => {
        // Browser blocked unmuted autoplay: wait for single tap so falling + music start together
        if (!state.started && startOverlay) {
          startOverlay.classList.remove("hidden");
        }
        updateMusicUI();
      });
    } else {
      updateMusicUI();
      beginExperience();
    }
  }

  function toggleMusic() {
    if (!bgm) return;
    if (bgm.paused) {
      tryStartMusicAndShow();
    } else {
      bgm.pause();
      updateMusicUI();
    }
  }

  if (bgm) {
    bgm.addEventListener("play", updateMusicUI);
    bgm.addEventListener("pause", updateMusicUI);
  }

  if (musicBtn) {
    musicBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleMusic();
    });
  }

  // Try immediate autoplay on load; if blocked, first tap/click/key starts BOTH music + falling elements
  tryStartMusicAndShow();

  const onFirstGesture = () => {
    tryStartMusicAndShow();
    if (state.started) {
      window.removeEventListener("pointerdown", onFirstGesture);
      window.removeEventListener("touchstart", onFirstGesture);
      window.removeEventListener("keydown", onFirstGesture);
    }
  };
  window.addEventListener("pointerdown", onFirstGesture);
  window.addEventListener("touchstart", onFirstGesture, { passive: true });
  window.addEventListener("keydown", onFirstGesture);

  // Desktop mouse interactions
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

  // Mobile touch interactions: touch ripple, drag-to-pan, and pinch-to-zoom
  canvas.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length === 1) {
        const t = e.touches[0];
        state.mouseActive = true;
        state.targetMouseX = t.clientX / Math.max(1, state.width);
        state.targetMouseY = t.clientY / Math.max(1, state.height);
        state.dragging = true;
        state.lastDragX = t.clientX;
        state.lastDragY = t.clientY;
        state.pinchDist = 0;
      } else if (e.touches.length === 2) {
        state.dragging = false;
        state.pinchDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
      }
    },
    { passive: true }
  );

  canvas.addEventListener(
    "touchmove",
    (e) => {
      e.preventDefault();
      if (e.touches.length === 1) {
        const t = e.touches[0];
        state.mouseActive = true;
        state.targetMouseX = t.clientX / Math.max(1, state.width);
        state.targetMouseY = t.clientY / Math.max(1, state.height);

        if (state.dragging) {
          const dx = t.clientX - state.lastDragX;
          const dy = t.clientY - state.lastDragY;
          if (Math.hypot(dx, dy) > 1.5) {
            state.manualCamera = true;
            state.targetPanX += dx;
            state.targetPanY += dy;
          }
          state.lastDragX = t.clientX;
          state.lastDragY = t.clientY;
        }
      } else if (e.touches.length === 2) {
        const dist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        if (state.pinchDist > 0) {
          state.manualCamera = true;
          const factor = dist / state.pinchDist;
          state.targetZoom = Math.min(6.0, Math.max(0.8, state.targetZoom * factor));
        }
        state.pinchDist = dist;
      }
    },
    { passive: false }
  );

  canvas.addEventListener("touchend", (e) => {
    if (e.touches.length === 0) {
      state.dragging = false;
      state.pinchDist = 0;
      setTimeout(() => {
        if (!state.dragging) state.mouseActive = false;
      }, 600);
    }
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
    if (elapsed < 14.5) return 0;
    if (state.blinkStart < 0 && elapsed >= state.nextBlinkAt) {
      state.blinkStart = elapsed;
    }
    if (state.blinkStart >= 0) {
      const dt = elapsed - state.blinkStart;
      const dur = 0.28;
      if (dt < dur) {
        return Math.sin((dt / dur) * Math.PI);
      }
      state.blinkStart = -1;
      const jitter = Math.abs(Math.sin(elapsed * 19.7)) * 1.4;
      state.nextBlinkAt = elapsed + 2.5 + jitter;
    }
    return 0;
  }

  function easeFallSlow(p) {
    if (p < 0.88) {
      const t = p / 0.88;
      return Math.pow(t, 1.35);
    }
    const b = (p - 0.88) / 0.12;
    return 1.0 - Math.sin(b * Math.PI) * 0.012;
  }

  function render(now) {
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, state.width, state.height);

    if (!state.started) {
      requestAnimationFrame(render);
      return;
    }

    const elapsed = (now - state.animStart) * 0.001;

    // Gentle cinematic auto-zoom after full slow assembly (~18.5s)
    if (state.autoZoom && !state.manualCamera && elapsed > 18.5) {
      const cycle = (Math.sin((elapsed - 18.5) * 0.22 - Math.PI / 2) + 1) * 0.5;
      const baseScale = Math.min((state.width * 0.9) / cols, (state.height * 0.94) / (rows * 1.75));
      const zoomLevel = 1 + cycle * 0.48;
      state.targetZoom = zoomLevel;
      state.targetPanX = (cols * 0.5 - fcx) * baseScale * (zoomLevel - 1);
      state.targetPanY = (rows * 0.5 - fcy) * baseScale * 1.75 * (zoomLevel - 1);
    }

    state.mouseX += (state.targetMouseX - state.mouseX) * 0.1;
    state.mouseY += (state.targetMouseY - state.mouseY) * 0.1;
    state.zoom += (state.targetZoom - state.zoom) * 0.08;
    state.panX += (state.targetPanX - state.panX) * 0.08;
    state.panY += (state.targetPanY - state.panY) * 0.08;

    const breathe = 1 + Math.sin(elapsed * 0.75) * 0.007;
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
    const rippleRadius = Math.min(state.width, state.height) * 0.18;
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
        const fallEase = easeFallSlow(fallProg);

        const startY = -30 - (cellPhase[idx] / (Math.PI * 2)) * 90;
        let px = basePx + (1 - fallEase) * cellStartXDrift[idx];
        let py = startY + (basePy - startY) * fallEase;

        if (py < -cellH * 2 || py > state.height + cellH * 2) continue;
        if (px < -cellW * 2 || px > state.width + cellW * 2) continue;

        // Continuous silky wind-wave in the hair
        const hw = hairWeight[idx];
        if (hw > 0 && fallProg > 0.85) {
          const swayX =
            (Math.sin(elapsed * 1.15 + y * 0.08 + x * 0.04) * 7.5 +
              Math.sin(elapsed * 2.1 + y * 0.14) * 2.5) *
            hw;
          const swayY = Math.cos(elapsed * 0.95 + x * 0.06 + y * 0.05) * 2.8 * hw;
          px += swayX;
          py += swayY;
        }

        const phase = cellPhase[idx];
        const wave = Math.sin(elapsed * cellSpeed[idx] + phase);

        // Mouse & touch ripple + spotlight
        let cursorBoost = 0;
        if (state.mouseActive && fallProg >= 1) {
          const dx = px - pointerPxX;
          const dy = py - pointerPxY;
          const dist = Math.hypot(dx, dy);
          if (dist < rippleRadius && dist > 0.001) {
            const falloff = 1 - dist / rippleRadius;
            const push = falloff * falloff * 14;
            px += (dx / dist) * push;
            py += (dy / dist) * push;
            cursorBoost = falloff * 0.36;
          }
        }

        const targetCharIdx = Math.round((baseVal / 255) * rampLen);
        let ch = rowStr[x];
        let valScale = 1.0;

        // Clear periodic eye blink
        const ew = eyeLidWeight[idx];
        if (ew > 0 && blink > 0.12 && fallProg >= 1) {
          if (eyeCenterDist[idx] < 0.25) {
            ch = blink > 0.45 ? "-" : "=";
            valScale = 0.85;
          } else {
            valScale = 1.0 - blink * 0.85 * ew;
          }
        } else if (fallProg >= 1 && wave > 0.8 && baseVal > 22 && baseVal < 225) {
          const dir = Math.sin(elapsed * 2.8 + phase) > 0 ? 1 : -1;
          const shifted = Math.min(rampLen, Math.max(1, targetCharIdx + dir));
          ch = ramp[shifted];
        }

        const landFlash =
          fallProg > 0.85 && fallProg < 1.0
            ? Math.sin(((fallProg - 0.85) / 0.15) * Math.PI) * 0.28
            : 0;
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
