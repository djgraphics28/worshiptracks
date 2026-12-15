//! Synthesised stems for the demo songs, so the player can be tried before real multitracks are uploaded.

use std::f32::consts::TAU;

pub const SAMPLE_RATE: u32 = 22_050;

pub struct DemoSong {
    pub title: &'static str,
    pub key: &'static str,
    pub bpm: u32,
    pub color: &'static str,
    /// Chord roots as MIDI notes with `true` for minor, one per bar, looped through each section.
    pub progression: &'static [(u8, bool)],
    pub bridge: &'static [(u8, bool)],
    pub sections: &'static [(&'static str, u32)],
}

pub struct Stem {
    pub name: &'static str,
    pub instrument: &'static str,
    pub volume: u32,
    pub wav: Vec<u8>,
}

pub const SONGS: &[DemoSong] = &[
    DemoSong {
        title: "Grace Anthem (Demo)",
        key: "G",
        bpm: 74,
        color: "violet",
        progression: &[(43, false), (50, false), (52, true), (48, false)],
        bridge: &[(52, true), (48, false), (43, false), (50, false)],
        sections: &[
            ("Intro", 2),
            ("Verse 1", 4),
            ("Chorus", 4),
            ("Bridge", 4),
            ("Chorus", 4),
            ("Outro", 2),
        ],
    },
    DemoSong {
        title: "Morning Light (Demo)",
        key: "D",
        bpm: 118,
        color: "amber",
        progression: &[(50, false), (45, false), (47, true), (43, false)],
        bridge: &[(43, false), (45, false), (47, true), (45, false)],
        sections: &[("Intro", 4), ("Verse 1", 8), ("Chorus", 8), ("Bridge", 4), ("Outro", 4)],
    },
    DemoSong {
        title: "Still Waters (Demo)",
        key: "A",
        bpm: 66,
        color: "sky",
        progression: &[(45, false), (42, true), (50, false), (52, false)],
        bridge: &[(42, true), (50, false), (45, false), (52, false)],
        sections: &[("Intro", 2), ("Verse 1", 4), ("Chorus", 4), ("Outro", 2)],
    },
];

#[derive(Clone, Copy, PartialEq)]
enum Energy {
    Soft,
    Build,
    Full,
}

struct Bar {
    start: usize,
    root: u8,
    minor: bool,
    energy: Energy,
}

impl DemoSong {
    pub fn bar_seconds(&self) -> f32 {
        4.0 * 60.0 / self.bpm as f32
    }

    /// The section markers, in seconds.
    pub fn markers(&self) -> Vec<(&'static str, f32)> {
        let mut bar = 0;
        self.sections
            .iter()
            .map(|(name, bars)| {
                let time = bar as f32 * self.bar_seconds();
                bar += bars;
                (*name, time)
            })
            .collect()
    }

    fn bars(&self) -> Vec<Bar> {
        let samples_per_bar = self.bar_seconds() * SAMPLE_RATE as f32;
        let mut bars = Vec::new();
        for (name, count) in self.sections {
            let chords = if name.starts_with("Bridge") {
                self.bridge
            } else {
                self.progression
            };
            let energy = match *name {
                "Intro" | "Outro" => Energy::Soft,
                name if name.starts_with("Verse") => Energy::Build,
                _ => Energy::Full,
            };
            for i in 0..*count as usize {
                let (root, minor) = chords[i % chords.len()];
                bars.push(Bar {
                    start: (bars.len() as f32 * samples_per_bar) as usize,
                    root,
                    minor,
                    energy,
                });
            }
        }
        bars
    }

    pub fn stems(&self) -> Vec<Stem> {
        let bars = self.bars();
        let length = ((bars.len() as f32 * self.bar_seconds() + 2.5) * SAMPLE_RATE as f32) as usize;
        let beat = (60.0 / self.bpm as f32 * SAMPLE_RATE as f32) as usize;

        vec![
            stem("Click", "click", 60, click(length, beat, bars.len())),
            stem("Drums", "drums", 80, drums(length, beat, &bars)),
            stem("Bass", "bass", 75, bass(length, beat, &bars)),
            stem("Keys", "keys", 65, keys(length, beat, &bars)),
            stem("Pad", "pads", 60, pads(length, beat, &bars)),
            stem("Electric Guitar", "electric", 55, guitar(length, beat, &bars)),
        ]
    }
}

fn stem(name: &'static str, instrument: &'static str, volume: u32, mut samples: Vec<f32>) -> Stem {
    normalize(&mut samples, 0.7);
    Stem {
        name,
        instrument,
        volume,
        wav: wav(&samples),
    }
}

