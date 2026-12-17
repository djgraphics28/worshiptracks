use app::models::{ORIGINAL_TEMPO, READY, SONG_DISK, Song, SongKey, Track, User, audio_url};
use laravel::http::client::Attachment;
use laravel::model::create;
use laravel::process::{self, Invocation, ProcessFake};
use laravel::storage;
use laravel::testing::prelude::*;

mod support;
use support::{band, joins, leader, musician};

/// Pretends to encode, writing the bytes the test expects to find in the stored stem.
fn fake_encoder() -> ProcessFake {
    process::fake().with("afconvert -f m4af *", |invocation: &Invocation| {
        std::fs::write(invocation.arguments().last().expect("output"), b"aac-take").expect("write the take");
        process::result()
    })
}

async fn song_with_vocals() -> laravel::Result<(Song, Track)> {
    let song = create!(Song::factory() { team_id: band().await?.id, title: "Firm Foundation", bpm: 72u32 }).await?;
    let path = format!("songs/{}/vocals.m4a", song.id);
    storage::disk(SONG_DISK)?.put(&path, b"old-vocals".to_vec()).await?;
    let vocals = create!(Track {
        song_id: song.id,
        name: "Lead Vocal",
        instrument: "vocals",
        url: audio_url(&path),
        path,
        size: 10u64,
        volume: 75u32,
    })
    .await?;
    Ok((song, vocals))
}

#[laravel::test]
async fn a_recorded_take_becomes_a_new_stem(app: Application) -> laravel::Result<()> {
    let disk = storage::fake(SONG_DISK)?;
    let processes = fake_encoder();
    let (song, _) = song_with_vocals().await?;
    create!(SongKey {
        song_id: song.id,
        semitones: 2i32,
        tempo: ORIGINAL_TEMPO,
        status: READY
    })
    .await?;

    app.post(format!("/songs/{}/recordings", song.id))
        .acting_as(&leader().await?)
        .attach("audio", Attachment::from_data(b"RIFF-take".to_vec(), "take.wav"))
        .form([("name", "Sarah's Guitar"), ("instrument", "acoustic")])
        .await
        .assert_redirect();

    let take = Track::query()
        .filter(Track::song_id.eq(song.id))
        .filter(Track::name.eq("Sarah's Guitar"))
        .first()
        .await?
        .expect("the take");
    assert_eq!(take.instrument, "acoustic");
    assert_eq!(take.position, 1);
    assert_eq!(take.mime.as_deref(), Some("audio/mp4"));
    assert!(
        take.path
            .starts_with(&format!("songs/{}/recorded-sarah-s-guitar-", song.id))
    );
    assert_eq!(&disk.get(&take.path).await?[..], b"aac-take");
    assert_eq!(SongKey::query().filter(SongKey::song_id.eq(song.id)).count().await?, 0);
    processes.assert_ran_where(|process| process.command().starts_with("afconvert -f m4af -d aac -b 256000 "));
    Ok(())
}

#[laravel::test]
async fn a_take_recorded_over_a_stem_replaces_its_audio(app: Application) -> laravel::Result<()> {
    let disk = storage::fake(SONG_DISK)?;
    let _processes = fake_encoder();
    let (song, vocals) = song_with_vocals().await?;

    app.post(format!("/songs/{}/recordings", song.id))
        .acting_as(&leader().await?)
        .attach("audio", Attachment::from_data(b"RIFF-take".to_vec(), "take.wav"))
        .form([
            ("name", "Lead Vocal"),
            ("instrument", "vocals"),
            ("track", &vocals.id.to_string()),
        ])
        .await
        .assert_redirect();

    let replaced = Track::query()
        .filter(Track::id.eq(vocals.id))
        .first()
        .await?
        .expect("vocals");
    assert_eq!((replaced.name.as_str(), replaced.volume), ("Lead Vocal", 75));
    assert_ne!(replaced.path, vocals.path);
    assert_eq!(&disk.get(&replaced.path).await?[..], b"aac-take");
    disk.assert_missing(&vocals.path).await;
    assert_eq!(Track::query().filter(Track::song_id.eq(song.id)).count().await?, 1);
    Ok(())
}

