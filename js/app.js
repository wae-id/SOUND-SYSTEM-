/* =========================================================
   KEONZA AUDIO — MAIN APPLICATION CONTROLLER
   ========================================================= */

import {
  BOX_CATALOG,
  AMP_CATALOG,
  MIXER_CATALOG,
  DLMS_CATALOG,
  BUILTIN_TRACKS
} from './config.js';

import {
  state,
  getAmpSpec,
  getMixerSpec,
  getDlmsSpec,
  rebuildAllAmps,
  evaluateRigLoad,
  applyDlmsPreset,
  savePersistedState
} from './state.js';

import { audioEngine } from './audioEngine.js';
import { StageRenderer } from './stageRenderer.js';
import {
  generateAvailableJobs,
  acceptJob,
  finishActiveJob,
  enterCheckSoundMode,
  advanceDay,
  updateCrowdSimulation,
  runCrewTask
} from './jobSystem.js';

const $ = id => document.getElementById(id);

let stageRenderer = null;
let vuSegsL = [];
let vuSegsR = [];
let lastFrameTime = performance.now();
let lastUiSlowSync = 0;

/* ================= TOAST NOTIFICATION ================= */
function showToast(message, type = 'info') {
  const container = $('toast-container');
  if (!container) return;

  const el = document.createElement('div');
  el.className = `toast-item toast-${type}`;
  el.textContent = message;
  container.appendChild(el);

  // Maksimal 3 toast tampil bersamaan agar layar HP tetap lega
  while (container.children.length > 3) {
    container.removeChild(container.firstChild);
  }

  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s ease';
    setTimeout(() => el.remove(), 260);
  }, 3200);
}

/* ================= FORMAT HELPER ================= */
function formatFaderDb(val) {
  const v = Number(val);
  if (v <= 0) return '-∞ dB';
  if (v === 80) return '0.0 dB';
  if (v < 80) {
    const db = ((v / 80) - 1) * 40;
    return `${db.toFixed(1)} dB`;
  }
  const boost = ((v - 80) / 40) * 8;
  return `+${boost.toFixed(1)} dB`;
}

function formatHz(hz) {
  return hz >= 1000 ? `${(hz / 1000).toFixed(1)} kHz` : `${hz} Hz`;
}

/* ================= POPULATE SELECT CATALOGS ================= */
function populateCatalogSelects() {
  const fill = (selectId, items, currentId) => {
    const sel = $(selectId);
    if (!sel) return;
    sel.innerHTML = '';
    items.forEach(item => {
      const opt = document.createElement('option');
      opt.value = item.id;
      opt.textContent = item.name;
      if (item.id === currentId) opt.selected = true;
      sel.appendChild(opt);
    });
  };

  fill('select-la-model', BOX_CATALOG.lineArray, state.models.lineArray);
  fill('select-lp-model', BOX_CATALOG.lowpack, state.models.lowpack);
  fill('select-sub-model', BOX_CATALOG.subwoofer, state.models.subwoofer);
  fill('select-amp-model', AMP_CATALOG, state.models.amp);
  fill('select-mixer-model', MIXER_CATALOG, state.models.mixer);
  fill('select-dlms-model', DLMS_CATALOG, state.models.dlms);
}

function buildVuMeters() {
  const build = containerId => {
    const el = $(containerId);
    if (!el) return [];
    el.innerHTML = '';
    const segs = [];
    for (let i = 0; i < 8; i++) {
      const seg = document.createElement('div');
      const color = i >= 7 ? 'red' : i >= 5 ? 'yellow' : 'green';
      seg.className = `vu-seg ${color}`;
      el.appendChild(seg);
      segs.push(seg);
    }
    return segs;
  };
  vuSegsL = build('vu-master-l');
  vuSegsR = build('vu-master-r');
}

