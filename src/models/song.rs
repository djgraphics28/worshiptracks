use laravel::model::{Faker, IntoCreate, create, factory, model};
use laravel::time::Timestamp;
use serde_json::{Value, json};

/// A song in the library. `sections` holds the timeline markers: `[{ "name": "Verse 1", "time": 12.5 }]`.
#[model]
pub struct Song {
    pub id: u64,
    pub title: String,
    pub artist: Option<String>,
    pub song_key: Option<String>,
    pub bpm: Option<u32>,
    #[default]
    pub time_signature: String,
    #[default]
    pub color: String,
    pub sections: Value,
    pub notes: Option<String>,
    pub created_by: Option<u64>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

/// One stem of a song: the drums, the bass, the click…
#[model]
pub struct Track {
    pub id: u64,
    pub song_id: u64,
    pub name: String,
    pub instrument: String,
    pub path: String,
    pub url: String,
    pub mime: Option<String>,
    #[default]
    pub size: u64,
    #[default]
    pub volume: u32,
    #[default]
    pub pan: i32,
    #[default]
    pub position: u32,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

pub const SONG_COLORS: &[&str] = &["violet", "amber", "sky", "emerald", "rose", "orange", "teal", "indigo"];

/// Instrument keys, in mixer order. The labels, icons and colours live in the frontend.
pub const INSTRUMENTS: &[&str] = &[
    "click",
    "guide",
    "drums",
    "percussion",
    "bass",
    "electric",
    "acoustic",
    "keys",
    "piano",
    "synth",
    "pads",
    "strings",
    "vocals",
    "bgv",
    "other",
];

const SHARPS: [&str; 12] = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
/// The spellings worship charts use for each note: flats for black keys, except F#.
const SPELLING: [&str; 12] = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

/// Moves a key like "Ab", "F#m" or "Bb major" by some semitones.
pub fn transpose_key(key: &str, semitones: i32) -> Option<String> {
    let key = key.trim();
    let mut chars = key.chars();
    let letter = chars.next()?.to_ascii_uppercase();
    let rest = chars.as_str();
    let (accidental, quality) = match rest.chars().next() {
        Some(sign @ ('#' | 'b' | '♯' | '♭')) => (Some(sign), &rest[sign.len_utf8()..]),
        _ => (None, rest),
    };
    let natural = SHARPS
        .iter()
        .position(|note| note.len() == 1 && note.starts_with(letter))? as i32;
    let shift = match accidental {
        Some('#' | '♯') => 1,
        Some('b' | '♭') => -1,
        _ => 0,
    };
    let index = (natural + shift + semitones).rem_euclid(12) as usize;
    Some(format!("{}{}", SPELLING[index], quality))
}

/// Reads the instrument from a stem's file name, like "Drums.wav" or "03_EG1_Lead.mp3"...
pub fn guess_instrument(file_name: &str) -> &'static str {
    let name = file_name.to_lowercase();
    let words: Vec<&str> = name
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|word| !word.is_empty())
        .collect();
    let has = |needles: &[&str]| needles.iter().any(|needle| name.contains(needle));
    let word = |needles: &[&str]| words.iter().any(|word| needles.contains(word));

    if has(&["click", "metronome"]) {
        "click"
    } else if has(&["guide", "cue"]) {
        "guide"
    } else if has(&["perc", "shaker", "tamb", "conga"]) {
        "percussion"
    } else if has(&["drum", "kick", "snare", "kit", "loop"]) {
        "drums"
    } else if has(&["bass", "sub"]) {
        "bass"
    } else if has(&["acoustic"]) || word(&["ag", "ag1", "ag2", "acg"]) {
        "acoustic"
    } else if has(&["electric", "guitar", "gtr", "steel", "dobro", "mandolin", "banjo"])
        || word(&["eg", "eg1", "eg2", "eg3"])
    {
        "electric"
    } else if has(&["piano"]) {
        "piano"
    } else if has(&["pad", "ambient", "swell"]) {
        "pads"
    } else if has(&["synth", "arp"]) {
        "synth"
    } else if has(&["key", "organ", "rhodes", "wurli", "b3"]) {
        "keys"
    } else if has(&["string", "violin", "cello", "orch"]) {
        "strings"
    } else if has(&["bgv", "backing", "choir", "harmony", "alto", "tenor", "soprano"]) {
        "bgv"
    } else if has(&["vocal", "vox", "lead", "voice"]) {
        "vocals"
    } else {
        "other"
    }
}

/// A gentle default mix: click and guide sit a little lower so they don't overpower the band.
pub fn default_volume(instrument: &str) -> u32 {
    match instrument {
        "click" | "guide" => 70,
        _ => 80,
    }
}

