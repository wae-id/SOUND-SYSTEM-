/* =========================================================
   KEONZA AUDIO — JOB SCHEDULER, CROWD & CREW OPERATIONS
   ========================================================= */

import { EVENT_TEMPLATES, VENUES, EVENT_TIMES } from './config.js';
import { state, savePersistedState } from './state.js';

let jobUidCounter = 1;
let crewInterval = null;
let crowdAccumulator = 0;

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Membuat daftar tawaran job acak dari penyewa (Dangdut, Rock, Jazz, Penyambutan)
 * Lokasi & Waktu ditentukan murni oleh penyewa secara acak.
 */
export function generateAvailableJobs(count = 4) {
  const jobs = [];
  for (let i = 0; i < count; i++) {
    const tpl = pickRandom(EVENT_TEMPLATES);
    const title = pickRandom(tpl.titles);
    const venue = pickRandom(VENUES);
    const timeSlot = pickRandom(EVENT_TIMES);
    const targetCrowd = randomInt(tpl.crowdRange[0], tpl.crowdRange[1]);
    const scheduledDayOffset = i === 0 ? 0 : randomInt(1, 5);

    jobs.push({
      id: `job_${Date.now()}_${jobUidCounter++}`,
      title,
      genre: tpl.genre,
      genreLabel: tpl.genreLabel,
      venue,
      timeOfDay: timeSlot.id,
      lightingActive: timeSlot.lightingActive,
      stageSize: tpl.stageSize,
      minBoxesPerWing: tpl.minBoxesPerWing,
      defaultTrack: tpl.defaultTrack,
      targetCrowd,
      dayLabel: scheduledDayOffset === 0 ? 'HARI INI' : `+${scheduledDayOffset} HARI`,
      status: 'OFFER' // 'OFFER' | 'ACTIVE' | 'DONE'
    });
  }
  state.availableJobs = jobs;
  return jobs;
}

/**
 * Menerima dan memulai sebuah Event/Job
 */
export function acceptJob(jobId, onNotify, onStateChanged) {
  const idx = state.availableJobs.findIndex(j => j.id === jobId);
  if (idx === -1) return null;

  const job = state.availableJobs[idx];
  job.status = 'ACTIVE';

  state.activeJob = job;
  state.mode = 'EVENT';
  state.venue = { ...job.venue };
  state.timeOfDay = job.timeOfDay;
  state.lightingActive = job.lightingActive;
  state.stageSize = job.stageSize;
  state.stageTheme = job.genre;

  // Penonton mulai berdatangan bertahap dari 0 hingga ramai
  state.crowd.current = Math.max(8, Math.floor(job.targetCrowd * 0.05));
  state.crowd.target = job.targetCrowd;
  crowdAccumulator = 0;

  // Hapus dari daftar tawaran
  state.availableJobs.splice(idx, 1);

  if (onNotify) {
    const lightNote = job.lightingActive
      ? 'Tim Lighting partner aktif (acara malam).'
      : 'Acara siang/pagi — tim Lighting standby (OFF).';
    onNotify(`Job diterima: ${job.title} di ${job.venue.label}. ${lightNote}`, 'ok');
  }

  // Jalankan loading crew jika rig sedang terbongkar
  if (!state.crew.rigInstalled) {
    runCrewTask('LOADING', onNotify, onStateChanged);
  } else if (onStateChanged) {
    onStateChanged();
  }

  return job;
}

/**
 * Menyelesaikan event aktif (Crew bongkar alat atau kembali ke mode Cek Sound)
 */
export function finishActiveJob(onNotify, onStateChanged) {
  if (!state.activeJob) return;
  const finishedTitle = state.activeJob.title;
  state.activeJob = null;
  state.mode = 'CHECK_SOUND';
  state.crowd.current = 0;
  state.crowd.target = 0;

  if (onNotify) {
    onNotify(`Event "${finishedTitle}" selesai! Memerintahkan Crew untuk bongkar alat.`, 'warn');
  }
  runCrewTask('TEARDOWN', onNotify, onStateChanged);
}

/**
 * Masuk ke Mode Cek Sound / Libur (Persiapan, tes box, ubah preset DLMS)
 */
export function enterCheckSoundMode(onNotify, onStateChanged) {
  state.activeJob = null;
  state.mode = 'CHECK_SOUND';
  state.venue = { id: 'outdoor_field', label: 'LAPANGAN CEK SOUND', acoustic: 'outdoor' };
  state.timeOfDay = 'MALAM';
  state.lightingActive = false; // Saat cek sound sendiri tanpa tim lighting event
  state.crowd.current = 0;
  state.crowd.target = 0;

  if (onNotify) {
    onNotify('Mode Cek Sound (Libur) aktif. Silakan tes box, power, dan preset DLMS.', 'info');
  }
  if (onStateChanged) onStateChanged();
}

