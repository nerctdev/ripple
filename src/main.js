/* ============================================================
   Ripple — kalimba engine
   Vanilla JS + Web Audio API + Canvas particles
   ============================================================ */

/* ---- Note frequencies (C major) ------------------------- */
const NOTES = [
  { name: 'C4', freq: 261.63,  key: 'c' },
  { name: 'D4', freq: 293.66,  key: 'd' },
  { name: 'E4', freq: 329.63,  key: 'e' },
  { name: 'F4', freq: 349.23,  key: 'f' },
  { name: 'G4', freq: 392.00,  key: 'g' },
  { name: 'A4', freq: 440.00,  key: 'a' },
  { name: 'B4', freq: 493.88,  key: 'b' },
  { name: 'C5', freq: 523.25,  key: 'c' },
];

/* ---- Audio engine --------------------------------------- */
const AudioEngine = {
  ctx: null,
  masterGain: null,
  reverbNode: null,
  destination: null,

  init() {
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.7;

    // Simple reverb via ConvolverNode
    this.reverbNode = this.createReverb(this.ctx);
    this.masterGain.connect(this.reverbNode);
    this.reverbNode.connect(this.ctx.destination);
    this.destination = this.masterGain; // for recording
  },

  /** Build a short impulse response for a warm reverb tail */
  createReverb(ctx) {
    const sampleRate = ctx.sampleRate;
    const duration = 1.2;
    const length = sampleRate * duration;
    const impulse = ctx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const t = i / sampleRate;
        // Decaying noise — fast at first, then tail
        data[i] = (Math.random() * 2 - 1) * Math.exp(-t * 5) * 0.4;
        data[i] += (Math.random() * 2 - 1) * Math.exp(-t * 1.2) * 0.3;
      }
    }

    const convolver = ctx.createConvolver();
    convolver.buffer = impulse;
    return convolver;
  },

  /** Play a kalimba note with sine+triangle oscillators, noise burst, fast decay */
  play(freq, volume = 0.7) {
    if (!this.ctx) return null;
    const now = this.ctx.currentTime;

    // ---- Main tone: sine + triangle mix ------------------
    const sineOsc = this.ctx.createOscillator();
    sineOsc.type = 'sine';
    sineOsc.frequency.value = freq;

    const triOsc = this.ctx.createOscillator();
    triOsc.type = 'triangle';
    triOsc.frequency.value = freq;

    // gain envelope for the tonal part
    const toneGain = this.ctx.createGain();
    toneGain.gain.setValueAtTime(0, now);
    toneGain.gain.linearRampToValueAtTime(volume * 0.6, now + 0.005);  // 5ms attack
    toneGain.gain.exponentialRampToValueAtTime(0.001, now + 0.8);     // 800ms decay

    sineOsc.connect(toneGain);
    triOsc.connect(toneGain);
    toneGain.connect(this.destination);

    sineOsc.start(now);
    triOsc.start(now);
    sineOsc.stop(now + 1.0);
    triOsc.stop(now + 1.0);

    // ---- Noise burst (metallic attack) -------------------
    const noiseLen = this.ctx.sampleRate * 0.06;  // 60ms
    const noiseBuffer = this.ctx.createBuffer(1, noiseLen, this.ctx.sampleRate);
    const noiseData = noiseBuffer.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) {
      noiseData[i] = (Math.random() * 2 - 1) * Math.exp(-i / (noiseLen * 0.2));
    }

    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = noiseBuffer;

    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(volume * 0.15, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

    const bpFilter = this.ctx.createBiquadFilter();
    bpFilter.type = 'bandpass';
    bpFilter.frequency.value = freq * 2.5;
    bpFilter.Q.value = 1.5;

    noiseSrc.connect(bpFilter);
    bpFilter.connect(noiseGain);
    noiseGain.connect(this.destination);

    noiseSrc.start(now);
    noiseSrc.stop(now + 0.1);

    return { sineOsc, triOsc, toneGain, noiseSrc, noiseGain };
  },

  setVolume(val) {
    if (this.masterGain) {
      this.masterGain.gain.value = val;
    }
  },
};

