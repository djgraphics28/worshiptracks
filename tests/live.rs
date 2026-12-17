use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use app::models::{
    LiveSession, ORIGINAL_TEMPO, READY, SONG_DISK, Setlist, SetlistSong, Song, SongKey, Team, Track, TrackRender, User,
    audio_url,
};
use laravel::model::create;
use laravel::process::{self, Invocation};
use laravel::storage;
use laravel::testing::prelude::*;
use laravel::time::Timestamp;
use serde_json::{Value, json};

mod support;
use support::{band, joins, leader, musician};

/// "Way Maker" in E with a click, drums and bass.
async fn way_maker() -> laravel::Result<(Song, Vec<Track>)> {
    let song =
        create!(Song::factory() { team_id: band().await?.id, title: "Way Maker", song_key: "E", bpm: 68u32 }).await?;
    let mut tracks = Vec::new();
    for (position, (name, instrument)) in [("Click", "click"), ("Drums", "drums"), ("Bass", "bass")]
        .into_iter()
        .enumerate()
    {
        let path = format!("songs/{}/{instrument}.m4a", song.id);
        tracks.push(
            create!(Track {
                song_id: song.id,
                name,
                instrument,
                url: audio_url(&path),
                path,
                size: 10u64,
                volume: 80u32,
                pan: 0i32,
                position: position as u32,
            })
            .await?,
        );
    }
    Ok((song, tracks))
}

fn playing(song: &Song, semitones: i32) -> Value {
    json!({
        "song_id": song.id,
        "semitones": semitones,
        "tempo": 1000,
        "playing": true,
        "position": 12.5,
        "starts_at": 1_800_000_000_000i64,
    })
}

#[laravel::test]
async fn a_leader_goes_live_and_the_phones_follow(app: Application) -> laravel::Result<()> {
    let (song, _) = way_maker().await?;
    let leader = leader().await?;
    let drummer = musician().await?;

    app.get("/live")
        .acting_as(&drummer)
        .await
        .assert_inertia()
        .component("live/Show")
        .equals("live", Value::Null);

    app.put("/live")
        .acting_as(&leader)
        .json(playing(&song, 0))
        .await
        .assert_ok()
        .assert_json_path("song.title", "Way Maker")
        .assert_json_path("revision", 1);

    app.get("/live")
        .acting_as(&drummer)
        .await
        .assert_inertia()
        .equals("live.conductor.name", "Worship Leader")
        .equals("live.song.title", "Way Maker")
        .equals("live.playing", true)
        .equals("live.position", 12.5)
        .equals("live.startsAt", 1_800_000_000_000i64)
        .equals("live.tracks.1.instrument", "drums")
        .equals("live.tracks.1.url", format!("/live/audio/songs/{}/drums.m4a", song.id))
        .equals("mix.levels.click", 100)
        .equals("canLead", false);
    app.get("/")
        .acting_as(&drummer)
        .await
        .assert_inertia()
        .equals("live.conductor", "Worship Leader")
        .equals("live.song", "Way Maker");

    Ok(())
}

#[laravel::test]
async fn the_phones_play_the_version_the_leader_plays(app: Application) -> laravel::Result<()> {
    let (song, tracks) = way_maker().await?;
    create!(SongKey {
        song_id: song.id,
        semitones: 2,
        tempo: 1000,
        status: READY
    })
    .await?;
    for track in &tracks[1..] {
        let path = format!("songs/{}/keys/+2/{}.m4a", song.id, track.id);
        create!(TrackRender {
            track_id: track.id,
            semitones: 2,
            tempo: 1000,
            url: audio_url(&path),
            path
        })
        .await?;
    }
    let leader = leader().await?;

    app.put("/live")
        .acting_as(&leader)
        .json(playing(&song, 2))
        .await
        .assert_ok()
        .assert_json_path("song.key", "F#")
        .assert_json_path("tracks.0.url", format!("/live{}", tracks[0].url))
        .assert_json_path(
            "tracks.1.url",
            format!("/live/audio/songs/{}/keys/+2/{}.m4a", song.id, tracks[1].id),
        );

    app.put("/live")
        .acting_as(&leader)
        .json(playing(&song, 3))
        .await
        .assert_ok()
        .assert_json_path("semitones", 0)
        .assert_json_path("song.key", "E")
        .assert_json_path("tracks.1.url", format!("/live{}", tracks[1].url));

    Ok(())
}

