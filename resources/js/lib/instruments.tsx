import {
    AudioWaveform,
    Drum,
    EighthNote,
    EighthNotes,
    Guitar,
    GuitarElectric,
    KeyboardMusic,
    Megaphone,
    Metronome,
    Mic,
    MicVocal,
    Piano,
    Sparkles,
    WavesHorizontal,
    type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export interface InstrumentInfo {
    key: string;
    label: string;
    short: string;
    icon: LucideIcon;
    color: string;
    /** Click and guide go to the band's in-ears, never to the room... */
    cue?: boolean;
}

const LIST: InstrumentInfo[] = [
    { key: 'click', label: 'Click', short: 'CLK', icon: Metronome, color: '#94a3b8', cue: true },
    { key: 'guide', label: 'Guide / Cues', short: 'CUE', icon: Megaphone, color: '#cbd5e1', cue: true },
    { key: 'drums', label: 'Drums', short: 'DRM', icon: Drum, color: '#f97316' },
    { key: 'percussion', label: 'Percussion', short: 'PRC', icon: Sparkles, color: '#fb923c' },
    { key: 'bass', label: 'Bass', short: 'BAS', icon: Guitar, color: '#ef4444' },
    { key: 'electric', label: 'Electric Guitar', short: 'EG', icon: GuitarElectric, color: '#eab308' },
    { key: 'acoustic', label: 'Acoustic Guitar', short: 'AG', icon: Guitar, color: '#a3e635' },
    { key: 'keys', label: 'Keys', short: 'KEY', icon: KeyboardMusic, color: '#22d3ee' },
    { key: 'piano', label: 'Piano', short: 'PNO', icon: Piano, color: '#38bdf8' },
    { key: 'synth', label: 'Synth', short: 'SYN', icon: AudioWaveform, color: '#a78bfa' },
    { key: 'pads', label: 'Pads', short: 'PAD', icon: WavesHorizontal, color: '#818cf8' },
    { key: 'strings', label: 'Strings', short: 'STR', icon: EighthNotes, color: '#f472b6' },
    { key: 'vocals', label: 'Lead Vocal', short: 'VOX', icon: MicVocal, color: '#f43f5e' },
    { key: 'bgv', label: 'Backing Vocals', short: 'BGV', icon: Mic, color: '#fb7185' },
    { key: 'other', label: 'Other', short: 'OTH', icon: EighthNote, color: '#9ca3af' },
];

export const INSTRUMENTS: Record<string, InstrumentInfo> = Object.fromEntries(LIST.map((item) => [item.key, item]));

export function instrument(key: string | null | undefined): InstrumentInfo {
    return INSTRUMENTS[key ?? 'other'] ?? INSTRUMENTS.other;
}

export function isCue(key: string) {
    return instrument(key).cue === true;
}

export function InstrumentIcon({
    name,
    className,
    colored = true,
}: {
    name: string;
    className?: string;
    colored?: boolean;
}) {
    const info = instrument(name);
    const Icon = info.icon;
    return (
        <Icon
            className={cn(colored && 'ink', className)}
            style={colored ? { ['--ink' as string]: info.color } : undefined}
            aria-label={info.label}
        />
    );
}

/** The band parts in a song, in mixer order, without click and guide. */
export function bandParts(instruments: string[]) {
    return LIST.filter((item) => !item.cue && instruments.includes(item.key)).map((item) => item.key);
}
