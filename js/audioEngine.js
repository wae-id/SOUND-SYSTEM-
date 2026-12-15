/* =========================================================
   KEONZA AUDIO — REALISTIC PA SOUND SYSTEM AUDIO ENGINE
   Web Audio API: Dual Wing L/R • 4-Way Crossover • Acoustic IR
   Box Coupling Physics • Amp Clipping & Thermal Protect
   ========================================================= */

import { BUILTIN_TRACKS } from './config.js';
import {
  state,
  getBoxSpec,
  getAmpSpec,
  getMixerSpec,
  getDlmsSpec
} from './state.js';

function dbToGain(db) {
  return Math.pow(10, db / 20);
}

function faderToGain(val) {
  // Skala fader 0..120 (80 = 0 dB unity, 120 = +8 dB boost)
  if (val <= 0) return 0;
  if (val <= 80) {
    return Math.pow(val / 80, 1.8);
  }
  const boostDb = ((val - 80) / 40) * 8;
  return dbToGain(boostDb);
}

function createDistortionCurve(amount = 0) {
  const samples = 1024;
  const curve = new Float32Array(samples);
  const k = amount * 60;
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    if (k <= 0.01) {
      curve[i] = x;
    } else {
      curve[i] = ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
    }
  }
  return curve;
}

class SoundSystemAudioEngine {
  constructor() {
    this.ctx = null;
    this.initialized = false;

    // Sumber Audio File Eksternal (MP3/WAV)
    this.audioEl = null;
    this.mediaSource = null;
    this.customObjectUrl = null;

    // Sumber Audio Simulasi Bawaan (Live Synthesizer)
    this.synthBus = null;
    this.synthTimer = null;
    this.synthStep = 0;
    this.noiseNode = null;
    this.sweepOsc = null;
    this.sweepGain = null;

    // Mixer & Master EQ Nodes
    this.inputTrimGain = null;
    this.musicFaderGain = null;
    this.subPunchFilter = null;
    this.geqNodes = {};

    // Dual Wing Chains (Left & Right)
    this.wings = { left: null, right: null };

    // Acoustic Space (Headset PA Simulation)
    this.dryGain = null;
    this.wetGain = null;
    this.convolver = null;
    this.irBuffers = {};
    this.currentAcousticMode = null;

    // Safety Limiter Output Headset (agar tidak merusak telinga/speaker HP)
    this.headsetLimiter = null;
    this.finalOutGain = null;

    // Callback notifikasi ke UI (misal saat power PROTECT)
    this.onProtectTrip = null;
    this.lastTelemetryTime = performance.now();
  }

