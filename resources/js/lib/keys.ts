const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** The spellings worship charts use for each note: flats for black keys, except F#. */
const SPELLING = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

/** Moves a key like "Ab", "F#m" or "Bb major" by some semitones; unknown keys come back as null. */
export function transposeKey(key: string | null | undefined, semitones: number): string | null {
    const match = key?.trim().match(/^([A-Ga-g])([#b♯♭]?)(.*)$/);
    if (!match) return null;
    const [, letter, accidental, quality] = match;
    const natural = SHARPS.indexOf(letter.toUpperCase());
    const shift = accidental === '#' || accidental === '♯' ? 1 : accidental === 'b' || accidental === '♭' ? -1 : 0;
    const index = (((natural + shift + semitones) % 12) + 12) % 12;
    return `${SPELLING[index]}${quality}`;
}

export function semitoneLabel(semitones: number) {
    if (semitones === 0) return 'Original';
    return `${semitones > 0 ? '+' : '−'}${Math.abs(semitones)}`;
}

/** The key's name when the song's key is known, like "Bb"; otherwise how far it moved, like "+2 semitones". */
export function keyName(key: string | null | undefined, semitones: number) {
    return transposeKey(key, semitones) ?? (semitones === 0 ? 'Original key' : `${semitoneLabel(semitones)} semitones`);
}

/** How far a key moved, in words: "2 semitones up". */
export function shiftInWords(semitones: number) {
    if (semitones === 0) return 'As recorded';
    const steps = Math.abs(semitones);
    return `${steps} ${steps === 1 ? 'semitone' : 'semitones'} ${semitones > 0 ? 'up' : 'down'}`;
}

export const KEY_RANGE = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6];

/** Tempos are thousandths of the recorded tempo, as the server stores them: 900 is 10% slower. */
export const ORIGINAL_TEMPO = 1000;
export const SLOWEST_TEMPO = 750;
export const FASTEST_TEMPO = 1250;

/** The id the server gives a prepared version in `versions`. */
export function versionId(semitones: number, tempo: number) {
    return `${semitones}:${tempo}`;
}

/** The song's BPM at a tempo, or the tempo as a percentage when the song has no BPM. */
export function tempoName(bpm: number | null | undefined, tempo: number) {
    return bpm ? `${Math.round((bpm * tempo) / 1000)} BPM` : `${Math.round(tempo / 10)}%`;
}

/** The next tempo one step faster or slower: one BPM when the song's BPM is known, else 5%. */
export function stepTempo(bpm: number | null | undefined, tempo: number, direction: 1 | -1) {
    const next = bpm
        ? Math.round(((Math.round((bpm * tempo) / 1000) + direction) * 1000) / bpm)
        : Math.round(tempo / 50) * 50 + direction * 50;
    return Math.min(FASTEST_TEMPO, Math.max(SLOWEST_TEMPO, next));
}

/** Every tempo the picker can reach: each whole BPM when the song's BPM is known, else every 5%. */
export function tempoOptions(bpm: number | null | undefined) {
    if (!bpm) {
        const steps = (FASTEST_TEMPO - SLOWEST_TEMPO) / 50;
        return Array.from({ length: steps + 1 }, (_, index) => SLOWEST_TEMPO + index * 50);
    }
    const options: number[] = [];
    for (
        let target = Math.ceil((bpm * SLOWEST_TEMPO) / 1000);
        target <= Math.floor((bpm * FASTEST_TEMPO) / 1000);
        target++
    ) {
        options.push(Math.round((target * 1000) / bpm));
    }
    return options;
}
