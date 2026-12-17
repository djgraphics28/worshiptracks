use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::storage;

use crate::aac;
use crate::click::{Beats, render_click};
use crate::models::{SONG_DISK, Song, SongKey, Track, audio_url, default_volume};

static CLICKS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

#[laravel::input]
#[validate(authenticated)]
pub struct ClickForm {
    #[validate(required, min_value(30), max_value(300))]
    bpm: u32,
    #[validate(required, min_value(1), max_value(20))]
    minutes: u32,
}

/// Starts a song from scratch: a click track at the song's tempo for the band to record to.
pub async fn store(song: Song, Valid(form): Valid<ClickForm>) -> laravel::Result<Redirect> {
    add_click(song, form.bpm, form.minutes).await?;
    Ok(Redirect::back().with(
        "success",
        format!("Made a {} BPM click. Now record your parts.", form.bpm),
    ))
}

/// Adds a click track at `bpm` lasting `minutes`, and makes that the song's tempo.
pub(crate) async fn add_click(mut song: Song, bpm: u32, minutes: u32) -> laravel::Result<()> {
    let beats = Beats {
        bpm: f64::from(bpm),
        first: 0.0,
        downbeat: 0,
    };
    let wav = render_click(&beats, song.beats_per_bar(), f64::from(minutes * 60), 48_000);
    let file = std::env::temp_dir().join(format!(
        "worshiptracks-click-{}-{}.wav",
        std::process::id(),
        CLICKS.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
    ));
    tokio::fs::write(&file, wav).await?;
    let encoded = aac::encode(&file, 128_000).await;
    let _ = tokio::fs::remove_file(&file).await;
    let bytes = encoded?;

    let disk = storage::disk(SONG_DISK)?;
    let path = format!(
        "songs/{}/click-{}bpm-{}.m4a",
        song.id,
        bpm,
        laravel::time::Timestamp::now().as_millisecond()
    );
    let size = bytes.len() as u64;
    disk.put(&path, bytes).await?;
    let url = audio_url(&path);
    SongKey::forget_song(song.id).await?;
    let position = Track::query().filter(Track::song_id.eq(song.id)).count().await? as u32;
    create!(Track {
        song_id: song.id,
        name: "Click",
        instrument: "click",
        path,
        url,
        mime: "audio/mp4",
        size,
        volume: default_volume("click"),
        pan: 0i32,
        position,
    })
    .await?;
    update!(song { bpm: Some(bpm) }).await?;
    Ok(())
}
