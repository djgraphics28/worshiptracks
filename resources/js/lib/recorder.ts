/**
 * Records from the computer's audio inputs (an audio interface fed by the mixer, a USB mic…)
 * in the same audio clock as the player, so a take lines up with the stems to the sample once
 * the round-trip delay through the speakers or in-ears and back into the input is taken off.
 */

export interface InputDevice {
    id: string;
    label: string;
}

/** What one recording captured: 16-bit samples per armed input channel, from `frame` on. */
export interface RawTake {
    /** The audio-clock frame the first sample arrived on. */
    frame: number;
    channels: Int16Array[];
    sampleRate: number;
}

const CHUNK = 16384;

// Runs on the audio thread: reports each channel's peak level about 30 times a second, and while
// recording copies the armed channels out in chunks stamped with their audio-clock frame.
const CAPTURE = `
class Capture extends AudioWorkletProcessor {
    constructor() {
        super();
        this.keep = null;
        this.peaks = [];
        this.sinceLevels = 0;
        this.port.onmessage = (event) => {
            const message = event.data;
            if (message.type === 'record') {
                this.keep = message.channels;
                this.buffers = message.channels.map(() => new Int16Array(${CHUNK}));
                this.filled = 0;
            } else if (message.type === 'stop') {
                this.flush();
                this.keep = null;
                this.port.postMessage({ type: 'stopped' });
            }
        };
    }
    flush() {
        if (!this.keep || this.filled === 0) return;
        const channels = this.buffers.map((buffer) => buffer.slice(0, this.filled));
        this.port.postMessage({ type: 'chunk', frame: this.chunkFrame, channels }, channels.map((c) => c.buffer));
        this.filled = 0;
    }
    process(inputs) {
        const input = inputs[0] || [];
        const length = input[0] ? input[0].length : 128;
        for (let c = 0; c < input.length; c++) {
            let peak = this.peaks[c] || 0;
            const data = input[c];
            for (let i = 0; i < data.length; i++) {
                const value = Math.abs(data[i]);
                if (value > peak) peak = value;
            }
            this.peaks[c] = peak;
        }
        this.sinceLevels += length;
        if (this.sinceLevels >= sampleRate / 30) {
            this.port.postMessage({ type: 'levels', peaks: this.peaks.slice(0, input.length) });
            this.peaks = [];
            this.sinceLevels = 0;
        }
        if (this.keep) {
            if (this.filled === 0) this.chunkFrame = currentFrame;
            for (let k = 0; k < this.keep.length; k++) {
                const data = input[this.keep[k]];
                const buffer = this.buffers[k];
                for (let i = 0; i < length; i++) {
                    const value = data ? Math.max(-1, Math.min(1, data[i])) : 0;
                    buffer[this.filled + i] = value < 0 ? value * 32768 : value * 32767;
                }
            }
            this.filled += length;
            if (this.filled + 128 > ${CHUNK}) this.flush();
        }
        return true;
    }
}
registerProcessor('worshiptracks-capture', Capture);
`;

const loadedContexts = new WeakSet<BaseAudioContext>();

/** Why this page can't record, or null when it can. */
export function cannotRecord() {
    if (typeof window === 'undefined') return 'Recording works in the browser.';
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        return `Browsers only allow recording on a secure page. Open the app on this computer at http://localhost:${window.location.port || '8000'}, or over HTTPS.`;
    }
    if (typeof AudioWorkletNode === 'undefined') return 'This browser cannot record audio. Use Chrome, Edge or Safari.';
    return null;
}

export async function inputDevices(): Promise<InputDevice[]> {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
        .filter((device) => device.kind === 'audioinput' && device.deviceId !== 'communications')
        .map((device, index) => ({ id: device.deviceId, label: device.label || `Input ${index + 1}` }));
}

/** One audio input device, opened with all of its channels, metered and ready to record. */
export class AudioInput {
    /** Each channel's peak level since the last report, 0–1. */
    levels: number[] = [];
    private chunks: { frame: number; channels: Int16Array[] }[] = [];
    private stopped: (() => void) | null = null;

    private constructor(
        private readonly context: AudioContext,
        private readonly stream: MediaStream,
        private readonly source: MediaStreamAudioSourceNode,
        private readonly node: AudioWorkletNode,
        private readonly silence: GainNode,
        readonly channels: number,
        readonly deviceId: string,
    ) {
        node.port.onmessage = (event: MessageEvent) => {
            const message = event.data as
                | { type: 'levels'; peaks: number[] }
                | { type: 'chunk'; frame: number; channels: Int16Array[] }
                | { type: 'stopped' };
            if (message.type === 'levels') this.levels = message.peaks;
            else if (message.type === 'chunk') this.chunks.push({ frame: message.frame, channels: message.channels });
            else {
                this.stopped?.();
                this.stopped = null;
            }
        };
    }