/* ---- Recording system ------------------------------------ */
const Recorder = {
  mediaStream: null,
  mediaRecorder: null,
  chunks: [],
  isRecording: false,
  recordingBlob: null,
  audioUrl: null,
  audioElement: null,

  /** Connect recording from the master output */
  start() {
    if (this.isRecording) return;
    if (!AudioEngine.ctx) return;

    // Create a destination node for recording
    const dest = AudioEngine.ctx.createMediaStreamDestination();
    AudioEngine.masterGain.disconnect(AudioEngine.reverbNode);
    AudioEngine.masterGain.connect(dest);
    AudioEngine.masterGain.connect(AudioEngine.reverbNode);

    this.mediaStream = dest.stream;
    this.chunks = [];
    this.mediaRecorder = new MediaRecorder(this.mediaStream, {
      mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm'
    });

    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) this.chunks.push(e.data);
    };

    this.mediaRecorder.onstop = () => {
      this.recordingBlob = new Blob(this.chunks, { type: this.mediaRecorder.mimeType });
      this.audioUrl = URL.createObjectURL(this.recordingBlob);

      // Restore routing
      AudioEngine.masterGain.disconnect(dest);

      this.isRecording = false;
      this.cleanupStream();
      updateRecorderUI();
    };

    this.mediaRecorder.start();
    this.isRecording = true;
    updateRecorderUI();

    // Auto-stop at 30 seconds
    setTimeout(() => {
      if (this.isRecording) this.stop();
    }, 30000);
  },

  stop() {
    if (!this.mediaRecorder || this.mediaRecorder.state === 'inactive') return;
    this.mediaRecorder.stop();
  },

  playback() {
    if (!this.audioUrl) return;

    if (this.audioElement) {
      this.audioElement.pause();
      this.audioElement = null;
    }

    this.audioElement = new Audio(this.audioUrl);
    this.audioElement.play().catch(() => {});
  },

  clear() {
    if (this.audioElement) {
      this.audioElement.pause();
      this.audioElement = null;
    }
    if (this.audioUrl) {
      URL.revokeObjectURL(this.audioUrl);
    }
    this.recordingBlob = null;
    this.audioUrl = null;
    this.chunks = [];
    updateRecorderUI();
  },

  cleanupStream() {
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach(t => t.stop());
      this.mediaStream = null;
    }
  }
};

