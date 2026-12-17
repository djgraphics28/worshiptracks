/**
 * Click tracks that stand on their own in a setlist, in place of a song. Every device makes the
 * same click from the same settings, so phones in Live play it in step without downloading
 * anything, and the leader can change it right up to the service.
 */
import { ORIGINAL_TEMPO } from '@/lib/keys';
import type { SongSummary } from '@/types';

export type ClickSound = 'classic' | 'beep' | 'woodblock' | 'hihat' | 'rim' | 'cowbell';

/** A type, not an interface, so it can be sent as form data. */
export type ClickTrack = {
    title: string;
    /** Beats a minute. In 6/8, 9/8 and 12/8 the beat is the dotted quarter the band feels. */
    bpm: number;
    timeSignature: string;
    /** Clicks in each beat: 1 for the beat alone, 2 for eighths, 3 for triplets, 4 for sixteenths. */
    subdivision: number;
    /** Whether the first beat of each bar sounds stronger. */
    accent: boolean;
    sound: ClickSound;
    /** Bars of count-in before the click proper, in a higher voice. */
    countIn: number;
    /** Bars it plays before it stops, or null to keep going until the leader stops it. */
    bars: number | null;
    key: string | null;
    notes: string | null;
};

export const CLICK_SOUNDS: { value: ClickSound; label: string; hint: string }[] = [
    { value: 'classic', label: 'Classic', hint: 'The app’s own click' },
    { value: 'beep', label: 'Beep', hint: 'Cuts through a loud stage' },
    { value: 'woodblock', label: 'Woodblock', hint: 'Warm and woody' },
    { value: 'hihat', label: 'Hi-hat', hint: 'Like a drummer’s hats' },
    { value: 'rim', label: 'Rimshot', hint: 'A sharp sidestick' },
    { value: 'cowbell', label: 'Cowbell', hint: 'Impossible to miss' },
];

export const TIME_SIGNATURES = ['4/4', '3/4', '6/8', '2/4', '12/8', '5/4', '7/8', '9/8'];

export const SLOWEST_CLICK = 30;
export const FASTEST_CLICK = 300;
/** The longest a click with a set number of bars may run, in seconds, as the server allows. */
export const LONGEST_CLICK = 600;
export const MOST_BARS = 500;

/** The mixer channel a click plays on: real stems all have positive ids. */
export const CLICK_CHANNEL = -1;
/** The sample rate clicks are made at: bright enough for a hi-hat, and light on a phone's memory. */
const CLICK_RATE = 32_000;

export function newClick(): ClickTrack {
    return {
        title: 'Click',
        bpm: 72,
        timeSignature: '4/4',
        subdivision: 1,
        accent: true,
        sound: 'classic',
        countIn: 1,
        bars: null,
        key: null,
        notes: null,
    };
}

/** The click's settings in a set order, so two copies of the same click compare equal. */
export function normalizeClick(click: ClickTrack): ClickTrack {
    return {
        title: click.title,
        bpm: click.bpm,
        timeSignature: click.timeSignature,
        subdivision: click.subdivision,
        accent: click.accent,
        sound: click.sound,
        countIn: click.countIn,
        bars: click.bars ?? null,
        key: click.key ?? null,
        notes: click.notes ?? null,
    };
}

/**
 * The beats the band feels in a bar: the top of the time signature, or a third of it in compound
 * time (6/8, 9/8, 12/8), where each beat is a dotted quarter split in three.
 */
export function meter(timeSignature: string) {
    const [top = 4, bottom = 4] = timeSignature.split('/').map((part) => Number(part) || 0);
    const compound = bottom === 8 && top > 3 && top % 3 === 0;
    return { beats: compound ? top / 3 : Math.max(1, top), compound, top: Math.max(1, top), bottom };
}

