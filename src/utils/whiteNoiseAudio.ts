// Pure Web Audio API Synthesizer for 100% Offline White Noise & Finish Chimes
// Zero external asset requests, zero CDN failures, shared singleton AudioContext

import { getSharedAudioContext } from './ambientAudio';

export type WhiteNoiseType = 'none' | 'rain' | 'waves' | 'forest' | 'campfire' | 'cafe';

class WhiteNoiseEngine {
  private gainNode: GainNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private filterNode: BiquadFilterNode | null = null;
  private lfoNode: OscillatorNode | null = null;
  private lfoGainNode: GainNode | null = null;
  private isRunning = false;
  private volume = 0.5;

  private initContext(): AudioContext | null {
    return getSharedAudioContext();
  }

  // Create a 5-second buffer of pink/brownian noise
  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const bufferSize = ctx.sampleRate * 5;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
    return buffer;
  }

  public setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
    const ctx = getSharedAudioContext();
    if (this.gainNode && ctx) {
      this.gainNode.gain.setTargetAtTime(this.volume * 0.6, ctx.currentTime, 0.05);
    }
  }

  public stop() {
    if (!this.isRunning) return;
    try {
      if (this.noiseSource) {
        this.noiseSource.stop();
        this.noiseSource.disconnect();
        this.noiseSource = null;
      }
      if (this.lfoNode) {
        this.lfoNode.stop();
        this.lfoNode.disconnect();
        this.lfoNode = null;
      }
      if (this.lfoGainNode) {
        this.lfoGainNode.disconnect();
        this.lfoGainNode = null;
      }
      if (this.filterNode) {
        this.filterNode.disconnect();
        this.filterNode = null;
      }
      if (this.gainNode) {
        this.gainNode.disconnect();
        this.gainNode = null;
      }
    } catch {}
    this.isRunning = false;
  }

  public play(type: WhiteNoiseType) {
    if (type === 'none') {
      this.stop();
      return;
    }

    const ctx = this.initContext();
    if (!ctx) return;

    this.stop();
    this.isRunning = true;

    const noiseBuffer = this.createNoiseBuffer(ctx);
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(this.volume * 0.6, ctx.currentTime);

    if (type === 'rain') {
      // Soft gentle rain (lowpass 850Hz with subtle resonant peak)
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(850, ctx.currentTime);
      filter.Q.setValueAtTime(1.2, ctx.currentTime);
    } else if (type === 'waves') {
      // Ocean waves: modulated bandpass with slow LFO
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(450, ctx.currentTime);
      filter.Q.setValueAtTime(1.8, ctx.currentTime);

      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.setValueAtTime(0.12, ctx.currentTime); // 8-second wave cycle
      lfoGain.gain.setValueAtTime(320, ctx.currentTime);
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start();
      this.lfoNode = lfo;
      this.lfoGainNode = lfoGain;
    } else if (type === 'forest') {
      // Forest stream: warm bandpass around 1100Hz
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1100, ctx.currentTime);
      filter.Q.setValueAtTime(1.0, ctx.currentTime);
    } else if (type === 'campfire') {
      // Campfire: low rumble + occasional crackle
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(400, ctx.currentTime);
      filter.Q.setValueAtTime(2.0, ctx.currentTime);
    } else if (type === 'cafe') {
      // Cafe ambient: warm muffled background
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(650, ctx.currentTime);
      filter.Q.setValueAtTime(0.8, ctx.currentTime);
    }

    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    source.start();
    this.noiseSource = source;
    this.filterNode = filter;
    this.gainNode = gain;
  }

  // Play harmonic completion chime (C5 - E5 - G5 - C6 arpeggio)
  public playChime() {
    const ctx = this.initContext();
    if (!ctx) return;

    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6
    const startTime = ctx.currentTime;

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, startTime + idx * 0.12);

      const noteStart = startTime + idx * 0.12;
      const noteEnd = noteStart + 1.2;

      gain.gain.setValueAtTime(0.001, noteStart);
      gain.gain.exponentialRampToValueAtTime(0.3, noteStart + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, noteEnd);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {}
      };

      osc.start(noteStart);
      osc.stop(noteEnd);
    });
  }
}

export const whiteNoise = new WhiteNoiseEngine();