fn click(length: usize, beat: usize, bars: usize) -> Vec<f32> {
    let mut out = vec![0.0; length];
    for n in 0..bars * 4 {
        let freq = if n % 4 == 0 { 1760.0 } else { 1320.0 };
        add_tone(&mut out, n * beat, 0.04, |t| (TAU * freq * t).sin() * (-t * 90.0).exp());
    }
    out
}

fn drums(length: usize, beat: usize, bars: &[Bar]) -> Vec<f32> {
    let mut out = vec![0.0; length];
    let mut noise = Noise(0x9E37_79B9);
    for bar in bars {
        for b in 0..4 {
            let at = bar.start + b * beat;
            let full = bar.energy == Energy::Full;
            if bar.energy != Energy::Soft || b == 0 {
                kick(&mut out, at, 1.0);
            }
            if full && b == 2 {
                kick(&mut out, at + beat / 2, 0.8);
            }
            if bar.energy != Energy::Soft && (b == 1 || b == 3) {
                snare(&mut out, at, &mut noise, if full { 0.9 } else { 0.6 });
            }
            for half in 0..2 {
                let level = if half == 0 { 0.32 } else { 0.2 };
                hat(
                    &mut out,
                    at + half * beat / 2,
                    &mut noise,
                    if full { level * 1.3 } else { level },
                );
            }
        }
    }
    out
}

fn kick(out: &mut [f32], at: usize, level: f32) {
    let mut phase = 0.0;
    add_tone(out, at, 0.35, |t| {
        let freq = 45.0 + 85.0 * (-t * 30.0).exp();
        phase += TAU * freq / SAMPLE_RATE as f32;
        phase.sin() * (-t * 9.0).exp() * level
    });
}

fn snare(out: &mut [f32], at: usize, noise: &mut Noise, level: f32) {
    let mut smooth = 0.0;
    add_tone(out, at, 0.22, |t| {
        let n = noise.next();
        smooth += (n - smooth) * 0.6;
        ((n - smooth) * 0.8 + (TAU * 190.0 * t).sin() * 0.5) * (-t * 22.0).exp() * level
    });
}

fn hat(out: &mut [f32], at: usize, noise: &mut Noise, level: f32) {
    let mut last = 0.0;
    add_tone(out, at, 0.05, |t| {
        let n = noise.next();
        let high = n - last;
        last = n;
        high * (-t * 70.0).exp() * level
    });
}

fn bass(length: usize, beat: usize, bars: &[Bar]) -> Vec<f32> {
    let mut out = vec![0.0; length];
    for bar in bars {
        let freq = midi(bar.root - 12);
        let (notes, step) = match bar.energy {
            Energy::Soft => (1, beat * 4),
            Energy::Build => (2, beat * 2),
            Energy::Full => (8, beat / 2),
        };
        let seconds = step as f32 / SAMPLE_RATE as f32;
        for n in 0..notes {
            add_tone(&mut out, bar.start + n * step, seconds, |t| {
                let wave = (TAU * freq * t).sin() + 0.35 * (TAU * 2.0 * freq * t).sin();
                let envelope = (t * 200.0).min(1.0) * (-t * 1.2).exp() * (1.0 - (t / seconds).powi(8));
                (wave * 1.4).tanh() * envelope
            });
        }
    }
    out
}

fn keys(length: usize, beat: usize, bars: &[Bar]) -> Vec<f32> {
    let mut out = vec![0.0; length];
    for bar in bars {
        let hits: &[usize] = match bar.energy {
            Energy::Soft => &[0],
            Energy::Build => &[0, 2],
            Energy::Full => &[0, 2, 3],
        };
        for hit in hits {
            for note in chord(bar.root + 12, bar.minor) {
                let freq = midi(note);
                add_tone(&mut out, bar.start + hit * beat, 2.2, |t| {
                    let tone = (TAU * freq * t).sin()
                        + 0.4 * (TAU * 2.0 * freq * t).sin() * (-t * 3.0).exp()
                        + 0.15 * (TAU * 3.0 * freq * t).sin() * (-t * 6.0).exp();
                    tone * (t * 400.0).min(1.0) * (-t * 2.2).exp() * 0.5
                });
            }
        }
    }
    out
}

