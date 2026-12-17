use std::path::Path;

use laravel::model::create;
use laravel::prelude::*;
use laravel::storage::{self, Disk};

use crate::models::{Membership, SONG_DISK, Song, Track, audio_url};

/// Where the song disk keeps its files when it is the app's own folder, as it is in production.
const SONG_ROOT: &str = "storage/app/private";

/// Makes the member's own version of a song, to record their parts into. The stems come along as
/// links to the same files, so a version takes no extra disk space until parts are recorded.
pub async fn store(membership: Membership, song: Song) -> laravel::Result<Redirect> {
    let user = membership.user;
    if let Some(mine) = Song::query()
        .filter(Song::based_on.eq(song.id))
        .filter(Song::created_by.eq(user.id))
        .first()
        .await?
    {
        return Ok(Redirect::to(format!("/studio/{}", mine.id)).with("success", "This is your version of the song."));
    }

    let version = create!(Song {
        team_id: song.team_id,
        title: song.title.clone(),
        artist: song.artist.clone(),
        song_key: song.song_key.clone(),
        bpm: song.bpm,
        time_signature: song.time_signature.clone(),
        color: song.color.clone(),
        sections: song.sections.clone(),
        notes: song.notes.clone(),
        chart: song.chart.clone(),
        chart_timing: song.chart_timing.clone(),
        created_by: user.id,
        based_on: song.id,
        version_name: Song::owner_label(&user, "version"),
    })
    .await?;

    let disk = storage::disk(SONG_DISK)?;
    let linkable = is_song_root(&disk, version.id).await;
    for track in song.stems().await? {
        let file = track.path.rsplit('/').next().unwrap_or(&track.path);
        let path = format!("songs/{}/{file}", version.id);
        if !(linkable && link(&track.path, &path)) {
            disk.copy(&track.path, &path).await?;
        }
        let url = audio_url(&path);
        create!(Track {
            song_id: version.id,
            name: track.name,
            instrument: track.instrument,
            path,
            url,
            mime: track.mime,
            size: track.size,
            volume: track.volume,
            pan: track.pan,
            position: track.position,
        })
        .await?;
    }

    Ok(Redirect::to(format!("/studio/{}", version.id)).with(
        "success",
        "This is your own version. Arm a track and press Record to add your parts.",
    ))
}

/// Whether the song disk is the app's own folder, so its files can be hard-linked. A probe file
/// is written through the disk and looked for in the folder.
async fn is_song_root(disk: &Disk, song_id: u64) -> bool {
    let probe = format!("songs/{song_id}/.link-probe");
    if disk.put(&probe, b"probe".to_vec()).await.is_err() {
        return false;
    }
    let found = Path::new(SONG_ROOT).join(&probe).is_file();
    let _ = disk.delete(&probe).await;
    found
}

fn link(from: &str, to: &str) -> bool {
    let root = Path::new(SONG_ROOT);
    let target = root.join(to);
    target
        .parent()
        .is_some_and(|parent| std::fs::create_dir_all(parent).is_ok())
        && std::fs::hard_link(root.join(from), target).is_ok()
}