#[laravel::test]
async fn only_those_who_plan_setlists_lead(app: Application) -> laravel::Result<()> {
    let (song, _) = way_maker().await?;
    let drummer = musician().await?;

    app.put("/live")
        .acting_as(&drummer)
        .json(playing(&song, 0))
        .await
        .assert_forbidden();
    app.delete("/live").acting_as(&drummer).await.assert_forbidden();

    let mut owner = create!(User::factory() { name: "Northside Owner" }).await?;
    let northside = Team::start("Northside Band", &mut owner).await?;
    let theirs = create!(Song::factory() { team_id: northside.id }).await?;
    app.put("/live")
        .acting_as(&leader().await?)
        .json(playing(&theirs, 0))
        .await
        .assert_not_found();
    assert_eq!(LiveSession::query().count().await?, 0);

    Ok(())
}

#[laravel::test]
async fn members_keep_their_own_in_ear_mix(app: Application) -> laravel::Result<()> {
    let drummer = musician().await?;

    app.put("/live/mix")
        .acting_as(&drummer)
        .json(json!({ "levels": { "click": 90, "bass": 70, "kazoo": 50 }, "master": 75 }))
        .await
        .assert_ok();

    app.get("/live")
        .acting_as(&drummer)
        .await
        .assert_inertia()
        .equals("mix.levels.click", 90)
        .equals("mix.levels.bass", 70)
        .missing("mix.levels.kazoo")
        .equals("mix.master", 75);
    app.get("/live")
        .acting_as(&leader().await?)
        .await
        .assert_inertia()
        .equals("mix.levels.click", 100)
        .missing("mix.levels.bass");

    Ok(())
}

#[laravel::test]
async fn the_leader_sees_whose_phone_is_ready(app: Application) -> laravel::Result<()> {
    let (song, _) = way_maker().await?;
    let leader = leader().await?;
    let drummer = joins(create!(User::factory() { name: "Dana" }).await?, "musician").await?;
    let bassist = joins(create!(User::factory() { name: "Bea" }).await?, "musician").await?;
    app.put("/live")
        .acting_as(&leader)
        .json(playing(&song, 0))
        .await
        .assert_ok();

    app.put("/live/listener")
        .acting_as(&drummer)
        .json(json!({ "song_id": song.id }))
        .await
        .assert_ok();
    app.put("/live/listener")
        .acting_as(&bassist)
        .json(json!({ "song_id": null }))
        .await
        .assert_ok();

    app.get("/live")
        .acting_as(&leader)
        .await
        .assert_inertia()
        .equals("canLead", true)
        .equals("live.listeners.0.name", "Bea")
        .equals("live.listeners.0.ready", false)
        .equals("live.listeners.1.name", "Dana")
        .equals("live.listeners.1.ready", true)
        .missing("live.listeners.2");

    Ok(())
}

#[laravel::test]
async fn ending_live_lets_the_phones_go(app: Application) -> laravel::Result<()> {
    let (song, _) = way_maker().await?;
    let leader = leader().await?;
    app.put("/live")
        .acting_as(&leader)
        .json(playing(&song, 0))
        .await
        .assert_ok();

    app.delete("/live").acting_as(&leader).await.assert_ok();

    assert_eq!(LiveSession::query().count().await?, 0);
    app.get("/live")
        .acting_as(&musician().await?)
        .await
        .assert_inertia()
        .equals("live", Value::Null);

    Ok(())
}

#[laravel::test]
async fn the_clock_tells_phones_the_servers_time(app: Application) -> laravel::Result<()> {
    let before = Timestamp::now().as_millisecond() as f64;

    app.get("/live/clock")
        .await
        .assert_ok()
        .assert_json_path_where("now", |now: f64| now >= before && now < before + 5_000.0);

    Ok(())
}