/* ---- Particle / ripple system ---------------------------- */
const Particles = {
  canvas: null,
  ctx: null,
  ripples: [],
  w: 0,
  h: 0,
  animId: null,

  init(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.resize();
    this.animate();
  },

  resize() {
    if (!this.canvas) return;
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.w = rect.width;
    this.h = rect.height;
    this.canvas.width = rect.width * dpr;
    this.canvas.height = rect.height * dpr;
    this.canvas.style.width = rect.width + 'px';
    this.canvas.style.height = rect.height + 'px';
    // Reset transform then apply DPR scale (avoid accumulation bug)
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  },

  /** Spawn a ripple at relative position (0-1) */
  spawn(x, y) {
    this.ripples.push({
      x: x * this.w,
      y: y * this.h,
      radius: 0,
      maxRadius: Math.min(this.w, this.h) * 0.35,
      opacity: 0.6,
      speed: 2 + Math.random() * 2,
      phase: 0,
    });
  },

  animate() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.w, this.h);

    // Update & draw ripples
    this.ripples = this.ripples.filter(r => {
      r.radius += r.speed;
      r.phase += 0.04;
      r.opacity = Math.max(0, 0.6 * (1 - r.radius / r.maxRadius));

      if (r.radius > r.maxRadius || r.opacity <= 0) return false;

      // Draw concentric circles
      ctx.save();
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 179, 71, ${r.opacity})`;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Inner ripple
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius * 0.6, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 200, 100, ${r.opacity * 0.5})`;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Floating particles within the ripple
      const particleCount = 4;
      for (let i = 0; i < particleCount; i++) {
        const angle = (i / particleCount) * Math.PI * 2 + r.phase;
        const dist = r.radius * (0.3 + Math.sin(r.phase + i) * 0.2);
        const px = r.x + Math.cos(angle) * dist;
        const py = r.y + Math.sin(angle) * dist;
        ctx.beginPath();
        ctx.arc(px, py, 1.5 + Math.sin(r.phase + i * 1.5) * 0.8, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 220, 120, ${r.opacity * 0.8})`;
        ctx.fill();
      }

      ctx.restore();
      return true;
    });

    this.animId = requestAnimationFrame(() => this.animate());
  },

  destroy() {
    if (this.animId) cancelAnimationFrame(this.animId);
  },
};

/* ---- UI -------------------------------------------------- */
const tinesContainer = document.getElementById('tines-container');
const recordBtn = document.getElementById('record-btn');
const playbackBtn = document.getElementById('playback-btn');
const clearBtn = document.getElementById('clear-btn');
const recordStatus = document.getElementById('record-status');
const volumeSlider = document.getElementById('volume-slider');
const keyHints = document.querySelector('.key-hints');
const particleCanvas = document.getElementById('particle-canvas');

/** Build tine DOM elements */
function buildTines() {
  tinesContainer.innerHTML = '';
  NOTES.forEach((note, i) => {
    const tine = document.createElement('div');
    tine.className = 'tine';
    tine.dataset.index = i;

    const bar = document.createElement('div');
    bar.className = 'tine-bar';
    bar.dataset.note = note.name;
    tine.appendChild(bar);

    const label = document.createElement('span');
    label.className = 'tine-label';
    label.textContent = note.name;
    tine.appendChild(label);

    // Click/tap handler
    tine.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      playNote(i);
    });

    tinesContainer.appendChild(tine);
  });

  // Build key hint string
  const hints = NOTES.map((n, i) => {
    const keyChar = NOTES[i].key.toUpperCase();
    return `${n.name} = [${keyChar}]`;
  }).join('  ·  ');
  keyHints.textContent = `Keyboard: ${hints}`;
}

/** Play a note by index, trigger glow + particle */
let activeTimeouts = new Map();

function playNote(index) {
  const note = NOTES[index];
  if (!note) return;

  // Audio
  if (AudioEngine.ctx && AudioEngine.ctx.state === 'suspended') {
    AudioEngine.ctx.resume();
  }

  const vol = volumeSlider.value / 100;
  AudioEngine.play(note.freq, vol);

  // Glow
  const tines = tinesContainer.children;
  const tine = tines[index];
  if (tine) {
    tine.classList.add('active');
    if (activeTimeouts.has(index)) clearTimeout(activeTimeouts.get(index));
    const timeout = setTimeout(() => {
      tine.classList.remove('active');
      activeTimeouts.delete(index);
    }, 400);
    activeTimeouts.set(index, timeout);
  }

  // Particles – position along the width
  const x = (index + 0.5) / NOTES.length;
  const y = 0.5 + Math.random() * 0.2;
  Particles.spawn(x, y);
}

/** Keyboard handler */
const keyToIndex = {};
NOTES.forEach((n, i) => { keyToIndex[n.key] = i; });

document.addEventListener('keydown', (e) => {
  // Ignore if typing in an input
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

  const key = e.key.toLowerCase();
  if (key in keyToIndex) {
    e.preventDefault();
    playNote(keyToIndex[key]);
  }

  // space for record toggle (convenience)
  if (key === ' ' && !e.repeat) {
    e.preventDefault();
    toggleRecord();
  }
});

/** Update recorder UI state */
function updateRecorderUI() {
  if (Recorder.isRecording) {
    recordBtn.classList.add('recording');
    recordBtn.innerHTML = '&#9632; Stop';
    recordBtn.title = 'Stop recording';
    playbackBtn.disabled = true;
    clearBtn.disabled = true;
    recordStatus.textContent = 'Recording…';
  } else {
    recordBtn.classList.remove('recording');
    recordBtn.innerHTML = '&#9679; Record';
    recordBtn.title = 'Start recording';
    const hasRecording = Recorder.recordingBlob !== null;
    playbackBtn.disabled = !hasRecording;
    clearBtn.disabled = !hasRecording;
    recordStatus.textContent = hasRecording ? 'Saved ✓' : '';
  }
}

function toggleRecord() {
  if (Recorder.isRecording) {
    Recorder.stop();
  } else {
    Recorder.start();
  }
}

/* ---- Init ------------------------------------------------ */
function init() {
  // Audio must be initiated on first user interaction
  const initAudio = () => {
    AudioEngine.init();
    document.removeEventListener('pointerdown', initAudio);
    document.removeEventListener('keydown', initAudio);
  };
  document.addEventListener('pointerdown', initAudio, { once: true });
  document.addEventListener('keydown', initAudio, { once: true });

  buildTines();

  // Particles on canvas
  Particles.init(particleCanvas);

  // Volume
  volumeSlider.addEventListener('input', () => {
    const val = volumeSlider.value / 100;
    AudioEngine.setVolume(val);
  });

  // Record controls
  recordBtn.addEventListener('click', toggleRecord);
  playbackBtn.addEventListener('click', () => Recorder.playback());
  clearBtn.addEventListener('click', () => Recorder.clear());

  // Resize observer for particle canvas
  const ro = new ResizeObserver(() => Particles.resize());
  ro.observe(document.getElementById('kalimba-board'));

  updateRecorderUI();
}

// Go
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
