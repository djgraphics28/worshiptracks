//! Builds a click track for a song that came without one, by following the beat of its drums.
//! A steady studio recording keeps one tempo, so the click is a single grid: a tempo and the time
//! of the first beat, found by lining the grid up with the drum hits.

/// Onset frames per second, roughly: one every 5 ms.
const FRAME_RATE: f64 = 200.0;
/// A beat lands on a drum hit when one is this many frames away or closer.
const TOLERANCE: isize = 2;
/// How much stronger the drum hits must be on the beat than on average to trust the grid.
const MIN_CONFIDENCE: f64 = 2.0;
/// Each 30-second stretch with drums in it must still follow the grid, or the tempo drifts.
const MIN_WINDOW_CONFIDENCE: f64 = 1.3;

/// Audio decoded from a WAV file, mixed down to one channel.
pub struct Audio {
    pub samples: Vec<f32>,
    pub rate: u32,
}

impl Audio {
    pub fn seconds(&self) -> f64 {
        self.samples.len() as f64 / f64::from(self.rate)
    }

    /// The level of the whole recording, as a root mean square from 0 to 1.
    pub fn loudness(&self) -> f32 {
        if self.samples.is_empty() {
            return 0.0;
        }
        let sum: f64 = self.samples.iter().map(|&s| f64::from(s) * f64::from(s)).sum();
        (sum / self.samples.len() as f64).sqrt() as f32
    }
}

/// Where the beats fall: every `period` seconds from `first`, with bars starting on the beat
/// `downbeat` (counted from the first).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Beats {
    pub bpm: f64,
    pub first: f64,
    pub downbeat: usize,
}

impl Beats {
    pub fn period(&self) -> f64 {
        60.0 / self.bpm
    }
}

/// Finds a steady beat in a drum stem. `bpm` narrows the search to the tempo the song is known
/// to have. Returns nothing when the drums don't keep one steady tempo.
pub fn find_beats(drums: &Audio, bpm: Option<f64>, beats_per_bar: usize) -> Option<Beats> {
    let (onsets, kicks, fps) = onset_envelopes(drums);
    if onsets.len() < (fps * 10.0) as usize {
        return None;
    }

    // Search the first minute of drumming loosely, then longer and longer stretches more finely:
    // over a whole song, being 0.01 BPM out is enough to drift off the beat.
    let active = &onsets[drums_start(&onsets, fps)..];
    let (mut low, mut high, mut step) = match bpm {
        Some(bpm) => (bpm * 0.97, bpm * 1.03, 0.01),
        None => (60.0, 160.0, 0.05),
    };
    let mut best_bpm = low;
    for seconds in [60.0, 150.0, f64::INFINITY] {
        let part = &active[..((seconds * fps) as usize).min(active.len())];
        let scores: Vec<(f64, f64)> = (0..=((high - low) / step).round() as usize)
            .map(|index| {
                let candidate = low + index as f64 * step;
                let score = best_phase_for(part, frames_per_beat(candidate, fps)).1;
                let weighted = if bpm.is_some() {
                    score
                } else {
                    score * tempo_preference(candidate)
                };
                (candidate, weighted)
            })
            .collect();
        best_bpm = middle_of_peak(&scores);
        (low, high, step) = (best_bpm - step, best_bpm + step, step / 10.0);
    }
    let (best_phase, best_score) = best_phase_for(&onsets, frames_per_beat(best_bpm, fps));

    let period = frames_per_beat(best_bpm, fps);
    let average = active.iter().sum::<f64>() / active.len() as f64;
    if average <= 0.0 || best_score / average < MIN_CONFIDENCE || !steady_throughout(&onsets, period, best_phase, fps) {
        return None;
    }

    Some(Beats {
        bpm: best_bpm,
        first: best_phase / fps,
        downbeat: strongest_beat_of_bar(&kicks, period, best_phase, beats_per_bar.max(1)),
    })
}