    static async open(context: AudioContext, deviceId: string | null) {
        if (!loadedContexts.has(context)) {
            const url = URL.createObjectURL(new Blob([CAPTURE], { type: 'text/javascript' }));
            try {
                await context.audioWorklet.addModule(url);
            } finally {
                URL.revokeObjectURL(url);
            }
            loadedContexts.add(context);
        }
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
                ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
                channelCount: { ideal: 32 },
                echoCancellation: false,
                noiseSuppression: false,
                autoGainControl: false,
            },
        });
        const track = stream.getAudioTracks()[0];
        const settings = track.getSettings();
        const channels = Math.max(1, Math.min(32, settings.channelCount ?? 2));
        const source = context.createMediaStreamSource(stream);
        const node = new AudioWorkletNode(context, 'worshiptracks-capture', {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            outputChannelCount: [1],
            channelCount: channels,
            channelCountMode: 'explicit',
            channelInterpretation: 'discrete',
        });
        // The audio thread only runs nodes that lead to the speakers; this one leads there silently.
        const silence = context.createGain();
        silence.gain.value = 0;
        source.connect(node).connect(silence).connect(context.destination);
        return new AudioInput(context, stream, source, node, silence, channels, settings.deviceId ?? deviceId ?? '');
    }

    /** The delay the browser reports for sound to come in through this input, in seconds. */
    get latency() {
        const settings = this.stream.getAudioTracks()[0]?.getSettings() as MediaTrackSettings & { latency?: number };
        return settings?.latency ?? 0;
    }

    record(channels: number[]) {
        this.chunks = [];
        this.node.port.postMessage({ type: 'record', channels });
    }

    /** Stops recording and hands back everything recorded, in order. */
    async stop(): Promise<RawTake> {
        await new Promise<void>((resolve) => {
            this.stopped = resolve;
            this.node.port.postMessage({ type: 'stop' });
        });
        const chunks = this.chunks;
        this.chunks = [];
        const sampleRate = this.context.sampleRate;
        if (chunks.length === 0) return { frame: 0, channels: [], sampleRate };
        const first = chunks[0].frame;
        const last = chunks[chunks.length - 1];
        const length = last.frame + last.channels[0].length - first;
        const channels = chunks[0].channels.map(() => new Int16Array(length));
        for (const chunk of chunks) {
            chunk.channels.forEach((data, index) => channels[index].set(data, chunk.frame - first));
        }
        return { frame: first, channels, sampleRate };
    }

    close() {
        this.stopped?.();
        this.source.disconnect();
        this.node.disconnect();
        this.silence.disconnect();
        this.node.port.onmessage = null;
        for (const track of this.stream.getTracks()) track.stop();
    }
}

/**
 * The delay the browser reports from when the player schedules a sound until a musician playing
 * along to it is heard back on an input, in seconds. Measuring it with `measureDelay` is better.
 */
export function estimatedDelay(context: AudioContext, input: AudioInput) {
    return (context.outputLatency || 0) + (context.baseLatency || 0) + input.latency;
}

/** Choices for which input channels feed a take: each channel alone, and pairs in stereo. */
export function channelChoices(count: number) {
    const choices: { value: string; label: string }[] = [];
    for (let channel = 0; channel < count; channel++) {
        choices.push({ value: String(channel), label: `Input ${channel + 1}` });
    }
    for (let channel = 0; channel + 1 < count; channel += 2) {
        choices.push({ value: `${channel},${channel + 1}`, label: `Inputs ${channel + 1}+${channel + 2} (stereo)` });
    }
    return choices;
}

export function parseChannels(value: string) {
    return value.split(',').map(Number);
}

const FADE_SECONDS = 0.005;

/**
 * Puts a take where it belongs in the song: `songAtFirst` is the song position the first sample
 * was played at. Over an existing stem (`base`), only `from` onwards is replaced, faded in and out
 * over a few milliseconds so the joins don't click; a new stem keeps everything recorded.
 */
