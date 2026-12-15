/* =========================================================
   KEONZA AUDIO — REALISTIC STAGE, RIG, CROWD & LIGHTING CANVAS
   Perspective View from FOH Operator Tent -> Main Stage
   ========================================================= */

import { STAGE_THEMES } from './config.js';
import { state } from './state.js';

export class StageRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 400;
    this.height = 220;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.time = 0;

    // Seed posisi penonton agar tidak berkedip acak tiap frame
    this.crowdSeeds = [];
    for (let i = 0; i < 320; i++) {
      this.crowdSeeds.push({
        xNorm: 0.08 + Math.random() * 0.84,
        depth: Math.random(), // 0 = dekat panggung, 1 = dekat FOH
        phase: Math.random() * Math.PI * 2,
        tone: Math.floor(18 + Math.random() * 28),
        heightScale: 0.85 + Math.random() * 0.32
      });
    }
    this.crowdSeeds.sort((a, b) => a.depth - b.depth);

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.width = Math.max(300, rect.width);
    this.height = Math.max(180, rect.height);
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  render(dt) {
    this.time += dt;
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    const theme = STAGE_THEMES[state.stageTheme] || STAGE_THEMES.dangdut;
    const isNight = state.timeOfDay === 'MALAM';
    const isIndoor = state.venue.acoustic === 'indoor';

    ctx.clearRect(0, 0, W, H);

    // 1. Langit / Dinding Gedung & Lantai Lapangan
    this._drawEnvironment(ctx, W, H, isNight, isIndoor);

    // 2. Dimensi Panggung (Small / Medium / Large)
    const stageWidthRatio =
      state.stageSize === 'large' ? 0.56 : state.stageSize === 'small' ? 0.36 : 0.46;
    const stageW = W * stageWidthRatio;
    const stageH =
      state.stageSize === 'large' ? H * 0.48 : state.stageSize === 'small' ? H * 0.36 : H * 0.42;
    const stageX = (W - stageW) / 2;
    const horizonY = H * 0.62;
    const stageTopY = horizonY - stageH;

    // 3. Lighting Beam Belakang (Khusus Malam Hari & Pihak Lighting Partner)
    if (state.lightingActive && isNight) {
      this._drawLightingBeams(ctx, W, H, stageX, stageW, stageTopY, horizonY, theme);
    }

    // 4. Struktur Panggung Rigging + Backdrop LED Nama Sound
    this._drawStageRigging(ctx, stageX, stageTopY, stageW, stageH, horizonY, theme, isNight);

    // 5. Sayap Sound System Kiri & Kanan (Subwoofer, Lowpack, Line Array, Rack Power)
    if (state.crew.rigInstalled || state.crew.status === 'LOADING') {
      const installFactor =
        state.crew.status === 'LOADING' ? state.crew.progress / 100 : 1;
      this._drawSoundWing(ctx, 'left', stageX - 8, horizonY, stageTopY, installFactor);
      this._drawSoundWing(ctx, 'right', stageX + stageW + 8, horizonY, stageTopY, installFactor);
    }

    // 6. Crew Sound System (Saat Loading, Cek Kabel, atau Bongkar)
    if (state.crew.status !== 'STANDBY') {
      this._drawCrewWorkers(ctx, W, stageX, stageW, horizonY);
    }

    // 7. Penonton / Audiens (Datang Bertahap)
    if (state.crowd.current > 0) {
      this._drawCrowd(ctx, W, H, horizonY, isNight);
    }

    // 8. Tenda Operator FOH (Foreground Tengah Depan Panggung)
    this._drawFohTent(ctx, W, H);
  }

  _drawEnvironment(ctx, W, H, isNight, isIndoor) {
    const horizonY = H * 0.62;

    // Background Atas (Langit atau Atap Gedung)
    const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
    if (isIndoor) {
      skyGrad.addColorStop(0, isNight ? '#0a0c10' : '#181d26');
      skyGrad.addColorStop(1, isNight ? '#141821' : '#252c38');
    } else if (state.timeOfDay === 'PAGI') {
      skyGrad.addColorStop(0, '#1e3a5f');
      skyGrad.addColorStop(0.65, '#4b6b8a');
      skyGrad.addColorStop(1, '#8c7d6e');
    } else if (state.timeOfDay === 'SIANG') {
      skyGrad.addColorStop(0, '#1f4975');
      skyGrad.addColorStop(0.7, '#3f6e9c');
      skyGrad.addColorStop(1, '#6687a3');
    } else {
      skyGrad.addColorStop(0, '#05070c');
      skyGrad.addColorStop(1, '#111724');
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, W, horizonY);

    // Struktur Atap Gedung jika Indoor
    if (isIndoor) {
      ctx.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx.lineWidth = 1;
      for (let x = 0; x <= W; x += 38) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(W / 2 + (x - W / 2) * 0.5, horizonY);
        ctx.stroke();
      }
    }

    // Tanah Lapangan / Lantai Venue
    const groundGrad = ctx.createLinearGradient(0, horizonY, 0, H);
    if (isIndoor) {
      groundGrad.addColorStop(0, '#12151c');
      groundGrad.addColorStop(1, '#090b0f');
    } else if (isNight) {
      groundGrad.addColorStop(0, '#0f1612');
      groundGrad.addColorStop(1, '#070a09');
    } else {
      groundGrad.addColorStop(0, '#273624');
      groundGrad.addColorStop(1, '#141d13');
    }
    ctx.fillStyle = groundGrad;
    ctx.fillRect(0, horizonY, W, H - horizonY);

    // Garis Horizon / Barikade Depan Panggung
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, horizonY + 12);
    ctx.lineTo(W, horizonY + 12);
    ctx.stroke();
  }

  _drawLightingBeams(ctx, W, H, stageX, stageW, stageTopY, horizonY, theme) {
    const energy = 0.35 + state.telemetry.midEnergy * 0.8 + state.telemetry.subEnergy * 0.5;
    const palette = theme.lightPalette;
    const beamCount = 4;

    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    for (let i = 0; i < beamCount; i++) {
      const originX = stageX + (stageW / (beamCount + 1)) * (i + 1);
      const originY = stageTopY + 10;
      const sway = Math.sin(this.time * (1.2 + i * 0.35) + i * 1.4) * (W * 0.22);
      const targetX = originX + sway;
      const targetY = H * 0.85;
      const color = palette[i % palette.length];

      const grad = ctx.createLinearGradient(originX, originY, targetX, targetY);
      grad.addColorStop(0, this._hexToRgba(color, Math.min(0.45, 0.18 * energy)));
      grad.addColorStop(1, this._hexToRgba(color, 0));

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(originX - 3, originY);
      ctx.lineTo(originX + 3, originY);
      ctx.lineTo(targetX + 34, targetY);
      ctx.lineTo(targetX - 34, targetY);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  _drawStageRigging(ctx, x, y, w, h, horizonY, theme, isNight) {
    // Dek Panggung (Podium Bawah)
    const deckH = 14;
    const deckY = horizonY - deckH;
    ctx.fillStyle = '#1b1f27';
    ctx.fillRect(x, deckY, w, deckH);
    ctx.fillStyle = '#2d3440';
    ctx.fillRect(x, deckY, w, 3);

    // Backdrop LED / Banner Panggung
    const ledPad = 8;
    const ledX = x + ledPad;
    const ledY = y + 12;
    const ledW = w - ledPad * 2;
    const ledH = deckY - ledY - 4;

    const bgGrad = ctx.createLinearGradient(ledX, ledY, ledX, ledY + ledH);
    bgGrad.addColorStop(0, theme.backdropTop);
    bgGrad.addColorStop(1, theme.backdropBottom);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(ledX, ledY, ledW, ledH);
    ctx.strokeStyle = '#333b48';
    ctx.lineWidth = 1;
    ctx.strokeRect(ledX, ledY, ledW, ledH);

    // Visualiser Halus di LED Backdrop saat audio hidup
    if (state.audioPowerOn && state.telemetry.splDb > 0) {
      const bars = 12;
      const barW = (ledW - 16) / bars;
      ctx.fillStyle = this._hexToRgba(theme.accentColor, 0.25);
      for (let i = 0; i < bars; i++) {
        const wave = Math.abs(Math.sin(this.time * 5 + i * 0.7));
        const bh = Math.max(4, ledH * 0.65 * wave * Math.min(1, state.telemetry.subEnergy + 0.25));
        ctx.fillRect(ledX + 8 + i * barW + 1, ledY + ledH - bh, barW - 2, bh);
      }
    }

    // Teks Identitas Sound System di Backdrop (KEONZA AUDIO / Custom)
    ctx.fillStyle = isNight ? '#f8fafc' : '#e2e8f0';
    ctx.font = '800 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(state.brandName.toUpperCase(), x + w / 2, ledY + ledH * 0.46);

    ctx.fillStyle = theme.accentColor;
    ctx.font = '700 7px sans-serif';
    ctx.fillText(theme.label.toUpperCase(), x + w / 2, ledY + ledH * 0.46 + 11);

    // Tiang & Atap Aluminium Truss Rigging
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    // Tiang Kiri & Kanan
    this._drawTrussPillar(ctx, x, y, 6, h);
    this._drawTrussPillar(ctx, x + w - 6, y, 6, h);
    // Palang Atap Truss
    ctx.fillStyle = '#334155';
    ctx.fillRect(x - 4, y, w + 8, 9);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 4, y, w + 8, 9);

    // Lampu Par LED di Palang Atap
    const parCount = 6;
    for (let i = 0; i < parCount; i++) {
      const px = x + 12 + ((w - 24) / (parCount - 1)) * i;
      ctx.fillStyle =
        state.lightingActive && isNight
          ? theme.lightPalette[i % theme.lightPalette.length]
          : '#334155';
      ctx.beginPath();
      ctx.arc(px, y + 10, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawTrussPillar(ctx, x, y, w, h) {
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, w, h);
    ctx.beginPath();
    for (let py = y; py < y + h; py += 8) {
      ctx.moveTo(x, py);
      ctx.lineTo(x + w, py + 4);
      ctx.lineTo(x, py + 8);
    }
    ctx.stroke();
  }

  /**
   * Menggambar Sayap Sound System Kiri (L) / Kanan (R):
   * - Ground-stacked Subwoofer (bergetar saat bass masuk)
   * - Lowpack
   * - Rigging/Tower + Gantungan Line Array
   * - Rack Power Amp di belakang sayap dengan indikator LED asli
   */
  _drawSoundWing(ctx, wingKey, anchorX, horizonY, stageTopY, installFactor) {
    const wing = state.wings[wingKey];
    const dir = wingKey === 'left' ? -1 : 1;
    const baseCenterX = anchorX + dir * 32;

    // Vibrasi Subwoofer fisik mengikuti energi bass audio engine
    const subPulse =
      state.audioPowerOn && state.telemetry.subEnergy > 0.05
        ? state.telemetry.subEnergy * 2.2
        : 0;

    // 1. Tower Rigging Gantung Line Array
    const towerX = baseCenterX + dir * 20;
    this._drawTrussPillar(ctx, towerX - 2, stageTopY - 4, 4, horizonY - stageTopY + 4);
    // Outrigger arm gantung array
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(towerX, stageTopY);
    ctx.lineTo(baseCenterX - dir * 6, stageTopY);
    ctx.stroke();

    // 2. Rack Power Amplifier di Belakang Sayap (Indikator LED Hijau/Merah/Protect)
    const rackX = towerX + dir * 9 - 6;
    const rackH = Math.min(34, 6 + wing.ampCount * 4.5);
    const rackY = horizonY - rackH;
    ctx.fillStyle = '#111419';
    ctx.fillRect(rackX, rackY, 12, rackH);
    ctx.strokeStyle = '#3b4351';
    ctx.lineWidth = 1;
    ctx.strokeRect(rackX, rackY, 12, rackH);

    wing.amps.slice(0, 6).forEach((amp, idx) => {
      const ly = rackY + 4 + idx * 4.5;
      if (ly < horizonY - 2) {
        ctx.fillStyle = amp.protect
          ? '#ff1744'
          : amp.clip
          ? '#ef4444'
          : state.audioPowerOn
          ? '#22c55e'
          : '#374151';
        ctx.fillRect(rackX + 3, ly, 6, 2);
      }
    });

    // 3. Tumpukan Subwoofer (Ground Stack)
    const subCount = Math.round(wing.subwoofer * installFactor);
    const subCols = subCount > 4 ? 2 : 1;
    const subW = subCols === 2 ? 17 : 26;
    const subH = 12;
    let stackTopY = horizonY;

    for (let i = 0; i < subCount; i++) {
      const col = i % subCols;
      const row = Math.floor(i / subCols);
      const sx =
        subCols === 2
          ? baseCenterX - subW + col * (subW + 1)
          : baseCenterX - subW / 2;
      const sy = horizonY - (row + 1) * (subH + 1);
      stackTopY = Math.min(stackTopY, sy);

      // Cabinet Subwoofer
      ctx.fillStyle = '#161a21';
      ctx.fillRect(sx, sy, subW, subH);
      ctx.strokeStyle = '#374151';
      ctx.lineWidth = 1;
      ctx.strokeRect(sx, sy, subW, subH);

      // Grill & Driver Cone (membesar/bergetar saat bass masuk)
      ctx.fillStyle = '#090b0f';
      ctx.beginPath();
      ctx.arc(sx + subW / 2, sy + subH / 2, 3.2 + subPulse * 0.7, 0, Math.PI * 2);
      ctx.fill();
      if (subPulse > 0.4) {
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
        ctx.beginPath();
        ctx.arc(sx + subW / 2, sy + subH / 2, 4.2 + subPulse, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // 4. Lowpack (Di atas Sub atau di sisi panggung)
    const lpCount = Math.round(wing.lowpack * installFactor);
    const lpW = 22;
    const lpH = 9;
    for (let i = 0; i < Math.min(lpCount, 4); i++) {
      const lx = baseCenterX - lpW / 2;
      const ly = stackTopY - (i + 1) * (lpH + 1);
      ctx.fillStyle = '#1e242e';
      ctx.fillRect(lx, ly, lpW, lpH);
      ctx.strokeStyle = '#475569';
      ctx.strokeRect(lx, ly, lpW, lpH);
      // Indikator Lowpack Grill
      ctx.fillStyle = '#0c0f14';
      ctx.fillRect(lx + 3, ly + 2, lpW - 6, lpH - 4);
    }

    // 5. Line Array (Digantung Melengkung / J-Array dari Outrigger)
    const laCount = Math.round(wing.lineArray * installFactor);
    const laW = 20;
    const laH = 5.5;
    for (let i = 0; i < Math.min(laCount, 8); i++) {
      const curveOffset = Math.pow(i, 1.35) * 0.45 * -dir;
      const ax = baseCenterX - laW / 2 + curveOffset;
      const ay = stageTopY + 5 + i * (laH + 1.2);
      ctx.fillStyle = '#202631';
      ctx.fillRect(ax, ay, laW, laH);
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(ax, ay, laW, laH);

      // Waveguide line
      ctx.fillStyle = state.audioPowerOn && state.telemetry.highEnergy > 0.08
        ? 'rgba(56, 189, 248, 0.65)'
        : '#334155';
      ctx.fillRect(ax + laW / 2 - 2, ay + 1.5, 4, laH - 3);
    }
  }

  _drawCrewWorkers(ctx, W, stageX, stageW, horizonY) {
    const count = state.crew.count;
    for (let i = 0; i < count; i++) {
      const walk = Math.sin(this.time * 2.8 + i * 2.1) * 24;
      const baseX = i % 2 === 0 ? stageX - 24 : stageX + stageW + 24;
      const cx = Math.max(20, Math.min(W - 20, baseX + walk));
      const cy = horizonY + 8;

      // Badan Crew (Rompi Teknis Safety Kuning/Oranye)
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(cx - 2.5, cy - 8, 5, 8);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(cx - 2.5, cy - 7, 5, 4);
      // Kepala
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.arc(cx, cy - 10, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawCrowd(ctx, W, H, horizonY, isNight) {
    const maxVisual = this.crowdSeeds.length;
    const ratio = state.crowd.target > 0 ? state.crowd.current / state.crowd.target : 0;
    const visibleCount = Math.min(maxVisual, Math.floor(ratio * maxVisual));
    const energy = state.audioPowerOn ? state.telemetry.subEnergy : 0;

    for (let i = 0; i < visibleCount; i++) {
      const p = this.crowdSeeds[i];
      const px = p.xNorm * W;
      const py = horizonY + 18 + p.depth * (H - horizonY - 46);
      const scale = (0.75 + p.depth * 0.65) * p.heightScale;
      const bounce = energy > 0.12 ? Math.abs(Math.sin(this.time * 6 + p.phase)) * energy * 3.5 : 0;

      const shade = isNight ? p.tone : p.tone + 18;
      ctx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 10})`;

      // Bahu
      ctx.beginPath();
      ctx.ellipse(px, py - bounce, 4.5 * scale, 5.5 * scale, 0, Math.PI, 0);
      ctx.fill();
      // Kepala
      ctx.beginPath();
      ctx.arc(px, py - 6.5 * scale - bounce, 2.4 * scale, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawFohTent(ctx, W, H) {
    // Siluet Tenda Operator FOH di bagian bawah tengah (perspektif posisi kita mengontrol)
    const tentW = Math.min(130, W * 0.34);
    const tentX = (W - tentW) / 2;
    const tentTopY = H - 28;

    // Meja Mixer FOH
    ctx.fillStyle = '#10141b';
    ctx.fillRect(tentX, tentTopY + 10, tentW, 18);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1;
    ctx.strokeRect(tentX, tentTopY + 10, tentW, 18);

    // Atap Tenda Sarnavil FOH (Tepi Atas)
    ctx.fillStyle = 'rgba(20, 25, 34, 0.92)';
    ctx.beginPath();
    ctx.moveTo(tentX - 10, tentTopY + 8);
    ctx.lineTo(W / 2, tentTopY - 2);
    ctx.lineTo(tentX + tentW + 10, tentTopY + 8);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.stroke();

    // Lampu Indikator Konsol FOH menyala halus
    const ledColor = state.audioPowerOn ? '#38bdf8' : '#334155';
    ctx.fillStyle = ledColor;
    ctx.fillRect(tentX + 12, tentTopY + 14, tentW - 24, 2);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 7px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('TENDA FOH OPERATOR', W / 2, H - 5);
  }

  _hexToRgba(hex, alpha) {
    const clean = hex.replace('#', '');
    const r = parseInt(clean.substring(0, 2), 16);
    const g = parseInt(clean.substring(2, 4), 16);
    const b = parseInt(clean.substring(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
}