/// A click track as 16-bit stereo WAV: a higher, louder tick on the first beat of each bar.
pub fn render_click(beats: &Beats, beats_per_bar: usize, seconds: f64, rate: u32) -> Vec<u8> {
    let rate_f = f64::from(rate);
    let length = (seconds * rate_f).ceil() as usize;
    let mut samples = vec![0f32; length];
    let tick = |accent: bool| -> Vec<f32> {
        let (frequency, level) = if accent { (1600.0, 0.55) } else { (1100.0, 0.38) };
        (0..(0.04 * rate_f) as usize)
            .map(|i| {
                let t = i as f64 / rate_f;
                (level * (-t / 0.008).exp() * (std::f64::consts::TAU * frequency * t).sin()) as f32
            })
            .collect()
    };
    let (accented, plain) = (tick(true), tick(false));

    let beats_per_bar = beats_per_bar.max(1);
    let mut beat = 0usize;
    loop {
        let time = beats.first + beat as f64 * beats.period();
        let start = (time * rate_f).round() as usize;
        if start >= length {
            break;
        }
        let accent =
            beats_per_bar > 1 && (beat + beats_per_bar - beats.downbeat % beats_per_bar).is_multiple_of(beats_per_bar);
        let sound = if accent { &accented } else { &plain };
        for (offset, value) in sound.iter().enumerate() {
            if let Some(sample) = samples.get_mut(start + offset) {
                *sample += value;
            }
        }
        beat += 1;
    }
    write_wav(&samples, rate)
}

/// Reads 16-bit, 24-bit or 32-bit float PCM WAV, as Demucs writes it.
pub fn read_wav(bytes: &[u8]) -> Option<Audio> {
    if bytes.len() < 12 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return None;
    }
    let (mut format, mut channels, mut rate, mut bits) = (0u16, 0u16, 0u32, 0u16);
    let mut at = 12;
    while at + 8 <= bytes.len() {
        let id = &bytes[at..at + 4];
        let size = u32::from_le_bytes(bytes[at + 4..at + 8].try_into().ok()?) as usize;
        let body = &bytes[at + 8..(at + 8 + size).min(bytes.len())];
        if id == b"fmt " && body.len() >= 16 {
            format = u16::from_le_bytes([body[0], body[1]]);
            channels = u16::from_le_bytes([body[2], body[3]]);
            rate = u32::from_le_bytes(body[4..8].try_into().ok()?);
            bits = u16::from_le_bytes([body[14], body[15]]);
            if format == 0xFFFE && body.len() >= 26 {
                format = u16::from_le_bytes([body[24], body[25]]);
            }
        } else if id == b"data" {
            if channels == 0 || rate == 0 {
                return None;
            }
            let width = usize::from(bits / 8);
            let frame = width * usize::from(channels);
            let decode = |sample: &[u8]| -> Option<f32> {
                match (format, bits) {
                    (1, 16) => Some(f32::from(i16::from_le_bytes([sample[0], sample[1]])) / 32768.0),
                    (1, 24) => {
                        Some((i32::from_le_bytes([0, sample[0], sample[1], sample[2]]) >> 8) as f32 / 8_388_608.0)
                    }
                    (3, 32) => Some(f32::from_le_bytes(sample.try_into().ok()?)),
                    _ => None,
                }
            };
            let samples = body
                .chunks_exact(frame)
                .map(|frame| {
                    let sum: f32 = frame.chunks_exact(width).filter_map(decode).sum();
                    Some(sum / f32::from(channels))
                })
                .collect::<Option<Vec<f32>>>()?;
            if samples.is_empty() && !body.is_empty() {
                return None;
            }
            return Some(Audio { samples, rate });
        }
        at += 8 + size + size % 2;
    }
    None
}

fn write_wav(samples: &[f32], rate: u32) -> Vec<u8> {
    let data_len = (samples.len() * 4) as u32;
    let mut wav = Vec::with_capacity(44 + data_len as usize);
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&(36 + data_len).to_le_bytes());
    wav.extend_from_slice(b"WAVEfmt ");
    wav.extend_from_slice(&16u32.to_le_bytes());
    wav.extend_from_slice(&1u16.to_le_bytes());
    wav.extend_from_slice(&2u16.to_le_bytes());
    wav.extend_from_slice(&rate.to_le_bytes());
    wav.extend_from_slice(&(rate * 4).to_le_bytes());
    wav.extend_from_slice(&4u16.to_le_bytes());
    wav.extend_from_slice(&16u16.to_le_bytes());
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&data_len.to_le_bytes());
    for &sample in samples {
        let value = (sample.clamp(-1.0, 1.0) * 32767.0) as i16;
        wav.extend_from_slice(&value.to_le_bytes());
        wav.extend_from_slice(&value.to_le_bytes());
    }
    wav
}

