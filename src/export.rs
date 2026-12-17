//! Downloads of songs as zips that Import songs reads back: the stems, named after the song like
//! "Way Maker - Sinach (E) 68bpm.zip", with a song.json carrying markers, notes, the chord chart and the mix. A
//! library or a setlist is a zip of those song zips. Zips are streamed as they're written, so even
//! the whole library never has to fit in memory or on disk.

use std::collections::HashMap;
use std::io::Write;
use std::sync::{Arc, Mutex};

use laravel::http::Download;
use laravel::storage;
use laravel::stream::stream;
use laravel::task;
use serde_json::{Value, json};
use tokio::sync::mpsc;
use zip::write::{SimpleFileOptions, StreamWriter};
use zip::{CompressionMethod, ZipWriter};

use crate::models::{ORIGINAL_TEMPO, READY, SONG_DISK, Song, SongKey, Track, TrackRender};

pub const DETAILS_FILE: &str = "song.json";
const MAX_STEM_BYTES: u64 = 600 * 1024 * 1024;

/// A song as it's exported: in a key and tempo, using the prepared stems when that version is
/// ready and the recorded ones otherwise.
pub struct SongExport {
    pub song: Song,
    tracks: Vec<Track>,
    semitones: i32,
    tempo: i32,
    /// Prepared stems by track; empty when the song is exported as recorded.
    renders: HashMap<u64, TrackRender>,
}

impl SongExport {
    pub async fn load(song: Song, semitones: i32, tempo: i32) -> laravel::Result<SongExport> {
        let tracks = song.stems().await?;
        let changed = semitones != 0 || tempo != ORIGINAL_TEMPO;
        let ready = changed
            && SongKey::for_song(song.id)
                .await?
                .iter()
                .any(|key| key.semitones == semitones && key.tempo == tempo && key.current_status() == READY);
        if !ready {
            return Ok(SongExport {
                song,
                tracks,
                semitones: 0,
                tempo: ORIGINAL_TEMPO,
                renders: HashMap::new(),
            });
        }
        let renders = TrackRender::query()
            .filter(TrackRender::track_id.is_in(tracks.iter().map(|track| track.id).collect::<Vec<_>>()))
            .filter(TrackRender::semitones.eq(semitones))
            .filter(TrackRender::tempo.eq(tempo))
            .get()
            .await?
            .into_iter()
            .map(|render| (render.track_id, render))
            .collect();
        Ok(SongExport {
            song,
            tracks,
            semitones,
            tempo,
            renders,
        })
    }

    /// Whether the export is in the key and tempo asked for, rather than as recorded.
    pub fn is_version(&self, semitones: i32, tempo: i32) -> bool {
        self.semitones == semitones && self.tempo == tempo
    }

    pub fn key(&self) -> Option<String> {
        self.song.key_in(self.semitones)
    }

    pub fn bpm(&self) -> Option<u32> {
        self.song.bpm_at(self.tempo)
    }

    /// "Title - Artist (Key) 72bpm.zip": the name Import songs reads the details from.
    pub fn file_name(&self) -> String {
        let mut name = self.song.title.clone();
        if let Some(artist) = &self.song.artist {
            name.push_str(&format!(" - {artist}"));
        }
        if let Some(key) = self.key() {
            name.push_str(&format!(" ({key})"));
        }
        if let Some(bpm) = self.bpm() {
            name.push_str(&format!(" {bpm}bpm"));
        }
        format!("{}.zip", safe_file_name(&name))
    }

    /// Each stem's file in the zip and where it's stored, in mixer order.
    fn stems(&self) -> Vec<(String, &Track, &str)> {
        let mut used = HashMap::new();
        self.tracks
            .iter()
            .enumerate()
            .map(|(index, track)| {
                let path = self
                    .renders
                    .get(&track.id)
                    .map_or(track.path.as_str(), |render| render.path.as_str());
                let extension = path.rsplit_once('.').map_or("audio", |(_, ext)| ext);
                let base = format!("{:02} {}", index + 1, safe_file_name(&track.name));
                let count: &mut u32 = used.entry(base.clone()).or_default();
                *count += 1;
                let file = if *count == 1 {
                    format!("{base}.{extension}")
                } else {
                    format!("{base} {count}.{extension}")
                };
                (file, track, path)
            })
            .collect()
    }