  async init() {
    if (this.initialized) {
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AudioCtx();

    // 1. Setup Input Bus (Custom File + Built-in Live Synth)
    this.audioEl = new Audio();
    this.audioEl.crossOrigin = 'anonymous';
    this.audioEl.loop = state.isLooping;

    this.mediaSource = this.ctx.createMediaElementSource(this.audioEl);
    this.synthBus = this.ctx.createGain();
    this.synthBus.gain.value = 0.9;

    this.inputTrimGain = this.ctx.createGain();
    this.musicFaderGain = this.ctx.createGain();

    this.mediaSource.connect(this.inputTrimGain);
    this.synthBus.connect(this.inputTrimGain);
    this.inputTrimGain.connect(this.musicFaderGain);

    // 2. Sub Punch Filter & 5-Band Master Graphic EQ (Tenda Operator)
    this.subPunchFilter = this.ctx.createBiquadFilter();
    this.subPunchFilter.type = 'peaking';
    this.subPunchFilter.frequency.value = 68;
    this.subPunchFilter.Q.value = 1.2;

    const eqFreqs = [60, 250, 1000, 4000, 12000];
    let prevNode = this.musicFaderGain;
    prevNode.connect(this.subPunchFilter);
    prevNode = this.subPunchFilter;

    eqFreqs.forEach((freq, idx) => {
      const f = this.ctx.createBiquadFilter();
      f.type = idx === 0 ? 'lowshelf' : idx === eqFreqs.length - 1 ? 'highshelf' : 'peaking';
      f.frequency.value = freq;
      f.Q.value = 1.1;
      f.gain.value = 0;
      prevNode.connect(f);
      prevNode = f;
      this.geqNodes[freq] = f;
    });

    // Split ke Stereo Kiri & Kanan (Sayap L & Sayap R)
    const splitter = this.ctx.createChannelSplitter(2);
    prevNode.connect(splitter);

    // 3. Buat Rantai 4-Way Crossover + Power Amp Distortion untuk Sayap L & R
    this.wings.left = this._createWingChain(-0.78);
    this.wings.right = this._createWingChain(0.78);

    splitter.connect(this.wings.left.input, 0);
    splitter.connect(this.wings.right.input, 1);

    // 4. PA Distance & Acoustic Environment (Reverb Lapangan vs Gedung untuk Headset)
    const paSumBus = this.ctx.createGain();
    paSumBus.gain.value = 0.92;
    this.wings.left.panner.connect(paSumBus);
    this.wings.right.panner.connect(paSumBus);

    // Air Absorption (Jarak Tenda Operator ke Panggung ~25m sedikit melembutkan ultra-high)
    this.airFilter = this.ctx.createBiquadFilter();
    this.airFilter.type = 'lowshelf';
    this.airFilter.frequency.value = 110;
    this.airFilter.gain.value = 1.5;

    this.airHighCut = this.ctx.createBiquadFilter();
    this.airHighCut.type = 'lowpass';
    this.airHighCut.frequency.value = 16500;

    paSumBus.connect(this.airFilter);
    this.airFilter.connect(this.airHighCut);

    this.dryGain = this.ctx.createGain();
    this.wetGain = this.ctx.createGain();
    this.convolver = this.ctx.createConvolver();

    this._generateImpulseResponses();

    this.airHighCut.connect(this.dryGain);
    this.airHighCut.connect(this.convolver);
    this.convolver.connect(this.wetGain);

    // 5. Final Protection Limiter (Headset Safety)
    this.headsetLimiter = this.ctx.createDynamicsCompressor();
    this.headsetLimiter.threshold.value = -3.0;
    this.headsetLimiter.knee.value = 6;
    this.headsetLimiter.ratio.value = 14;
    this.headsetLimiter.attack.value = 0.002;
    this.headsetLimiter.release.value = 0.12;

    this.finalOutGain = this.ctx.createGain();
    this.finalOutGain.gain.value = 0;

    this.dryGain.connect(this.headsetLimiter);
    this.wetGain.connect(this.headsetLimiter);
    this.headsetLimiter.connect(this.finalOutGain);
    this.finalOutGain.connect(this.ctx.destination);

    this.initialized = true;
    this.syncParameters();
  }

  _createWingChain(panValue) {
    const ctx = this.ctx;
    const input = ctx.createGain();
    const masterFader = ctx.createGain();
    input.connect(masterFader);

    // --- BAND 1: SUBWOOFER (LPF + Box Resonance) ---
    const subLpf1 = ctx.createBiquadFilter();
    subLpf1.type = 'lowpass';
    subLpf1.frequency.value = 95;
    subLpf1.Q.value = 0.85;

    const subRes = ctx.createBiquadFilter();
    subRes.type = 'peaking';
    subRes.frequency.value = 48;
    subRes.Q.value = 1.8;
    subRes.gain.value = 3;

    const subGain = ctx.createGain();
    const subShaper = ctx.createWaveShaper();
    subShaper.curve = createDistortionCurve(0);
    subShaper.oversample = '2x';

    masterFader.connect(subLpf1);
    subLpf1.connect(subRes);
    subRes.connect(subGain);
    subGain.connect(subShaper);

    // --- BAND 2: LOWPACK (Bandpass 95Hz - 350Hz) ---
    const lowHpf = ctx.createBiquadFilter();
    lowHpf.type = 'highpass';
    lowHpf.frequency.value = 92;

    const lowLpf = ctx.createBiquadFilter();
    lowLpf.type = 'lowpass';
    lowLpf.frequency.value = 360;

    const lowPeak = ctx.createBiquadFilter();
    lowPeak.type = 'peaking';
    lowPeak.frequency.value = 180;
    lowPeak.Q.value = 1.1;
    lowPeak.gain.value = 1.5;

    const lowGain = ctx.createGain();
    const lowShaper = ctx.createWaveShaper();
    lowShaper.curve = createDistortionCurve(0);

    masterFader.connect(lowHpf);
    lowHpf.connect(lowLpf);
    lowLpf.connect(lowPeak);
    lowPeak.connect(lowGain);
    lowGain.connect(lowShaper);

    // --- BAND 3: MID LINE ARRAY (350Hz - 3.5kHz) ---
    const midHpf = ctx.createBiquadFilter();
    midHpf.type = 'highpass';
    midHpf.frequency.value = 340;

    const midLpf = ctx.createBiquadFilter();
    midLpf.type = 'lowpass';
    midLpf.frequency.value = 3500;

    const midPeak = ctx.createBiquadFilter();
    midPeak.type = 'peaking';
    midPeak.frequency.value = 1200;
    midPeak.Q.value = 0.9;
    midPeak.gain.value = 0;

    const midGain = ctx.createGain();
    const midShaper = ctx.createWaveShaper();
    midShaper.curve = createDistortionCurve(0);

    masterFader.connect(midHpf);
    midHpf.connect(midLpf);
    midLpf.connect(midPeak);
    midPeak.connect(midGain);
    midGain.connect(midShaper);

    // --- BAND 4: HIGH TWEETER LINE ARRAY (> 3.5kHz) ---
    const highHpf = ctx.createBiquadFilter();
    highHpf.type = 'highpass';
    highHpf.frequency.value = 3500;
    highHpf.Q.value = 0.7;

    const highGain = ctx.createGain();
    const highShaper = ctx.createWaveShaper();
    highShaper.curve = createDistortionCurve(0);

    masterFader.connect(highHpf);
    highHpf.connect(highGain);
    highGain.connect(highShaper);

    // Summing Wing Output + Analyser
    const wingSum = ctx.createGain();
    subShaper.connect(wingSum);
    lowShaper.connect(wingSum);
    midShaper.connect(wingSum);
    highShaper.connect(wingSum);

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.75;
    wingSum.connect(analyser);

    const panner = ctx.createStereoPanner();
    panner.pan.value = panValue;
    analyser.connect(panner);

    return {
      input,
      masterFader,
      subLpf1,
      subRes,
      subGain,
      subShaper,
      lowHpf,
      lowLpf,
      lowPeak,
      lowGain,
      lowShaper,
      midHpf,
      midLpf,
      midPeak,
      midGain,
      midShaper,
      highHpf,
      highGain,
      highShaper,
      wingSum,
      analyser,
      panner,
      freqData: new Uint8Array(analyser.frequencyBinCount),
      timeData: new Uint8Array(analyser.frequencyBinCount),
      clipAmount: { sub: 0, low: 0, mid: 0, high: 0 }
    };
  }

  /**
   * Membuat Impulse Response akustik nyata untuk headset:
   * - outdoor: Open-air field reflection + slapback ringan (karakter lapangan Indonesia)
   * - indoor: Gedung serbaguna / ballroom dengan gema ruang & low-mid build-up
   */
  _generateImpulseResponses() {
    const rate = this.ctx.sampleRate;

    // 1. Outdoor Lapangan (0.85 detik, pantulan jarak jauh & decay cepat)
    const outLen = Math.floor(rate * 0.85);
    const outBuf = this.ctx.createBuffer(2, outLen, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = outBuf.getChannelData(ch);
      for (let i = 0; i < outLen; i++) {
        const t = i / rate;
        let env = Math.exp(-t * 6.5) * 0.35;
        // Pantulan ringan dari gedung/pohon sekitar lapangan di 90ms & 180ms
        if (Math.abs(t - 0.095) < 0.008 || Math.abs(t - 0.185) < 0.01) {
          env += 0.22 * Math.exp(-t * 4);
        }
        // Filter sederhana agar pantulan lebih hangat
        const noise = (Math.random() * 2 - 1) * env;
        data[i] = i > 0 ? data[i - 1] * 0.45 + noise * 0.55 : noise;
      }
    }
    this.irBuffers.outdoor = outBuf;

    // 2. Indoor Gedung (1.85 detik, gema ruang lebih tebal)
    const inLen = Math.floor(rate * 1.85);
    const inBuf = this.ctx.createBuffer(2, inLen, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = inBuf.getChannelData(ch);
      for (let i = 0; i < inLen; i++) {
        const t = i / rate;
        const env = Math.exp(-t * 2.4) * 0.6;
        const early = t < 0.06 ? 0.35 : 0;
        const noise = (Math.random() * 2 - 1) * (env + early * Math.exp(-t * 14));
        data[i] = i > 0 ? data[i - 1] * 0.62 + noise * 0.38 : noise;
      }
    }
    this.irBuffers.indoor = inBuf;
  }

  _updateAcousticMode() {
    if (!this.initialized) return;
    const mode =
      state.acousticOverride === 'auto'
        ? state.venue.acoustic
        : state.acousticOverride;

    if (mode === this.currentAcousticMode) return;
    this.currentAcousticMode = mode;

    const now = this.ctx.currentTime;
    if (mode === 'dry') {
      this.dryGain.gain.setTargetAtTime(1.0, now, 0.05);
      this.wetGain.gain.setTargetAtTime(0.0, now, 0.05);
      this.airHighCut.frequency.setTargetAtTime(20000, now, 0.05);
    } else if (mode === 'indoor') {
      this.convolver.buffer = this.irBuffers.indoor;
      this.dryGain.gain.setTargetAtTime(0.84, now, 0.05);
      this.wetGain.gain.setTargetAtTime(0.42, now, 0.05);
      this.airHighCut.frequency.setTargetAtTime(14500, now, 0.05);
    } else {
      // outdoor
      this.convolver.buffer = this.irBuffers.outdoor;
      this.dryGain.gain.setTargetAtTime(0.92, now, 0.05);
      this.wetGain.gain.setTargetAtTime(0.24, now, 0.05);
      this.airHighCut.frequency.setTargetAtTime(16000, now, 0.05);
    }
  }

  /**
   * Menghitung faktor kekuatan akustik berdasarkan jumlah box fisik terpasang.
   * 0 Box = 0 (mati), 1 Box = tipis, 2-8 Box = coupling SPL & body naik drastis secara logaritmis.
   */
  _calcBoxAcousticFactor(count, modelGain) {
    if (!state.crew.rigInstalled || count <= 0) return 0;
    // 1 box = ~0.48, 2 box = ~0.78, 4 box = ~1.12, 8 box = ~1.52
    const coupling = 0.48 + Math.log2(count) * 0.34;
    return coupling * modelGain;
  }

  /**
   * Mengambil faktor gain Power Amp yang bertanggung jawab atas band tertentu di satu sayap.
   * Jika semua power yang mengurus band itu PROTECT, suara band tsb langsung mati!
   */
  _getWingBandAmpFactor(wingKey, bandRole) {
    const amps = state.wings[wingKey].amps;
    if (!amps || amps.length === 0) return 0;

    // Cari amp yang mengurus bandRole ini
    const matching = amps.filter(a => {
      if (a.assign === bandRole) return true;
      if (a.assign === 'FULLRANGE') return true;
      if (a.assign === 'MID-HIGH' && (bandRole === 'LOWPACK' || bandRole === 'LINE ARRAY')) {
        return true;
      }
      return false;
    });

    if (matching.length === 0) return 0;

    let activeGainSum = 0;
    matching.forEach(a => {
      if (!a.protect) {
        // Skala volume power 0..100 -> kurva audio realistis
        activeGainSum += Math.pow(a.volume / 80, 1.45);
      }
    });

    const ampSpec = getAmpSpec();
    const headroomFactor = dbToGain(ampSpec.headroomDb * 0.35);
    return (activeGainSum / matching.length) * headroomFactor;
  }

  syncParameters() {
    if (!this.initialized) return;
    const now = this.ctx.currentTime;

    this._updateAcousticMode();

    // Master Power ON/OFF
    const masterOut = state.audioPowerOn && state.crew.rigInstalled ? 0.92 : 0;
    this.finalOutGain.gain.setTargetAtTime(masterOut, now, 0.04);

    // Mixer Input Trim & Music Fader
    const trimLinear = state.mixer.inputGain / 100;
    this.inputTrimGain.gain.setTargetAtTime(trimLinear, now, 0.03);

    const musicLinear = state.mixer.muteMusic ? 0 : faderToGain(state.mixer.musicFader);
    this.musicFaderGain.gain.setTargetAtTime(musicLinear, now, 0.03);

    // Sub Punch (Aux Sub character)
    const punchDb = ((state.mixer.subPunch - 50) / 50) * 6;
    this.subPunchFilter.gain.setTargetAtTime(punchDb, now, 0.04);

    // Graphic EQ 5-Band
    Object.keys(this.geqNodes).forEach(freq => {
      const val = state.dlms.eq[freq] || 0;
      this.geqNodes[freq].gain.setTargetAtTime(val, now, 0.03);
    });

    // Update Kedua Sayap (Left & Right)
    this._syncWing('left');
    this._syncWing('right');
  }

  _syncWing(wingKey) {
    const now = this.ctx.currentTime;
    const chain = this.wings[wingKey];
    const wing = state.wings[wingKey];
    const dlms = state.dlms;
    const dlmsSpec = getDlmsSpec();
    const subSpec = getBoxSpec('subwoofer');
    const lpSpec = getBoxSpec('lowpack');
    const laSpec = getBoxSpec('lineArray');

    // Master Fader L/R
    const isMuted = wingKey === 'left' ? state.mixer.muteL : state.mixer.muteR;
    const faderVal = wingKey === 'left' ? state.mixer.masterL : state.mixer.masterR;
    const masterGain = isMuted ? 0 : faderToGain(faderVal);
    chain.masterFader.gain.setTargetAtTime(masterGain, now, 0.03);

    // Crossover Frequency Cuts
    chain.subLpf1.frequency.setTargetAtTime(dlms.subLpf, now, 0.03);
    chain.subRes.frequency.setTargetAtTime(subSpec.subFreq, now, 0.05);
    // Semakin banyak box subwoofer, semakin dalam resonansi sub bass di dada/headset
    const subResGain = wing.subwoofer > 0 ? Math.min(7.5, 1.5 + wing.subwoofer * 0.85) : 0;
    chain.subRes.gain.setTargetAtTime(subResGain, now, 0.05);

    chain.lowHpf.frequency.setTargetAtTime(Math.max(70, dlms.subLpf - 5), now, 0.03);
    chain.lowPeak.frequency.setTargetAtTime(dlms.lowFreq, now, 0.03);
    chain.midPeak.frequency.setTargetAtTime(dlms.midFreq, now, 0.03);
    chain.midLpf.frequency.setTargetAtTime(dlms.highHpf, now, 0.03);
    chain.highHpf.frequency.setTargetAtTime(dlms.highHpf, now, 0.03);

    // Hitung Gain Akhir per Band = DLMS Gain * Box Acoustic Factor * Power Amp Factor
    const auxSubLinear = state.mixer.muteSubSend ? 0 : faderToGain(state.mixer.subSend);

    const subAmpF = this._getWingBandAmpFactor(wingKey, 'SUB');
    const lpAmpF = this._getWingBandAmpFactor(wingKey, 'LOWPACK');
    const laAmpF = this._getWingBandAmpFactor(wingKey, 'LINE ARRAY');

    const subBoxF = this._calcBoxAcousticFactor(wing.subwoofer, subSpec.subGain);
    const lpBoxF = this._calcBoxAcousticFactor(wing.lowpack, lpSpec.lowGain);
    const midBoxF = this._calcBoxAcousticFactor(wing.lineArray, laSpec.midGain);
    const highBoxF = this._calcBoxAcousticFactor(wing.lineArray, laSpec.highGain);

    const subTotal = dlms.subMute ? 0 : dbToGain(dlms.subGain) * auxSubLinear * subBoxF * subAmpF * 1.15;
    const lowTotal = dlms.lowMute ? 0 : dbToGain(dlms.lowGain) * lpBoxF * lpAmpF * 0.95;
    const midTotal = dlms.midMute ? 0 : dbToGain(dlms.midGain) * midBoxF * laAmpF * 0.88 * dlmsSpec.clarity;
    const highTotal = dlms.highMute ? 0 : dbToGain(dlms.highGain) * highBoxF * laAmpF * 0.85 * dlmsSpec.clarity;

    chain.subGain.gain.setTargetAtTime(subTotal, now, 0.035);
    chain.lowGain.gain.setTargetAtTime(lowTotal, now, 0.035);
    chain.midGain.gain.setTargetAtTime(midTotal, now, 0.035);
    chain.highGain.gain.setTargetAtTime(highTotal, now, 0.035);
  }

  /* ================= PLAYBACK & CUSTOM FILE ================= */
  async loadCustomFile(file) {
    await this.init();
    this.stop();

    if (this.customObjectUrl) {
      URL.revokeObjectURL(this.customObjectUrl);
    }
    this.customObjectUrl = URL.createObjectURL(file);
    this.audioEl.src = this.customObjectUrl;
    this.audioEl.loop = state.isLooping;
    state.customFileName = file.name;
    state.activeTrackKey = 'custom';
  }

  selectBuiltinTrack(trackKey) {
    const wasPlaying = state.isPlaying;
    this.stop();
    state.activeTrackKey = trackKey;
    state.customFileName = null;
    if (wasPlaying) {
      this.play();
    }
  }

  setLoop(enabled) {
    state.isLooping = enabled;
    if (this.audioEl) {
      this.audioEl.loop = enabled;
    }
  }

  async play() {
    await this.init();
    if (!state.audioPowerOn) {
      state.audioPowerOn = true;
    }
    this.syncParameters();

    if (state.activeTrackKey === 'custom' && this.audioEl.src) {
      this._stopBuiltinSynth();
      try {
        await this.audioEl.play();
      } catch (e) {
        console.warn('Playback gagal:', e);
      }
    } else {
      if (this.audioEl) this.audioEl.pause();
      this._startBuiltinSynth(state.activeTrackKey);
    }
    state.isPlaying = true;
  }

  pause() {
    if (this.audioEl) this.audioEl.pause();
    this._stopBuiltinSynth();
    state.isPlaying = false;
  }

  stop() {
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.currentTime = 0;
    }
    this._stopBuiltinSynth();
    state.isPlaying = false;
  }