/* ================= RENDER POWER AMP RACKS (SAYAP L & R) ================= */
function renderAmpRacks() {
  const ampSpec = getAmpSpec();

  const renderWing = (wingKey, containerId) => {
    const container = $(containerId);
    if (!container) return;
    container.innerHTML = '';

    const wing = state.wings[wingKey];
    const sideCode = wingKey === 'left' ? 'L' : 'R';

    wing.amps.forEach((amp, idx) => {
      const unit = document.createElement('div');
      unit.className = `amp-unit ${amp.protect ? 'is-protect' : amp.clip ? 'is-clip' : ''}`;
      unit.dataset.ampId = amp.id;

      const ohmText = amp.loadOhms > 0 ? `${amp.loadOhms}Ω` : 'NO LOAD';
      unit.innerHTML = `
        <div class="amp-top-row">
          <div class="amp-title-wrap">
            <span class="amp-name mono">AMP ${sideCode}${idx + 1} • ${ampSpec.shortName}</span>
            <span class="amp-assign-badge">${amp.assign}</span>
          </div>
          <div class="amp-leds">
            <span class="led-group"><i class="led led-green js-led-sig ${state.audioPowerOn && !amp.protect ? 'on' : ''}"></i>SIG</span>
            <span class="led-group"><i class="led led-red js-led-clip ${amp.clip ? 'on' : ''}"></i>CLIP</span>
            <span class="led-group"><i class="led led-protect js-led-prot ${amp.protect ? 'on' : ''}"></i>PROT</span>
          </div>
        </div>

        <div class="amp-ctrl-row">
          <div class="amp-slider-wrap">
            <div class="amp-slider-label">
              <span>ATTENUATOR / VOLUME</span>
              <span class="mono js-amp-vol-val">${amp.volume}%</span>
            </div>
            <input type="range" class="h-slider js-amp-vol" min="0" max="100" value="${amp.volume}" />
            <div class="amp-meter-bar">
              <div class="amp-meter-fill js-amp-meter" style="width: ${Math.round(amp.meter * 100)}%"></div>
            </div>
          </div>
          ${amp.protect ? `<button class="amp-reset-btn js-amp-reset">RESET</button>` : ''}
        </div>

        <div class="amp-footer-row mono">
          <span>LOAD: ${amp.loadBoxes} BOX (${amp.loadWatts}W • ${ohmText})</span>
          <span class="js-amp-temp">TEMP: ${Math.round(amp.heat)}°C</span>
        </div>
      `;

      // Event: Kontrol Volume Power Amp
      const volSlider = unit.querySelector('.js-amp-vol');
      const volLabel = unit.querySelector('.js-amp-vol-val');
      volSlider.addEventListener('input', e => {
        const val = Number(e.target.value);
        amp.volume = val;
        volLabel.textContent = `${val}%`;

        // Jika SYNC L/R aktif, samakan power amp pada indeks yang sama di sayap seberang
        if (state.syncAmpsLR) {
          const oppositeKey = wingKey === 'left' ? 'right' : 'left';
          const oppAmp = state.wings[oppositeKey].amps[idx];
          if (oppAmp) {
            oppAmp.volume = val;
            const oppUnit = document.querySelector(`.amp-unit[data-amp-id="${oppAmp.id}"]`);
            if (oppUnit) {
              oppUnit.querySelector('.js-amp-vol').value = val;
              oppUnit.querySelector('.js-amp-vol-val').textContent = `${val}%`;
            }
          }
        }
        audioEngine.syncParameters();
      });

      // Event: Reset Protect Individual
      const resetBtn = unit.querySelector('.js-amp-reset');
      if (resetBtn) {
        resetBtn.addEventListener('click', () => {
          amp.protect = false;
          amp.heat = 42;
          amp.volume = Math.min(amp.volume, 68);
          showToast(`AMP ${sideCode}${idx + 1} di-reset. Volume diturunkan ke ${amp.volume}% demi keamanan.`, 'ok');
          audioEngine.syncParameters();
          renderAmpRacks();
        });
      }

      container.appendChild(unit);
    });
  };

  renderWing('left', 'amp-rack-left');
  renderWing('right', 'amp-rack-right');
}

