/**
 * Plays a song's stems in perfect sync with the Web Audio API.
 * Every stem is decoded into memory and started on the same audio-clock tick,
 * so the drums never drift from the click, unlike separate <audio> elements.
 */

export interface StemSource {
    id: number;
    url: string;
    /** The file's bytes when they were downloaded ahead, as Live does with the next song. */
    data?: Promise<ArrayBuffer>;
}

interface Channel {
    buffer: AudioBuffer | null;
    gain: GainNode;
    panner: StereoPannerNode;
    analyser: AnalyserNode;
    source: AudioBufferSourceNode | null;
    peaks: Float32Array;
    meter: Float32Array<ArrayBuffer>;
}

export interface Loop {
    start: number;
    end: number;
}

/** Where playback is: `position` in the song is heard at `at` on the audio clock. */
export interface Transport {
    playing: boolean;
    position: number;
    at: number;
    loop: Loop | null;
}

const PEAK_BUCKETS = 1200;

export class Multitrack {
    readonly context: AudioContext;
    private readonly ownsContext: boolean;
    private readonly master: GainNode;
    private readonly compressor: DynamicsCompressorNode;
    private readonly channels = new Map<number, Channel>();
    private readonly aborter = new AbortController();
    private startedAt = 0;
    private offset = 0;
    private loop: Loop | null = null;
    private disposed = false;
    playing = false;
    duration = 0;
    onEnded: (() => void) | null = null;
    /** Seconds between pressing play and the music starting, so phones following along start with it. */
    lead = 0;
    /** Told each time playback starts, stops or moves, for the phones following along in Live. */
    onTransport: ((transport: Transport) => void) | null = null;

    /** Pass an audio context to share it between songs, as a phone in Live does: iOS only lets a tap start one. */
    constructor(context?: AudioContext) {
        this.ownsContext = !context;
        this.context = context ?? new AudioContext({ latencyHint: 'playback' });
        const compressor = this.context.createDynamicsCompressor();
        compressor.threshold.value = -6;
        compressor.ratio.value = 4;
        this.compressor = compressor;
        this.master = this.context.createGain();
        this.master.gain.value = 0.8;
        this.master.connect(compressor).connect(this.context.destination);
    }

    async load(stems: StemSource[], onProgress?: (loaded: number, total: number) => void) {
        let loaded = 0;
        onProgress?.(0, stems.length);
        await Promise.all(
            stems.map(async (stem) => {
                const channel = this.channel(stem.id);
                const data = await (stem.data ?? this.download(stem.url));
                if (this.disposed) return;
                channel.buffer = await this.context.decodeAudioData(data);
                channel.peaks = peaksOf(channel.buffer);
                this.duration = Math.max(this.duration, channel.buffer.duration);
                onProgress?.(++loaded, stems.length);
            }),
        );
    }

    private async download(url: string) {
        const response = await fetch(url, { signal: this.aborter.signal });
        if (!response.ok) throw new Error(`Could not download ${url}`);
        return response.arrayBuffer();
    }

    peaks(id: number) {
        return this.channels.get(id)?.peaks ?? new Float32Array();
    }

    get position() {
        if (!this.playing) return this.offset;
        const raw = this.offset + Math.max(0, this.context.currentTime - this.startedAt);
        if (this.loop && raw > this.loop.end) {
            const length = this.loop.end - this.loop.start;
            return this.loop.start + ((raw - this.loop.start) % length);
        }
        return Math.min(raw, this.duration);
    }

    /** Starts playing, now or at a time on the audio clock (after a count-in). */
    async play(at?: number) {
        if (this.playing || this.duration === 0) return;
        await this.context.resume();
        if (this.offset >= this.duration - 0.05) this.offset = 0;
        this.start(Math.max(at ?? 0, this.context.currentTime + Math.max(0.05, this.lead)));
    }

    /**
     * Plays from `position`, heard at `at` on the audio clock: in step with the leader in Live.
     * When that moment has passed, it starts further into the song.
     */
    async playFrom(position: number, at: number) {
        if (this.duration === 0) return;
        await this.context.resume();
        if (this.playing) {
            this.stopSources();
            this.playing = false;
        }
        const when = Math.max(at, this.context.currentTime + 0.05);
        this.offset = this.wrap(position + (when - at));
        if (this.offset >= this.duration) {
            this.offset = this.duration;
            return;
        }
        this.start(when);
    }