  seekCustom(percent) {
    if (
      state.activeTrackKey === 'custom' &&
      this.audioEl &&
      isFinite(this.audioEl.duration) &&
      this.audioEl.duration > 0
    ) {
      this.audioEl.currentTime = (percent / 100) * this.audioEl.duration;
    }
  }

  getPlaybackProgress() {
    if (state.activeTrackKey === 'custom' && this.audioEl && isFinite(this.audioEl.duration)) {
      const cur = this.audioEl.currentTime || 0;
      const dur = this.audioEl.duration || 1;
      return {
        percent: (cur / dur) * 100,
        timeStr: this._formatTime(cur)
      };
    }
    return {
      percent: state.isPlaying ? ((this.synthStep % 32) / 32) * 100 : 0,
      timeStr: state.isPlaying ? 'LIVE' : '00:00'
    };
  }

  _formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  /* ================= BUILT-IN LIVE STAGE SYNTHESIZER ================= */
  _stopBuiltinSynth() {
    if (this.synthTimer) {
      clearInterval(this.synthTimer);
      this.synthTimer = null;
    }
    if (this.noiseNode) {
      try { this.noiseNode.stop(); } catch {}
      this.noiseNode.disconnect();
      this.noiseNode = null;
    }
    if (this.sweepOsc) {
      try { this.sweepOsc.stop(); } catch {}
      this.sweepOsc.disconnect();
      this.sweepOsc = null;
    }
  }

