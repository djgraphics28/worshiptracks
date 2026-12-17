use laravel::model::model;
use laravel::time::Timestamp;
use laravel::time::civil::Date;
use serde_json::{Value, json};

/// The songs for one service, and which parts the tracks cover because a player is away.
#[model]
pub struct Setlist {
    pub id: u64,
    pub team_id: u64,
    pub title: String,
    pub service_on: Date,
    pub covered_instruments: Value,
    pub notes: Option<String>,
    pub created_by: Option<u64>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

/// One item of a setlist's running order: a song, or a click track on its own.
#[model]
pub struct SetlistSong {
    pub id: u64,
    pub setlist_id: u64,
    /// The song, or `None` for a click track, whose settings are in `click`.
    pub song_id: Option<u64>,
    #[default]
    pub position: u32,
    pub notes: Option<String>,
    #[default]
    pub semitones: i32,
    pub tempo: i32,
    pub click: Option<Value>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl Setlist {
    pub fn covered(&self) -> Vec<String> {
        serde_json::from_value(self.covered_instruments.clone()).unwrap_or_default()
    }
}

/// The longest a click track with a set number of bars may run, in seconds. Phones hold the
/// whole click in memory; one that keeps going until the leader stops it loops a few bars.
pub const LONGEST_CLICK: f64 = 600.0;

/// A click track played on its own in a setlist, in place of a song: for a song the band plays
/// without tracks, or to keep time through a prayer or a transition. Every device makes the same
/// click from these settings, so phones play it in step without downloading anything.
#[laravel::input]
#[serde(rename_all = "camelCase")]
pub struct ClickTrack {
    #[validate(required, max_length(60))]
    pub title: String,
    /// Beats a minute. In 6/8, 9/8 and 12/8 the beat is the dotted quarter the band feels.
    #[validate(required, min_value(30), max_value(300))]
    pub bpm: u32,
    #[validate(required, regex(r"\A(1[0-6]|[1-9])/(2|4|8|16)\z"))]
    pub time_signature: String,
    /// Clicks in each beat: 1 for the beat alone, 2 for eighths, 3 for triplets, 4 for sixteenths.
    #[validate(required, min_value(1), max_value(6))]
    pub subdivision: u32,
    /// Whether the first beat of each bar sounds stronger.
    pub accent: bool,
    #[validate(required, one_of("classic", "beep", "woodblock", "hihat", "rim", "cowbell"))]
    pub sound: String,
    /// Bars of count-in before the click proper.
    #[validate(max_value(2))]
    pub count_in: u32,
    /// How many bars it plays before it stops, or `None` to keep going until the leader stops it.
    #[validate(min_value(1), max_value(500))]
    pub bars: Option<u32>,
    #[validate(max_length(4))]
    pub key: Option<String>,
    #[validate(max_length(300))]
    pub notes: Option<String>,
}

impl ClickTrack {
    /// What's wrong with settings the rules can't check, or `None` when they're fine.
    pub fn problem(&self) -> Option<(&'static str, &'static str)> {
        if ![1, 2, 3, 4, 6].contains(&self.subdivision) {
            return Some(("subdivision", "Choose one of the subdivisions offered."));
        }
        if self
            .bars
            .is_some_and(|bars| f64::from(bars) * self.bar_seconds() > LONGEST_CLICK)
        {
            return Some((
                "bars",
                "A click with a set length can run up to 10 minutes. For longer, let it play until you stop it.",
            ));
        }
        None
    }

    /// The settings as they're saved and sent to the pages.
    pub fn to_json(&self) -> Value {
        let text = |value: &Option<String>| {
            value
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_owned)
        };
        json!({
            "title": self.title.trim(),
            "bpm": self.bpm,
            "timeSignature": self.time_signature,
            "subdivision": self.subdivision,
            "accent": self.accent,
            "sound": self.sound,
            "countIn": self.count_in,
            "bars": self.bars,
            "key": text(&self.key),
            "notes": text(&self.notes),
        })
    }

    /// Seconds in one bar.
    fn bar_seconds(&self) -> f64 {
        f64::from(beats_per_bar(&self.time_signature)) * 60.0 / f64::from(self.bpm)
    }
}

/// The beats the band feels in a bar: the top of the time signature, or a third of it in compound
/// time (6/8, 9/8, 12/8), whose beats are dotted quarters.
pub fn beats_per_bar(time_signature: &str) -> u32 {
    let mut parts = time_signature
        .split('/')
        .map(|part| part.trim().parse::<u32>().unwrap_or(0));
    let (top, bottom) = (parts.next().unwrap_or(4).max(1), parts.next().unwrap_or(4));
    if bottom == 8 && top > 3 && top % 3 == 0 {
        top / 3
    } else {
        top
    }
}

/// A short description of a click track's settings, like "72 BPM · 6/8 · Key G".
pub fn describe_click(click: &Value) -> String {
    let mut parts = vec![
        format!("{} BPM", click["bpm"].as_u64().unwrap_or(0)),
        click["timeSignature"].as_str().unwrap_or("4/4").to_owned(),
    ];
    if let Some(key) = click["key"].as_str() {
        parts.push(format!("Key {key}"));
    }
    parts.push(match click["bars"].as_u64() {
        Some(bars) => format!("{bars} bars"),
        None => "until stopped".to_owned(),
    });
    parts.join(" · ")
}