/// How sharply the level rises in each 5 ms frame: for the whole kit, and for the kick alone,
/// with the exact number of frames per second.
fn onset_envelopes(audio: &Audio) -> (Vec<f64>, Vec<f64>, f64) {
    let hop = (f64::from(audio.rate) / FRAME_RATE).round().max(1.0) as usize;
    // A one-pole low-pass near 150 Hz keeps the kick drum, which marks the start of the bar.
    let smoothing = (-std::f64::consts::TAU * 150.0 / f64::from(audio.rate)).exp();
    let mut low = 0.0;
    let (mut levels, mut kick_levels) = (Vec::new(), Vec::new());
    for frame in audio.samples.chunks(hop) {
        let (mut all, mut kick) = (0.0, 0.0);
        for &sample in frame {
            let sample = f64::from(sample);
            low = (1.0 - smoothing) * sample + smoothing * low;
            all += sample * sample;
            kick += low * low;
        }
        levels.push((all / frame.len() as f64).sqrt());
        kick_levels.push((kick / frame.len() as f64).sqrt());
    }
    (rises(&levels), rises(&kick_levels), f64::from(audio.rate) / hop as f64)
}

fn rises(levels: &[f64]) -> Vec<f64> {
    (0..levels.len())
        .map(|i| {
            let before = &levels[i.saturating_sub(4)..i];
            let previous = before.iter().copied().fold(0.0, f64::max);
            (levels[i] - previous).max(0.0)
        })
        .collect()
}

/// Where the drums come in: the first 5 seconds with a fair share of hits.
fn drums_start(onsets: &[f64], fps: f64) -> usize {
    let window = (fps * 5.0) as usize;
    let overall = onsets.iter().sum::<f64>() / onsets.len() as f64;
    onsets
        .chunks(window)
        .position(|chunk| chunk.iter().sum::<f64>() / chunk.len() as f64 >= overall * 0.5)
        .map_or(0, |index| index * window)
}

/// The tempo in the middle of the best-scoring run of neighbouring tempos: several close
/// together can all land on the hits.
fn middle_of_peak(scores: &[(f64, f64)]) -> f64 {
    let Some(top) = (0..scores.len()).max_by(|&a, &b| scores[a].1.total_cmp(&scores[b].1)) else {
        return 0.0;
    };
    let close = |index: &usize| scores[*index].1 >= scores[top].1 * 0.98;
    let first = (0..=top).rev().take_while(close).last().unwrap_or(top);
    let last = (top..scores.len()).take_while(close).last().unwrap_or(top);
    (scores[first].0 + scores[last].0) / 2.0
}

fn frames_per_beat(bpm: f64, fps: f64) -> f64 {
    fps * 60.0 / bpm
}

/// Worship songs are mostly between 65 and 150 BPM; this tips the scale away from half and
/// double the real tempo when no tempo was given.
fn tempo_preference(bpm: f64) -> f64 {
    let octaves = (bpm / 100.0).log2();
    (-0.5 * (octaves / 0.9).powi(2)).exp()
}

/// The offset of the beat grid that lands on the most drum hits, and how strong they are there.
fn best_phase_for(onsets: &[f64], period: f64) -> (f64, f64) {
    let mut best = (0.0, f64::MIN);
    let mut phase = 0.0;
    while phase < period {
        let score = grid_score(onsets, period, phase, 0, onsets.len());
        if score > best.1 {
            best = (phase, score);
        }
        phase += 1.0;
    }
    best
}

/// The average drum hit on the grid's beats between two frames.
fn grid_score(onsets: &[f64], period: f64, phase: f64, from: usize, to: usize) -> f64 {
    let (mut total, mut count) = (0.0, 0usize);
    let mut beat = ((from as f64 - phase) / period).ceil().max(0.0);
    loop {
        let at = (phase + beat * period).round() as isize;
        if at as usize >= to {
            break;
        }
        let nearby = (at - TOLERANCE).max(0) as usize..=((at + TOLERANCE) as usize).min(onsets.len() - 1);
        total += onsets[nearby].iter().copied().fold(0.0, f64::max);
        count += 1;
        beat += 1.0;
    }
    if count == 0 { 0.0 } else { total / count as f64 }
}

