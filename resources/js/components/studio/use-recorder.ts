import { router } from '@inertiajs/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { post } from '@/lib/http';
import { instrument } from '@/lib/instruments';
import { faderGain, wavOf, type Multitrack } from '@/lib/multitrack';
import {
    AudioInput,
    cannotRecord,
    channelChoices,
    countIn as playCountIn,
    estimatedDelay,
    inputDevices,
    measureDelay,
    parseChannels,
    placeTake,
    type InputDevice,
} from '@/lib/recorder';
import type { SongSummary } from '@/types';

/** A track armed to record: an existing stem to record over, or a new one. */
export interface RecordLane {
    key: number;
    /** The stem recorded over, or null for a new stem. */
    target: number | null;
    name: string;
    instrument: string;
    /** Input channels, from 0: "2" alone, or "0,1" as a stereo pair. */
    input: string;
}

export interface Take {
    /** The take's channel in the engine while it's listened back to: below zero, never a stem's. */
    id: number;
    lane: RecordLane;
    start: number;
    end: number;
    peaks: Float32Array;
    buffer: AudioBuffer;
}

export type Phase = 'idle' | 'counting' | 'recording' | 'review' | 'saving';

interface Settings {
    deviceId: string | null;
    countIn: number;
    /** Measured or typed round-trip delays in milliseconds, by input device. */
    delays: Record<string, number>;
}

const SETTINGS_KEY = 'worshiptracks.recorder';
const TAKE_LEVEL = faderGain(80);
const MIN_TAKE_SECONDS = 0.5;

function loadSettings(): Settings {
    const defaults: Settings = { deviceId: null, countIn: 1, delays: {} };
    if (typeof window === 'undefined') return defaults;
    try {
        return { ...defaults, ...JSON.parse(window.localStorage.getItem(SETTINGS_KEY) ?? 'null') };
    } catch {
        return defaults;
    }
}

interface Options {
    song: SongSummary;
    engine: () => Multitrack | null;
    /** Whether the engine has loaded the stems, so the input can join its audio clock. */
    ready: boolean;
    /** Opens the audio input: only once a track is armed, so the browser asks when it's needed. */
    enabled: boolean;
}

/**
 * Records along with the engine's song: opens the audio input, meters it, records the armed
 * tracks from the playhead after a count-in, places each take in time, then keeps or discards them.
 */
