// The reply's voice, played from decoded audio instead of an <audio> element.
//
// Inside the Android app only. There, the page's <audio> element makes the
// WebView ask Android for audio focus like a music player would: for a clip
// longer than a few seconds that is full focus (AUDIOFOCUS_GAIN), and on
// Android 12 and later the system fades the music app out and keeps it muted
// ("Manage audio focus", developer.android.com). So the voice that was meant
// to dip the music cut it off. Web Audio plays without asking for focus, and
// the app's own request (MusicDuck.kt: "may duck", while speaking) is then
// the only one, which is what dips the music instead.
//
// It stands in for the one element useReadAloud keeps, so it offers just the
// part of HTMLAudioElement that hook uses: src, play/pause, currentTime,
// duration, playbackRate, volume, the three on* handlers, and the
// "timeupdate" / "playing" listeners. If decoding fails it reports an error,
// as an element would, and the reply carries on with the next sentence.

import { voiceInput } from "@/lib/sprite/voiceTap";

type Listener = () => void;

export class BufferVoice {
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onloadedmetadata: (() => void) | null = null;
  muted = false;
  preservesPitch = true;

  private url = "";
  private buffer: AudioBuffer | null = null;
  private loading: Promise<void> | null = null;
  private node: AudioBufferSourceNode | null = null;
  private level: GainNode | null = null;
  private offset = 0;        // seconds into the clip where playback (re)starts
  private startedAt = 0;     // ctx time when the current node started
  private rate = 1;
  private vol = 1;
  private playing = false;
  private done = false;
  private ticker: number | undefined;
  private listeners = new Map<string, Set<Listener>>();
  /** Bumped on every src change, so a late decode can't play an old clip. */
  private gen = 0;

  static supported(): boolean {
    return voiceInput() !== null;
  }

  addEventListener(type: string, cb: Listener): void {
    (this.listeners.get(type) ?? this.listeners.set(type, new Set()).get(type)!).add(cb);
  }
  removeEventListener(type: string, cb: Listener): void { this.listeners.get(type)?.delete(cb); }
  private emit(type: string): void { this.listeners.get(type)?.forEach((f) => { try { f(); } catch { /* a listener's own problem */ } }); }

  get src(): string { return this.url; }
  set src(v: string) {
    this.halt();
    this.gen++;
    this.url = v;
    this.buffer = null;
    this.offset = 0;
    this.done = false;
    this.loading = v ? this.load(v, this.gen) : null;
  }

  get readyState(): number { return this.buffer ? 4 : 0; }
  get duration(): number { return this.buffer ? this.buffer.duration : NaN; }
  get paused(): boolean { return !this.playing; }
  get ended(): boolean { return this.done; }

  get currentTime(): number {
    const g = voiceInput();
    if (!this.playing || !g) return this.offset;
    return Math.min(this.duration || Infinity, this.offset + (g.ctx.currentTime - this.startedAt) * this.rate);
  }
  set currentTime(t: number) {
    const was = this.playing;
    this.halt();
    this.offset = Math.max(0, t || 0);
    this.done = false;
    if (was) void this.play();
  }

  get playbackRate(): number { return this.rate; }
  set playbackRate(r: number) {
    const at = this.currentTime;
    this.rate = r > 0 ? r : 1;
    if (this.node) { this.offset = at; this.startedAt = voiceInput()?.ctx.currentTime ?? 0; try { this.node.playbackRate.value = this.rate; } catch { /* next clip */ } }
  }

  get volume(): number { return this.vol; }
  set volume(v: number) {
    this.vol = Math.min(1, Math.max(0, v));
    if (this.level) try { this.level.gain.value = this.muted ? 0 : this.vol; } catch { /* no-op */ }
  }

  private async load(url: string, gen: number): Promise<void> {
    const g = voiceInput();
    try {
      if (!g) throw new Error("no audio context");
      const bytes = await (await fetch(url)).arrayBuffer();
      const buf = await g.ctx.decodeAudioData(bytes);
      if (gen !== this.gen) return;
      this.buffer = buf;
      this.onloadedmetadata?.();
    } catch {
      if (gen === this.gen) this.onerror?.();
      throw new Error("decode failed");
    }
  }

  async play(): Promise<void> {
    const g = voiceInput();
    if (!g) throw new DOMException("No audio", "NotSupportedError");
    if (g.ctx.state === "suspended") await g.ctx.resume().catch(() => { /* autoplay: stays silent */ });
    if (g.ctx.state !== "running") throw new DOMException("Audio is not allowed to start", "NotAllowedError");
    const gen = this.gen;
    if (!this.buffer) { await this.loading?.catch(() => { /* onerror already said */ }); }
    if (gen !== this.gen || !this.buffer || this.playing) return;
    if (this.offset >= this.buffer.duration) { this.finish(); return; }
    const node = g.ctx.createBufferSource();
    node.buffer = this.buffer;
    node.playbackRate.value = this.rate;
    const level = g.ctx.createGain();
    level.gain.value = this.muted ? 0 : this.vol;
    node.connect(level);
    level.connect(g.input);
    node.onended = () => { if (this.node === node) this.finish(); };
    this.node = node;
    this.level = level;
    this.startedAt = g.ctx.currentTime;
    this.playing = true;
    node.start(0, this.offset);
    this.emit("playing");
    this.ticker = window.setInterval(() => this.emit("timeupdate"), 250);
  }

  pause(): void {
    if (!this.playing) return;
    this.offset = this.currentTime;
    this.halt();
    this.emit("pause");
  }

  /** Stop the node without it counting as the end of the clip. */
  private halt(): void {
    window.clearInterval(this.ticker);
    this.ticker = undefined;
    const n = this.node;
    this.node = null;
    this.playing = false;
    if (n) { try { n.onended = null; n.stop(); } catch { /* already stopped */ } try { n.disconnect(); } catch { /* no-op */ } }
    if (this.level) { try { this.level.disconnect(); } catch { /* no-op */ } this.level = null; }
  }

  private finish(): void {
    this.halt();
    this.offset = this.buffer?.duration ?? 0;
    this.done = true;
    this.emit("ended");
    this.onended?.();
  }
}

/** The app's switch back to the element, for a phone where this misbehaves:
 *  localStorage "bw_voice_element" = "1". */
export function bufferVoiceOn(): boolean {
  try { if (localStorage.getItem("bw_voice_element") === "1") return false; } catch { /* storage off */ }
  return BufferVoice.supported();
}