/* ================= RENDER JADWAL & EVENT ================= */
function renderSchedulePanel() {
  $('sim-date-display').textContent = `MINGGU ${state.week} • HARI ${state.day}`;

  // Card Job Aktif
  const activeBody = $('active-job-body');
  if (state.activeJob) {
    const j = state.activeJob;
    const currentMinBox = Math.min(
      state.wings.left.lineArray + state.wings.left.lowpack + state.wings.left.subwoofer,
      state.wings.right.lineArray + state.wings.right.lowpack + state.wings.right.subwoofer
    );
    const rigCheck =
      currentMinBox >= j.minBoxesPerWing
        ? 'SPESIFIKASI RIG MEMENUHI'
        : `SARAN MIN ${j.minBoxesPerWing} BOX/SAYAP`;

    activeBody.innerHTML = `
      <div class="job-card active-job">
        <div class="job-card-head">
          <span class="job-title">${j.title}</span>
          <span class="job-genre-tag">${j.genreLabel}</span>
        </div>
        <div class="job-specs">
          <div class="job-spec-item">Lokasi: <strong>${j.venue.label}</strong></div>
          <div class="job-spec-item">Waktu: <strong>${j.timeOfDay}</strong></div>
          <div class="job-spec-item">Target Penonton: <strong>${j.targetCrowd} org</strong></div>
          <div class="job-spec-item">Lighting Partner: <strong>${j.lightingActive ? 'AKTIF' : 'OFF (Siang/Pagi)'}</strong></div>
        </div>
        <div class="load-indicator ${currentMinBox >= j.minBoxesPerWing ? 'status-ok' : 'status-warn'} mono">
          ${rigCheck} • Penonton hadir: ${state.crowd.current}/${state.crowd.target}
        </div>
        <div class="job-actions">
          <button id="btn-load-job-track" class="pro-btn">STEL MUSIK ${j.genreLabel}</button>
          <button id="btn-finish-job" class="pro-btn btn-danger">SELESAIKAN EVENT</button>
        </div>
      </div>
    `;

    $('btn-load-job-track').addEventListener('click', async () => {
      $('builtin-track-select').value = j.defaultTrack;
      audioEngine.selectBuiltinTrack(j.defaultTrack);
      updateTrackDisplay();
      await audioEngine.play();
      updateStaticUi();
      showToast(`Musik panggung ${j.genreLabel} mulai diputar dari FOH.`, 'ok');
    });

    $('btn-finish-job').addEventListener('click', () => {
      audioEngine.stop();
      finishActiveJob(showToast, () => {
        audioEngine.syncParameters();
        updateStaticUi();
      });
    });
  } else {
    activeBody.innerHTML = `
      <p class="muted-text">Tidak ada event berlangsung. Anda berada di <strong>Mode Cek Sound (Libur)</strong> — bebas tes box, atur preset DLMS, atau terima tawaran job di bawah.</p>
    `;
  }

  // Daftar Tawaran Job
  const listEl = $('job-list-container');
  listEl.innerHTML = '';

  if (state.availableJobs.length === 0) {
    listEl.innerHTML = `<p class="muted-text">Belum ada tawaran baru. Klik "CARI JOB" atau lanjut ke hari berikutnya.</p>`;
    return;
  }

  state.availableJobs.forEach(job => {
    const card = document.createElement('div');
    card.className = 'job-card';
    card.innerHTML = `
      <div class="job-card-head">
        <span class="job-title">${job.title}</span>
        <span class="job-genre-tag">${job.genreLabel}</span>
      </div>
      <div class="job-specs">
        <div class="job-spec-item">Jadwal: <strong>${job.dayLabel}</strong></div>
        <div class="job-spec-item">Waktu: <strong>${job.timeOfDay}</strong></div>
        <div class="job-spec-item">Lokasi: <strong>${job.venue.label}</strong></div>
        <div class="job-spec-item">Estimasi: <strong>${job.targetCrowd} penonton</strong></div>
      </div>
      <div class="job-actions">
        <button class="pro-btn btn-accent js-accept-job">TERIMA JOB &amp; SETUP</button>
      </div>
    `;

    card.querySelector('.js-accept-job').addEventListener('click', () => {
      acceptJob(job.id, showToast, () => {
        audioEngine.syncParameters();
        updateStaticUi();
      });
    });

    listEl.appendChild(card);
  });
}

/* ================= SINKRONISASI UI STATIS ================= */
function updateTrackDisplay() {
  if (state.activeTrackKey === 'custom' && state.customFileName) {
    $('track-title').textContent = `FILE: ${state.customFileName}`;
  } else {
    const tr = BUILTIN_TRACKS[state.activeTrackKey] || BUILTIN_TRACKS.dangdut_check;
    $('track-title').textContent = tr.title;
  }
}

