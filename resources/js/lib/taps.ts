/**
 * Setting a click by tapping along: the tempo from the taps, and the time signature once beat 1
 * is tapped as well. The click then comes in on the next tap, so you hear what you tapped.
 */
import { FASTEST_CLICK, fitSubdivision, meter, SLOWEST_CLICK, subdivisions, type ClickTrack } from '@/lib/click';

/** A tap: when, in milliseconds on the page's clock, and whether it was beat 1. */
export interface Tap {
    at: number;
    one: boolean;
}

/** What tapping sets. The rest of the click stays as it is. */
export type Tapped = Pick<ClickTrack, 'bpm' | 'timeSignature' | 'subdivision'>;

/** The time signature and subdivision the taps are read against: they win a tie. */
export type TapBase = Pick<ClickTrack, 'timeSignature' | 'subdivision'>;

export interface TapReading {
    tapped: Tapped;
    /** Another time signature the same taps fit, such as 3/4 for six taps a bar read as 6/8. */
    other: Tapped | null;
    /** Taps in a bar, from one tap on beat 1 to the next, or null until beat 1 is tapped twice. */
    perBar: number | null;
    /** Whether any tap was on beat 1. */
    marked: boolean;
    /** Taps in this run that count: a stray tap between beats doesn't. */
    count: number;
    /** The latest tap's number along the steady line through the taps. A missed tap leaves a number out. */
    last: number;
    /** The number of a tap on beat 1: the latest one tapped as beat 1, or else the first tap. */
    downbeat: number;
    /** Milliseconds between taps. */
    interval: number;
    /** Where tap number 0 falls on the steady line, in milliseconds. */
    origin: number;
}

/** Where the click comes in: on a tap, in milliseconds, and how far into its bar that tap falls. */
export interface TapJoin {
    at: number;
    fraction: number;
}

/** A click that came in on the taps, to tell whether it still plays in step with them. */
export interface Joined extends TapJoin {
    /** Milliseconds between the click's taps as it plays, at its whole-number tempo. */
    interval: number;
    /** Taps in its bar. */
    bar: number;
}

/** Taps it takes before the click is set from them. */
export const TAPS_NEEDED = 4;
/** Taps closer together than this, in milliseconds, are one tap: a bounce, or two fingers landing together. */
export const TOGETHER = 80;
/** The taps the tempo is read from: the latest, so a tempo that settles as you tap wins. */
const RECENT = 12;
/** The taps kept to find beat 1 and the bar. */
const KEPT = 32;
/** How far ahead the click is started, in milliseconds, so it can start right on a tap. */
const AHEAD = 90;
/** How far apart, in milliseconds, a playing click and the taps can drift before it's brought back in step. */
const IN_STEP = 30;

/** Time signatures a number of taps in a bar can be, the likeliest first. */
const SIGNATURES: Record<number, string[]> = {
    2: ['2/4', '6/8'],
    3: ['3/4'],
    4: ['4/4', '12/8'],
    5: ['5/4'],
    6: ['6/8', '3/4'],
    7: ['7/8'],
    8: ['4/4'],
    9: ['9/8'],
    10: ['5/4'],
    12: ['12/8', '3/4'],
    16: ['4/4'],
};

/** The taps with `tap` added: a new run after a pause, with `fresh` set. */
export function withTap(taps: Tap[], tap: Tap): { taps: Tap[]; fresh: boolean } {
    const last = taps.at(-1);
    if (!last || tap.at - last.at > pauseAfter(taps)) return { taps: [tap], fresh: true };
    if (tap.at - last.at < TOGETHER) {
        const merged = tap.one && !last.one ? [...taps.slice(0, -1), { ...last, one: true }] : taps;
        return { taps: merged, fresh: false };
    }
    return { taps: [...taps, tap].slice(-KEPT), fresh: false };
}

/** How long, in milliseconds, without a tap before the next one starts over. */
export function pauseAfter(taps: Tap[]) {
    return Math.max(2_500, (steadyLine(taps)?.interval ?? 0) * 2.5);
}

/** The tempo the taps add up to, and their time signature once beat 1 has been tapped twice. */
export function readTaps(taps: Tap[], base: TapBase): TapReading | null {
    const line = steadyLine(taps);
    if (!line || line.taps.length < TAPS_NEEDED) return null;
    const perBar = barLength(line.taps);
    const [tapped, other = null] = readings(60_000 / line.interval, perBar, base);
    const ones = line.taps.filter((tap) => tap.one);
    return {
        tapped,
        other,
        perBar,
        marked: ones.length > 0,
        count: line.taps.length,
        last: line.taps[line.taps.length - 1].number,
        downbeat: ones.at(-1)?.number ?? 0,
        interval: line.interval,
        origin: line.origin,
    };
}

/** Taps in a bar of the click as read: the bar tapped, or else a tap for each beat of its time signature. */
export function tapsPerBar(reading: TapReading) {
    return reading.perBar ?? meter(reading.tapped.timeSignature).beats;
}

/** Where the latest tap falls in its bar, from 0 for beat 1. */
export function tapInBar(reading: TapReading) {
    return modulo(reading.last - reading.downbeat, tapsPerBar(reading));
}

