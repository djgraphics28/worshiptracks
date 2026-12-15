/**
 * Plays a song's stems in perfect sync with the Web Audio API.
 * Every stem is decoded into memory and started on the same audio-clock tick,
 * so the drums never drift from the click, unlike separate <audio> elements.
 */

export interface StemSource {
    id: number;
    url: string;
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

const PEAK_BUCKETS = 1200;

export class Multitrack {
    readonly context: AudioContext;
    private readonly master: GainNode;
    private readonly channels = new Map<number, Channel>();
    private readonly aborter = new AbortController();
    private startedAt = 0;
    private offset = 0;
    private loop: Loop | null = null;
    private disposed = false;
    playing = false;
    duration = 0;
    onEnded: (() => void) | null = null;

    constructor() {
        this.context = new AudioContext({ latencyHint: 'playback' });
        const compressor = this.context.createDynamicsCompressor();
        compressor.threshold.value = -6;
        compressor.ratio.value = 4;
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
                const response = await fetch(stem.url, { signal: this.aborter.signal });
                if (!response.ok) throw new Error(`Could not download ${stem.url}`);
                const data = await response.arrayBuffer();
                if (this.disposed) return;
                channel.buffer = await this.context.decodeAudioData(data);
                channel.peaks = peaksOf(channel.buffer);
                this.duration = Math.max(this.duration, channel.buffer.duration);
                onProgress?.(++loaded, stems.length);
            }),
        );
    }

    peaks(id: number) {
        return this.channels.get(id)?.peaks ?? new Float32Array();
    }

    get position() {
        if (!this.playing) return this.offset;
        const raw = this.offset + (this.context.currentTime - this.startedAt);
        if (this.loop && raw > this.loop.end) {
            const length = this.loop.end - this.loop.start;
            return this.loop.start + ((raw - this.loop.start) % length);
        }
        return Math.min(raw, this.duration);
    }

    async play() {
        if (this.playing || this.duration === 0) return;
        await this.context.resume();
        if (this.offset >= this.duration - 0.05) this.offset = 0;
        const when = this.context.currentTime + 0.05;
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
    }

    pause() {
        if (!this.playing) return;
        this.offset = this.position;
        this.stopSources();
        this.playing = false;
    }

    seek(seconds: number) {
        const wasPlaying = this.playing;
        if (wasPlaying) this.pause();
        this.offset = Math.max(0, Math.min(seconds, this.duration));
        if (wasPlaying) void this.play();
    }

    setLoop(loop: Loop | null) {
        this.loop = loop && loop.end - loop.start > 0.25 ? loop : null;
        if (this.playing) {
            const at = this.position;
            this.pause();
            this.offset = at;
            void this.play();
        }
    }

    /** Called every animation frame by the UI: stops at the end of the song. */
    tick() {
        if (this.playing && !this.loop && this.position >= this.duration - 0.01) {
            this.stopSources();
            this.playing = false;
            this.offset = this.duration;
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

    dispose() {
        this.disposed = true;
        this.aborter.abort();
        this.stopSources();
        this.playing = false;
        void this.context.close();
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