  _startBuiltinSynth(trackKey) {
    this._stopBuiltinSynth();
    const track = BUILTIN_TRACKS[trackKey] || BUILTIN_TRACKS.dangdut_check;
    this.synthStep = 0;

    if (track.type === 'pink_noise') {
      this._startPinkNoise();
      return;
    }

    if (track.type === 'sub_test') {
      this._startSubSweep();
      return;
    }

    const stepMs = (60 / track.bpm / 4) * 1000;
    this.synthTimer = setInterval(() => {
      if (!state.isPlaying || !this.ctx) return;
      const t = this.ctx.currentTime + 0.02;
      const step = this.synthStep % 16;

      if (track.type === 'dangdut') {
        this._triggerDangdutStep(t, step);
      } else if (track.type === 'rock') {
        this._triggerRockStep(t, step);
      } else if (track.type === 'jazz') {
        this._triggerJazzStep(t, step);
      }
      this.synthStep++;
    }, stepMs);
  }

  _startPinkNoise() {
    const bufferSize = this.ctx.sampleRate * 3;
    const buffer = this.ctx.createBuffer(2, bufferSize, this.ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const output = buffer.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        output[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.07;
        b6 = white * 0.115926;
      }
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(this.synthBus);
    src.start();
    this.noiseNode = src;
  }

  _startSubSweep() {
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 45;
    g.gain.value = 0.65;
    osc.connect(g);
    g.connect(this.synthBus);
    osc.start();
    this.sweepOsc = osc;
    this.sweepGain = g;

    let phase = 0;
    this.synthTimer = setInterval(() => {
      if (!this.sweepOsc || !this.ctx) return;
      phase += 0.12;
      // Sapuan sub 38 Hz - 82 Hz + pulsa bass horeg
      const freq = 58 + Math.sin(phase) * 22;
      const pulse = 0.45 + 0.35 * Math.max(0, Math.sin(phase * 3));
      this.sweepOsc.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.04);
      this.sweepGain.gain.setTargetAtTime(pulse, this.ctx.currentTime, 0.03);
      this.synthStep++;
    }, 90);
  }