/** Where the click comes in: on the next tap along the steady line after `now`. */
export function joinAt(reading: TapReading, now: number): TapJoin {
    const number = Math.max(reading.last + 1, Math.ceil((now + AHEAD - reading.origin) / reading.interval));
    const bar = tapsPerBar(reading);
    return { at: reading.origin + number * reading.interval, fraction: modulo(number - reading.downbeat, bar) / bar };
}

/** Where a click that came in as `joined` will be on its next tap after `now`, so a change carries on in step. */
export function carryOn(joined: Joined, now: number): TapJoin {
    const steps = Math.max(1, Math.ceil((now + AHEAD - joined.at) / joined.interval));
    return { at: joined.at + steps * joined.interval, fraction: modulo(joined.fraction + steps / joined.bar, 1) };
}

/** Whether a click that came in as `joined` lands on `join` too: within a few milliseconds, at the same place in the bar. */
export function inStep(joined: Joined, join: TapJoin) {
    const steps = Math.round((join.at - joined.at) / joined.interval);
    const drift = Math.abs(join.at - (joined.at + steps * joined.interval));
    const apart = Math.abs(modulo(joined.fraction + steps / joined.bar, 1) - join.fraction);
    return drift <= IN_STEP && Math.min(apart, 1 - apart) < 1e-6;
}

interface Numbered extends Tap {
    number: number;
}

/**
 * The steady line through the taps: how far apart they are, and each tap's number along it.
 * A gap of two taps is a tap missed, and a tap between two beats is left out.
 */
function steadyLine(taps: Tap[]) {
    if (taps.length < 2) return null;
    const gaps = taps.slice(1).map((tap, index) => tap.at - taps[index].at);
    const typical = median(gaps.slice(-RECENT));
    if (!(typical > 0)) return null;
    const numbered: Numbered[] = [{ ...taps[0], number: 0 }];
    for (const tap of taps.slice(1)) {
        const previous = numbered[numbered.length - 1];
        const steps = Math.round((tap.at - previous.at) / typical);
        if (steps < 1) {
            if (tap.one) previous.one = true;
            continue;
        }
        numbered.push({ ...tap, number: previous.number + steps });
    }
    const recent = numbered.slice(-RECENT);
    if (recent.length < 2) return null;
    const { slope, intercept } = fit(
        recent.map((tap) => tap.number),
        recent.map((tap) => tap.at),
    );
    return { interval: slope, origin: intercept, taps: numbered };
}

/**
 * Taps in a bar, from the distances between taps on beat 1: the commonest, where a bar whose beat 1
 * wasn't tapped counts toward the bar it doubles. The latest wins a tie.
 */
function barLength(taps: Numbered[]) {
    const ones = taps.filter((tap) => tap.one).map((tap) => tap.number);
    const lengths = ones
        .slice(1)
        .map((one, index) => one - ones[index])
        .filter((length) => length >= 2 && length <= 16);
    let best: number | null = null;
    let bestScore = 0;
    for (const length of lengths) {
        const score = lengths.reduce(
            (total, other) => total + (other === length ? 1 : other % length === 0 ? 0.25 : 0),
            0,
        );
        if (score >= bestScore) [best, bestScore] = [length, score];
    }
    return best;
}

/** The settings `pulse` taps a minute, `perBar` in a bar, can be: the likeliest first, unless `base` fits. */
function readings(pulse: number, perBar: number | null, base: TapBase): Tapped[] {
    if (perBar === null)
        return [{ bpm: tempo(pulse), timeSignature: base.timeSignature, subdivision: base.subdivision }];
    const fits = (SIGNATURES[perBar] ?? [`${perBar}/8`]).flatMap((timeSignature) => {
        const each = perBar / meter(timeSignature).beats;
        if (!Number.isInteger(each)) return [];
        if (each > 1 && !subdivisions(timeSignature).some((option) => option.value === each)) return [];
        const subdivision = each > 1 ? each : fitSubdivision(timeSignature, base.subdivision);
        return [{ bpm: pulse / each, timeSignature, subdivision }];
    });
    const playable = fits.filter((fit) => tempo(fit.bpm) === Math.round(fit.bpm));
    return (playable.length > 0 ? playable : fits.slice(0, 1))
        .map((fit) => ({ ...fit, bpm: tempo(fit.bpm) }))
        .sort(
            (a, b) => Number(b.timeSignature === base.timeSignature) - Number(a.timeSignature === base.timeSignature),
        );
}

function tempo(perMinute: number) {
    return Math.min(FASTEST_CLICK, Math.max(SLOWEST_CLICK, Math.round(perMinute)));
}

function median(values: number[]) {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = sorted.length / 2;
    return sorted.length % 2 ? sorted[Math.floor(middle)] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function fit(xs: number[], ys: number[]) {
    const meanX = xs.reduce((sum, x) => sum + x, 0) / xs.length;
    const meanY = ys.reduce((sum, y) => sum + y, 0) / ys.length;
    let across = 0;
    let spread = 0;
    xs.forEach((x, index) => {
        across += (x - meanX) * (ys[index] - meanY);
        spread += (x - meanX) ** 2;
    });
    const slope = across / spread;
    return { slope, intercept: meanY - slope * meanX };
}

function modulo(value: number, by: number) {
    return ((value % by) + by) % by;
}