    private start(when: number) {
        for (const channel of this.channels.values()) {
            if (!channel.buffer) continue;
            const source = this.context.createBufferSource();
            source.buffer = channel.buffer;
            if (this.loop) {
                source.loop = true;
                source.loopStart = this.loop.start;
                source.loopEnd = this.loop.end;
            }
            source.connect(channel.gain);
            source.start(when, Math.min(this.offset, channel.buffer.duration));
            channel.source = source;
        }
        this.startedAt = when;
        this.playing = true;
        this.onTransport?.({ playing: true, position: this.offset, at: when, loop: this.loop });
    }

    /** A position inside the loop, when one is set and the position has gone past its end. */
    private wrap(position: number) {
        if (!this.loop || position <= this.loop.end) return position;
        const length = this.loop.end - this.loop.start;
        return this.loop.start + ((position - this.loop.start) % length);
    }

    /** Where playback is now, as `onTransport` reports it: before a delayed start, where it will start. */
    transport(): Transport {
        const at = this.playing ? Math.max(this.context.currentTime, this.startedAt) : this.context.currentTime;
        return { playing: this.playing, position: this.position, at, loop: this.loop };
    }

    /** Picks up again right after a jump or a new loop, without the lead that pressing play waits. */
    private restart() {
        this.start(this.context.currentTime + 0.05);
    }

    /** The song position at a time on the audio clock, while playing without a loop. */
    songTimeAt(contextTime: number) {
        return this.offset + (contextTime - this.startedAt);
    }

    /** Where sounds go to be heard with the song: through the master volume and compressor. */
    get output(): AudioNode {
        return this.master;
    }

    buffer(id: number) {
        return this.channels.get(id)?.buffer ?? null;
    }

    /** Adds a stem that is not saved yet, such as a take to listen back to. */
    setBuffer(id: number, buffer: AudioBuffer) {
        const channel = this.channel(id);
        channel.buffer = buffer;
        channel.peaks = peaksOf(buffer);
        this.duration = Math.max(this.duration, buffer.duration);
    }

    remove(id: number) {
        const channel = this.channels.get(id);
        if (!channel) return;
        try {
            channel.source?.stop();
        } catch {
            // already stopped
        }
        channel.source?.disconnect();
        channel.gain.disconnect();
        channel.panner.disconnect();
        this.channels.delete(id);
        this.duration = Math.max(0, ...[...this.channels.values()].map((other) => other.buffer?.duration ?? 0));
    }

    pause() {
        if (!this.playing) return;
        this.offset = this.position;
        this.stopSources();
        this.playing = false;
        this.stopped();
    }

    seek(seconds: number) {
        const wasPlaying = this.playing;
        if (wasPlaying) this.pause();
        this.offset = Math.max(0, Math.min(seconds, this.duration));
        if (wasPlaying) this.restart();
        else this.stopped();
    }

    setLoop(loop: Loop | null) {
        this.loop = loop && loop.end - loop.start > 0.25 ? loop : null;
        if (this.playing) {
            const at = this.position;
            this.pause();
            this.offset = at;
            this.restart();
        }
    }

    /** Called every animation frame by the UI: stops at the end of the song. */
    tick() {
        if (this.playing && !this.loop && this.position >= this.duration - 0.01) {
            this.stopSources();
            this.playing = false;
            this.offset = this.duration;
            this.stopped();
            this.onEnded?.();
        }
    }

    setGain(id: number, value: number) {
        const channel = this.channels.get(id);
        channel?.gain.gain.setTargetAtTime(value, this.context.currentTime, 0.015);
    }

