export type AmbientSoundType = "off" | "rain" | "brown_noise" | "cafe" | "vinyl";

class AmbientMixer {
  private ctx: AudioContext | null = null;
  private source: AudioBufferSourceNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private secondaryFilter: BiquadFilterNode | null = null;
  private gain: GainNode | null = null;
  private currentSound: AmbientSoundType = "off";
  private volume = 0.45; // 0..1 UI slider, scaled to max 0.35 gain

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private buildNoiseBuffer(
    ctx: AudioContext,
    type: Exclude<AmbientSoundType, "off">
  ): AudioBuffer {
    const durationSec = 6;
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * durationSec;
    const buffer = ctx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lastOut = 0;
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;

      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        if (type === "brown_noise") {
          lastOut = (lastOut + 0.02 * white) / 1.02;
          data[i] = lastOut * 2.8;
        } else if (type === "rain") {
          // Pink-leaning rainfall with subtle droplet modulation
          b0 = 0.99765 * b0 + white * 0.099046;
          b1 = 0.963 * b1 + white * 0.2965164;
          b2 = 0.57 * b2 + white * 1.0526913;
          const droplet = Math.random() > 0.9985 ? (Math.random() - 0.5) * 0.7 : 0;
          data[i] = (b0 + b1 + b2 + white * 0.18) * 0.14 + droplet;
        } else if (type === "cafe") {
          // Warm low-mid room murmur
          b0 = 0.998 * b0 + white * 0.05;
          const mod = 0.65 + 0.35 * Math.sin((i / sampleRate) * 1.7 + ch);
          data[i] = b0 * 1.3 * mod + white * 0.015;
        } else {
          // Vinyl: warm floor + delicate random dust crackles
          lastOut = (lastOut + 0.015 * white) / 1.015;
          const crackle =
            Math.random() > 0.9992 ? (Math.random() * 2 - 1) * 0.55 : 0;
          data[i] = lastOut * 1.1 + crackle;
        }
      }

      // Smooth fade at loop boundary to prevent click
      const fadeSamples = Math.min(2048, Math.floor(length / 10));
      for (let i = 0; i < fadeSamples; i++) {
        const alpha = i / fadeSamples;
        data[i] *= alpha;
        data[length - 1 - i] *= alpha;
      }
    }
    return buffer;
  }

  public getSound(): AmbientSoundType {
    return this.currentSound;
  }

  public getVolume(): number {
    return this.volume;
  }

  public setSound(type: AmbientSoundType): void {
    this.currentSound = type;
    if (type === "off") {
      this.stop();
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) return;

    this.stopNodesOnly();

    const buffer = this.buildNoiseBuffer(ctx, type);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    const secondary = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    if (type === "rain") {
      filter.type = "highpass";
      filter.frequency.value = 380;
      secondary.type = "lowpass";
      secondary.frequency.value = 4200;
    } else if (type === "brown_noise") {
      filter.type = "lowpass";
      filter.frequency.value = 420;
      secondary.type = "lowpass";
      secondary.frequency.value = 600;
    } else if (type === "cafe") {
      filter.type = "bandpass";
      filter.frequency.value = 650;
      filter.Q.value = 0.7;
      secondary.type = "lowpass";
      secondary.frequency.value = 1800;
    } else {
      filter.type = "highpass";
      filter.frequency.value = 160;
      secondary.type = "lowpass";
      secondary.frequency.value = 3400;
    }

    const targetGain = Math.max(0, Math.min(0.35, this.volume * 0.35));
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.18);

    source.connect(filter);
    filter.connect(secondary);
    secondary.connect(gain);
    gain.connect(ctx.destination);
    source.start();

    this.source = source;
    this.filter = filter;
    this.secondaryFilter = secondary;
    this.gain = gain;
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.ctx && this.gain && this.currentSound !== "off") {
      const targetGain = Math.max(0, Math.min(0.35, this.volume * 0.35));
      this.gain.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.08);
    }
  }

  private stopNodesOnly(): void {
    try {
      this.source?.stop();
      this.source?.disconnect();
      this.filter?.disconnect();
      this.secondaryFilter?.disconnect();
      this.gain?.disconnect();
    } catch {
      // ignore disconnect errors
    }
    this.source = null;
    this.filter = null;
    this.secondaryFilter = null;
    this.gain = null;
  }

  public stop(): void {
    this.currentSound = "off";
    if (this.ctx && this.gain) {
      try {
        this.gain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
      } catch {
        // ignore
      }
    }
    const src = this.source;
    const flt = this.filter;
    const sec = this.secondaryFilter;
    const gn = this.gain;
    this.source = null;
    this.filter = null;
    this.secondaryFilter = null;
    this.gain = null;
    if (src) {
      setTimeout(() => {
        try {
          src.stop();
          src.disconnect();
          flt?.disconnect();
          sec?.disconnect();
          gn?.disconnect();
        } catch {
          // ignore
        }
      }, 180);
    }
  }
}

let sharedMixer: AmbientMixer | null = null;

export function getAmbientMixer(): AmbientMixer {
  if (!sharedMixer) {
    sharedMixer = new AmbientMixer();
  }
  return sharedMixer;
}
