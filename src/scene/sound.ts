import { FIRING_ORDER } from '../engine/cycle.ts';
import type { Readings } from '../engine/performance.ts';

// One 720 degree cycle as a loop of four exhaust beats, played as fast as the engine turns. A dead cylinder leaves its
// beat out, so a miss is heard the way a mechanic hears it.
const LOOP_SECONDS = 0.1;
const LOOP_RPM = 120 / LOOP_SECONDS;

export class EngineSound {
  private context = new AudioContext();
  private gain = this.context.createGain();
  private source: AudioBufferSourceNode | null = null;
  private beats = '';

  constructor() {
    const tone = this.context.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 1500;
    this.gain.gain.value = 0;
    this.gain.connect(tone).connect(this.context.destination);
  }

  private loop(work: number[]) {
    const rate = this.context.sampleRate;
    const length = Math.round(LOOP_SECONDS * rate);
    const buffer = this.context.createBuffer(1, length, rate);
    const data = buffer.getChannelData(0);
    work.forEach((power, i) => {
      const start = Math.round((i / 4) * length);
      for (let n = 0; n < length; n += 1) {
        const t = n / rate;
        const body = Math.sin(2 * Math.PI * (88 + i * 3) * t) * Math.exp(-t * 48);
        const crack = (Math.random() * 2 - 1) * Math.exp(-t * 190) * 0.5;
        data[(start + n) % length] += (0.08 + 0.92 * Math.max(0, power)) * (body + crack) * 0.55;
      }
    });
    return buffer;
  }

  update(readings: Readings) {
    const turning = readings.rpm > 120;
    this.gain.gain.setTargetAtTime(turning ? 0.16 + 0.2 * Math.min(1, readings.rpm / 2400) : 0, this.context.currentTime, 0.08);
    if (!turning) return;
    const work = FIRING_ORDER.map((c) => Math.round(Math.max(0, readings.work[c]) * 5) / 5);
    if (work.join() !== this.beats) {
      this.beats = work.join();
      this.source?.stop();
      this.source = this.context.createBufferSource();
      this.source.buffer = this.loop(work);
      this.source.loop = true;
      this.source.connect(this.gain);
      this.source.start();
    }
    this.source!.playbackRate.setTargetAtTime(readings.rpm / LOOP_RPM, this.context.currentTime, 0.05);
  }

  close() { void this.context.close(); }
}