fn steady_throughout(onsets: &[f64], period: f64, phase: f64, fps: f64) -> bool {
    let window = (fps * 30.0) as usize;
    let overall = onsets.iter().sum::<f64>() / onsets.len() as f64;
    onsets.chunks(window).enumerate().all(|(index, chunk)| {
        let average = chunk.iter().sum::<f64>() / chunk.len() as f64;
        // Stretches without much drumming (a quiet intro or bridge) can't be judged.
        if chunk.len() < window / 2 || average < overall * 0.5 {
            return true;
        }
        let from = index * window;
        grid_score(onsets, period, phase, from, from + chunk.len()) / average >= MIN_WINDOW_CONFIDENCE
    })
}

fn strongest_beat_of_bar(kicks: &[f64], period: f64, phase: f64, beats_per_bar: usize) -> usize {
    let mut totals = vec![0.0; beats_per_bar];
    let mut beat = 0usize;
    loop {
        let at = (phase + beat as f64 * period).round() as usize;
        if at >= kicks.len() {
            break;
        }
        let nearby = at.saturating_sub(2)..=(at + 2).min(kicks.len() - 1);
        totals[beat % beats_per_bar] += kicks[nearby].iter().copied().fold(0.0, f64::max);
        beat += 1;
    }
    totals
        .iter()
        .enumerate()
        .max_by(|a, b| a.1.total_cmp(b.1))
        .map_or(0, |(index, _)| index)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A drum loop: a kick on beat one, a snare on the others, plus some quiet noise.
    fn drums(bpm: f64, first: f64, seconds: f64) -> Audio {
        let rate = 44_100;
        let mut samples = vec![0f32; (seconds * f64::from(rate)) as usize];
        let mut seed = 7u32;
        for sample in &mut samples {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            *sample = ((seed >> 16) as f32 / 65_536.0 - 0.5) * 0.01;
        }
        let mut beat = 0;
        loop {
            let start = ((first + beat as f64 * 60.0 / bpm) * f64::from(rate)) as usize;
            if start >= samples.len() {
                break;
            }
            let frequency = if beat % 4 == 0 { 60.0 } else { 900.0 };
            for i in 0..4_000.min(samples.len() - start) {
                let t = i as f64 / f64::from(rate);
                samples[start + i] += (0.8 * (-t / 0.03).exp() * (std::f64::consts::TAU * frequency * t).sin()) as f32;
            }
            beat += 1;
        }
        Audio { samples, rate }
    }

    #[test]
    fn follows_a_steady_drum_beat() {
        let beats = find_beats(&drums(72.0, 0.31, 60.0), Some(72.0), 4).expect("a beat");
        assert!((beats.bpm - 72.0).abs() < 0.02, "{beats:?}");
        assert!((beats.first - 0.31).abs() < 0.015, "{beats:?}");
        assert_eq!(beats.downbeat, 0);
    }

    #[test]
    fn finds_the_tempo_when_none_is_given() {
        let beats = find_beats(&drums(128.0, 1.2, 60.0), None, 4).expect("a beat");
        assert!((beats.bpm - 128.0).abs() < 0.05, "{beats:?}");
        let offset = (beats.first - 1.2).rem_euclid(beats.period());
        assert!(offset < 0.015 || beats.period() - offset < 0.015, "{beats:?}");
    }

    #[test]
    fn gives_up_without_a_beat() {
        let mut silence = drums(90.0, 0.0, 30.0);
        silence.samples.iter_mut().for_each(|sample| *sample *= 0.0);
        assert_eq!(find_beats(&silence, Some(90.0), 4), None);
    }

    #[test]
    fn a_rendered_click_reads_back_as_audio() {
        let beats = Beats {
            bpm: 120.0,
            first: 0.25,
            downbeat: 0,
        };
        let audio = read_wav(&render_click(&beats, 4, 4.0, 44_100)).expect("wav");
        assert_eq!(audio.rate, 44_100);
        assert!((audio.seconds() - 4.0).abs() < 0.01);
        let tick = |time: f64| {
            let start = (time * 44_100.0) as usize;
            audio.samples[start..start + 200]
                .iter()
                .fold(0f32, |loudest, s| loudest.max(s.abs()))
        };
        assert!(tick(0.25) > 0.1 && tick(0.75) > 0.1);
        assert!(tick(0.5) < 0.001);
    }
}