    /// The chord chart, its lines' times moved like the markers. Its chords are written in the
    /// recorded key, so a zip in another key leaves it out rather than carry chords that don't match.
    fn chart(&self, scale: f64) -> Value {
        let mut chart = self.song.chart_summary();
        if self.semitones != 0 || chart.is_null() {
            return Value::Null;
        }
        if let Some(cues) = chart["timing"].as_array_mut() {
            for cue in cues {
                if let Some(time) = cue["time"].as_f64() {
                    cue["time"] = json!((time * scale * 100.0).round() / 100.0);
                }
            }
        }
        chart
    }

    fn details(&self, files: &[String]) -> Value {
        let scale = f64::from(ORIGINAL_TEMPO) / f64::from(self.tempo);
        let sections: Vec<Value> = self
            .song
            .sections
            .as_array()
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .map(|mut section| {
                if let Some(time) = section["time"].as_f64() {
                    section["time"] = json!((time * scale * 100.0).round() / 100.0);
                }
                section
            })
            .collect();
        json!({
            "exportedFrom": "Worship Tracks",
            "title": self.song.title,
            "artist": self.song.artist,
            "key": self.key(),
            "bpm": self.bpm(),
            "timeSignature": self.song.time_signature,
            "color": self.song.color,
            "sections": sections,
            "notes": self.song.notes,
            "chart": self.chart(scale),
            "semitones": self.semitones,
            "tempo": self.tempo,
            "tracks": self.tracks.iter().zip(files).map(|(track, file)| json!({
                "file": file,
                "name": track.name,
                "instrument": track.instrument,
                "volume": track.volume,
                "pan": track.pan,
            })).collect::<Vec<_>>(),
        })
    }
}

/// One song's zip, as a download.
pub fn song_download(export: SongExport) -> Download {
    zip_download(export.file_name(), Contents::Song(Box::new(export)))
}

/// A zip of song zips, with an optional text file first: a whole library, or a setlist.
pub fn songs_download(name: String, readme: Option<(String, String)>, exports: Vec<SongExport>) -> Download {
    zip_download(name, Contents::Songs { readme, exports })
}

enum Contents {
    Song(Box<SongExport>),
    Songs {
        readme: Option<(String, String)>,
        exports: Vec<SongExport>,
    },
}

async fn write_contents(zip: &mut Zip, out: &Out, contents: Contents) -> laravel::Result<()> {
    let (readme, exports) = match contents {
        Contents::Song(export) => return write_song(zip, out, &export).await,
        Contents::Songs { readme, exports } => (readme, exports),
    };
    if let Some((file, text)) = &readme {
        zip.start_file(file.as_str(), stored()).map_err(std::io::Error::other)?;
        zip.write_all(text.as_bytes())?;
    }
    let mut names = HashMap::new();
    for export in &exports {
        let mut file = export.file_name();
        let count: &mut u32 = names.entry(file.clone()).or_default();
        *count += 1;
        if *count > 1 {
            file = format!("{} {count}.zip", file.trim_end_matches(".zip"));
        }
        zip.start_file(file, stored()).map_err(std::io::Error::other)?;
        let mut inner = ZipWriter::new_stream(&mut *zip);
        write_song(&mut inner, out, export).await?;
        inner.finish().map_err(std::io::Error::other)?;
        out.flush().await?;
    }
    Ok(())
}

type Zip = ZipWriter<StreamWriter<Pipe>>;