    setPan(id: number, value: number) {
        const channel = this.channels.get(id);
        channel?.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, value)), this.context.currentTime, 0.015);
    }

    setMaster(value: number) {
        this.master.gain.setTargetAtTime(value, this.context.currentTime, 0.015);
    }

    /** The channel's current level, 0–1, for the meters. */
    level(id: number) {
        const channel = this.channels.get(id);
        if (!channel || !this.playing) return 0;
        channel.analyser.getFloatTimeDomainData(channel.meter);
        let sum = 0;
        for (const sample of channel.meter) sum += sample * sample;
        return Math.min(1, Math.sqrt(sum / channel.meter.length) * 3.2);
    }

    /**
     * Renders the whole song with these levels through the same master chain, faster than real
     * time. Silent channels are left out.
     */
    async renderMix(levels: Map<number, { gain: number; pan: number }>, master: number) {
        const sampleRate = this.context.sampleRate;
        const offline = new OfflineAudioContext(2, Math.max(1, Math.ceil(this.duration * sampleRate)), sampleRate);
        const compressor = offline.createDynamicsCompressor();
        compressor.threshold.value = -6;
        compressor.ratio.value = 4;
        const out = offline.createGain();
        out.gain.value = master;
        out.connect(compressor).connect(offline.destination);
        for (const [id, channel] of this.channels) {
            const level = levels.get(id);
            if (!channel.buffer || !level || level.gain === 0) continue;
            const source = offline.createBufferSource();
            source.buffer = channel.buffer;
            const gain = offline.createGain();
            gain.gain.value = level.gain;
            const panner = offline.createStereoPanner();
            panner.pan.value = Math.max(-1, Math.min(1, level.pan));
            source.connect(gain).connect(panner).connect(out);
            source.start(0);
        }
        return offline.startRendering();
    }

    dispose() {
        this.disposed = true;
        this.aborter.abort();
        this.stopSources();
        this.playing = false;
        if (this.ownsContext) {
            void this.context.close();
        } else {
            this.master.disconnect();
            this.compressor.disconnect();
        }
    }

    private channel(id: number): Channel {
        const existing = this.channels.get(id);
        if (existing) return existing;
        const gain = this.context.createGain();
        const panner = this.context.createStereoPanner();
        const analyser = this.context.createAnalyser();
        analyser.fftSize = 1024;
        gain.connect(panner).connect(this.master);
        gain.connect(analyser);
        const channel: Channel = {
            buffer: null,
            gain,
            panner,
            analyser,
            source: null,
            peaks: new Float32Array(),
            meter: new Float32Array(analyser.fftSize),
        };
        this.channels.set(id, channel);
        return channel;
    }

    private stopped() {
        this.onTransport?.({ playing: false, position: this.offset, at: this.context.currentTime, loop: this.loop });
    }

    private stopSources() {
        for (const channel of this.channels.values()) {
            try {
                channel.source?.stop();
            } catch {
                // already stopped
            }
            channel.source?.disconnect();
            channel.source = null;
        }
    }
}

function peaksOf(buffer: AudioBuffer) {
    const peaks = new Float32Array(PEAK_BUCKETS);
    const size = Math.max(1, Math.floor(buffer.length / PEAK_BUCKETS));
    for (let c = 0; c < buffer.numberOfChannels; c++) {
        const data = buffer.getChannelData(c);
        for (let bucket = 0; bucket < PEAK_BUCKETS; bucket++) {
            let max = 0;
            const start = bucket * size;
            for (let i = start; i < start + size && i < data.length; i += 4) {
                const value = Math.abs(data[i]);
                if (value > max) max = value;
            }
            if (max > peaks[bucket]) peaks[bucket] = max;
        }
    }
    let loudest = 0;
    for (const value of peaks) loudest = Math.max(loudest, value);
    if (loudest > 0) for (let i = 0; i < peaks.length; i++) peaks[i] /= loudest;
    return peaks;
}

/** Fader position (0–100) to gain, on a curve that feels like a real console. */
export function faderGain(value: number) {
    const x = value / 100;
    return x * x * 1.25;
}

export function faderDb(value: number) {
    const gain = faderGain(value);
    if (gain <= 0.0001) return '-∞';
    const db = 20 * Math.log10(gain);
    return `${db > 0 ? '+' : ''}${db.toFixed(1)}`;
}

/** 16-bit WAV of a rendered mix or a take: mono stays mono, anything more is stereo. */
export function wavOf(buffer: AudioBuffer) {
    const channels =
        buffer.numberOfChannels === 1
            ? [buffer.getChannelData(0)]
            : [buffer.getChannelData(0), buffer.getChannelData(1)];
    const frameBytes = channels.length * 2;
    const bytes = new ArrayBuffer(44 + buffer.length * frameBytes);
    const view = new DataView(bytes);
    const text = (at: number, value: string) => {
        for (let i = 0; i < value.length; i++) {
            view.setUint8(at + i, value.charCodeAt(i));
        }
    };
    text(0, 'RIFF');
    view.setUint32(4, 36 + buffer.length * frameBytes, true);
    text(8, 'WAVEfmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels.length, true);
    view.setUint32(24, buffer.sampleRate, true);
    view.setUint32(28, buffer.sampleRate * frameBytes, true);
    view.setUint16(32, frameBytes, true);
    view.setUint16(34, 16, true);
    text(36, 'data');
    view.setUint32(40, buffer.length * frameBytes, true);
    let at = 44;
    for (let i = 0; i < buffer.length; i++) {
        for (const data of channels) {
            const sample = Math.max(-1, Math.min(1, data[i]));
            view.setInt16(at, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
            at += 2;
        }
    }
    return new Blob([bytes], { type: 'audio/wav' });
}