function updateDlmsUiValues() {
  const d = state.dlms;
  $('dlms-sub-gain').value = d.subGain;
  $('val-xsub-gain').textContent = `${d.subGain > 0 ? '+' : ''}${d.subGain} dB`;
  $('dlms-sub-lpf').value = d.subLpf;
  $('val-xsub-freq').textContent = formatHz(d.subLpf);

  $('dlms-low-gain').value = d.lowGain;
  $('val-xlow-gain').textContent = `${d.lowGain > 0 ? '+' : ''}${d.lowGain} dB`;
  $('dlms-low-freq').value = d.lowFreq;
  $('val-xlow-freq').textContent = formatHz(d.lowFreq);

  $('dlms-mid-gain').value = d.midGain;
  $('val-xmid-gain').textContent = `${d.midGain > 0 ? '+' : ''}${d.midGain} dB`;
  $('dlms-mid-freq').value = d.midFreq;
  $('val-xmid-freq').textContent = formatHz(d.midFreq);

  $('dlms-high-gain').value = d.highGain;
  $('val-xhigh-gain').textContent = `${d.highGain > 0 ? '+' : ''}${d.highGain} dB`;
  $('dlms-high-hpf').value = d.highHpf;
  $('val-xhigh-freq').textContent = formatHz(d.highHpf);

  const eqMap = [
    [60, 'eq-60', 'val-eq-60'],
    [250, 'eq-250', 'val-eq-250'],
    [1000, 'eq-1k', 'val-eq-1k'],
    [4000, 'eq-4k', 'val-eq-4k'],
    [12000, 'eq-12k', 'val-eq-12k']
  ];
  eqMap.forEach(([freq, inputId, valId]) => {
    const v = d.eq[freq] || 0;
    $(inputId).value = v;
    $(valId).textContent = `${v > 0 ? '+' : ''}${v}`;
  });
}

function updateRigUiValues() {
  const targetKey = state.editWingTarget === 'right' ? 'right' : 'left';
  const w = state.wings[targetKey];

  $('val-la-count').textContent = w.lineArray;
  $('val-lp-count').textContent = w.lowpack;
  $('val-sub-count').textContent = w.subwoofer;
  $('val-amp-count').textContent = w.ampCount;

  $('select-stage-size').value = state.stageSize;
  $('select-stage-theme').value = state.stageTheme;

  // Evaluasi Beban Power vs Box
  const loadInfo = evaluateRigLoad();
  const loadEl = $('rig-load-status');
  loadEl.className = `load-indicator status-${loadInfo.level} mono`;
  loadEl.textContent = loadInfo.text;

  // Ringkasan Rig di HUD Panggung
  const l = state.wings.left;
  const r = state.wings.right;
  const sameLR =
    l.lineArray === r.lineArray &&
    l.lowpack === r.lowpack &&
    l.subwoofer === r.subwoofer;

  $('hud-rig-summary').textContent = sameLR
    ? `L/R: ${l.lineArray} LA • ${l.lowpack} LP • ${l.subwoofer} SUB`
    : `L:${l.lineArray}/${l.lowpack}/${l.subwoofer} • R:${r.lineArray}/${r.lowpack}/${r.subwoofer}`;

  // Crew UI
  $('crew-count-badge').textContent = `${state.crew.count} CREW AKTIF`;
  $('crew-status-text').textContent = state.crew.statusText;
  $('crew-pct').textContent = `${state.crew.progress}%`;
  $('crew-progress-bar').style.width = `${state.crew.progress}%`;
  $('hud-crew-status').textContent = `CREW: ${state.crew.status}`;
}

function updateStaticUi() {
  // Header Brand & Badges
  $('brand-name-display').textContent = state.brandName;
  $('system-power-dot').classList.toggle('online', state.audioPowerOn);

  const pwrBtn = $('btn-audio-power');
  pwrBtn.classList.toggle('active', state.audioPowerOn);
  pwrBtn.querySelector('.pwr-text').textContent = state.audioPowerOn ? 'ON' : 'OFF';

  const modeBadge = $('badge-mode');
  if (state.mode === 'EVENT') {
    modeBadge.textContent = 'LIVE EVENT';
    modeBadge.className = 'badge badge-live';
  } else {
    modeBadge.textContent = 'CEK SOUND';
    modeBadge.className = 'badge badge-standby';
  }

  $('badge-venue').textContent = state.venue.label;
  $('badge-time').textContent = state.timeOfDay;
  $('hud-lighting').textContent =
    state.lightingActive && state.timeOfDay === 'MALAM' ? 'ON (MALAM)' : 'OFF';

  // Mixer & DLMS Model Badges
  $('mixer-model-badge').textContent = getMixerSpec().badge;
  $('dlms-model-badge').textContent = getDlmsSpec().badge;

  // Play/Pause Button State
  const playBtn = $('btn-play-pause');
  playBtn.textContent = state.isPlaying ? '❚❚ PAUSE' : '▶ PLAY';

  updateTrackDisplay();
  updateDlmsUiValues();
  updateRigUiValues();
  renderAmpRacks();
  renderSchedulePanel();
}

