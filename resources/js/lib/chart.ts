/**
 * Chord charts: a song's chords and lyrics as a worship team writes them, and which part of them is
 * being sung as the song plays.
 *
 * A chart is plain text. Chords sit on their own line above the words they go with, or inside the
 * words in brackets, ChordPro style: "[G]Amazing [C]grace". A section name such as "Verse 1",
 * "CHORUS:" or "[Bridge]" on its own line starts a section, which the song's timeline markers follow.
 */
import type { ChartCue, Section } from '@/types';

export interface ChordAt {
    chord: string;
    /** Where it falls in the line's words, as a character index. */
    at: number;
}

export interface ChartLine {
    /** The words, or an empty string for a line of chords alone. */
    lyric: string;
    chords: ChordAt[];
    /** A note such as "Repeat chorus", shown instead of words. */
    note: string | null;
    /** Whether a blank line comes before it. */
    gap: boolean;
    /** What the line says, to find its time again after the chart is edited. Empty for a note. */
    key: string;
}

export interface ChartSection {
    /** As written, like "Verse 1"; null for the lines before the first section name. */
    name: string | null;
    lines: ChartLine[];
}

export interface Chart {
    sections: ChartSection[];
    /** Every line in order, with the index of the section it is in. */
    lines: { line: ChartLine; section: number }[];
}

/** Where a song is in its chart: the section, and the line when the lines are synced. */
export interface Place {
    section: number | null;
    line: number | null;
}

export const NOWHERE: Place = { section: null, line: null };

const NOTE = String.raw`[A-G](?:#|b|♯|♭)?`;
const CHORD = new RegExp(
    String.raw`^\(?${NOTE}(?:maj|min|m|M|dim|aug|sus|add|°|ø|Δ|\+)?\d{0,2}(?:(?:maj|min|m|M|sus|add|dim|aug|no|b|#|♭|♯|\+|-|\/)?\d{1,2})*(?:\([^)]*\))?(?:\/${NOTE})?\)?\*?$`,
);
/** What else a line of chords may hold: bar lines, beat dots, repeats and "no chord". */
const SYMBOL =
    /^(?:\|{1,2}:?|:?\|{1,2}|\/{1,2}|[-–—~]+|\.{1,3}|%|x\s?\d+|\d+\s?x|\(\s*x?\s?\d+\s?x?\s*\)|N\.?C\.?|[()*>])$/i;
const TOKEN = /\|{1,2}:?|:?\|{1,2}|[^\s|]+/g;

