/* =========================================================
   KEONZA AUDIO — DATABASE PERALATAN, PRESET & EVENT
   ========================================================= */

export const STORAGE_KEY = 'keonza_audio_sim_v1';

export const BOX_CATALOG = {
  lineArray: [
    {
      id: 'la_d10',
      name: 'Double 10" Array Standard (600W)',
      watt: 600,
      ohm: 8,
      midGain: 1.0,
      highGain: 1.0,
      splBase: 99,
      boxHeight: 11
    },
    {
      id: 'la_d12',
      name: 'Double 12" Pro Touring (1000W)',
      watt: 1000,
      ohm: 8,
      midGain: 1.25,
      highGain: 1.2,
      splBase: 103,
      boxHeight: 13
    },
    {
      id: 'la_3way',
      name: 'Triple-Way Concert Array (1400W)',
      watt: 1400,
      ohm: 8,
      midGain: 1.45,
      highGain: 1.38,
      splBase: 106,
      boxHeight: 15
    }
  ],
  lowpack: [
    {
      id: 'lp_15',
      name: '15" Reflex Mid-Low (700W)',
      watt: 700,
      ohm: 8,
      lowGain: 1.0,
      punchFreq: 165,
      splBase: 98
    },
    {
      id: 'lp_d15',
      name: 'Double 15" Horn Lowpack (1200W)',
      watt: 1200,
      ohm: 4,
      lowGain: 1.32,
      punchFreq: 145,
      splBase: 102
    }
  ],
  subwoofer: [
    {
      id: 'sub_18_planar',
      name: '18" Planar Bass (1200W)',
      watt: 1200,
      ohm: 8,
      subGain: 1.0,
      subFreq: 56,
      splBase: 100
    },
    {
      id: 'sub_18_cla',
      name: '18" CLA / Turbo Bass (1600W)',
      watt: 1600,
      ohm: 8,
      subGain: 1.28,
      subFreq: 48,
      splBase: 103
    },
    {
      id: 'sub_21_horeg',
      name: '21" Sub Horeg Extreme (2400W)',
      watt: 2400,
      ohm: 8,
      subGain: 1.55,
      subFreq: 40,
      splBase: 106
    }
  ]
};

export const AMP_CATALOG = [
  {
    id: 'amp_ab_2ch',
    name: 'CA-20 Class AB (2x1800W)',
    shortName: 'CA-20 AB',
    wattPerUnit: 3600,
    idealBoxes: 2,
    maxBoxes: 3,
    clipThreshold: 0.84,
    protectThreshold: 0.96,
    headroomDb: 0
  },
  {
    id: 'amp_h_2ch',
    name: 'NX-9000 Class H (2x2600W)',
    shortName: 'NX-9000 H',
    wattPerUnit: 5200,
    idealBoxes: 2,
    maxBoxes: 4,
    clipThreshold: 0.9,
    protectThreshold: 1.03,
    headroomDb: 2.0
  },
  {
    id: 'amp_td_4ch',
    name: 'FP-14000 Class TD (4-Ch Touring)',
    shortName: 'FP-14K TD',
    wattPerUnit: 7600,
    idealBoxes: 4,
    maxBoxes: 6,
    clipThreshold: 0.96,
    protectThreshold: 1.12,
    headroomDb: 3.5
  }
];

export const MIXER_CATALOG = [
  { id: 'mix_16', name: 'Analog 16CH Live (Event Kecil)', badge: 'ANALOG-16CH', headroom: 0.95 },
  { id: 'mix_32', name: 'Digital M32-PRO 32CH (Standar)', badge: 'M32-PRO 32CH', headroom: 1.05 },
  { id: 'mix_64', name: 'Touring Console 64CH (Konser Besar)', badge: 'TOUR-64CH FOH', headroom: 1.18 }
];

export const DLMS_CATALOG = [
  { id: 'dlms_260', name: 'DBX-260 2-In 6-Out (Standar)', badge: 'DBX-260 DSP', clarity: 1.0 },
  { id: 'dlms_4800', name: 'DRIVE-4800 Pro 4-Way (Touring)', badge: 'DRIVE-4800 PRO', clarity: 1.08 },
  { id: 'dlms_lake', name: 'LM-44 Concert Processor (High-End)', badge: 'LM-44 CONCERT', clarity: 1.15 }
];

export const DLMS_PRESETS = {
  flat: {
    subGain: 0, subLpf: 95,
    lowGain: 0, lowFreq: 180,
    midGain: 0, midFreq: 1200,
    highGain: 0, highHpf: 3500,
    eq: { 60: 0, 250: 0, 1000: 0, 4000: 0, 12000: 0 }
  },
  dangdut: {
    subGain: 4.5, subLpf: 90,
    lowGain: 2.0, lowFreq: 150,
    midGain: 1.5, midFreq: 1400,
    highGain: 2.5, highHpf: 4000,
    eq: { 60: 4, 250: -1, 1000: 2, 4000: 3, 12000: 2 }
  },
  rock: {
    subGain: 2.5, subLpf: 100,
    lowGain: 3.5, lowFreq: 180,
    midGain: 2.0, midFreq: 1000,
    highGain: 1.5, highHpf: 3500,
    eq: { 60: 2, 250: 3, 1000: 1, 4000: 2, 12000: 1 }
  },
  jazz: {
    subGain: -1.0, subLpf: 85,
    lowGain: 1.0, lowFreq: 200,
    midGain: 1.0, midFreq: 1200,
    highGain: 2.0, highHpf: 3000,
    eq: { 60: 0, 250: 1, 1000: 0, 4000: 1, 12000: 3 }
  }
};