/* ================= BIND ALL USER EVENTS ================= */
function bindEvents() {
  // 1. Navigasi Tab Bawah
  document.querySelectorAll('#main-tabs .tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#main-tabs .tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.deck-panel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      $(btn.dataset.tab).classList.add('active');
    });
  });

  // 2. Main Power Button
  $('btn-audio-power').addEventListener('click', async () => {
    await audioEngine.init();
    state.audioPowerOn = !state.audioPowerOn;
    if (!state.audioPowerOn && state.isPlaying) {
      audioEngine.pause();
    }
    audioEngine.syncParameters();
    updateStaticUi();
    showToast(
      state.audioPowerOn
        ? `${state.brandName} ON — Sistem audio FOH & Power Amplifier aktif.`
        : 'Sistem audio dimatikan (Standby OFF).',
      state.audioPowerOn ? 'ok' : 'info'
    );
  });

  // 3. Modal Ubah Nama Sound System (Default: KEONZA AUDIO)
  $('btn-edit-brand').addEventListener('click', () => {
    $('input-brand-name').value = state.brandName;
    $('modal-brand').classList.remove('hidden');
  });
  $('btn-close-brand').addEventListener('click', () => {
    $('modal-brand').classList.add('hidden');
  });
  $('btn-save-brand').addEventListener('click', () => {
    const val = $('input-brand-name').value.trim();
    if (val.length >= 2) {
      state.brandName = val.toUpperCase();
      savePersistedState();
      updateStaticUi();
      showToast(`Identitas sound system diubah ke: ${state.brandName}`, 'ok');
    }
    $('modal-brand').classList.add('hidden');
  });

  // 4. Media Player FOH
  $('builtin-track-select').addEventListener('change', e => {
    audioEngine.selectBuiltinTrack(e.target.value);
    updateTrackDisplay();
  });

  $('audio-file-input').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    await audioEngine.loadCustomFile(file);
    updateTrackDisplay();
    await audioEngine.play();
    updateStaticUi();
    showToast(`Memutar audio lokal: ${file.name}`, 'ok');
  });

  $('btn-play-pause').addEventListener('click', async () => {
    if (!state.crew.rigInstalled) {
      showToast('Rig belum terpasang! Perintahkan Crew untuk LOADING & PASANG dulu.', 'warn');
      return;
    }
    if (state.isPlaying) {
      audioEngine.pause();
    } else {
      await audioEngine.play();
    }
    updateStaticUi();
  });

  $('btn-stop-audio').addEventListener('click', () => {
    audioEngine.stop();
    updateStaticUi();
  });

  $('btn-loop-audio').addEventListener('click', e => {
    const next = !state.isLooping;
    audioEngine.setLoop(next);
    e.currentTarget.classList.toggle('active', next);
  });

  $('track-progress').addEventListener('input', e => {
    audioEngine.seekCustom(Number(e.target.value));
  });

  $('select-acoustic-env').addEventListener('change', e => {
    state.acousticOverride = e.target.value;
    audioEngine.syncParameters();
    showToast(`Mode akustik headset: ${e.target.options[e.target.selectedIndex].text}`, 'info');
  });

  // 5. Mixer Console Controls
  $('mix-input-gain').addEventListener('input', e => {
    state.mixer.inputGain = Number(e.target.value);
    audioEngine.syncParameters();
  });

  $('mix-music-fader').addEventListener('input', e => {
    state.mixer.musicFader = Number(e.target.value);
    $('val-music-fader').textContent = formatFaderDb(state.mixer.musicFader);
    audioEngine.syncParameters();
  });

  $('mix-sub-punch').addEventListener('input', e => {
    state.mixer.subPunch = Number(e.target.value);
    audioEngine.syncParameters();
  });

  $('mix-sub-send').addEventListener('input', e => {
    state.mixer.subSend = Number(e.target.value);
    $('val-sub-send').textContent = formatFaderDb(state.mixer.subSend);
    audioEngine.syncParameters();
  });

  $('btn-link-lr').addEventListener('click', e => {
    state.mixer.linkLR = !state.mixer.linkLR;
    e.currentTarget.classList.toggle('active', state.mixer.linkLR);
  });

  $('mix-master-l').addEventListener('input', e => {
    const v = Number(e.target.value);
    state.mixer.masterL = v;
    $('val-master-l').textContent = formatFaderDb(v);
    if (state.mixer.linkLR) {
      state.mixer.masterR = v;
      $('mix-master-r').value = v;
      $('val-master-r').textContent = formatFaderDb(v);
    }
    audioEngine.syncParameters();
  });

  $('mix-master-r').addEventListener('input', e => {
    const v = Number(e.target.value);
    state.mixer.masterR = v;
    $('val-master-r').textContent = formatFaderDb(v);
    if (state.mixer.linkLR) {
      state.mixer.masterL = v;
      $('mix-master-l').value = v;
      $('val-master-l').textContent = formatFaderDb(v);
    }
    audioEngine.syncParameters();
  });

  const bindMute = (btnId, prop) => {
    $(btnId).addEventListener('click', e => {
      state.mixer[prop] = !state.mixer[prop];
      e.currentTarget.classList.toggle('muted', state.mixer[prop]);
      audioEngine.syncParameters();
    });
  };
  bindMute('btn-mute-music', 'muteMusic');
  bindMute('btn-mute-sub-send', 'muteSubSend');
  bindMute('btn-mute-l', 'muteL');
  bindMute('btn-mute-r', 'muteR');

  // 6. DLMS 4-Way Crossover & Graphic EQ
  $('dlms-preset-select').addEventListener('change', e => {
    applyDlmsPreset(e.target.value);
    updateDlmsUiValues();
    audioEngine.syncParameters();
    showToast(`Preset DLMS diterapkan: ${e.target.options[e.target.selectedIndex].text}`, 'info');
  });

  $('btn-reset-dlms').addEventListener('click', () => {
    $('dlms-preset-select').value = 'flat';
    applyDlmsPreset('flat');
    updateDlmsUiValues();
    audioEngine.syncParameters();
  });

  $('btn-reset-eq').addEventListener('click', () => {
    state.dlms.eq = { 60: 0, 250: 0, 1000: 0, 4000: 0, 12000: 0 };
    updateDlmsUiValues();
    audioEngine.syncParameters();
  });

  const bindDlmsSlider = (inputId, prop, labelId, formatter) => {
    $(inputId).addEventListener('input', e => {
      const v = Number(e.target.value);
      state.dlms[prop] = v;
      $(labelId).textContent = formatter(v);
      audioEngine.syncParameters();
    });
  };
  bindDlmsSlider('dlms-sub-gain', 'subGain', 'val-xsub-gain', v => `${v > 0 ? '+' : ''}${v} dB`);
  bindDlmsSlider('dlms-sub-lpf', 'subLpf', 'val-xsub-freq', formatHz);
  bindDlmsSlider('dlms-low-gain', 'lowGain', 'val-xlow-gain', v => `${v > 0 ? '+' : ''}${v} dB`);
  bindDlmsSlider('dlms-low-freq', 'lowFreq', 'val-xlow-freq', formatHz);
  bindDlmsSlider('dlms-mid-gain', 'midGain', 'val-xmid-gain', v => `${v > 0 ? '+' : ''}${v} dB`);
  bindDlmsSlider('dlms-mid-freq', 'midFreq', 'val-xmid-freq', formatHz);
  bindDlmsSlider('dlms-high-gain', 'highGain', 'val-xhigh-gain', v => `${v > 0 ? '+' : ''}${v} dB`);
  bindDlmsSlider('dlms-high-hpf', 'highHpf', 'val-xhigh-freq', formatHz);

  const bindBandMute = (btnId, prop) => {
    $(btnId).addEventListener('click', e => {
      state.dlms[prop] = !state.dlms[prop];
      const muted = state.dlms[prop];
      e.currentTarget.classList.toggle('muted', muted);
      e.currentTarget.textContent = muted ? 'MUTE' : 'ON';
      audioEngine.syncParameters();
    });
  };
  bindBandMute('btn-mute-band-sub', 'subMute');
  bindBandMute('btn-mute-band-low', 'lowMute');
  bindBandMute('btn-mute-band-mid', 'midMute');
  bindBandMute('btn-mute-band-high', 'highMute');

  const eqBindings = [
    ['eq-60', 60, 'val-eq-60'],
    ['eq-250', 250, 'val-eq-250'],
    ['eq-1k', 1000, 'val-eq-1k'],
    ['eq-4k', 4000, 'val-eq-4k'],
    ['eq-12k', 12000, 'val-eq-12k']
  ];
  eqBindings.forEach(([inputId, freq, valId]) => {
    $(inputId).addEventListener('input', e => {
      const v = Number(e.target.value);
      state.dlms.eq[freq] = v;
      $(valId).textContent = `${v > 0 ? '+' : ''}${v}`;
      audioEngine.syncParameters();
    });
  });

  // 7. Power Amp Toolbar
  $('btn-sync-amps').addEventListener('click', e => {
    state.syncAmpsLR = !state.syncAmpsLR;
    e.currentTarget.classList.toggle('active', state.syncAmpsLR);
  });

  $('btn-reset-all-protect').addEventListener('click', () => {
    let resetCount = 0;
    ['left', 'right'].forEach(w => {
      state.wings[w].amps.forEach(a => {
        if (a.protect) {
          a.protect = false;
          a.heat = 40;
          a.volume = Math.min(a.volume, 68);
          resetCount++;
        }
      });
    });
    audioEngine.syncParameters();
    renderAmpRacks();
    showToast(
      resetCount > 0
        ? `${resetCount} unit Power Amplifier berhasil di-reset dari mode PROTECT.`
        : 'Semua Power Amplifier dalam kondisi normal.',
      resetCount > 0 ? 'ok' : 'info'
    );
  });

  // 8. Rigging, Penataan Box, Model Alat & Crew
  $('select-stage-size').addEventListener('change', e => {
    state.stageSize = e.target.value;
  });
  $('select-stage-theme').addEventListener('change', e => {
    state.stageTheme = e.target.value;
  });
  $('select-edit-wing').addEventListener('change', e => {
    state.editWingTarget = e.target.value;
    updateRigUiValues();
  });

  document.querySelectorAll('.step-btn[data-box]').forEach(btn => {
    btn.addEventListener('click', () => {
      const boxType = btn.dataset.box;
      const dir = Number(btn.dataset.dir);
      const targets =
        state.editWingTarget === 'both' ? ['left', 'right'] : [state.editWingTarget];

      targets.forEach(wKey => {
        const cur = state.wings[wKey][boxType];
        const maxVal = boxType === 'lowpack' ? 6 : 8;
        state.wings[wKey][boxType] = Math.max(0, Math.min(maxVal, cur + dir));
      });

      rebuildAllAmps();
      audioEngine.syncParameters();
      updateRigUiValues();
      renderAmpRacks();
      renderSchedulePanel();
    });
  });

  const adjustAmpCount = dir => {
    const targets =
      state.editWingTarget === 'both' ? ['left', 'right'] : [state.editWingTarget];
    targets.forEach(wKey => {
      state.wings[wKey].ampCount = Math.max(1, Math.min(8, state.wings[wKey].ampCount + dir));
    });
    rebuildAllAmps();
    audioEngine.syncParameters();
    updateRigUiValues();
    renderAmpRacks();
  };

  $('btn-amp-minus').addEventListener('click', () => adjustAmpCount(-1));
  $('btn-amp-plus').addEventListener('click', () => adjustAmpCount(1));

  const bindModelSelect = (selectId, modelKey) => {
    $(selectId).addEventListener('change', e => {
      state.models[modelKey] = e.target.value;
      rebuildAllAmps();
      audioEngine.syncParameters();
      updateStaticUi();
    });
  };
  bindModelSelect('select-la-model', 'lineArray');
  bindModelSelect('select-lp-model', 'lowpack');
  bindModelSelect('select-sub-model', 'subwoofer');
  bindModelSelect('select-amp-model', 'amp');
  bindModelSelect('select-mixer-model', 'mixer');
  bindModelSelect('select-dlms-model', 'dlms');

  // Perintah Crew
  $('btn-crew-load').addEventListener('click', () => {
    runCrewTask('LOADING', showToast, () => {
      audioEngine.syncParameters();
      updateRigUiValues();
    });
  });
  $('btn-crew-check').addEventListener('click', () => {
    runCrewTask('CHECKING', showToast, () => {
      audioEngine.syncParameters();
      updateRigUiValues();
      renderAmpRacks();
    });
  });
  $('btn-crew-teardown').addEventListener('click', () => {
    audioEngine.stop();
    runCrewTask('TEARDOWN', showToast, () => {
      audioEngine.syncParameters();
      updateStaticUi();
    });
  });

  // 9. Jadwal & Cek Sound
  $('btn-check-sound-mode').addEventListener('click', () => {
    enterCheckSoundMode(showToast, () => {
      audioEngine.syncParameters();
      updateStaticUi();
    });
  });

  $('btn-next-day').addEventListener('click', () => {
    audioEngine.stop();
    advanceDay(showToast, () => {
      audioEngine.syncParameters();
      updateStaticUi();
    });
  });

  $('btn-refresh-jobs').addEventListener('click', () => {
    generateAvailableJobs(4);
    renderSchedulePanel();
    showToast('Daftar tawaran penyewa baru telah dimuat.', 'info');
  });

  // Callback jika ada Power Amplifier yang tiba-tiba PROTECT
  audioEngine.onProtectTrip = amp => {
    const side = amp.wing === 'left' ? 'KIRI' : 'KANAN';
    showToast(
      `⚠ PROTECT! AMP ${side} #${amp.index + 1} (${amp.assign}) mati otomatis karena overload/clip! Turunkan gain atau tambah Power.`,
      'danger'
    );
    renderAmpRacks();
  };
}