impl Song {
    pub fn summary(&self, tracks: &[Track]) -> Value {
        json!({
            "id": self.id,
            "title": self.title,
            "artist": self.artist,
            "key": self.song_key,
            "bpm": self.bpm,
            "timeSignature": self.time_signature,
            "color": self.color,
            "sections": self.sections,
            "instruments": tracks.iter().map(|track| track.instrument.as_str()).collect::<Vec<_>>(),
            "trackCount": tracks.len(),
        })
    }
}

#[factory(Song)]
pub struct SongFactory;

impl SongFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<Song> {
        create!(Song {
            title: fake.words(3),
            artist: None::<String>,
            song_key: "G",
            bpm: 72u32,
            sections: json!([]),
        })
    }
}

impl Song {
    /// The song as a setlist plays it: in its key and at its tempo (thousandths of the original).
    pub fn summary_as_played(&self, tracks: &[Track], semitones: i32, tempo: i32) -> Value {
        let mut summary = self.summary(tracks);
        summary["key"] = json!(self.key_in(semitones));
        summary["bpm"] = json!(self.bpm_at(tempo));
        summary
    }

    pub fn bpm_at(&self, tempo: i32) -> Option<u32> {
        self.bpm
            .map(|bpm| (f64::from(bpm) * f64::from(tempo) / 1000.0).round() as u32)
    }

    /// The song's key moved by some semitones, like "Ab" + 2 = "Bb". Unknown keys stay as written.
    pub fn key_in(&self, semitones: i32) -> Option<String> {
        let key = self.song_key.as_deref()?;
        Some(transpose_key(key, semitones).unwrap_or_else(|| key.to_owned()))
    }

    pub async fn stems(&self) -> laravel::Result<Vec<Track>> {
        Track::query()
            .filter(Track::song_id.eq(self.id))
            .order_by(Track::position)
            .order_by(Track::id)
            .get()
            .await
    }
}

impl Track {
    /// Click and guide stems: they have no key, so a key change leaves them as they are.
    pub fn is_cue(&self) -> bool {
        matches!(self.instrument.as_str(), "click" | "guide")
    }

    /// Every stem of these songs, grouped by song and in mixer order.
    pub async fn for_songs(song_ids: &[u64]) -> laravel::Result<std::collections::HashMap<u64, Vec<Track>>> {
        let tracks = Track::query()
            .filter(Track::song_id.is_in(song_ids.to_vec()))
            .order_by(Track::position)
            .order_by(Track::id)
            .get()
            .await?;
        let mut grouped: std::collections::HashMap<u64, Vec<Track>> = std::collections::HashMap::new();
        for track in tracks {
            grouped.entry(track.song_id).or_default().push(track);
        }
        Ok(grouped)
    }
}

#[cfg(test)]
mod tests {
    use super::{guess_instrument, transpose_key};

    #[test]
    fn moves_keys_by_semitones() {
        for (key, semitones, moved) in [
            ("Ab", 2, "Bb"),
            ("Ab", -1, "G"),
            ("G", 1, "Ab"),
            ("F#m", 1, "Gm"),
            ("B", 1, "C"),
            ("C", -1, "B"),
            ("E", 2, "F#"),
            ("Bb major", -3, "G major"),
        ] {
            assert_eq!(
                transpose_key(key, semitones).as_deref(),
                Some(moved),
                "{key} {semitones:+}"
            );
        }
        assert_eq!(transpose_key("Not a key", 2), None);
    }

    #[test]
    fn reads_the_instrument_from_common_stem_names() {
        for (file, instrument) in [
            ("Click.wav", "click"),
            ("Guide.mp3", "guide"),
            ("Drums.wav", "drums"),
            ("02 Kick.wav", "drums"),
            ("Percussion.wav", "percussion"),
            ("Bass.wav", "bass"),
            ("EG1.wav", "electric"),
            ("Electric Guitar 2.wav", "electric"),
            ("AG.wav", "acoustic"),
            ("Acoustic Guitar.wav", "acoustic"),
            ("Keys.wav", "keys"),
            ("Piano.wav", "piano"),
            ("Pad.wav", "pads"),
            ("Synth Arp.wav", "synth"),
            ("Strings.wav", "strings"),
            ("BGVs.wav", "bgv"),
            ("Lead Vocal.wav", "vocals"),
            ("AG 1.ogg", "acoustic"),
            ("BGVS.ogg", "bgv"),
            ("Click Track.ogg", "click"),
            ("EG 3.ogg", "electric"),
            ("Keys 1.ogg", "keys"),
            ("Lap Steel.ogg", "electric"),
            ("Organ.ogg", "keys"),
            ("Perc.ogg", "percussion"),
            ("Something.wav", "other"),
        ] {
            assert_eq!(guess_instrument(file), instrument, "{file}");
        }
    }
}
