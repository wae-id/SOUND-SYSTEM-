/* =========================================================
   KEONZA AUDIO — CENTRAL STATE & LOAD DISTRIBUTION ENGINE
   ========================================================= */

import {
  STORAGE_KEY,
  BOX_CATALOG,
  AMP_CATALOG,
  MIXER_CATALOG,
  DLMS_CATALOG,
  DLMS_PRESETS
} from './config.js';

function createInitialWing() {
  return {
    lineArray: 2,
    lowpack: 2,
    subwoofer: 2,
    ampCount: 3,
    amps: []
  };
}

export const state = {
  brandName: 'KEONZA AUDIO',
  audioPowerOn: false,
  isPlaying: false,
  isLooping: true,
  activeTrackKey: 'dangdut_check',
  customFileName: null,
  acousticOverride: 'auto', // 'auto' | 'outdoor' | 'indoor' | 'dry'

  // Waktu, Lokasi & Mode
  week: 1,
  day: 1,
  mode: 'CHECK_SOUND', // 'CHECK_SOUND' | 'EVENT'
  venue: { id: 'outdoor_field', label: 'LAPANGAN TERBUKA', acoustic: 'outdoor' },
  timeOfDay: 'MALAM', // 'PAGI' | 'SIANG' | 'MALAM'
  lightingActive: true,

  // Panggung
  stageSize: 'medium', // 'small' | 'medium' | 'large'
  stageTheme: 'dangdut', // 'dangdut' | 'rock' | 'jazz' | 'formal'

  // Model Alat yang Dipilih
  models: {
    lineArray: 'la_d12',
    lowpack: 'lp_d15',
    subwoofer: 'sub_18_cla',
    amp: 'amp_h_2ch',
    mixer: 'mix_32',
    dlms: 'dlms_4800'
  },

  // Konfigurasi Box & Power Sayap Kiri / Kanan
  wings: {
    left: createInitialWing(),
    right: createInitialWing()
  },
  editWingTarget: 'both',
  syncAmpsLR: true,

  // Mixer FOH (Tenda Operator)
  mixer: {
    linkLR: true,
    inputGain: 100,   // 0..150
    musicFader: 85,   // 0..120
    subPunch: 50,     // 0..100
    subSend: 85,      // 0..120
    masterL: 80,      // 0..120
    masterR: 80,      // 0..120
    muteMusic: false,
    muteSubSend: false,
    muteL: false,
    muteR: false,
    signalActive: false,
    clipping: false
  },

  // DLMS 4-Way Crossover & Graphic EQ (Tenda Operator)
  dlms: {
    preset: 'flat',
    subGain: 0,
    subLpf: 95,
    subMute: false,
    lowGain: 0,
    lowFreq: 180,
    lowMute: false,
    midGain: 0,
    midFreq: 1200,
    midMute: false,
    highGain: 0,
    highHpf: 3500,
    highMute: false,
    eq: { 60: 0, 250: 0, 1000: 0, 4000: 0, 12000: 0 }
  },

  // Crew Sound System
  crew: {
    count: 4,
    status: 'STANDBY', // 'STANDBY' | 'LOADING' | 'CHECKING' | 'TEARDOWN'
    statusText: 'Crew siap. Peralatan terpasang & siap Cek Sound.',
    progress: 100,
    rigInstalled: true
  },

  // Event / Job & Penonton
  activeJob: null,
  availableJobs: [],
  crowd: {
    current: 0,
    target: 0
  },

  // Telemetri Real-Time dari Audio Engine
  telemetry: {
    splDb: 0,
    masterLevelL: 0,
    masterLevelR: 0,
    subEnergy: 0,
    midEnergy: 0,
    highEnergy: 0
  }
};

export function getBoxSpec(category) {
  const list = BOX_CATALOG[category];
  return list.find(item => item.id === state.models[category]) || list[0];
}

export function getAmpSpec() {
  return AMP_CATALOG.find(item => item.id === state.models.amp) || AMP_CATALOG[0];
}

export function getMixerSpec() {
  return MIXER_CATALOG.find(item => item.id === state.models.mixer) || MIXER_CATALOG[0];
}

export function getDlmsSpec() {
  return DLMS_CATALOG.find(item => item.id === state.models.dlms) || DLMS_CATALOG[0];
}

