const noiseSeconds = 1.2;
const loud = 0.45;
const closeAfterMs = 1300;

export type CrackSound = { crack(volume: number): void; close(): void };

export function createCrackSound(): CrackSound {
  let audio: AudioContext | null = null;
  let noise: AudioBuffer | null = null;

  function noiseOf(context: AudioContext): AudioBuffer {
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * noiseSeconds), context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let at = 0; at < samples.length; at++) samples[at] = Math.random() * 2 - 1;
    return buffer;
  }

  function fade(out: AudioNode, start: number, level: number, seconds: number): GainNode {
    const gain = out.context.createGain();
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(level, start + 0.001);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    gain.connect(out);
    return gain;
  }

  function burst(out: AudioNode, buffer: AudioBuffer, start: number, part: { type: BiquadFilterType; frequency: number; quality: number; gain: number; seconds: number }): void {
    const source = out.context.createBufferSource();
    const filter = out.context.createBiquadFilter();
    source.buffer = buffer;
    filter.type = part.type;
    filter.frequency.value = part.frequency;
    filter.Q.value = part.quality;
    source.connect(filter).connect(fade(out, start, part.gain, part.seconds));
    source.start(start, Math.random() * 0.1, part.seconds);
  }

  function thump(out: AudioNode, start: number, pitch: number): void {
    const tone = out.context.createOscillator();
    tone.frequency.setValueAtTime(260 * pitch, start);
    tone.frequency.exponentialRampToValueAtTime(75 * pitch, start + 0.07);
    tone.connect(fade(out, start, 0.5, 0.22));
    tone.start(start);
    tone.stop(start + 0.22);
  }

  return {
    crack(volume) {
      if (volume === 0) return;
      audio ??= new AudioContext();
      noise ??= noiseOf(audio);
      void audio.resume();
      const out = audio.createGain();
      out.gain.value = loud * volume;
      out.connect(audio.destination);
      const start = audio.currentTime + 0.002;
      const pitch = 0.88 + Math.random() * 0.24;
      thump(out, start, pitch);
      burst(out, noise, start, { type: 'highpass', frequency: 1500 * pitch, quality: 0.7, gain: 0.7, seconds: 0.07 });
      burst(out, noise, start, { type: 'bandpass', frequency: 1400 * pitch, quality: 0.7, gain: 1.5, seconds: 0.35 });
      burst(out, noise, start + 0.01, { type: 'bandpass', frequency: 700 * pitch, quality: 0.6, gain: 0.8, seconds: 1 });
      burst(out, noise, start + 0.12, { type: 'bandpass', frequency: 1300 * pitch, quality: 0.8, gain: 0.5, seconds: 0.5 });
    },
    close() {
      const last = audio;
      if (last !== null) setTimeout(() => void last.close(), closeAfterMs);
      audio = null;
    },
  };
}