  // Pola Dangdut Koplo (Kick Sub Horeg + Ketipung Dut/Tak + Bass + Synth Suling/Lead)
  _triggerDangdutStep(t, step) {
    // Sub Kick (Horeg)
    if (step === 0 || step === 4 || step === 8 || step === 12 || step === 14) {
      this._playKick(t, 125, 42, 0.32, 0.92);
    }
    // Ketipung "Dut" (Low-Mid khas Kendang Koplo)
    if (step === 3 || step === 6 || step === 11 || step === 14) {
      this._playKendangDut(t, 165, 88, 0.16, 0.55);
    }
    // Ketipung "Tak" (Mid-High)
    if (step === 2 || step === 7 || step === 10 || step === 15) {
      this._playSnareOrTak(t, 1800, 0.08, 0.38);
    }
    // Hi-hat Tambourine
    if (step % 2 === 0) {
      this._playHiHat(t, step % 4 === 2 ? 0.25 : 0.14);
    }
    // Bassline Dangdut
    const bassNotes = [55, 0, 55, 65.4, 73.4, 0, 65.4, 55, 49, 0, 49, 55, 61.7, 0, 55, 49];
    if (bassNotes[step] > 0) {
      this._playBass(t, bassNotes[step], 0.18, 'triangle', 0.52);
    }
    // Melodi Keyboard Orkes
    const leadNotes = [440, 0, 523.25, 0, 587.3, 523.25, 493.8, 0, 392, 0, 440, 0, 493.8, 0, 440, 0];
    if (leadNotes[step] > 0) {
      this._playLead(t, leadNotes[step], 0.16, 'sawtooth', 0.16);
    }
  }

