// === CONTEXT ===
// Purpose:     Sounds of the dice: a hit on felt, on wood, on another die; rattling while shaken.
// Decisions:   Sounds are computed, not recorded: no files to load or license.
//              A throw is not a finished sound but one hit per impact of the simulation (`hits` in throw.js),
//              so sound and picture match for any throw.
//              Off until switched on: dice are often thrown where others sit.
// Constraints: Browsers let a page sound only after a tap; a shake is none. unlock() must therefore run in
//              every tap, not only in the one that switches the sound on (iOS also pauses it in between).
//              After the page was in the background, Safari can stay silent although it says "running"
//              (WebKit bug 291892); so the context is thrown away then and made anew at the next tap.
//              On iPhones the silent switch is respected on purpose (no audioSession "playback").
// Invariants:  All hits of a throw are planned at its start; stop() must cancel them when a throw is skipped.
// Tests:       node --test tools/test_sound.js; tools/test_page.py
// === END CONTEXT ===

// Each sound: decaying tones [Hz, loudness, seconds to fade] and a noise [loudness, seconds, dullness 0..1].
const SOUNDS = {
  felt: { tones: [[95, 0.9, 0.035], [170, 0.5, 0.025]], noise: [0.5, 0.018, 0.93], length: 0.16 },
  wood: { tones: [[410, 0.7, 0.035], [930, 0.45, 0.02], [1720, 0.25, 0.012]], noise: [0.35, 0.006, 0.6], length: 0.2 },
  die: { tones: [[2350, 0.5, 0.009], [3900, 0.4, 0.007], [6100, 0.25, 0.004]], noise: [0.3, 0.002, 0.1], length: 0.06 },
};
export const KINDS = Object.keys(SOUNDS);
const LOUDNESS = { felt: 0.9, wood: 0.6, die: 0.4 };

export function samples(kind, rate) {
  const { tones, noise: [loud, fade, dull], length } = SOUNDS[kind], out = new Float32Array(Math.ceil(length * rate));
  let low = 0, peak = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    low = dull * low + (1 - dull) * (Math.random() * 2 - 1);
    let x = loud * Math.exp(-t / fade) * low / Math.sqrt(1 - dull);
    for (const [hz, a, tau] of tones) x += a * Math.exp(-t / tau) * Math.sin(2 * Math.PI * hz * t);
    out[i] = x * Math.min(1, t / 0.0005) * Math.min(1, (length - t) / 0.01);
    peak = Math.max(peak, Math.abs(out[i]));
  }
  return out.map(x => x / peak);
}

export class Sound {
  constructor() { this.on = false; this.playing = new Set(); }

  unlock() {
    if (!this.on || typeof AudioContext === 'undefined') return;
    if (!this.context) {
      const c = this.context = new AudioContext();
      this.out = c.createDynamicsCompressor();             // many dice at once must not distort
      this.out.connect(c.destination);
      this.buffers = Object.fromEntries(KINDS.map(k => {
        const data = samples(k, c.sampleRate), b = c.createBuffer(1, data.length, c.sampleRate);
        b.copyToChannel(data, 0);
        return [k, b];
      }));
    }
    if (this.context.state !== 'running') this.context.resume().catch(() => {});
  }

  sleep() { this.stop(); this.context?.close().catch(() => {}); this.context = null; }

  hit(kind, strength, delay = 0) {
    const c = this.context, source = c.createBufferSource(), gain = c.createGain();
    source.buffer = this.buffers[kind];
    source.playbackRate.value = 0.9 + 0.2 * Math.random();   // no two dice sound alike
    gain.gain.value = LOUDNESS[kind] * strength ** 0.6;      // most hits are weak (half are below 0.2) and would be lost
    source.connect(gain).connect(this.out);
    source.onended = () => this.playing.delete(source);
    this.playing.add(source);
    source.start(c.currentTime + delay);
  }
  get ready() { return this.on && this.context?.state === 'running'; }

  // `seconds` = how long the picture takes for the whole recording.
  throw({ hits, count }, seconds) {
    if (!this.ready) return;
    for (const { at, kind, strength } of hits) this.hit(kind, strength, at / (count - 1) * seconds);
  }
  rattle(dice) {
    clearTimeout(this.timer);
    const next = () => {
      if (this.ready) this.hit(Math.random() < 0.6 && dice > 1 ? 'die' : 'wood', 0.25 + 0.5 * Math.random());
      this.timer = setTimeout(next, (25 + 70 * Math.random()) * (dice > 4 ? 0.6 : 1));
    };
    next();
  }
  stop() {
    clearTimeout(this.timer);
    for (const s of this.playing) s.stop();
    this.playing.clear();
  }
}