/**
 * Maju ke Hari Berikutnya (Siklus Hari & Minggu + Update Tawaran Job Baru)
 */
export function advanceDay(onNotify, onStateChanged) {
  state.day += 1;
  if (state.day > 7) {
    state.day = 1;
    state.week += 1;
  }
  savePersistedState();

  // Jika sedang dalam event, anggap event sebelumnya selesai
  if (state.activeJob) {
    state.activeJob = null;
    state.mode = 'CHECK_SOUND';
    state.crowd.current = 0;
    state.crowd.target = 0;
  }

  generateAvailableJobs(4);
  if (onNotify) {
    onNotify(`Masuk Minggu ${state.week} • Hari ${state.day}. Jadwal tawaran penyewa diperbarui.`, 'info');
  }
  if (onStateChanged) onStateChanged();
}

/**
 * Update kedatangan penonton secara bertahap saat event berlangsung
 */
export function updateCrowdSimulation(dt) {
  if (state.mode !== 'EVENT' || !state.activeJob) return;
  if (state.crowd.current >= state.crowd.target) return;

  // Penonton lebih cepat berdatangan jika rig sudah terpasang & audio menyala
  const audioBoost = state.audioPowerOn && state.isPlaying ? 2.4 : 0.7;
  const ratePerSec = Math.max(2, state.crowd.target * 0.025) * audioBoost;

  crowdAccumulator += ratePerSec * dt;
  if (crowdAccumulator >= 1) {
    const add = Math.floor(crowdAccumulator);
    crowdAccumulator -= add;
    state.crowd.current = Math.min(state.crowd.target, state.crowd.current + add);
  }
}

/**
 * Sistem Perintah Crew Sound System (LOADING, CHECKING, TEARDOWN)
 */
export function runCrewTask(taskType, onNotify, onStateChanged) {
  if (crewInterval) {
    clearInterval(crewInterval);
    crewInterval = null;
  }

  // Hitung total box untuk menentukan kecepatan kerja crew secara realistis
  const totalBoxes =
    state.wings.left.lineArray +
    state.wings.left.lowpack +
    state.wings.left.subwoofer +
    state.wings.right.lineArray +
    state.wings.right.lowpack +
    state.wings.right.subwoofer;

  const stepIncrement = Math.max(4, Math.min(14, Math.round(38 / Math.max(4, totalBoxes * 0.5))));

  state.crew.status = taskType;
  state.crew.progress = 0;

  if (taskType === 'LOADING') {
    state.crew.statusText = 'Crew sedang loading, mengangkat box & merangkai kabel power...';
    if (onNotify) onNotify('Perintah diterima: Crew mulai loading & pemasangan rig.', 'info');
  } else if (taskType === 'CHECKING') {
    state.crew.statusText = 'Crew mengecek fase speaker, kabel Speakon & jalur XLR FOH...';
    if (onNotify) onNotify('Crew melakukan pengecekan kabel, fase, dan power sayap L/R.', 'info');
  } else if (taskType === 'TEARDOWN') {
    state.crew.statusText = 'Crew membongkar Line Array, Subwoofer & mengemas rak power...';
    if (onNotify) onNotify('Crew mulai membongkar peralatan ke armada.', 'warn');
  }

  if (onStateChanged) onStateChanged();

  crewInterval = setInterval(() => {
    state.crew.progress = Math.min(100, state.crew.progress + stepIncrement);

    if (state.crew.progress >= 100) {
      clearInterval(crewInterval);
      crewInterval = null;
      state.crew.status = 'STANDBY';

      if (taskType === 'LOADING') {
        state.crew.rigInstalled = true;
        state.crew.statusText = 'Pemasangan selesai! Semua sayap L/R siap dinyalakan dari FOH.';
        if (onNotify) onNotify('Loading selesai! Sound system siap dinyalakan.', 'ok');
      } else if (taskType === 'CHECKING') {
        state.crew.statusText = 'Cek fisik aman: Kabel Speakon kencang & fase L/R normal.';
        // Bonus: bantu dinginkan suhu & reset protect power amp
        ['left', 'right'].forEach(w => {
          state.wings[w].amps.forEach(a => {
            a.protect = false;
            a.heat = Math.max(28, a.heat - 20);
          });
        });
        if (onNotify) onNotify('Cek kabel selesai. Jalur aman & power protect telah di-reset.', 'ok');
      } else if (taskType === 'TEARDOWN') {
        state.crew.rigInstalled = false;
        state.crew.statusText = 'Alat sudah dibongkar. Klik LOADING & PASANG untuk setup ulang.';
        if (onNotify) onNotify('Pembongkaran selesai. Rig dalam posisi tidak terpasang.', 'info');
      }
    }

    if (onStateChanged) onStateChanged();
  }, 220);
}
