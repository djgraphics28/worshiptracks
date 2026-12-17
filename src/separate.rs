//! Splits a finished recording into stems with Demucs, so a song that never came as multitracks
//! can still be played with an instrument turned off. Demucs uses every core, so songs are split
//! one at a time; each stem is saved as AAC like the prepared keys.

use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};

use laravel::container::singleton;
use laravel::model::update;
use laravel::process::Process;
use laravel::storage;
use laravel::time::ToSpan;
use tokio::sync::Semaphore;

use crate::click::{self, Audio};
use crate::import::add_stem;
use crate::models::{SONG_DISK, SPLIT, SPLIT_FAILED, Song, SongSplit};

/// Demucs' six-stem model: it also pulls out guitar and piano.
const MODEL: &str = "htdemucs_6s";
/// Demucs' stems in mixer order, with the names the band knows them by.
const STEMS: [(&str, &str); 6] = [
    ("drums", "Drums"),
    ("bass", "Bass"),
    ("guitar", "Guitar"),
    ("piano", "Keys"),
    ("vocals", "Vocals"),
    ("other", "Other"),
];
/// Quieter than this all the way through (about -50 dBFS), a stem has nothing in it worth a track.
const SILENT: f32 = 0.003;
const MAX_SOURCE_BYTES: u64 = 300 * 1024 * 1024;
static ONE_AT_A_TIME: Semaphore = Semaphore::const_new(1);
static SPLITS: AtomicU64 = AtomicU64::new(0);

/// What a server without Demucs, like Laravel Cloud, says instead of taking a recording to split.
pub const SPLIT_ON_THE_MAC: &str =
    "Splitting runs on the church Mac. Split the song there, then back up and import it here.";

/// The Demucs command. Set DEMUCS_BIN when it isn't in the app's own `.demucs` virtualenv.
fn demucs() -> String {
    std::env::var("DEMUCS_BIN").unwrap_or_else(|_| ".demucs/bin/demucs".to_owned())
}

/// Whether this server has Demucs. The church Mac does; Laravel Cloud's small box couldn't run it,
/// so songs are split on the Mac and imported from its backup.
pub struct Demucs {
    pub installed: bool,
}

/// Looks for the Demucs command once, the first time a page asks, where starting it would look: at
/// its path, or for a bare name, on the PATH.
#[singleton]
async fn find_demucs() -> laravel::Result<Demucs> {
    let command = demucs();
    let installed = if command.contains('/') {
        Path::new(&command).is_file()
    } else {
        std::env::var_os("PATH")
            .is_some_and(|paths| std::env::split_paths(&paths).any(|dir| dir.join(&command).is_file()))
    };
    Ok(Demucs { installed })
}

/// Splits the song's recording into stems, then marks the split done, or failed with the reason.
pub async fn split(split: SongSplit) -> laravel::Result<()> {
    let mut split = split;
    let _turn = ONE_AT_A_TIME.acquire().await.map_err(std::io::Error::other)?;
    // Waiting for another song's turn mustn't count towards looking stuck.
    update!(split { error: None::<String> }).await?;

    match make_stems(&split).await {
        Ok(note) => {
            storage::disk(SONG_DISK)?.delete(&split.source).await?;
            update!(split {
                status: SPLIT,
                error: None::<String>,
                note
            })
            .await?
        }
        Err(error) => {
            tracing::error!(%error, song = split.song_id, "splitting a song failed");
            update!(split {
                status: SPLIT_FAILED,
                error: Some(failure_message(&error))
            })
            .await?
        }
    }
    Ok(())
}