export const STAGE_THEMES = {
  dangdut: {
    label: 'Dangdut / Orkes',
    backdropTop: '#24102e',
    backdropBottom: '#100918',
    accentColor: '#f59e0b',
    lightPalette: ['#f59e0b', '#ec4899', '#22d3ee', '#a855f7']
  },
  rock: {
    label: 'Rock / Festival',
    backdropTop: '#280e12',
    backdropBottom: '#0d090b',
    accentColor: '#ef4444',
    lightPalette: ['#ef4444', '#f97316', '#e5e7eb', '#dc2626']
  },
  jazz: {
    label: 'Jazz / Lounge',
    backdropTop: '#101b2e',
    backdropBottom: '#090d16',
    accentColor: '#38bdf8',
    lightPalette: ['#38bdf8', '#fbbf24', '#818cf8', '#fde68a']
  },
  formal: {
    label: 'Penyambutan / Formal',
    backdropTop: '#15241e',
    backdropBottom: '#0b1210',
    accentColor: '#34d399',
    lightPalette: ['#fef08a', '#f8fafc', '#38bdf8', '#34d399']
  }
};

export const BUILTIN_TRACKS = {
  dangdut_check: {
    title: 'LIVE SYNTH: DANGDUT KOPLO STAGE',
    bpm: 138,
    type: 'dangdut'
  },
  rock_check: {
    title: 'LIVE SYNTH: ROCK FESTIVAL BAND',
    bpm: 124,
    type: 'rock'
  },
  jazz_check: {
    title: 'LIVE SYNTH: JAZZ ACOUSTIC GROOVE',
    bpm: 102,
    type: 'jazz'
  },
  sub_test: {
    title: 'CEK SOUND: SUB HOREG SWEEP (35-90Hz)',
    bpm: 90,
    type: 'sub_test'
  },
  pink_noise: {
    title: 'KALIBRASI FOH: PINK NOISE RTA',
    bpm: 0,
    type: 'pink_noise'
  }
};

export const EVENT_TEMPLATES = [
  {
    genre: 'dangdut',
    genreLabel: 'DANGDUT',
    titles: [
      'Orkes Melayu & Dangdut Koplo Desa',
      'Panggung Hiburan Rakyat Dangdut',
      'Hajatan Akbar & Pentas Koplo',
      'Malam Puncak Karang Taruna (Dangdut)'
    ],
    defaultTrack: 'dangdut_check',
    minBoxesPerWing: 6,
    stageSize: 'medium',
    crowdRange: [180, 480]
  },
  {
    genre: 'rock',
    genreLabel: 'ROCK',
    titles: [
      'Festival Band Rock Independen',
      'Konser Musik Rock Akhir Pekan',
      'Stage Parade Rock & Metal Daerah',
      'Gelar Musik Anak Muda (Rock Live)'
    ],
    defaultTrack: 'rock_check',
    minBoxesPerWing: 8,
    stageSize: 'large',
    crowdRange: [260, 680]
  },
  {
    genre: 'jazz',
    genreLabel: 'JAZZ',
    titles: [
      'Jazz Night & Acoustic Session',
      'Gala Dinner & Live Jazz Quartet',
      'Festival Jazz Komunitas Kota',
      'Evening Lounge Jazz Showcase'
    ],
    defaultTrack: 'jazz_check',
    minBoxesPerWing: 4,
    stageSize: 'small',
    crowdRange: [90, 240]
  },
  {
    genre: 'formal',
    genreLabel: 'EVENT',
    titles: [
      'Acara Penyambutan Tamu Kehormatan',
      'Peresmian & Panggung Apresiasi Daerah',
      'Gathering Akbar & Hiburan Live',
      'Malam Anugerah & Pentas Seni'
    ],
    defaultTrack: 'jazz_check',
    minBoxesPerWing: 5,
    stageSize: 'medium',
    crowdRange: [140, 360]
  }
];

export const VENUES = [
  { id: 'outdoor_field', label: 'LAPANGAN TERBUKA', acoustic: 'outdoor' },
  { id: 'outdoor_square', label: 'ALUN-ALUN KOTA', acoustic: 'outdoor' },
  { id: 'indoor_hall', label: 'GEDUNG SERBAGUNA', acoustic: 'indoor' },
  { id: 'indoor_ballroom', label: 'BALLROOM HOTEL', acoustic: 'indoor' }
];

export const EVENT_TIMES = [
  { id: 'PAGI', label: 'PAGI', lightingActive: false },
  { id: 'SIANG', label: 'SIANG', lightingActive: false },
  { id: 'MALAM', label: 'MALAM', lightingActive: true }
];