  // Pola Rock Stage Band (Punchy Kick + Snare Keras + Distorted Guitar Riff + Bass)
  _triggerRockStep(t, step) {
    if (step === 0 || step === 6 || step === 8 || step === 10) {
      this._playKick(t, 140, 50, 0.24, 0.85);
    }
    if (step === 4 || step === 12) {
      this._playSnareOrTak(t, 1100, 0.16, 0.55);
    }
    if (step % 2 === 0) {
      this._playHiHat(t, 0.22);
    }
    const riff = [82.4, 82.4, 0, 98, 110, 0, 98, 82.4, 73.4, 73.4, 0, 82.4, 98, 0, 110, 98];
    if (riff[step] > 0) {
      this._playBass(t, riff[step], 0.16, 'sawtooth', 0.42);
      this._playLead(t, riff[step] * 2, 0.15, 'sawtooth', 0.22);
    }
  }

  // Pola Jazz Acoustic (Warm Upright Bass + Ride Cymbal + Rhodes Chord)
  _triggerJazzStep(t, step) {
    if (step === 0 || step === 10) {
      this._playKick(t, 100, 52, 0.22, 0.55);
    }
    if (step === 0 || step === 4 || step === 7 || step === 8 || step === 12 || step === 15) {
      this._playHiHat(t, 0.18, 8500);
    }
    const walk = [65.4, 0, 0, 0, 73.4, 0, 0, 0, 82.4, 0, 0, 0, 98.0, 0, 0, 0];
    if (walk[step] > 0) {
      this._playBass(t, walk[step], 0.42, 'sine', 0.58);
    }
    if (step === 0 || step === 6 || step === 12) {
      [261.6, 329.6, 392.0, 493.8].forEach(n => {
        this._playLead(t, n, 0.45, 'sine', 0.1);
      });
    }
  }