/** The subdivisions that fit the time signature's beat. */
export function subdivisions(timeSignature: string): { value: number; label: string }[] {
    const { compound, bottom } = meter(timeSignature);
    if (compound)
        return [
            { value: 1, label: 'Off' },
            { value: 3, label: '8ths' },
            { value: 6, label: '16ths' },
        ];
    if (bottom === 2)
        return [
            { value: 1, label: 'Off' },
            { value: 2, label: 'Quarters' },
            { value: 4, label: '8ths' },
        ];
    if (bottom === 8)
        return [
            { value: 1, label: 'Off' },
            { value: 2, label: '16ths' },
        ];
    if (bottom === 16) return [{ value: 1, label: 'Off' }];
    return [
        { value: 1, label: 'Off' },
        { value: 2, label: '8ths' },
        { value: 3, label: 'Triplets' },
        { value: 4, label: '16ths' },
    ];
}

/** The subdivision closest to `subdivision` that fits the time signature. */
export function fitSubdivision(timeSignature: string, subdivision: number) {
    const options = subdivisions(timeSignature).map((option) => option.value);
    if (options.includes(subdivision)) return subdivision;
    return options.reduce((best, value) =>
        Math.abs(value - subdivision) < Math.abs(best - subdivision) ? value : best,
    );
}

export interface ClickTiming {
    /** Beats in a bar. */
    beats: number;
    /** Seconds in a beat. */
    beat: number;
    /** Seconds in a bar. */
    bar: number;
    /** Seconds of count-in. */
    countIn: number;
    /** Seconds until it ends, or until it loops back to just after the count-in. */
    end: number;
    loops: boolean;
}

/** How long each part of the click lasts. One that plays until stopped loops a few bars. */
export function clickTiming(click: ClickTrack): ClickTiming {
    const { beats } = meter(click.timeSignature);
    const beat = 60 / Math.min(FASTEST_CLICK, Math.max(SLOWEST_CLICK, click.bpm));
    const bar = beat * beats;
    const countIn = click.countIn * bar;
    const bars = click.bars ?? Math.max(2, Math.ceil(8 / bar));
    return { beats, beat, bar, countIn, end: countIn + bars * bar, loops: click.bars === null };
}

/** Seconds a click with a set number of bars plays, count-in included; null when it plays until stopped. */
export function clickLength(click: ClickTrack) {
    return click.bars === null ? null : clickTiming(click).end;
}

/** Where `position` (seconds into the click) falls: in the count-in or not, which bar and beat, and how far through the beat. */
export function beatAt(timing: ClickTiming, position: number) {
    const counting = position < timing.countIn;
    const into = Math.max(0, counting ? position : position - timing.countIn);
    const bar = Math.floor(into / timing.bar + 1e-9);
    const inBar = into - bar * timing.bar;
    const beat = Math.min(timing.beats - 1, Math.floor(inBar / timing.beat + 1e-9));
    return { counting, bar, beat, phase: (inBar - beat * timing.beat) / timing.beat };
}

/** How the click sounds, as text: the same for two clicks that sound alike, whatever their names or notes. */
export function clickSound(click: ClickTrack) {
    const subdivision = fitSubdivision(click.timeSignature, click.subdivision);
    return [click.bpm, click.timeSignature, subdivision, click.accent, click.sound, click.countIn].join('|');
}

/** A short description, like "72 BPM · 6/8 · Key G". */
export function describeClick(click: ClickTrack) {
    return [`${click.bpm} BPM`, click.timeSignature, click.key ? `Key ${click.key}` : null].filter(Boolean).join(' · ');
}

/** How long it plays, in words: "Until stopped" or "32 bars". */
export function clickLengthLabel(click: ClickTrack) {
    return click.bars === null ? 'Until stopped' : `${click.bars} ${click.bars === 1 ? 'bar' : 'bars'}`;
}

/** The click as the song the player, the bottom bar and Live show while it plays. */
export function clickAsSong(click: ClickTrack, entryId: number | null): SongSummary {
    return {
        id: -1 - (entryId ?? 0),
        title: click.title,
        artist: describeClick(click),
        key: click.key,
        bpm: click.bpm,
        timeSignature: click.timeSignature,
        color: 'slate',
        sections: [],
        instruments: ['click'],
        trackCount: 1,
    };
}

export const CLICK_VERSION = { semitones: 0, tempo: ORIGINAL_TEMPO };

