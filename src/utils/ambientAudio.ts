/**
 * High-fidelity Web Audio API Procedural Ambient Sound Generator.
 * 100% offline, zero network requests, lightweight, zero lag.
 */

import { AmbientSoundType } from '../types/calendar';

let sharedAudioCtx: AudioContext | null = null;

/**
 * Global AudioContext singleton for Android/iOS WebView (respects the 6-context hardware cap)
 * and safely resumes on user gestures.
 */
export function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

class AmbientAudioEngine {
  private currentType: AmbientSoundType = 'none';
  private gainNode: GainNode | null = null;
  private activeNodes: (AudioNode | number)[] = [];

  private initContext(): AudioContext | null {
    return getSharedAudioContext();
  }

  public setSound(type: AmbientSoundType, volume: number = 0.5) {
    if (type === this.currentType && this.gainNode) {
      this.setVolume(volume);
      return;
    }

    this.stop();
    this.currentType = type;

    if (type === 'none') return;

    const ctx = this.initContext();
    if (!ctx) return;

    this.gainNode = ctx.createGain();
    this.gainNode.gain.setValueAtTime(Math.max(0, Math.min(1, volume)), ctx.currentTime);
    this.gainNode.connect(ctx.destination);

    switch (type) {
      case 'rain':
        this.startRain(ctx);
        break;
      case 'waves':
        this.startOceanWaves(ctx);
        break;
      case 'forest':
        this.startForestBreeze(ctx);
        break;
      case 'cafe':
        this.startCafeAmbience(ctx);
        break;
      case 'campfire':
        this.startCampfire(ctx);
        break;
      case 'whitenoise':
        this.startWhiteNoise(ctx);
        break;
    }
  }

  public setVolume(volume: number) {
    const ctx = sharedAudioCtx;
    if (this.gainNode && ctx && ctx.state !== 'closed') {
      this.gainNode.gain.setTargetAtTime(Math.max(0, Math.min(1, volume)), ctx.currentTime, 0.05);
    }
  }

  public stop() {
    this.activeNodes.forEach((node) => {
      try {
        if (typeof node === 'number') {
          clearInterval(node);
        } else {
          const stoppable = node as AudioNode & { stop?: () => void };
          if (typeof stoppable.stop === 'function') {
            stoppable.stop();
          }
          node.disconnect();
        }
      } catch {}
    });
    this.activeNodes = [];

    if (this.gainNode) {
      try {
        this.gainNode.disconnect();
      } catch {}
      this.gainNode = null;
    }

    this.currentType = 'none';
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const bufferSize = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      output[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private startWhiteNoise(ctx: AudioContext) {
    if (!this.gainNode) return;
    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx);
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(800, ctx.currentTime);

    noise.connect(filter);
    filter.connect(this.gainNode);
    noise.start();
    this.activeNodes.push(noise, filter);
  }

  private startRain(ctx: AudioContext) {
    if (!this.gainNode) return;
    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx);
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1200, ctx.currentTime);
    filter.Q.setValueAtTime(1.2, ctx.currentTime);

    noise.connect(filter);
    filter.connect(this.gainNode);
    noise.start();
    this.activeNodes.push(noise, filter);
  }

  private startOceanWaves(ctx: AudioContext) {
    if (!this.gainNode) return;
    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx);
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(450, ctx.currentTime);

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.12, ctx.currentTime); // ~8s swell

    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(300, ctx.currentTime);

    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    noise.connect(filter);
    filter.connect(this.gainNode);

    lfo.start();
    noise.start();
    this.activeNodes.push(noise, filter, lfo, lfoGain);
  }

  private startForestBreeze(ctx: AudioContext) {
    if (!this.gainNode) return;
    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx);
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(700, ctx.currentTime);
    filter.Q.setValueAtTime(3.0, ctx.currentTime);

    // Subtle wind swell
    const lfo = ctx.createOscillator();
    lfo.frequency.setValueAtTime(0.25, ctx.currentTime);
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(250, ctx.currentTime);

    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    noise.connect(filter);
    filter.connect(this.gainNode);

    lfo.start();
    noise.start();
    this.activeNodes.push(noise, filter, lfo, lfoGain);
  }

  private startCafeAmbience(ctx: AudioContext) {
    if (!this.gainNode) return;
    // Layered warm low noise
    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx);
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(600, ctx.currentTime);

    noise.connect(filter);
    filter.connect(this.gainNode);
    noise.start();
    this.activeNodes.push(noise, filter);
  }

  private startCampfire(ctx: AudioContext) {
    if (!this.gainNode) return;
    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx);
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(950, ctx.currentTime);
    filter.Q.setValueAtTime(2.0, ctx.currentTime);

    noise.connect(filter);
    filter.connect(this.gainNode);
    noise.start();
    this.activeNodes.push(noise, filter);
  }

  public playGong() {
    const ctx = this.initContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(528, ctx.currentTime); // Solfeggio frequency 528 Hz
    osc.frequency.exponentialRampToValueAtTime(264, ctx.currentTime + 1.2);
    gain.gain.setValueAtTime(0.3, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.8);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.onended = () => {
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {}
    };
    osc.start();
    osc.stop(ctx.currentTime + 1.8);
  }
}

export const ambientAudio = new AmbientAudioEngine();
