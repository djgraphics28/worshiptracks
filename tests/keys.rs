use std::io;

use app::models::{
    FAILED, ORIGINAL_TEMPO, PREPARING, READY, SONG_DISK, Setlist, SetlistSong, Song, SongKey, Track, TrackRender,
    audio_url,
};
use app::transpose;
use laravel::model::create;
use laravel::process::{self, Invocation};
use laravel::storage;
use laravel::testing::prelude::*;

mod support;
use support::{band, leader, musician};

async fn song_with_click_and_drums() -> laravel::Result<(Song, Track, Track)> {
    let song = create!(Song::factory() { team_id: band().await?.id, song_key: "Ab" }).await?;
    let disk = storage::disk(SONG_DISK)?;
    let mut stems = Vec::new();
    for (position, (name, instrument)) in [("Click Track", "click"), ("Drums", "drums")].into_iter().enumerate() {
        let path = format!("songs/{}/{instrument}.wav", song.id);
        disk.put(&path, b"RIFF-test-audio".to_vec()).await?;
        stems.push(
            create!(Track {
                song_id: song.id,
                name,
                instrument,
                url: audio_url(&path),
                path,
                size: 15u64,
                volume: 80u32,
                pan: 0i32,
                position: position as u32,
            })
            .await?,
        );
    }
    let drums = stems.pop().expect("drums");
    let click = stems.pop().expect("click");
    Ok((song, click, drums))
}

/// Pretends to be AAC encoding: writes something to the output file the command names.
fn encode(invocation: &Invocation) -> process::FakeResult {
    let output = invocation.arguments().last().expect("output path");
    std::fs::write(output, b"aac-audio").expect("write the encoded stem");
    process::result()
}

#[laravel::test]
async fn preparing_a_key_shifts_every_stem_except_the_click(app: Application) -> laravel::Result<()> {
    let disk = storage::fake(SONG_DISK)?;
    let processes = process::fake().with("afconvert -f m4af *", encode);
    let (song, click, drums) = song_with_click_and_drums().await?;
    let key = create!(SongKey {
        song_id: song.id,
        semitones: -1,
        tempo: ORIGINAL_TEMPO,
        status: PREPARING
    })
    .await?;

    transpose::prepare(key).await?;

    processes.assert_ran_where(|process| process.command().starts_with("rubberband -q -3 -F -T 1 -p -1 "));
    let key = SongKey::query().first().await?.expect("key");
    assert_eq!(key.status, READY);
    let renders = TrackRender::query().get().await?;
    assert_eq!(renders.len(), 1);
    assert_eq!(renders[0].track_id, drums.id);
    disk.assert_exists(&renders[0].path).await;

    app.get(format!("/songs/{}", song.id))
        .acting_as(&leader().await?)
        .await
        .assert_inertia()
        .component("songs/Show")
        .equals("keys.0.status", "ready")
        .equals(&format!("versions.-1:1000.{}", drums.id), renders[0].url.as_str())
        .equals(&format!("versions.-1:1000.{}", click.id), click.url.as_str());

    Ok(())
}

#[laravel::test]
async fn a_slower_tempo_stretches_every_stem_and_keeps_the_click_in_its_key(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    let processes = process::fake().with("afconvert -f m4af *", encode);
    let (song, click, drums) = song_with_click_and_drums().await?;

    let key = create!(SongKey {
        song_id: song.id,
        semitones: 2,
        tempo: 900,
        status: PREPARING
    })
    .await?;
    assert_eq!(key.folder(), format!("songs/{}/keys/+2_900", song.id));

    let click_work = format!("worshiptracks-key-{}-{}-", key.id, click.id);
    transpose::prepare(key).await?;

    processes.assert_ran_where(|process| {
        process.command().starts_with("rubberband -q -3 -F -T 0.9 -p 0 ") && process.command().contains(&click_work)
    });
    processes.assert_ran_where(|process| process.command().starts_with("rubberband -q -3 -F -T 0.9 -p 2 "));
    let renders = TrackRender::query().get().await?;
    assert_eq!(renders.len(), 2);

    let page = app
        .get(format!("/songs/{}", song.id))
        .acting_as(&leader().await?)
        .await
        .assert_inertia();
    for track in [&click, &drums] {
        let render = renders
            .iter()
            .find(|render| render.track_id == track.id)
            .expect("rendered");
        page.equals(&format!("versions.2:900.{}", track.id), render.url.as_str());
    }
    Ok(())
}

#[laravel::test]
async fn a_key_fails_with_a_clear_reason_when_rubber_band_is_missing(_app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    let _processes = process::fake().with(
        "rubberband *",
        process::result().failed_to_start(io::ErrorKind::NotFound),
    );
    let (song, _, _) = song_with_click_and_drums().await?;
    let key = create!(SongKey {
        song_id: song.id,
        semitones: 2,
        tempo: ORIGINAL_TEMPO,
        status: PREPARING
    })
    .await?;

    transpose::prepare(key).await?;

    let key = SongKey::query().first().await?.expect("key");
    assert_eq!(key.status, FAILED);
    assert!(key.error.unwrap_or_default().contains("brew install rubberband"));
    assert_eq!(TrackRender::query().count().await?, 0);
    Ok(())
}

#[laravel::test]
async fn a_setlist_remembers_each_songs_key_and_starts_preparing_it(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    let _processes = process::fake().with("afconvert -f m4af *", encode);
    let user = leader().await?;
    let (song, _, _) = song_with_click_and_drums().await?;
    let setlist = create!(Setlist {
        team_id: band().await?.id,
        title: "Sunday",
        service_on: laravel::time::today(),
        covered_instruments: json!([]),
    })
    .await?;

    app.put(format!("/setlists/{}/songs", setlist.id))
        .acting_as(&user)
        .json(json!({ "songs": [{ "id": song.id, "semitones": 2, "tempo": 900 }] }))
        .await
        .assert_redirect();

    let entry = SetlistSong::query().first().await?.expect("entry");
    assert_eq!((entry.semitones, entry.tempo), (2, 900));
    let key = SongKey::query().first().await?.expect("the key was requested");
    assert_eq!((key.semitones, key.tempo), (2, 900));

    app.get("/setlists")
        .acting_as(&user)
        .await
        .assert_inertia()
        .equals("setlists.0.songs.0.key", "Bb");
    Ok(())
}

#[laravel::test]
async fn changing_a_songs_stems_forgets_its_prepared_keys(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    let (song, click, _) = song_with_click_and_drums().await?;
    create!(SongKey {
        song_id: song.id,
        semitones: 1,
        tempo: ORIGINAL_TEMPO,
        status: READY
    })
    .await?;

    app.delete(format!("/songs/{}/tracks/{}", song.id, click.id))
        .acting_as(&leader().await?)
        .await
        .assert_redirect();

    assert_eq!(SongKey::query().count().await?, 0);
    Ok(())
}

#[laravel::test]
async fn members_cannot_prepare_keys(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    let (song, _, _) = song_with_click_and_drums().await?;
    app.post(format!("/songs/{}/keys", song.id))
        .acting_as(&musician().await?)
        .json(json!({ "semitones": 2, "tempo": 1000 }))
        .await
        .assert_forbidden();
    Ok(())
}