async fn write_song<W: Write>(
    zip: &mut ZipWriter<StreamWriter<W>>,
    out: &Out,
    export: &SongExport,
) -> laravel::Result<()> {
    let disk = storage::disk(SONG_DISK)?;
    let stems = export.stems();
    let files: Vec<String> = stems.iter().map(|(file, ..)| file.clone()).collect();
    zip.start_file(DETAILS_FILE, stored()).map_err(std::io::Error::other)?;
    zip.write_all(serde_json::to_string_pretty(&export.details(&files))?.as_bytes())?;
    for (file, _, path) in stems {
        let bytes = disk.get_with_limit(path, MAX_STEM_BYTES).await?;
        zip.start_file(file, stored()).map_err(std::io::Error::other)?;
        zip.write_all(&bytes)?;
        out.flush().await?;
    }
    Ok(())
}

/// Audio is compressed already, so stems are stored as they are. Files are dated now, in UTC.
fn stored() -> SimpleFileOptions {
    let now = laravel::now().in_tz("UTC").map(|now| now.datetime());
    let date = now.ok().and_then(|now| {
        zip::DateTime::from_date_and_time(
            now.year().try_into().ok()?,
            now.month().try_into().ok()?,
            now.day().try_into().ok()?,
            now.hour().try_into().ok()?,
            now.minute().try_into().ok()?,
            now.second().try_into().ok()?,
        )
        .ok()
    });
    let options = SimpleFileOptions::default()
        .compression_method(CompressionMethod::Stored)
        .large_file(false);
    match date {
        Some(date) => options.last_modified_time(date),
        None => options,
    }
}

/// The zip writer's output, taken away in chunks as it grows.
#[derive(Clone, Default)]
struct Pipe(Arc<Mutex<Vec<u8>>>);

impl Write for Pipe {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0
            .lock()
            .map_err(|_| std::io::Error::other("zip buffer poisoned"))?
            .extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// Sends what the zip writer has written so far to the browser. Waits while the browser catches
/// up, and fails once it has gone, which stops the export.
struct Out {
    pipe: Pipe,
    sender: mpsc::Sender<laravel::Result<Vec<u8>>>,
}

impl Out {
    async fn flush(&self) -> laravel::Result<()> {
        let chunk = std::mem::take(
            &mut *self
                .pipe
                .0
                .lock()
                .map_err(|_| std::io::Error::other("zip buffer poisoned"))?,
        );
        if chunk.is_empty() {
            return Ok(());
        }
        self.sender
            .send(Ok(chunk))
            .await
            .map_err(|_| std::io::Error::new(std::io::ErrorKind::BrokenPipe, "the download was cancelled").into())
    }
}

fn zip_download(name: String, contents: Contents) -> Download {
    let (sender, mut receiver) = mpsc::channel(4);
    let out = Out {
        pipe: Pipe::default(),
        sender,
    };
    let started = task::background(async move {
        let mut zip = ZipWriter::new_stream(out.pipe.clone());
        let written = match write_contents(&mut zip, &out, contents).await {
            Ok(()) => zip
                .finish()
                .map(|_| ())
                .map_err(|error| std::io::Error::other(error).into()),
            Err(error) => Err(error),
        };
        match written {
            Ok(()) => out.flush().await.or(Ok(())),
            Err(error) => {
                if !matches!(error.downcast_ref::<std::io::Error>(), Some(io) if io.kind() == std::io::ErrorKind::BrokenPipe)
                {
                    tracing::error!(%error, "an export failed part way");
                    let _ = out.sender.send(Err(error)).await;
                }
                Ok(())
            }
        }
    });
    let chunks = stream! {
        if let Err(error) = started {
            yield Err(error);
            return;
        }
        while let Some(chunk) = receiver.recv().await {
            yield chunk;
        }
    };
    Download::try_stream(name, chunks)
}

/// Keeps a name safe as a file name on every system.
pub fn safe_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control() {
                ' '
            } else {
                c
            }
        })
        .collect();
    let cleaned = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed = cleaned.trim_matches(['.', ' ']);
    if trimmed.is_empty() {
        "Untitled".to_owned()
    } else {
        trimmed.chars().take(150).collect()
    }
}