export function placeTake(
    context: BaseAudioContext,
    take: RawTake,
    songAtFirst: number,
    duration: number,
    base: AudioBuffer | null,
    from: number,
) {
    const rate = take.sampleRate;
    const recorded = take.channels[0]?.length ?? 0;
    const startFrame = Math.round(songAtFirst * rate);
    const channelCount = base ? base.numberOfChannels : Math.min(2, take.channels.length);
    const length = Math.max(Math.ceil(duration * rate), base?.length ?? 0, startFrame + recorded, 1);
    const buffer = context.createBuffer(channelCount, length, rate);
    const sampleAt = (channel: number, index: number) => {
        if (take.channels.length === 1 || channelCount === 1) {
            let sum = 0;
            for (const data of take.channels) sum += data[index];
            return sum / take.channels.length / 32768;
        }
        return take.channels[Math.min(channel, take.channels.length - 1)][index] / 32768;
    };

    const begin = Math.max(0, base ? Math.round(from * rate) : 0, startFrame);
    const end = Math.min(length, startFrame + recorded);
    const fade = base ? Math.round(FADE_SECONDS * rate) : 0;
    for (let channel = 0; channel < channelCount; channel++) {
        const out = buffer.getChannelData(channel);
        if (base) out.set(base.getChannelData(channel).subarray(0, Math.min(base.length, length)));
        for (let at = begin; at < end; at++) {
            const value = sampleAt(channel, at - startFrame);
            const mix = fade > 0 ? Math.min(1, (at - begin) / fade, (end - at) / fade) : 1;
            out[at] = mix >= 1 ? value : out[at] * (1 - mix) + value * mix;
        }
    }
    return { buffer, start: begin / rate, end: Math.max(begin, end) / rate };
}

/**
 * Finds the round-trip delay by playing clicks through `output` and listening for them on one input
 * channel: the computer's output has to come back in, as it does when the mixer feeds the input.
 */
export async function measureDelay(
    context: AudioContext,
    input: AudioInput,
    channel: number,
    output: AudioNode,
): Promise<number> {
    await context.resume();
    const clicks = 6;
    const gap = 0.6;
    input.record([channel]);
    const first = context.currentTime + 0.4;
    const times: number[] = [];
    for (let index = 0; index < clicks; index++) {
        const at = first + index * gap;
        times.push(at);
        const oscillator = context.createOscillator();
        oscillator.frequency.value = 1500;
        const envelope = context.createGain();
        envelope.gain.setValueAtTime(0.9, at);
        envelope.gain.exponentialRampToValueAtTime(0.001, at + 0.03);
        oscillator.connect(envelope).connect(output);
        oscillator.start(at);
        oscillator.stop(at + 0.04);
    }
    await new Promise((resolve) => setTimeout(resolve, (first - context.currentTime + clicks * gap + 0.3) * 1000));
    const take = await input.stop();
    const data = take.channels[0];
    if (!data) throw new Error('Nothing was recorded.');

    const delays: number[] = [];
    for (const at of times) {
        const startIndex = Math.max(0, Math.round(at * take.sampleRate) - take.frame);
        const stopIndex = Math.min(data.length, startIndex + Math.round(gap * 0.8 * take.sampleRate));
        let loudest = 0;
        for (let i = startIndex; i < stopIndex; i++) loudest = Math.max(loudest, Math.abs(data[i]));
        if (loudest < 400) continue;
        for (let i = startIndex; i < stopIndex; i++) {
            if (Math.abs(data[i]) >= loudest * 0.3) {
                delays.push((take.frame + i) / take.sampleRate - at);
                break;
            }
        }
    }
    if (delays.length < clicks / 2) {
        throw new Error(
            "The clicks didn't come back on that input. Send the computer's sound back into it and try again.",
        );
    }
    delays.sort((a, b) => a - b);
    return delays[Math.floor(delays.length / 2)];
}

/** Plays a count-in through `output`: one bar of clicks ending at `until`, accented on the one. */
export function countIn(context: AudioContext, output: AudioNode, until: number, beats: number, bpm: number) {
    const period = 60 / bpm;
    for (let beat = 0; beat < beats; beat++) {
        const at = until - (beats - beat) * period;
        const oscillator = context.createOscillator();
        oscillator.frequency.value = beat === 0 ? 1600 : 1100;
        const envelope = context.createGain();
        envelope.gain.setValueAtTime(beat === 0 ? 0.6 : 0.4, at);
        envelope.gain.exponentialRampToValueAtTime(0.001, at + 0.04);
        oscillator.connect(envelope).connect(output);
        oscillator.start(at);
        oscillator.stop(at + 0.05);
    }
}