/**
 * Membangun ulang daftar Power Amplifier pada satu sayap (L atau R)
 * dan mendistribusikan beban box secara realistis (SUB -> LOWPACK -> LINE ARRAY).
 */
export function rebuildWingAmps(wingKey) {
  const wing = state.wings[wingKey];
  const prevAmps = wing.amps || [];
  const ampSpec = getAmpSpec();
  const count = Math.max(1, Math.min(8, wing.ampCount));
  wing.ampCount = count;

  const newAmps = [];
  for (let i = 0; i < count; i++) {
    const old = prevAmps[i];
    newAmps.push({
      id: `${wingKey}_${i}`,
      wing: wingKey,
      index: i,
      assign: 'FULLRANGE',
      volume: old ? old.volume : 78,
      meter: 0,
      clip: false,
      protect: old ? old.protect : false,
      heat: old ? old.heat : 28,
      loadBoxes: 0,
      loadWatts: 0,
      loadOhms: 8,
      overloadRatio: 0
    });
  }

  // Distribusi peran Power Amplifier berdasarkan jumlah unit power
  const subSpec = getBoxSpec('subwoofer');
  const lpSpec = getBoxSpec('lowpack');
  const laSpec = getBoxSpec('lineArray');

  const boxPools = [
    { role: 'SUB', count: wing.subwoofer, watt: subSpec.watt, ohm: subSpec.ohm },
    { role: 'LOWPACK', count: wing.lowpack, watt: lpSpec.watt, ohm: lpSpec.ohm },
    { role: 'LINE ARRAY', count: wing.lineArray, watt: laSpec.watt, ohm: laSpec.ohm }
  ].filter(p => p.count > 0);

  if (count === 1) {
    // 1 Power menanggung semua box pada sayap ini (beban sangat berat jika box banyak)
    const totalBoxes = wing.subwoofer + wing.lowpack + wing.lineArray;
    const totalWatts =
      wing.subwoofer * subSpec.watt +
      wing.lowpack * lpSpec.watt +
      wing.lineArray * laSpec.watt;
    newAmps[0].assign = 'FULLRANGE';
    newAmps[0].loadBoxes = totalBoxes;
    newAmps[0].loadWatts = totalWatts;
  } else if (count === 2) {
    // Power 1 untuk Sub, Power 2 untuk Lowpack + Line Array
    newAmps[0].assign = 'SUB';
    newAmps[0].loadBoxes = wing.subwoofer;
    newAmps[0].loadWatts = wing.subwoofer * subSpec.watt;

    newAmps[1].assign = 'MID-HIGH';
    newAmps[1].loadBoxes = wing.lowpack + wing.lineArray;
    newAmps[1].loadWatts = wing.lowpack * lpSpec.watt + wing.lineArray * laSpec.watt;
  } else {
    // 3 atau lebih Power: Pembagian proporsional khusus SUB, LOWPACK, LINE ARRAY
    const roleTargets = [];
    // Pastikan tiap kategori aktif minimal dapat 1 power
    if (wing.subwoofer > 0) roleTargets.push('SUB');
    if (wing.lowpack > 0) roleTargets.push('LOWPACK');
    if (wing.lineArray > 0) roleTargets.push('LINE ARRAY');

    // Jika masih ada sisa slot power, tambahkan ke kategori dengan beban box terbanyak
    while (roleTargets.length < count) {
      const subAssigned = roleTargets.filter(r => r === 'SUB').length || 1;
      const lpAssigned = roleTargets.filter(r => r === 'LOWPACK').length || 1;
      const laAssigned = roleTargets.filter(r => r === 'LINE ARRAY').length || 1;

      const scores = [
        { role: 'SUB', score: wing.subwoofer / subAssigned },
        { role: 'LOWPACK', score: wing.lowpack / lpAssigned },
        { role: 'LINE ARRAY', score: wing.lineArray / laAssigned }
      ].sort((a, b) => b.score - a.score);

      roleTargets.push(scores[0].score > 0 ? scores[0].role : 'STANDBY');
    }

    // Hitung berapa power per kategori
    const countsByRole = { SUB: 0, LOWPACK: 0, 'LINE ARRAY': 0 };
    roleTargets.forEach(r => {
      if (countsByRole[r] !== undefined) countsByRole[r]++;
    });

    newAmps.forEach((amp, idx) => {
      const role = roleTargets[idx] || 'STANDBY';
      amp.assign = role;
      const pool = boxPools.find(p => p.role === role);
      if (pool && countsByRole[role] > 0) {
        const perAmp = pool.count / countsByRole[role];
        amp.loadBoxes = Number(perAmp.toFixed(1));
        amp.loadWatts = Math.round(perAmp * pool.watt);
      } else {
        amp.loadBoxes = 0;
        amp.loadWatts = 0;
      }
    });
  }

  // Hitung Impedansi Paralel (Ohm) & Rasio Beban Terhadap Kapasitas Power
  newAmps.forEach(amp => {
    if (amp.loadBoxes <= 0) {
      amp.loadOhms = 0;
      amp.overloadRatio = 0;
    } else {
      const parallelPerChannel = Math.max(1, amp.loadBoxes / 2);
      amp.loadOhms = Number((8 / parallelPerChannel).toFixed(1));
      const boxRatio = amp.loadBoxes / ampSpec.idealBoxes;
      const wattRatio = amp.loadWatts / ampSpec.wattPerUnit;
      amp.overloadRatio = Math.max(boxRatio, wattRatio);
    }
  });

  wing.amps = newAmps;
}