#[laravel::test]
async fn phones_download_a_wav_as_a_far_smaller_copy(app: Application) -> laravel::Result<()> {
    let disk = storage::fake(SONG_DISK)?;
    let encodes = Arc::new(AtomicUsize::new(0));
    let counted = encodes.clone();
    let processes = process::fake().with("afconvert -f m4af *", move |invocation: &Invocation| {
        counted.fetch_add(1, Ordering::SeqCst);
        std::fs::write(invocation.arguments().last().expect("output"), b"aac-guide").expect("write the copy");
        process::result()
    });
    let (song, tracks) = way_maker().await?;
    disk.put(&tracks[1].path, b"m4a-drums".to_vec()).await?;
    let guide = format!("songs/{}/guide.wav", song.id);
    disk.put(&guide, b"RIFF-guide".to_vec()).await?;
    let drummer = musician().await?;

    let first = app.get(format!("/live/audio/{guide}")).acting_as(&drummer).await;
    first.assert_ok();
    assert_eq!(first.text(), "aac-guide");
    app.get(format!("/live/audio/{guide}"))
        .acting_as(&drummer)
        .await
        .assert_ok();
    assert_eq!(
        encodes.load(Ordering::SeqCst),
        1,
        "the second phone gets the copy the first one made"
    );
    processes.assert_ran_where(|process| process.command().starts_with("afconvert -f m4af -d aac -b 128000 "));
    assert_eq!(&disk.get(&guide).await?[..], b"RIFF-guide");

    let drums = app
        .get(format!("/live/audio/{}", tracks[1].path))
        .acting_as(&drummer)
        .await;
    drums.assert_ok();
    assert_eq!(drums.text(), "m4a-drums");

    let mut owner = create!(User::factory() { name: "Northside Owner" }).await?;
    Team::start("Northside Band", &mut owner).await?;
    app.get(format!("/live/audio/{guide}"))
        .acting_as(&owner)
        .await
        .assert_not_found();

    Ok(())
}

#[laravel::test]
async fn phones_download_the_next_song_in_the_setlist_ahead(app: Application) -> laravel::Result<()> {
    let (way_maker, _) = way_maker().await?;
    let goodness = create!(Song::factory() { team_id: band().await?.id, title: "Goodness of God" }).await?;
    let path = format!("songs/{}/click.m4a", goodness.id);
    create!(Track {
        song_id: goodness.id,
        name: "Click",
        instrument: "click",
        url: audio_url(&path),
        path,
        size: 10u64,
        volume: 80u32,
        pan: 0i32,
        position: 0u32,
    })
    .await?;
    let setlist = create!(Setlist {
        team_id: band().await?.id,
        title: "Sunday Service",
        service_on: laravel::time::civil::date(2026, 12, 20),
        covered_instruments: json!([]),
    })
    .await?;
    for (position, song) in [&way_maker, &goodness].into_iter().enumerate() {
        create!(SetlistSong {
            setlist_id: setlist.id,
            song_id: song.id,
            position: position as u32,
            tempo: ORIGINAL_TEMPO
        })
        .await?;
    }
    let leader = leader().await?;
    let mut first = playing(&way_maker, 0);
    first["setlist_id"] = json!(setlist.id);

    app.put("/live")
        .acting_as(&leader)
        .json(first)
        .await
        .assert_ok()
        .assert_json_path("next.songId", goodness.id)
        .assert_json_path(
            "next.tracks.0.url",
            format!("/live/audio/songs/{}/click.m4a", goodness.id),
        );

    let mut last = playing(&goodness, 0);
    last["setlist_id"] = json!(setlist.id);
    app.put("/live")
        .acting_as(&leader)
        .json(last)
        .await
        .assert_ok()
        .assert_json_path("next", Value::Null);

    Ok(())
}

#[laravel::test]
async fn another_device_leads_only_by_taking_over(app: Application) -> laravel::Result<()> {
    let (song, _) = way_maker().await?;
    let leader = leader().await?;
    let mut laptop = playing(&song, 0);
    laptop["device"] = json!("laptop");
    let mut ipad = playing(&song, 0);
    ipad["device"] = json!("ipad");

    app.put("/live")
        .acting_as(&leader)
        .json(laptop.clone())
        .await
        .assert_ok()
        .assert_json_path("conductor.device", "laptop");
    app.put("/live")
        .acting_as(&leader)
        .json(ipad.clone())
        .await
        .assert_status(409);

    ipad["take_over"] = json!(true);
    app.put("/live")
        .acting_as(&leader)
        .json(ipad)
        .await
        .assert_ok()
        .assert_json_path("conductor.device", "ipad");
    app.put("/live")
        .acting_as(&leader)
        .json(laptop)
        .await
        .assert_status(409);
    app.get("/")
        .acting_as(&leader)
        .await
        .assert_inertia()
        .equals("live.conductorDevice", "ipad");

    Ok(())
}