const SECTION = String.raw`(?:intro|verse|pre[\s-]?chorus|chorus|refrain|post[\s-]?chorus|bridge|interlude|instrumental|inst|solo|tag|outro|ending|coda|vamp|turn[\s-]?around|breakdown|hook|reprise|ad[\s-]?lib|spontaneous)`;
const LABEL = String.raw`(?:\s*(?:\d+[a-z]?|[ivx]{1,4}(?![a-z])|x\s?\d+|\d+\s?x|\([^)]*\)))*(?:\s+[-–—]\s+[\w ]{1,24})?`;
const HEADING = new RegExp(String.raw`^\s*[\[(]?\s*(${SECTION}(?![a-z])${LABEL})\s*[\])]?\s*(?::\s*(.*))?$`, 'i');
const BRACKETED = /^\s*\[([^\]]{1,30})\]\s*$/;
const NOTE_LINE =
    /^\s*[(*]*\s*((?:repeat|rpt)\b.*|x\s?\d+|\d+\s?x|back to\b.*|to coda\b.*|d\.\s?[cs]\..*|(?:capo|key|tempo|bpm|ccli|time signature)\s*[:#=].*?)\s*[)*]*\s*$/i;
const DIRECTIVE = /^\s*\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}\s*$/i;
const STARTS: Record<string, string> = { soc: 'Chorus', sov: 'Verse', sob: 'Bridge', sot: 'Tab', sog: 'Grid' };
const ENDS = new Set(['eoc', 'eov', 'eob', 'eot', 'eog']);
const COMMENTS = new Set(['c', 'comment', 'ci', 'comment_italic', 'cb', 'comment_box', 'highlight']);
/** Timestamps of synced lyrics (.lrc), like "[01:23.45]": not chords. */
const LRC = /^\s*(?:\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]\s*)+/;

export function isChord(token: string) {
    return CHORD.test(token);
}

/** Reads a chart written as chords over lyrics, as ChordPro, or as a mix of both. */
export function parseChart(text: string): Chart {
    const rows = text.replace(/\r\n?/g, '\n').split('\n').map(clean);
    const sections: ChartSection[] = [];
    let closed = true;
    let gap = false;

    const open = (name: string | null) => {
        sections.push({ name, lines: [] });
        closed = false;
        gap = false;
    };
    const add = (lyric: string, chords: ChordAt[], note: string | null = null) => {
        if (closed) open(null);
        const lines = sections[sections.length - 1].lines;
        lines.push({
            lyric,
            chords,
            note,
            gap: gap && lines.length > 0,
            key: note === null ? lineKey(lyric, chords) : '',
        });
        gap = false;
    };
    const addChords = (tokens: string[]) =>
        add(
            '',
            tokens.map((chord, at) => ({ chord, at })),
        );

    for (let index = 0; index < rows.length; index++) {
        const row = rows[index];
        if (row.trim() === '') {
            gap = true;
            continue;
        }

        const directive = row.match(DIRECTIVE);
        if (directive) {
            const name = directive[1].toLowerCase();
            const value = directive[2]?.trim() ?? '';
            const part = STARTS[name] ?? (name.startsWith('start_of_') ? titleCase(name.slice(9)) : null);
            const heading = value ? headingOf(value) : null;
            if (part !== null) open(value || part);
            else if (name.startsWith('end_of_') || ENDS.has(name)) closed = true;
            else if (COMMENTS.has(name) && heading && !heading.rest) open(heading.name);
            else if (COMMENTS.has(name) && value) add('', [], value);
            else if (name === 'chorus') add('', [], value || 'Chorus');
            continue;
        }

        const heading = headingOf(row);
        if (heading) {
            open(heading.name);
            const tokens = heading.rest ? chordTokens(heading.rest) : null;
            if (tokens) addChords(tokens.map((token) => token.text));
            else if (heading.rest) add(...lyricOf(heading.rest));
            continue;
        }

        const note = noteOf(row);
        if (note) {
            add('', [], note);
            continue;
        }

        const tokens = chordTokens(row);
        if (tokens) {
            const next = rows[index + 1];
            if (next !== undefined && isLyric(next)) {
                add(...paired(tokens, next));
                index++;
            } else {
                addChords(tokens.map((token) => token.text));
            }
            continue;
        }

        const [lyric, chords] = lyricOf(row);
        if (lyric.trim() === '') addChords(chords.map((chord) => chord.chord));
        else add(lyric, chords);
    }

    return {
        sections,
        lines: sections.flatMap((section, index) => section.lines.map((line) => ({ line, section: index }))),
    };
}

/** The words of a line in pieces, each starting at a chord. */
export function segmentsOf(line: ChartLine): { chord: string | null; text: string }[] {
    const chords = [...line.chords].sort((a, b) => a.at - b.at);
    const first = chords[0]?.at ?? line.lyric.length;
    const segments: { chord: string | null; text: string }[] =
        first > 0 || chords.length === 0 ? [{ chord: null, text: line.lyric.slice(0, first) }] : [];
    chords.forEach((chord, index) =>
        segments.push({ chord: chord.chord, text: line.lyric.slice(chord.at, chords[index + 1]?.at ?? undefined) }),
    );
    return segments;
}

/**
 * When each line of the chart is sung, from the times saved with it. A time belongs to the line
 * that says the same thing, matched in order, so editing the chart keeps the times of the lines
 * that didn't change.
 */
export function lineTimes(chart: Chart, timing: ChartCue[]): (number | null)[] {
    const keys = chart.lines.map(({ line }) => line.key);
    const cues = timing.filter((cue) => cue.line !== '' && Number.isFinite(cue.time));
    const times: (number | null)[] = keys.map(() => null);
    const width = cues.length + 1;
    const longest = new Uint16Array((keys.length + 1) * width);
    const same = (i: number, j: number) => keys[i] !== '' && keys[i] === cues[j].line;
    for (let i = keys.length - 1; i >= 0; i--) {
        for (let j = cues.length - 1; j >= 0; j--) {
            longest[i * width + j] = same(i, j)
                ? longest[(i + 1) * width + j + 1] + 1
                : Math.max(longest[(i + 1) * width + j], longest[i * width + j + 1]);
        }
    }
    for (let i = 0, j = 0; i < keys.length && j < cues.length;) {
        if (same(i, j)) {
            times[i++] = cues[j++].time;
        } else if (longest[(i + 1) * width + j] >= longest[i * width + j + 1]) {
            i++;
        } else {
            j++;
        }
    }
    return times;
}

/** The times to save for a chart: one for each synced line, in the chart's order. */
export function cuesOf(chart: Chart, times: (number | null)[]): ChartCue[] {
    return chart.lines.flatMap(({ line }, index) => {
        const time = times[index];
        return time == null || line.key === '' ? [] : [{ line: line.key, time: Math.round(time * 100) / 100 }];
    });
}

export interface FollowPlan {
    /** Synced lines by when they're sung, in seconds of the version being played. */
    cues: { time: number; line: number }[];
    /** Timeline markers in seconds of the version being played, with the chart section each one shows. */
    marks: { time: number; section: number | null }[];
    sectionOf: number[];
}

/**
 * How the chart follows a song: its synced lines, and its sections at the song's markers. `markers`
 * are in seconds of the version being played; saved times are at the recorded tempo, so `scale`
 * turns them into the played version's seconds.
 */
export function followPlan(chart: Chart, times: (number | null)[], markers: Section[], scale = 1): FollowPlan {
    const sorted = [...markers].sort((a, b) => a.time - b.time);
    const shows = markedSections(chart, sorted);
    return {
        cues: times
            .flatMap((time, line) => (time == null ? [] : [{ time: time * scale, line }]))
            .sort((a, b) => a.time - b.time || a.line - b.line),
        marks: sorted.map((marker, index) => ({ time: marker.time, section: shows[index] })),
        sectionOf: chart.lines.map(({ section }) => section),
    };
}

/**
 * Where the song is in the chart at `at` seconds. A synced line wins while it belongs to the part
 * the markers say is playing; otherwise the marked section is shown, without a line.
 */
export function placeAt(plan: FollowPlan, at: number): Place {
    const now = at + 0.05;
    const mark = lastUpTo(plan.marks, now);
    const cue = lastUpTo(plan.cues, now);
    if (cue && (!mark || cue.time >= mark.time - 0.5)) return { section: plan.sectionOf[cue.line], line: cue.line };
    if (mark) return { section: mark.section, line: null };
    return NOWHERE;
}

const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
/** The spellings the app names keys with: flats for black keys, except F#. */
const WORSHIP = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const NATURALS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** The note names a key's chords are spelled with: sharps in G, D, A, E, B and F#; flats in F, Bb, Eb, Ab and Db. */
export function spellingIn(key: string | null | undefined): string[] {
    const match = key?.trim().match(/^([A-G])([#b♯♭]?)\s*(m(?!aj)|min)?/);
    if (!match) return WORSHIP;
    const tonic = pitchOf(match[1] + match[2]);
    const major = match[3] ? (tonic + 3) % 12 : tonic;
    if ([7, 2, 9, 4, 11, 6].includes(major)) return SHARPS;
    if ([5, 10, 3, 8, 1].includes(major)) return FLATS;
    return WORSHIP;
}

/** Moves a chord, bass note included, by some semitones. Anything that isn't a chord stays as written. */
export function transposeChord(chord: string, semitones: number, names: string[] = WORSHIP): string {
    if (semitones % 12 === 0 || !isChord(chord)) return chord;
    return chord.replace(/[A-G](?:#|b|♯|♭)?/g, (note) => names[(pitchOf(note) + (semitones % 12) + 12) % 12]);
}

function pitchOf(note: string) {
    const accidental = note.slice(1);
    const shift = accidental === '#' || accidental === '♯' ? 1 : accidental === 'b' || accidental === '♭' ? -1 : 0;
    return (NATURALS[note[0]] + shift + 12) % 12;
}

function clean(row: string) {
    const text = row.replace(/[   ]/g, ' ').replace(/[​﻿]/g, '').replace(/\s+$/, '');
    return expandTabs(text).replace(LRC, '');
}

function expandTabs(text: string) {
    if (!text.includes('\t')) return text;
    let expanded = '';
    for (const char of text) expanded += char === '\t' ? ' '.repeat(4 - (expanded.length % 4)) : char;
    return expanded;
}

function headingOf(row: string): { name: string; rest: string } | null {
    const match = row.match(HEADING);
    if (match) return { name: tidy(match[1]), rest: match[2]?.trim() ?? '' };
    const bracketed = row.match(BRACKETED);
    if (bracketed && !isChord(bracketed[1].trim())) return { name: tidy(bracketed[1]), rest: '' };
    return null;
}

function noteOf(row: string) {
    return row.match(NOTE_LINE)?.[1].trim() ?? null;
}

function chordTokens(row: string) {
    const tokens = [...row.matchAll(TOKEN)].map((match) => ({ text: match[0], column: match.index ?? 0 }));
    const chords = tokens.filter((token) => isChord(token.text)).length;
    return chords > 0 && tokens.every((token) => isChord(token.text) || SYMBOL.test(token.text)) ? tokens : null;
}

function isLyric(row: string) {
    return (
        row.trim() !== '' &&
        !DIRECTIVE.test(row) &&
        !headingOf(row) &&
        !noteOf(row) &&
        !chordTokens(row) &&
        lyricOf(row)[1].length === 0
    );
}

/** A line of words with any ChordPro chords taken out of it, and where each chord was. */
function lyricOf(row: string): [string, ChordAt[]] {
    const chords: ChordAt[] = [];
    let lyric = '';
    let from = 0;
    for (const match of row.matchAll(/\[([^\]]*)\]/g)) {
        lyric += row.slice(from, match.index);
        const chord = match[1].trim().replace(/^\*/, '');
        if (chord) chords.push({ chord, at: lyric.length });
        from = (match.index ?? 0) + match[0].length;
    }
    lyric += row.slice(from);
    const indent = lyric.length - lyric.trimStart().length;
    return [lyric.slice(indent), chords.map((chord) => ({ ...chord, at: Math.max(0, chord.at - indent) }))];
}

/** A line of chords and the words under it, each chord over the letter it was written above. */
function paired(tokens: { text: string; column: number }[], row: string): [string, ChordAt[]] {
    const indent = Math.min(row.length - row.trimStart().length, tokens[0].column);
    const chords = tokens.map((token) => ({ chord: token.text, at: token.column - indent }));
    const lyric = row.slice(indent);
    return [lyric.padEnd(chords[chords.length - 1].at), chords];
}

function lineKey(lyric: string, chords: ChordAt[]) {
    const words = lyric
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
    return (words || chords.map((chord) => chord.chord).join(' ')).slice(0, 200);
}

function tidy(name: string) {
    return name.replace(/\s+/g, ' ').trim();
}

function titleCase(word: string) {
    return word.charAt(0).toUpperCase() + word.slice(1).replace(/_/g, ' ');
}

/** "Verse 2 (x2)" → "verse2" and its kind, "verse", for matching markers to sections. */
function sectionId(name: string | null) {
    const words = (name ?? '')
        .toLowerCase()
        .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
        .replace(/(?:^|\s)(?:x\s?\d+|\d+\s?x)(?=\s|$)/g, ' ')
        .replace(/\s[-–—]\s.*$/, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    const kind = words.replace(/(?:\s+[ivx]{1,4}|\s*\d+[a-z]?)+$/, '');
    return { full: words.replace(/\s+/g, ''), kind: kind.replace(/\s+/g, '') };
}

/**
 * The chart section each marker shows: the section with the marker's name, or else of its kind
 * ("Verse" finds "Verse 1", then "Verse 2"), counting repeats in order. When the chart writes a
 * part once, its repeats show it again.
 */
function markedSections(chart: Chart, markers: Section[]): (number | null)[] {
    const sections = chart.sections.map((section, index) => ({
        index,
        ...sectionId(section.name),
        sung: section.lines.length > 0,
    }));
    const seen = new Map<string, number>();
    const count = (key: string) => {
        const times = seen.get(key) ?? 0;
        seen.set(key, times + 1);
        return times;
    };

    return markers.map((marker) => {
        const { full, kind } = sectionId(marker.name);
        const named = count(`full:${full}`);
        const ofKind = count(`kind:${kind}`);
        if (!full) return null;
        const exact = sections.filter((section) => section.full === full);
        const candidates = exact.length > 0 ? exact : sections.filter((section) => kind && section.kind === kind);
        const repeat = exact.length > 0 ? named : ofKind;
        const sung = candidates.filter((section) => section.sung);
        const pool = sung.length > 0 ? sung : candidates;
        return pool.length > 0 ? pool[Math.min(repeat, pool.length - 1)].index : null;
    });
}

function lastUpTo<T extends { time: number }>(items: T[], at: number): T | null {
    let low = 0;
    let high = items.length - 1;
    let found: T | null = null;
    while (low <= high) {
        const middle = (low + high) >> 1;
        if (items[middle].time <= at) {
            found = items[middle];
            low = middle + 1;
        } else {
            high = middle - 1;
        }
    }
    return found;
}