#[laravel::test]
async fn a_take_cannot_replace_another_songs_stem(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    let _processes = fake_encoder();
    let (_, vocals) = song_with_vocals().await?;
    let other = create!(Song::factory() { team_id: band().await?.id, title: "Other Song" }).await?;

    app.post(format!("/songs/{}/recordings", other.id))
        .acting_as(&leader().await?)
        .header("accept", "application/json")
        .attach("audio", Attachment::from_data(b"RIFF-take".to_vec(), "take.wav"))
        .form([
            ("name", "Lead Vocal"),
            ("instrument", "vocals"),
            ("track", &vocals.id.to_string()),
        ])
        .await
        .assert_unprocessable();
    Ok(())
}

#[laravel::test]
async fn members_cannot_save_takes_or_make_clicks(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    let (song, _) = song_with_vocals().await?;
    let member = musician().await?;

    app.post(format!("/songs/{}/recordings", song.id))
        .acting_as(&member)
        .attach("audio", Attachment::from_data(b"RIFF-take".to_vec(), "take.wav"))
        .form([("name", "Bass"), ("instrument", "bass")])
        .await
        .assert_forbidden();
    app.post(format!("/songs/{}/click", song.id))
        .acting_as(&member)
        .form([("bpm", "120"), ("minutes", "4")])
        .await
        .assert_forbidden();
    Ok(())
}

#[laravel::test]
async fn a_new_song_starts_with_a_click_at_its_tempo(app: Application) -> laravel::Result<()> {
    let disk = storage::fake(SONG_DISK)?;
    let processes = process::fake().with("afconvert -f m4af *", |invocation: &Invocation| {
        let arguments = invocation.arguments();
        let wav = std::fs::read(&arguments[arguments.len() - 2]).expect("the click wav");
        // 4 minutes of 16-bit stereo at 48 kHz, after the 44-byte header.
        assert_eq!(wav.len(), 44 + 4 * 60 * 48_000 * 4);
        std::fs::write(arguments.last().expect("output"), b"aac-click").expect("write the click");
        process::result()
    });
    let song = create!(Song::factory() { team_id: band().await?.id, title: "New Song", bpm: None::<u32>, time_signature: "6/8" }).await?;

    app.post(format!("/songs/{}/click", song.id))
        .acting_as(&leader().await?)
        .form([("bpm", "126"), ("minutes", "4")])
        .await
        .assert_redirect();

    let click = Track::query()
        .filter(Track::song_id.eq(song.id))
        .first()
        .await?
        .expect("click");
    assert_eq!((click.name.as_str(), click.instrument.as_str()), ("Click", "click"));
    assert_eq!(&disk.get(&click.path).await?[..], b"aac-click");
    let song = Song::query().filter(Song::id.eq(song.id)).first().await?.expect("song");
    assert_eq!(song.bpm, Some(126));
    processes.assert_ran_where(|process| process.command().starts_with("afconvert -f m4af -d aac -b 128000 "));
    Ok(())
}