export function useRecorder({ song, engine, ready, enabled }: Options) {
    const unsupported = useMemo(cannotRecord, []);
    const [settings, setSettings] = useState<Settings>(loadSettings);
    const [input, setInput] = useState<AudioInput | null>(null);
    const [devices, setDevices] = useState<InputDevice[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [attempt, setAttempt] = useState(0);
    const [wanted, setWanted] = useState(false);
    const [phase, setPhase] = useState<Phase>('idle');
    const [takes, setTakes] = useState<Take[]>([]);
    const [measuring, setMeasuring] = useState(false);
    const [saving, setSaving] = useState({ done: 0, percent: 0 });
    const [recordingFrom, setRecordingFrom] = useState<number | null>(null);
    const recording = useRef<{
        zero: number;
        from: number;
        delay: number;
        channels: number[];
        lanes: RecordLane[];
    } | null>(null);

    if (enabled && !wanted) setWanted(true);

    const saveSettings = useCallback(
        (update: Partial<Settings>) =>
            setSettings((current) => {
                const next = { ...current, ...update };
                window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
                return next;
            }),
        [],
    );

    useEffect(() => {
        const context = engine()?.context;
        if (unsupported || !wanted || !ready || !context) return;
        let opened: AudioInput | null = null;
        let cancelled = false;
        setError(null);
        AudioInput.open(context, settings.deviceId)
            .then(async (audio) => {
                if (cancelled) return audio.close();
                opened = audio;
                setInput(audio);
                setDevices(await inputDevices());
            })
            .catch((reason: unknown) => {
                if (cancelled) return;
                const name = reason instanceof DOMException ? reason.name : '';
                setError(
                    name === 'NotAllowedError'
                        ? 'The browser was not allowed to use the audio inputs. Allow the microphone for this site (the icon in the address bar), then press Try again.'
                        : name === 'NotFoundError' || name === 'OverconstrainedError'
                          ? 'No audio input was found. Connect the audio interface, then press Try again.'
                          : 'The audio input could not be opened. Check that no other app is using it, then press Try again.',
                );
            });
        return () => {
            cancelled = true;
            opened?.close();
            setInput(null);
        };
    }, [engine, settings.deviceId, attempt, unsupported, wanted, ready]);

    const choices = useMemo(() => channelChoices(input?.channels ?? 2), [input]);
    const context = engine()?.context ?? null;
    const measured = input ? settings.delays[input.deviceId] : undefined;
    const delayMs = measured ?? (context && input ? Math.round(estimatedDelay(context, input) * 1000) : 0);
    const beatsPerBar = Number(song.timeSignature.split('/')[0]) || 4;
    const countIn = song.bpm ? settings.countIn : 0;

    const finish = useCallback(async () => {
        const audio = input;
        const player = engine();
        const started = recording.current;
        if (!audio || !player || !started) return;
        recording.current = null;
        setRecordingFrom(null);
        const raw = await audio.stop();
        player.pause();

        const songAtFirst = started.zero + raw.frame / raw.sampleRate - started.delay;
        const made: Take[] = [];
        started.lanes.forEach((lane, index) => {
            const channels = parseChannels(lane.input).map(
                (channel) => raw.channels[started.channels.indexOf(channel)],
            );
            const placed = placeTake(
                player.context,
                { frame: raw.frame, sampleRate: raw.sampleRate, channels },
                songAtFirst,
                player.duration,
                lane.target !== null ? player.buffer(lane.target) : null,
                started.from,
            );
            if (placed.end - placed.start < MIN_TAKE_SECONDS) return;
            const id = -(index + 1);
            player.setBuffer(id, placed.buffer);
            player.setGain(id, TAKE_LEVEL);
            made.push({ id, lane, ...placed, peaks: player.peaks(id) });
        });
        if (made.length === 0) {
            setPhase('idle');
            toast.message('That take was too short to keep.');
            return;
        }
        setTakes(made);
        player.seek(started.from);
        setPhase('review');
    }, [input, engine]);

    // Recording stops with the song: at its end, or when it's paused with Space or Stop.
    useEffect(() => {
        if (phase !== 'recording') return;
        let frame = 0;
        const watch = () => {
            const player = engine();
            if (recording.current && player && !player.playing) {
                void finish();
                return;
            }
            frame = requestAnimationFrame(watch);
        };
        frame = requestAnimationFrame(watch);
        return () => cancelAnimationFrame(frame);
    }, [phase, engine, finish]);

    const record = useCallback(
        async (lanes: RecordLane[]) => {
            const player = engine();
            if (!player || !input || lanes.length === 0 || phase !== 'idle') return;
            if (player.playing) player.pause();
            await player.context.resume();
            const from = player.position >= player.duration - 0.5 ? 0 : player.position;
            player.seek(from);
            const channels = [...new Set(lanes.flatMap((lane) => parseChannels(lane.input)))].sort((a, b) => a - b);
            const bars = countIn;
            const startAt =
                player.context.currentTime + 0.15 + (bars > 0 && song.bpm ? (bars * beatsPerBar * 60) / song.bpm : 0);

            input.record(channels);
            setPhase(bars > 0 ? 'counting' : 'recording');
            if (bars > 0 && song.bpm) playCountIn(player.context, player.output, startAt, bars * beatsPerBar, song.bpm);
            await player.play(startAt);
            recording.current = { zero: player.songTimeAt(0), from, delay: delayMs / 1000, channels, lanes };
            setRecordingFrom(from);
            if (bars > 0) {
                setTimeout(
                    () => setPhase((current) => (current === 'counting' ? 'recording' : current)),
                    Math.max(0, (startAt - player.context.currentTime) * 1000),
                );
            }
        },
        [engine, input, phase, countIn, song.bpm, beatsPerBar, delayMs],
    );

    const stop = useCallback(() => {
        engine()?.pause();
        if (recording.current) {
            setPhase('recording');
            void finish();
        }
    }, [engine, finish]);

    const discard = useCallback(() => {
        const player = engine();
        for (const take of takes) player?.remove(take.id);
        setTakes([]);
        setPhase('idle');
    }, [engine, takes]);

    const keep = useCallback(async () => {
        setPhase('saving');
        for (const [index, take] of takes.entries()) {
            setSaving({ done: index, percent: 0 });
            const form = new FormData();
            form.append('audio', wavOf(take.buffer), 'take.wav');
            form.append('name', take.lane.name.trim() || instrument(take.lane.instrument).label);
            form.append('instrument', take.lane.instrument);
            if (take.lane.target !== null) form.append('track', String(take.lane.target));
            const reply = await post(`/songs/${song.id}/recordings`, form, (percent) =>
                setSaving({ done: index, percent }),
            );
            if (!reply.ok) {
                toast.error(reply.error ?? 'The take could not be saved.');
                setPhase('review');
                return;
            }
        }
        toast.success(takes.length === 1 ? 'Take saved as a track.' : `${takes.length} takes saved as tracks.`);
        discard();
        router.reload({ only: ['song', 'tracks'] });
    }, [takes, song.id, discard]);

    const measure = useCallback(
        async (channel: number) => {
            const player = engine();
            if (!player || !input) return;
            setMeasuring(true);
            try {
                const delay = await measureDelay(player.context, input, channel, player.output);
                saveSettings({ delays: { ...settings.delays, [input.deviceId]: Math.round(delay * 1000) } });
                toast.success(`Measured ${Math.round(delay * 1000)} ms. Takes will be moved earlier by that much.`);
            } catch (reason) {
                toast.error(reason instanceof Error ? reason.message : 'The delay could not be measured.');
            } finally {
                setMeasuring(false);
            }
        },
        [engine, input, saveSettings, settings.delays],
    );

    const takesRef = useRef(takes);
    takesRef.current = takes;
    useEffect(
        () => () => {
            const player = engine();
            for (const take of takesRef.current) player?.remove(take.id);
        },
        [engine],
    );

    return {
        unsupported,
        error,
        retry: () => setAttempt((value) => value + 1),
        input,
        devices,
        chooseDevice: (deviceId: string) => saveSettings({ deviceId }),
        choices,
        countIn,
        setCountIn: (bars: number) => saveSettings({ countIn: bars }),
        delayMs,
        delayMeasured: measured !== undefined,
        setDelayMs: (ms: number) =>
            input && saveSettings({ delays: { ...settings.delays, [input.deviceId]: Math.max(0, ms) } }),
        measure,
        measuring,
        phase,
        busy: phase !== 'idle',
        takes,
        replaced: takes.flatMap((take) => (take.lane.target !== null ? [take.lane.target] : [])),
        recordingFrom,
        saving,
        record,
        stop,
        keep,
        discard,
    };
}

export type Recorder = ReturnType<typeof useRecorder>;
