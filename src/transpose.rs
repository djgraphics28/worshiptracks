//! Pitch-shifts and time-stretches a song's stems with Rubber Band, ahead of time, so the player
//! only has to load finished audio. Formants are kept so voices sound natural. Each new stem is
//! saved as AAC, which also makes it far smaller to load.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use laravel::model::{create, update};
use laravel::process::Process;
use laravel::storage;
use laravel::task;
use laravel::time::ToSpan;

use crate::http::handlers::tracks::public_path;
use crate::models::{FAILED, READY, Song, SongKey, Track, TrackRender};

/// Stems pitch-shifted at the same time. Rubber Band's finer engine uses one core per stem.
const AT_ONCE: usize = 4;
const MAX_STEM_BYTES: u64 = 600 * 1024 * 1024;
/// Keeps each render's scratch folder apart, even for renders that share key and track ids.
static RENDERS: AtomicU64 = AtomicU64::new(0);

/// Prepares every stem of `key`, then marks it ready, or failed with the reason.
pub async fn prepare(key: SongKey) -> laravel::Result<()> {
    let mut key = key;
    let song = Song::find_or_fail(key.song_id).await?;
    // Click and guide never change key, but they must keep time with the band.
    let stems: Vec<Track> = song
        .stems()
        .await?
        .into_iter()
        .filter(|track| key.changes_tempo() || !track.is_cue())
        .collect();

    let result = task::map(stems, AT_ONCE, async |track| render(&key, track).await).await;
    match result {
        Ok(_) => {
            update!(key {
                status: READY,
                error: None::<String>
            })
            .await?
        }
        Err(error) => {
            tracing::error!(%error, song = song.id, semitones = key.semitones, tempo = key.tempo, "preparing a version failed");
            update!(key {
                status: FAILED,
                error: Some(failure_message(&error))
            })
            .await?
        }
    }
    Ok(())
}

async fn render(key: &SongKey, track: Track) -> laravel::Result<()> {
    let disk = storage::disk("public")?;
    let work = std::env::temp_dir().join(format!(
        "worshiptracks-key-{}-{}-{}-{}",
        key.id,
        track.id,
        std::process::id(),
        RENDERS.fetch_add(1, Ordering::Relaxed)
    ));
    tokio::fs::create_dir_all(&work).await?;
    let result = async {
        let extension = Path::new(&track.path)
            .extension()
            .map(|ext| ext.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        let original = work.join(format!("original.{extension}"));
        tokio::fs::write(&original, disk.get_with_limit(&track.path, MAX_STEM_BYTES).await?).await?;

        let readable = readable_by_rubberband(&original, &extension, &work).await?;
        let shifted = work.join("shifted.wav");
        let semitones = if track.is_cue() { 0 } else { key.semitones };
        run([
            "rubberband",
            "-q",
            "-3",
            "-F",
            "-T",
            &key.tempo_ratio(),
            "-p",
            &semitones.to_string(),
            path(&readable),
            path(&shifted),
        ])
        .await?;
        let encoded = work.join("shifted.m4a");
        run([
            "afconvert",
            "-f",
            "m4af",
            "-d",
            "aac",
            "-b",
            "192000",
            path(&shifted),
            path(&encoded),
        ])
        .await?;

        let bytes = tokio::fs::read(&encoded).await?;
        let size = bytes.len() as u64;
        let stored = format!("{}/{}.m4a", key.folder(), track.id);
        disk.put(&stored, bytes).await?;
        let url = public_path(&disk.url(&stored).await?);

        TrackRender::query()
            .filter(TrackRender::track_id.eq(track.id))
            .filter(TrackRender::semitones.eq(key.semitones))
            .filter(TrackRender::tempo.eq(key.tempo))
            .delete()
            .await?;
        create!(TrackRender {
            track_id: track.id,
            semitones: key.semitones,
            tempo: key.tempo,
            path: stored,
            url,
            size
        })
        .await?;
        laravel::Result::Ok(())
    }
    .await;
    let _ = tokio::fs::remove_dir_all(&work).await;
    result
}

/// Rubber Band reads WAV, AIFF, FLAC, OGG and MP3; an M4A stem is decoded to WAV first.
async fn readable_by_rubberband(original: &Path, extension: &str, work: &Path) -> laravel::Result<PathBuf> {
    if !matches!(extension, "m4a" | "mp4" | "aac" | "caf") {
        return Ok(original.to_owned());
    }
    let decoded = work.join("decoded.wav");
    run(["afconvert", "-f", "WAVE", "-d", "LEI16", path(original), path(&decoded)]).await?;
    Ok(decoded)
}

async fn run<const N: usize>(command: [&str; N]) -> laravel::Result<()> {
    Process::new(command)
        .timeout(15.minutes())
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
        return "Rubber Band isn't installed on the server. Run: brew install rubberband".to_owned();
    }
    error.to_string().chars().take(500).collect()
}