fn pads(length: usize, beat: usize, bars: &[Bar]) -> Vec<f32> {
    let mut out = vec![0.0; length];
    let bar_samples = beat * 4;
    let seconds = bar_samples as f32 / SAMPLE_RATE as f32 + 1.0;
    for bar in bars {
        for note in chord(bar.root + 12, bar.minor) {
            let freq = midi(note);
            let mut lowpass = 0.0;
            add_tone(&mut out, bar.start, seconds, |t| {
                let saw = |f: f32| 2.0 * (f * t).fract() - 1.0;
                let raw = saw(freq * 0.997) + saw(freq * 1.003);
                lowpass += (raw - lowpass) * 0.06;
                let fade_in = (t / 0.6).min(1.0);
                let fade_out = ((seconds - t) / 1.0).clamp(0.0, 1.0);
                lowpass * fade_in * fade_out * 0.4
            });
        }
    }
    out
}

fn guitar(length: usize, beat: usize, bars: &[Bar]) -> Vec<f32> {
    let mut out = vec![0.0; length];
    let mut noise = Noise(0x1234_5678);
    for bar in bars {
        if bar.energy == Energy::Soft {
            continue;
        }
        let notes = chord(bar.root + 24, bar.minor);
        let pattern = [
            notes[0],
            notes[1],
            notes[2],
            notes[1] + 12,
            notes[2],
            notes[1],
            notes[0] + 12,
            notes[1],
        ];
        let level = if bar.energy == Energy::Full { 1.0 } else { 0.55 };
        for (i, note) in pattern.iter().enumerate() {
            pluck(&mut out, bar.start + i * beat / 2, midi(*note), &mut noise, level);
        }
    }
    out
}

fn pluck(out: &mut [f32], at: usize, freq: f32, noise: &mut Noise, level: f32) {
    let period = (SAMPLE_RATE as f32 / freq) as usize;
    let mut ring: Vec<f32> = (0..period).map(|_| noise.next()).collect();
    let samples = (SAMPLE_RATE as f32 * 1.2) as usize;
    for i in 0..samples {
        let Some(slot) = out.get_mut(at + i) else { break };
        let index = i % period;
        let next = (index + 1) % period;
        let value = ring[index];
        ring[index] = (value + ring[next]) * 0.5 * 0.996;
        *slot += value * level * 0.5;
    }
}

fn add_tone(out: &mut [f32], at: usize, seconds: f32, mut voice: impl FnMut(f32) -> f32) {
    let samples = (seconds * SAMPLE_RATE as f32) as usize;
    for i in 0..samples {
        let Some(slot) = out.get_mut(at + i) else { break };
        *slot += voice(i as f32 / SAMPLE_RATE as f32);
    }
}

fn chord(root: u8, minor: bool) -> [u8; 3] {
    [root, root + if minor { 3 } else { 4 }, root + 7]
}

fn midi(note: u8) -> f32 {
    440.0 * 2f32.powf((note as f32 - 69.0) / 12.0)
}

fn normalize(samples: &mut [f32], peak: f32) {
    let loudest = samples.iter().fold(0.0f32, |max, s| max.max(s.abs()));
    if loudest > 0.0 {
        let gain = peak / loudest;
        samples.iter_mut().for_each(|s| *s *= gain);
    }
}

/// 16-bit mono PCM WAV.
fn wav(samples: &[f32]) -> Vec<u8> {
    let data_len = (samples.len() * 2) as u32;
    let mut bytes = Vec::with_capacity(44 + data_len as usize);
    bytes.extend_from_slice(b"RIFF");
    bytes.extend_from_slice(&(36 + data_len).to_le_bytes());
    bytes.extend_from_slice(b"WAVEfmt ");
    bytes.extend_from_slice(&16u32.to_le_bytes());
    bytes.extend_from_slice(&1u16.to_le_bytes());
    bytes.extend_from_slice(&1u16.to_le_bytes());
    bytes.extend_from_slice(&SAMPLE_RATE.to_le_bytes());
    bytes.extend_from_slice(&(SAMPLE_RATE * 2).to_le_bytes());
    bytes.extend_from_slice(&2u16.to_le_bytes());
    bytes.extend_from_slice(&16u16.to_le_bytes());
    bytes.extend_from_slice(b"data");
    bytes.extend_from_slice(&data_len.to_le_bytes());
    for sample in samples {
        bytes.extend_from_slice(&((sample.clamp(-1.0, 1.0) * i16::MAX as f32) as i16).to_le_bytes());
    }
    bytes
}

struct Noise(u32);

impl Noise {
    fn next(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0 as f32 / u32::MAX as f32 * 2.0 - 1.0
    }
}