/// Adds the song's stems, and returns a note about anything that was left out.
async fn make_stems(split: &SongSplit) -> laravel::Result<Option<String>> {
    let mut song = Song::find_or_fail(split.song_id).await?;
    let disk = storage::disk(SONG_DISK)?;
    let work = std::env::temp_dir().join(format!(
        "worshiptracks-split-{}-{}-{}",
        split.id,
        std::process::id(),
        SPLITS.fetch_add(1, Ordering::Relaxed)
    ));
    tokio::fs::create_dir_all(&work).await?;

    let result = async {
        let extension = Path::new(&split.source)
            .extension()
            .map(|ext| ext.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        let original = work.join(format!("original.{extension}"));
        tokio::fs::write(&original, disk.get_with_limit(&split.source, MAX_SOURCE_BYTES).await?).await?;
        let input = readable_by_demucs(&original, &extension, &work).await?;

        let out = work.join("out");
        run(&[
            &demucs(),
            "-n",
            MODEL,
            "-d",
            "cpu",
            "-o",
            path(&out),
            "--filename",
            "{stem}.{ext}",
            path(&input),
        ])
        .await?;

        let mut stems = Vec::new();
        let mut left_out = Vec::new();
        for (file, name) in STEMS {
            let wav = out.join(MODEL).join(format!("{file}.wav"));
            let audio = click::read_wav(&tokio::fs::read(&wav).await?)
                .ok_or_else(|| std::io::Error::other(format!("Demucs wrote an unreadable {file} stem")))?;
            if audio.loudness() < SILENT {
                left_out.push(name.to_lowercase());
            } else {
                stems.push((name, wav, audio));
            }
        }
        if stems.is_empty() {
            return Err(std::io::Error::other("No instruments were found in this recording.").into());
        }

        // A retry starts over from the recording.
        for track in song.stems().await? {
            disk.delete(&track.path).await?;
            track.delete().await?;
        }

        let mut notes = Vec::new();
        let mut position = 0;
        if split.add_click {
            let drums = stems
                .iter()
                .find(|(name, ..)| *name == "Drums")
                .map(|(.., audio)| audio);
            match drums.and_then(|drums| beats_for(&song, drums)) {
                Some((beats, seconds, rate)) => {
                    let wav = work.join("click.wav");
                    tokio::fs::write(&wav, click::render_click(&beats, song.beats_per_bar(), seconds, rate)).await?;
                    add_stem(&song, position, "Click", "m4a", encode(&wav, &work).await?).await?;
                    position += 1;
                    if song.bpm.is_none() {
                        update!(song {
                            bpm: beats.bpm.round() as u32
                        })
                        .await?;
                    }
                }
                None => notes.push("There's no click: the drums don't keep one steady tempo to follow.".to_owned()),
            }
        }
        for (name, encoded) in stems
            .iter()
            .map(|(name, ..)| *name)
            .zip(encode_all(&stems, &work).await?)
        {
            add_stem(&song, position, name, "m4a", encoded).await?;
            position += 1;
        }
        if !left_out.is_empty() {
            notes.push(format!("No {} was heard, so it has no track.", left_out.join(" or ")));
        }
        laravel::Result::Ok((!notes.is_empty()).then(|| notes.join(" ")))
    }
    .await;

    let _ = tokio::fs::remove_dir_all(&work).await;
    result
}

fn beats_for(song: &Song, drums: &Audio) -> Option<(click::Beats, f64, u32)> {
    let beats = click::find_beats(drums, song.bpm.map(f64::from), song.beats_per_bar())?;
    Some((beats, drums.seconds(), drums.rate))
}

/// Demucs reads WAV, FLAC and OGG itself; anything else is decoded to WAV first.
async fn readable_by_demucs(original: &Path, extension: &str, work: &Path) -> laravel::Result<std::path::PathBuf> {
    if matches!(extension, "wav" | "flac" | "ogg") {
        return Ok(original.to_owned());
    }
    let decoded = work.join("decoded.wav");
    run(&["afconvert", "-f", "WAVE", "-d", "LEI16", path(original), path(&decoded)]).await?;
    Ok(decoded)
}

/// Encodes every stem at once: each encoder uses one core, and the Mac has plenty.
async fn encode_all(stems: &[(&str, std::path::PathBuf, Audio)], work: &Path) -> laravel::Result<Vec<Vec<u8>>> {
    let encodes: Vec<_> = stems
        .iter()
        .map(|(_, wav, _)| {
            let (wav, work) = (wav.clone(), work.to_owned());
            laravel::task::spawn(async move { encode(&wav, &work).await })
        })
        .collect();
    let mut encoded = Vec::with_capacity(encodes.len());
    for encode in encodes {
        encoded.push(encode.await??);
    }
    Ok(encoded)
}

async fn encode(wav: &Path, work: &Path) -> laravel::Result<Vec<u8>> {
    let stem = wav
        .file_stem()
        .map_or_else(|| "stem".into(), |stem| stem.to_string_lossy());
    let encoded = work.join(format!("{stem}.m4a"));
    run(&[
        "afconvert",
        "-f",
        "m4af",
        "-d",
        "aac",
        "-b",
        "192000",
        path(wav),
        path(&encoded),
    ])
    .await?;
    let bytes = tokio::fs::read(&encoded).await?;
    tokio::fs::remove_file(&encoded).await?;
    Ok(bytes)
}

async fn run(command: &[&str]) -> laravel::Result<()> {
    Process::new(command.iter().copied())
        .timeout(30.minutes())
        .run()
        .await?
        .ensure_successful()?;
    Ok(())
}

fn path(path: &Path) -> &str {
    path.to_str().unwrap_or_default()
}

fn failure_message(error: &laravel::Error) -> String {
    if let Some(io) = error.downcast_ref::<std::io::Error>()
        && io.kind() == std::io::ErrorKind::NotFound
    {
        return "Demucs isn't installed on the server. See “Splitting a song into stems” in the README.".to_owned();
    }
    error.to_string().chars().take(500).collect()
}
