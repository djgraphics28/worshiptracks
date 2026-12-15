export interface AuthUser {
    id: number;
    name: string;
    email: string;
    initials: string;
    role: 'admin' | 'member';
    instrument: string | null;
    isAdmin: boolean;
}

export interface SharedProps {
    app: { name: string };
    auth: { user: AuthUser | null };
    flash: { success: string | null; error: string | null };
    [key: string]: unknown;
}

export interface Section {
    name: string;
    time: number;
}

export interface SongSummary {
    id: number;
    title: string;
    artist: string | null;
    key: string | null;
    bpm: number | null;
    timeSignature: string;
    color: string;
    sections: Section[];
    instruments: string[];
    trackCount: number;
}

export interface Track {
    id: number;
    song_id: number;
    name: string;
    instrument: string;
    url: string;
    mime: string | null;
    size: number;
    volume: number;
    pan: number;
    position: number;
}

export interface SongKey {
    id: number;
    semitones: number;
    /** Thousandths of the recorded tempo. */
    tempo: number;
    status: 'preparing' | 'ready' | 'failed';
    error: string | null;
}

/** Each ready version's stem addresses, by "semitones:tempo" then track id. */
export type KeyVersions = Record<string, Record<string, string>>;