/** The whole click as audio: the count-in, then the bars, or the bars it loops. */
export function renderClick(click: ClickTrack, rate = CLICK_RATE): AudioBuffer {
    const timing = clickTiming(click);
    const buffer = audioBuffer(Math.max(1, Math.ceil(timing.end * rate)), rate);
    const data = buffer.getChannelData(0);
    const voices = voicesFor(click.sound, rate);
    const subdivision = fitSubdivision(click.timeSignature, click.subdivision);
    const bars = Math.round((timing.end - timing.countIn) / timing.bar) + click.countIn;
    for (let bar = 0; bar < bars; bar++) {
        const counting = bar < click.countIn;
        for (let beat = 0; beat < timing.beats; beat++) {
            const start = bar * timing.bar + beat * timing.beat;
            if (counting) {
                add(data, voices.count, Math.round(start * rate), beat === 0 ? 1 : 0.82);
                continue;
            }
            add(data, beat === 0 && click.accent ? voices.accent : voices.beat, Math.round(start * rate));
            for (let part = 1; part < subdivision; part++) {
                add(data, voices.sub, Math.round((start + (part * timing.beat) / subdivision) * rate));
            }
        }
    }
    return buffer;
}

/** A moment of one sound: the strong first beat, a beat, a subdivision, and the count-in. */
export function soundSample(sound: ClickSound, rate = CLICK_RATE) {
    const voices = voicesFor(sound, rate);
    const gap = Math.round(0.32 * rate);
    const buffer = audioBuffer(gap * 4, rate);
    const data = buffer.getChannelData(0);
    add(data, voices.accent, 0);
    add(data, voices.beat, gap);
    add(data, voices.sub, gap + Math.round(gap / 2));
    add(data, voices.beat, gap * 2);
    add(data, voices.sub, gap * 2 + Math.round(gap / 2));
    add(data, voices.beat, gap * 3);
    return buffer;
}

function audioBuffer(length: number, sampleRate: number) {
    try {
        return new AudioBuffer({ length, sampleRate, numberOfChannels: 1 });
    } catch {
        return new OfflineAudioContext(1, 1, sampleRate).createBuffer(1, length, sampleRate);
    }
}

function add(data: Float32Array, voice: Float32Array, at: number, gain = 1) {
    const end = Math.min(data.length, at + voice.length);
    for (let i = Math.max(0, at); i < end; i++) data[i] += voice[i - at] * gain;
}

type Kind = 'accent' | 'beat' | 'sub' | 'count';
type Voices = Record<Kind, Float32Array>;

/** How loud each kind of click peaks: the first beat stands out and subdivisions sit back. */
const PEAK: Record<Kind, number> = { accent: 0.78, beat: 0.56, sub: 0.3, count: 0.7 };
/** How each kind is pitched against the beat: the count-in a fifth above the first beat. */
const PITCH: Record<Kind, number> = { accent: 1.45, beat: 1, sub: 1, count: 2.2 };

const made = new Map<string, Voices>();

function voicesFor(sound: ClickSound, rate: number): Voices {
    const key = `${sound}:${rate}`;
    let voices = made.get(key);
    if (!voices) {
        const make = (kind: Kind) => normalized(synthesize(sound, kind, rate), PEAK[kind]);
        voices = { accent: make('accent'), beat: make('beat'), sub: make('sub'), count: make('count') };
        made.set(key, voices);
    }
    return voices;
}

function normalized(samples: Float32Array, peak: number) {
    let loudest = 0;
    for (const sample of samples) loudest = Math.max(loudest, Math.abs(sample));
    if (loudest > 0) for (let i = 0; i < samples.length; i++) samples[i] *= peak / loudest;
    return samples;
}

const TAU = Math.PI * 2;