/* ================= REAL-TIME METER & ANIMATION LOOP ================= */
function updateLiveMeters() {
  // HUD SPL & Penonton
  $('hud-spl').textContent = `${state.telemetry.splDb.toFixed(1)} dB`;
  $('hud-crowd').textContent = `${state.crowd.current} / ${state.crowd.target}`;

  // Progress Player LCD
  const prog = audioEngine.getPlaybackProgress();
  $('track-time').textContent = prog.timeStr;
  if (document.activeElement !== $('track-progress')) {
    $('track-progress').value = prog.percent;
  }

  // Mixer SIG & CLIP LED
  $('led-mixer-sig').classList.toggle('on', state.mixer.signalActive);
  $('led-mixer-clip').classList.toggle('on', state.mixer.clipping);

  // Master VU Meters L/R (8 Segmen LED)
  const litL = Math.min(8, Math.round(state.telemetry.masterLevelL * 9));
  const litR = Math.min(8, Math.round(state.telemetry.masterLevelR * 9));
  vuSegsL.forEach((seg, i) => seg.classList.toggle('lit', i < litL));
  vuSegsR.forEach((seg, i) => seg.classList.toggle('lit', i < litR));

  // Update LED, Meter Bar & Suhu tiap Power Amp secara ringan tanpa rebuild DOM
  ['left', 'right'].forEach(wKey => {
    state.wings[wKey].amps.forEach(amp => {
      const unit = document.querySelector(`.amp-unit[data-amp-id="${amp.id}"]`);
      if (!unit) return;
      unit.classList.toggle('is-clip', amp.clip && !amp.protect);
      unit.classList.toggle('is-protect', amp.protect);

      const ledSig = unit.querySelector('.js-led-sig');
      const ledClip = unit.querySelector('.js-led-clip');
      const ledProt = unit.querySelector('.js-led-prot');
      const meterFill = unit.querySelector('.js-amp-meter');
      const tempLabel = unit.querySelector('.js-amp-temp');

      if (ledSig) ledSig.classList.toggle('on', state.audioPowerOn && !amp.protect);
      if (ledClip) ledClip.classList.toggle('on', amp.clip);
      if (ledProt) ledProt.classList.toggle('on', amp.protect);
      if (meterFill) meterFill.style.width = `${Math.min(100, Math.round(amp.meter * 100))}%`;
      if (tempLabel) tempLabel.textContent = `TEMP: ${Math.round(amp.heat)}°C`;
    });
  });
}