#[laravel::test]
async fn a_member_makes_their_own_version_to_record_into(app: Application) -> laravel::Result<()> {
    let disk = storage::fake(SONG_DISK)?;
    let _processes = fake_encoder();
    let (song, vocals) = song_with_vocals().await?;
    let sarah = joins(create!(User::factory() { name: "Sarah Lee" }).await?, "musician").await?;

    app.post(format!("/songs/{}/versions", song.id))
        .acting_as(&sarah)
        .await
        .assert_redirect();

    let version = Song::query()
        .filter(Song::based_on.eq(song.id))
        .first()
        .await?
        .expect("the version");
    assert_eq!(version.title, "Firm Foundation");
    assert_eq!(version.version_name.as_deref(), Some("Sarah's version"));
    assert_eq!(version.created_by, Some(sarah.id));
    let copy = Track::query()
        .filter(Track::song_id.eq(version.id))
        .first()
        .await?
        .expect("copied stem");
    assert_eq!((copy.name.as_str(), copy.volume), ("Lead Vocal", 75));
    assert_eq!(copy.path, format!("songs/{}/vocals.m4a", version.id));
    assert_eq!(&disk.get(&copy.path).await?[..], b"old-vocals");

    // Asking again opens the same version.
    app.post(format!("/songs/{}/versions", song.id))
        .acting_as(&sarah)
        .await
        .assert_redirect_to(format!("/studio/{}", version.id));
    assert_eq!(Song::query().filter(Song::based_on.eq(song.id)).count().await?, 1);

    // Sarah records over her own copy, and the leader's original keeps its vocals.
    app.post(format!("/songs/{}/recordings", version.id))
        .acting_as(&sarah)
        .attach("audio", Attachment::from_data(b"RIFF-take".to_vec(), "take.wav"))
        .form([
            ("name", "Lead Vocal"),
            ("instrument", "vocals"),
            ("track", &copy.id.to_string()),
        ])
        .await
        .assert_redirect();
    assert_eq!(&disk.get(&vocals.path).await?[..], b"old-vocals");
    Ok(())
}

#[laravel::test]
async fn members_change_only_their_own_versions(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    let (song, _) = song_with_vocals().await?;
    let sarah = musician().await?;
    let james = musician().await?;
    let version = create!(Song::factory() {
        team_id: band().await?.id,
        title: "Firm Foundation",
        created_by: sarah.id,
        based_on: song.id,
        version_name: "Sarah's version",
    })
    .await?;

    app.get(format!("/songs/{}/edit", version.id))
        .acting_as(&sarah)
        .await
        .assert_ok();
    for (user, target) in [(&sarah, song.id), (&james, version.id)] {
        app.get(format!("/songs/{target}/edit"))
            .acting_as(user)
            .await
            .assert_forbidden();
        app.post(format!("/songs/{target}/click"))
            .acting_as(user)
            .form([("bpm", "120"), ("minutes", "4")])
            .await
            .assert_forbidden();
    }
    app.delete(format!("/songs/{}", version.id))
        .acting_as(&james)
        .await
        .assert_forbidden();
    app.delete(format!("/songs/{}", version.id))
        .acting_as(&sarah)
        .await
        .assert_redirect();
    Ok(())
}

#[laravel::test]
async fn any_member_starts_a_song_from_scratch_in_the_studio(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    let _processes = fake_encoder();
    let sarah = joins(create!(User::factory() { name: "Sarah Lee" }).await?, "musician").await?;

    app.post("/studio/songs")
        .acting_as(&sarah)
        .form([
            ("title", "New Mercies"),
            ("key", "A"),
            ("bpm", "74"),
            ("time_signature", "6/8"),
            ("minutes", "4"),
        ])
        .await
        .assert_redirect();

    let song = Song::query()
        .filter(Song::title.eq("New Mercies"))
        .first()
        .await?
        .expect("song");
    assert_eq!(song.version_name.as_deref(), Some("Sarah's song"));
    assert_eq!((song.bpm, song.time_signature.as_str()), (Some(74), "6/8"));
    assert_eq!(song.created_by, Some(sarah.id));
    let click = Track::query()
        .filter(Track::song_id.eq(song.id))
        .first()
        .await?
        .expect("click");
    assert_eq!(click.instrument, "click");

    app.get(format!("/studio/{}", song.id))
        .acting_as(&sarah)
        .await
        .assert_inertia()
        .component("studio/Show");
    app.get("/studio")
        .acting_as(&sarah)
        .await
        .assert_ok()
        .assert_see("New Mercies");
    let james = musician().await?;
    app.get(format!("/studio/{}", song.id))
        .acting_as(&james)
        .await
        .assert_forbidden();
    Ok(())
}