/** Each sound made from scratch, the same on every device. */
function synthesize(sound: ClickSound, kind: Kind, rate: number): Float32Array {
    const pitch = PITCH[kind];
    const soft = kind === 'sub';
    const make = (seconds: number, at: (t: number) => number) => {
        const samples = new Float32Array(Math.round(seconds * rate));
        for (let i = 0; i < samples.length; i++) samples[i] = at(i / rate);
        return samples;
    };
    const noise = randomness(sound.length * 31 + kind.length);

    switch (sound) {
        case 'classic': {
            const frequency = 1100 * pitch;
            return make(0.04, (t) => Math.exp(-t / 0.008) * Math.sin(TAU * frequency * t));
        }
        case 'beep': {
            const frequency = kind === 'accent' ? 1760 : kind === 'count' ? 1320 : 880;
            const length = soft ? 0.022 : 0.034;
            return make(length, (t) => {
                const gate = Math.min(1, t / 0.001) * Math.min(1, (length - t) / 0.008);
                return gate * Math.tanh(4 * Math.sin(TAU * frequency * t));
            });
        }
        case 'woodblock': {
            const low = 950 * pitch;
            const high = low * 2.68;
            return make(0.08, (t) => {
                const knock = noise() * Math.exp(-t / 0.0008) * 0.3;
                return (
                    0.7 * Math.exp(-t / (soft ? 0.012 : 0.018)) * Math.sin(TAU * low * t) +
                    0.3 * Math.exp(-t / 0.008) * Math.sin(TAU * high * t) +
                    knock
                );
            });
        }
        case 'hihat': {
            const decay = kind === 'count' ? 0.05 : kind === 'accent' ? 0.024 : soft ? 0.008 : 0.014;
            const samples = make(decay * 6, () => noise());
            highpass(samples, rate, Math.min(rate * 0.42, kind === 'count' ? 9_500 : 7_000));
            for (let i = 0; i < samples.length; i++) samples[i] *= Math.exp(-i / rate / decay);
            return samples;
        }
        case 'rim': {
            const body = 480 * pitch;
            const crack = 1750 * pitch;
            const hit = make(0.006, () => noise());
            highpass(hit, rate, Math.min(rate * 0.42, 3_000));
            return make(0.06, (t) => {
                const i = Math.round(t * rate);
                return (
                    0.55 * Math.exp(-t / (soft ? 0.006 : 0.01)) * Math.sin(TAU * body * t) +
                    0.35 * Math.exp(-t / 0.004) * Math.sin(TAU * crack * t) +
                    0.4 * (hit[i] ?? 0) * Math.exp(-t / 0.002)
                );
            });
        }
        case 'cowbell': {
            const low = 562 * pitch;
            const high = 845 * pitch;
            const length = soft ? 0.07 : 0.16;
            const samples = make(length, (t) => {
                const tone = Math.tanh(3 * Math.sin(TAU * low * t)) + Math.tanh(3 * Math.sin(TAU * high * t));
                const decay = 0.6 * Math.exp(-t / 0.01) + 0.4 * Math.exp(-t / (soft ? 0.03 : 0.07));
                return tone * decay * Math.min(1, (length - t) / 0.01);
            });
            lowpass(samples, rate, 4_500);
            return samples;
        }
    }
}

/** Noise that is the same on every device, so every phone hears the same click. */
function randomness(seed: number) {
    let state = seed >>> 0 || 1;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let value = state;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return (((value ^ (value >>> 14)) >>> 0) / 4294967296) * 2 - 1;
    };
}

function highpass(samples: Float32Array, rate: number, frequency: number) {
    const w = (TAU * frequency) / rate;
    const alpha = Math.sin(w) / (2 * Math.SQRT1_2);
    const cos = Math.cos(w);
    const a0 = 1 + alpha;
    const [b0, b1, b2] = [(1 + cos) / 2 / a0, -(1 + cos) / a0, (1 + cos) / 2 / a0];
    const [a1, a2] = [(-2 * cos) / a0, (1 - alpha) / a0];
    let [x1, x2, y1, y2] = [0, 0, 0, 0];
    for (let i = 0; i < samples.length; i++) {
        const x = samples[i];
        const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        [x2, x1, y2, y1] = [x1, x, y1, y];
        samples[i] = y;
    }
}

function lowpass(samples: Float32Array, rate: number, frequency: number) {
    const amount = 1 - Math.exp((-TAU * frequency) / rate);
    let value = 0;
    for (let i = 0; i < samples.length; i++) {
        value += amount * (samples[i] - value);
        samples[i] = value;
    }
}
