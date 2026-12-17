export interface AuthUser {
    id: number;
    name: string;
    email: string;
    initials: string;
    instrument: string | null;
}

/** What a role can allow. Everyone in a team may open its songs and setlists and play them. */
export type Permission = 'manage_songs' | 'delete_songs' | 'manage_setlists' | 'record' | 'manage_team';

/** The church or band the signed-in user is working in, and their role there. */
export interface CurrentTeam {
    id: number;
    name: string;
    role: string;
    isOwner: boolean;
    permissions: Permission[];
}

export interface SharedProps {
    app: { name: string };
    auth: { user: AuthUser | null };
    team: CurrentTeam | null;
    /** Every team the user belongs to, for the team switcher. */
    teams: { id: number; name: string }[];
    flash: { success: string | null; error: string | null };
    muteGroups?: MuteGroup[];
    /** The team's live session, when the leader has gone live. */
    live: {
        conductorId: number;
        conductorDevice: string | null;
        conductor: string | null;
        song: string | null;
    } | null;
    [key: string]: unknown;
}

export interface Section {
    name: string;
    time: number;
}

/** When a line of a chord chart is sung, in seconds at the recorded tempo. `line` is what the line says. */
export interface ChartCue {
    line: string;
    time: number;
}

/** A song's chords and lyrics as the team wrote them, and when its lines are sung. */
export interface SongChart {
    text: string;
    timing: ChartCue[];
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
    /** Like "Sarah's version", for a member's own version of a song. */
    versionName?: string | null;
    basedOn?: number | null;
    /** Set in the library for a song still being split into stems, or whose split failed. */
    split?: SplitSummary | null;
}

export interface SplitSummary {
    status: 'splitting' | 'split' | 'failed';
    error: string | null;
    note: string | null;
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

/** Instruments a leader mutes or unmutes together, in every song. */
export interface MuteGroup {
    name: string;
    instruments: string[];
}