  _playKick(t, startF, endF, dur, vol) {
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.frequency.setValueAtTime(startF, t);
    osc.frequency.exponentialRampToValueAtTime(endF, t + 0.085);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(this.synthBus);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  _playKendangDut(t, startF, endF, dur, vol) {
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(startF, t);
    osc.frequency.exponentialRampToValueAtTime(endF, t + dur * 0.7);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(this.synthBus);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  _playSnareOrTak(t, freq, dur, vol) {
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.35));
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.synthBus);
    src.start(t);
  }

  _playHiHat(t, vol, freq = 6500) {
    const len = Math.floor(this.ctx.sampleRate * 0.05);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.25));
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(hp);
    hp.connect(g);
    g.connect(this.synthBus);
    src.start(t);
  }

  _playBass(t, freq, dur, type, vol) {
    const osc = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    lp.type = 'lowpass';
    lp.frequency.value = 260;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.synthBus);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  _playLead(t, freq, dur, type, vol) {
    const osc = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    lp.type = 'lowpass';
    lp.frequency.value = 3200;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.synthBus);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  /* ================= TELEMETRI REAL-TIME, CLIP & PROTECT ================= */
  updateTelemetry() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastTelemetryTime) / 1000);
    this.lastTelemetryTime = now;

    if (!this.initialized || !state.audioPowerOn || !state.crew.rigInstalled) {
      state.telemetry.masterLevelL = 0;
      state.telemetry.masterLevelR = 0;
      state.telemetry.subEnergy = 0;
      state.telemetry.midEnergy = 0;
      state.telemetry.highEnergy = 0;
      state.telemetry.splDb = 0;
      state.mixer.signalActive = false;
      state.mixer.clipping = false;
      this._coolDownAmps(dt);
      return;
    }

    const leftMetrics = this._analyzeWing('left');
    const rightMetrics = this._analyzeWing('right');

    state.telemetry.masterLevelL = leftMetrics.rms;
    state.telemetry.masterLevelR = rightMetrics.rms;
    state.telemetry.subEnergy = (leftMetrics.sub + rightMetrics.sub) * 0.5;
    state.telemetry.midEnergy = (leftMetrics.mid + rightMetrics.mid) * 0.5;
    state.telemetry.highEnergy = (leftMetrics.high + rightMetrics.high) * 0.5;

    // Status LED Mixer FOH
    const mixerSpec = getMixerSpec();
    const inputDrive =
      (state.mixer.inputGain / 100) *
      (state.mixer.musicFader / 85) *
      Math.max(leftMetrics.rms, rightMetrics.rms);

    state.mixer.signalActive = Math.max(leftMetrics.rms, rightMetrics.rms) > 0.02;
    state.mixer.clipping = inputDrive > 0.85 * mixerSpec.headroom || state.mixer.inputGain >= 142;

    // Kalkulasi SPL FOH Realistis (dB) berdasarkan jumlah box & sinyal
    const totalBoxes =
      state.wings.left.subwoofer +
      state.wings.left.lowpack +
      state.wings.left.lineArray +
      state.wings.right.subwoofer +
      state.wings.right.lowpack +
      state.wings.right.lineArray;

    const avgRms = (leftMetrics.rms + rightMetrics.rms) * 0.5;
    if (avgRms > 0.008 && totalBoxes > 0) {
      const boxSplBonus = Math.log2(Math.max(1, totalBoxes)) * 4.2;
      const signalDb = 72 + avgRms * 34 + boxSplBonus;
      state.telemetry.splDb = Math.min(126.5, Number(signalDb.toFixed(1)));
    } else {
      state.telemetry.splDb = 0;
    }

    // Evaluasi Meter, CLIP, Panas & PROTECT pada setiap Power Amplifier di Sayap L & R
    let needResync = false;
    needResync = this._evaluateWingAmps('left', leftMetrics, dt) || needResync;
    needResync = this._evaluateWingAmps('right', rightMetrics, dt) || needResync;

    if (needResync) {
      this.syncParameters();
    }
  }

  _analyzeWing(wingKey) {
    const chain = this.wings[wingKey];
    chain.analyser.getByteFrequencyData(chain.freqData);
    chain.analyser.getByteTimeDomainData(chain.timeData);

    // Hitung RMS Time Domain
    let sumSq = 0;
    for (let i = 0; i < chain.timeData.length; i++) {
      const v = (chain.timeData[i] - 128) / 128;
      sumSq += v * v;
    }
    const rms = Math.min(1.4, Math.sqrt(sumSq / chain.timeData.length) * 2.8);

    // Energi Sub, Mid, High dari FFT
    const fd = chain.freqData;
    const sub = (fd[1] + fd[2] + fd[3]) / (3 * 255);
    const mid = (fd[8] + fd[12] + fd[16] + fd[20]) / (4 * 255);
    const high = (fd[35] + fd[45] + fd[60]) / (3 * 255);

    return { rms, sub, mid, high };
  }

  _evaluateWingAmps(wingKey, metrics, dt) {
    const ampSpec = getAmpSpec();
    const wing = state.wings[wingKey];
    const chain = this.wings[wingKey];
    let trippedNow = false;

    let maxSubClip = 0;
    let maxLowClip = 0;
    let maxMidClip = 0;

    wing.amps.forEach(amp => {
      if (amp.protect) {
        amp.meter = 0;
        amp.clip = false;
        amp.heat = Math.max(30, amp.heat - dt * 5);
        return;
      }

      // Ambil sinyal sesuai tugas power (SUB, LOWPACK, LINE ARRAY, FULLRANGE)
      let bandEnergy = metrics.rms;
      if (amp.assign === 'SUB') bandEnergy = Math.max(metrics.sub * 1.15, metrics.rms * 0.65);
      else if (amp.assign === 'LOWPACK') bandEnergy = Math.max(metrics.sub * 0.7, metrics.mid * 0.9);
      else if (amp.assign === 'LINE ARRAY') bandEnergy = Math.max(metrics.mid, metrics.high);

      // Beban dorongan = Sinyal * Volume Power * Faktor Overload Box
      const volFactor = amp.volume / 80;
      const overloadPenalty = Math.max(0.75, amp.overloadRatio);
      const drive = bandEnergy * volFactor * overloadPenalty * 1.12;

      amp.meter = Math.min(1, drive);
      amp.clip = drive >= ampSpec.clipThreshold;

      // Akumulasi panas power amplifier
      if (amp.clip || amp.overloadRatio > 1.35) {
        const heatRate = (drive - ampSpec.clipThreshold + 0.35) * 18 * Math.max(1, amp.overloadRatio);
        amp.heat = Math.min(105, amp.heat + heatRate * dt);
      } else {
        const targetTemp = 30 + amp.meter * 24 * Math.max(1, amp.overloadRatio * 0.8);
        amp.heat += (targetTemp - amp.heat) * dt * 1.2;
      }

      // Trigger PROTECT jika didorong sangat over-limit atau suhu melewati ambang kritis (88°C)
      if (drive >= ampSpec.protectThreshold * 1.18 || amp.heat >= 88) {
        amp.protect = true;
        amp.clip = false;
        amp.meter = 0;
        trippedNow = true;
        if (this.onProtectTrip) {
          this.onProtectTrip(amp);
        }
      }

      // Kumpulkan tingkat distorsi clip untuk WaveShaper
      if (amp.clip) {
        const clipIntensity = Math.min(1, (drive - ampSpec.clipThreshold) * 3.5);
        if (amp.assign === 'SUB' || amp.assign === 'FULLRANGE') maxSubClip = Math.max(maxSubClip, clipIntensity);
        if (amp.assign === 'LOWPACK' || amp.assign === 'MID-HIGH' || amp.assign === 'FULLRANGE') maxLowClip = Math.max(maxLowClip, clipIntensity);
        if (amp.assign === 'LINE ARRAY' || amp.assign === 'MID-HIGH' || amp.assign === 'FULLRANGE') maxMidClip = Math.max(maxMidClip, clipIntensity);
      }
    });

    // Terapkan efek distorsi CLIP realistis ke suara jika power sedang clip
    this._applyClipCurve(chain, 'sub', chain.subShaper, maxSubClip);
    this._applyClipCurve(chain, 'low', chain.lowShaper, maxLowClip);
    this._applyClipCurve(chain, 'mid', chain.midShaper, maxMidClip);
    this._applyClipCurve(chain, 'high', chain.highShaper, maxMidClip * 0.8);

    return trippedNow;
  }

  _applyClipCurve(chain, key, shaper, amount) {
    const quantized = Math.round(amount * 5) / 5;
    if (chain.clipAmount[key] !== quantized) {
      chain.clipAmount[key] = quantized;
      shaper.curve = createDistortionCurve(quantized);
    }
  }

  _coolDownAmps(dt) {
    ['left', 'right'].forEach(w => {
      state.wings[w].amps.forEach(amp => {
        amp.meter = 0;
        amp.clip = false;
        amp.heat = Math.max(28, amp.heat - dt * 4);
      });
    });
  }
}

export const audioEngine = new SoundSystemAudioEngine();