export function rebuildAllAmps() {
  rebuildWingAmps('left');
  rebuildWingAmps('right');
}

/**
 * Evaluasi kecocokan jumlah Power Amp vs Total Box
 */
export function evaluateRigLoad() {
  const ampSpec = getAmpSpec();
  const left = state.wings.left;
  const right = state.wings.right;

  const leftBoxes = left.lineArray + left.lowpack + left.subwoofer;
  const rightBoxes = right.lineArray + right.lowpack + right.subwoofer;
  const maxRatio = Math.max(
    leftBoxes / (left.ampCount * ampSpec.idealBoxes),
    rightBoxes / (right.ampCount * ampSpec.idealBoxes)
  );

  const recommendedLeft = Math.max(1, Math.ceil(leftBoxes / ampSpec.idealBoxes));
  const recommendedRight = Math.max(1, Math.ceil(rightBoxes / ampSpec.idealBoxes));

  if (leftBoxes === 0 && rightBoxes === 0) {
    return {
      level: 'warn',
      text: 'BELUM ADA BOX TERPASANG. Tambahkan minimal Sub/Line Array.'
    };
  }
  if (maxRatio > 1.45) {
    return {
      level: 'danger',
      text: `OVERLOAD BERAT! Impedansi turun tajam (<2.5Ω). Power cepat CLIP/PROTECT. Saran: min ${Math.max(recommendedLeft, recommendedRight)} power/sayap.`
    };
  }
  if (maxRatio > 1.05) {
    return {
      level: 'warn',
      text: `BEBAN PADAT (${leftBoxes} box / ${left.ampCount} power). Masih jalan, tapi hati-hati menaikkan volume di atas 80%.`
    };
  }
  return {
    level: 'ok',
    text: `BEBAN IDEAL (${ampSpec.shortName}): 1 Power tangani ≤${ampSpec.idealBoxes} Box (4-8Ω). Headroom aman & adem.`
  };
}

export function applyDlmsPreset(presetKey) {
  const p = DLMS_PRESETS[presetKey] || DLMS_PRESETS.flat;
  state.dlms.preset = presetKey;
  state.dlms.subGain = p.subGain;
  state.dlms.subLpf = p.subLpf;
  state.dlms.lowGain = p.lowGain;
  state.dlms.lowFreq = p.lowFreq;
  state.dlms.midGain = p.midGain;
  state.dlms.midFreq = p.midFreq;
  state.dlms.highGain = p.highGain;
  state.dlms.highHpf = p.highHpf;
  state.dlms.eq = { ...p.eq };
}

export function loadPersistedState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved.brandName && typeof saved.brandName === 'string') {
      state.brandName = saved.brandName.slice(0, 24);
    }
    if (saved.week) state.week = saved.week;
    if (saved.day) state.day = saved.day;
  } catch {
    // Abaikan jika storage tidak tersedia
  }
}

export function savePersistedState() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        brandName: state.brandName,
        week: state.week,
        day: state.day
      })
    );
  } catch {
    // Abaikan jika storage penuh/diblokir
  }
}

// Inisialisasi awal distribusi Power Amp saat modul dimuat
loadPersistedState();
rebuildAllAmps();