function mainLoop(now) {
  const dt = Math.min(0.05, (now - lastFrameTime) / 1000);
  lastFrameTime = now;

  audioEngine.updateTelemetry();
  updateCrowdSimulation(dt);
  if (stageRenderer) {
    stageRenderer.render(dt);
  }
  updateLiveMeters();

  // Sinkronisasi ringan teks penonton di kartu Event Aktif setiap 1.2 detik
  if (now - lastUiSlowSync > 1200) {
    lastUiSlowSync = now;
    if (state.activeJob) {
      const activeCard = $('active-job-body');
      const loadBanner = activeCard ? activeCard.querySelector('.load-indicator') : null;
      if (loadBanner) {
        const prefix = loadBanner.textContent.split('•')[0].trim();
        loadBanner.textContent = `${prefix} • Penonton hadir: ${state.crowd.current}/${state.crowd.target}`;
      }
    }
  }

  requestAnimationFrame(mainLoop);
}

/* ================= BOOTSTRAP APLIKASI ================= */
function initApp() {
  populateCatalogSelects();
  buildVuMeters();
  generateAvailableJobs(4);

  const canvas = $('stage-canvas');
  stageRenderer = new StageRenderer(canvas);

  // Set label awal fader mixer
  $('val-music-fader').textContent = formatFaderDb(state.mixer.musicFader);
  $('val-sub-send').textContent = formatFaderDb(state.mixer.subSend);
  $('val-master-l').textContent = formatFaderDb(state.mixer.masterL);
  $('val-master-r').textContent = formatFaderDb(state.mixer.masterR);

  bindEvents();
  updateStaticUi();

  requestAnimationFrame(mainLoop);
}

document.addEventListener('DOMContentLoaded', initApp);
