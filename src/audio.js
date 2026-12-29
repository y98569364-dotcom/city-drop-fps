// Audio pool for CITY DROP: OUTBREAK.
// Files live in public/assets/audio/<name>.mp3 (relative paths so Capacitor
// file serving works). Missing/unplayable files fail silently.

const FILES = [
  'wind_loop', 'landing_thud', 'rifle_fire', 'pistol_fire', 'reload',
  'dry_fire', 'hitmarker', 'headshot', 'creature_snarl', 'runner_scream',
  'brute_thump', 'boss_roar', 'hurt_grunt', 'heal_chime', 'pickup',
  'ambience_loop',
];

const POOL_SIZE = 4;

class AudioBank {
  constructor() {
    this.enabled = true;
    this.unlocked = false;
    this.pools = {};
    this.loops = {};
    for (const name of FILES) {
      this.pools[name] = [];
      for (let i = 0; i < POOL_SIZE; i++) {
        const el = new Audio(`assets/audio/${name}.mp3`);
        el.preload = 'auto';
        this.pools[name].push(el);
      }
    }
    this.poolIndex = {};
  }

  // Call from a user gesture (DROP IN tap) so playback is allowed.
  unlock() {
    this.unlocked = true;
  }

  play(name, volume = 1, rate = 1) {
    if (!this.enabled || !this.unlocked) return;
    const pool = this.pools[name];
    if (!pool) return;
    const idx = (this.poolIndex[name] = ((this.poolIndex[name] || 0) + 1) % pool.length);
    const el = pool[idx];
    try {
      el.volume = Math.max(0, Math.min(1, volume));
      el.playbackRate = rate;
      el.currentTime = 0;
      const p = el.play();
      if (p && p.catch) p.catch(() => {});
    } catch (e) { /* ignore */ }
  }

  startLoop(name, volume = 0.5) {
    if (!this.unlocked) return;
    if (!this.loops[name]) {
      const el = new Audio(`assets/audio/${name}.mp3`);
      el.loop = true;
      el.preload = 'auto';
      this.loops[name] = el;
    }
    const el = this.loops[name];
    el.volume = this.enabled ? volume : 0;
    el.dataset.volume = String(volume);
    const p = el.play();
    if (p && p.catch) p.catch(() => {});
  }

  setLoopVolume(name, volume) {
    const el = this.loops[name];
    if (!el) return;
    el.dataset.volume = String(volume);
    el.volume = this.enabled ? volume : 0;
  }

  stopLoop(name) {
    const el = this.loops[name];
    if (el) { el.pause(); el.currentTime = 0; }
  }

  setEnabled(on) {
    this.enabled = on;
    for (const name of Object.keys(this.loops)) {
      const el = this.loops[name];
      el.volume = on ? parseFloat(el.dataset.volume || '0.5') : 0;
    }
    if (!on) {
      for (const name of FILES) {
        for (const el of this.pools[name]) { try { el.pause(); } catch (e) {} }
      }
    }
  }

  // App backgrounded: silence everything; remember which loops were playing.
  pauseAll() {
    this._wasPlaying = [];
    for (const name of Object.keys(this.loops)) {
      const el = this.loops[name];
      if (!el.paused) { this._wasPlaying.push(name); el.pause(); }
    }
    for (const name of FILES) {
      for (const el of this.pools[name]) { try { el.pause(); } catch (e) {} }
    }
  }

  resumeLoops() {
    if (!this._wasPlaying) return;
    for (const name of this._wasPlaying) {
      const el = this.loops[name];
      if (el) { const p = el.play(); if (p && p.catch) p.catch(() => {}); }
    }
    this._wasPlaying = [];
  }
}

export const audio = new AudioBank();
