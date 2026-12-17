use app::models::{ORIGINAL_TEMPO, Setlist, SetlistSong, Song, Track, audio_url};
use laravel::model::create;
use laravel::testing::prelude::*;
use serde_json::{Value, json};

mod support;
use support::{band, joins, leader, musician};

use app::models::User;

async fn sunday() -> laravel::Result<Setlist> {
    create!(Setlist {
        team_id: band().await?.id,
        title: "Sunday Service",
        service_on: laravel::time::civil::date(2026, 12, 20),
        covered_instruments: json!([]),
    })
    .await
}

/// A click for a time of prayer: 72 in 6/8 with eighths, until the leader stops it.
fn prayer() -> Value {
    json!({
        "title": "Prayer",
        "bpm": 72,
        "timeSignature": "6/8",
        "subdivision": 3,
        "accent": true,
        "sound": "woodblock",
        "countIn": 1,
        "bars": null,
        "key": "D",
        "notes": "Pads only",
    })
}

async fn goodness_of_god() -> laravel::Result<Song> {
    let song = create!(Song::factory() { team_id: band().await?.id, title: "Goodness of God", song_key: "A" }).await?;
    let path = format!("songs/{}/click.m4a", song.id);
    create!(Track {
        song_id: song.id,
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
    Ok(song)
}

#[laravel::test]
async fn a_setlist_can_hold_a_click_track_between_songs(app: Application) -> laravel::Result<()> {
    let song = goodness_of_god().await?;
    let setlist = sunday().await?;

    app.put(format!("/setlists/{}/songs", setlist.id))
        .acting_as(&leader().await?)
        .json(json!({ "songs": [
            { "id": song.id, "semitones": 0, "tempo": 1000 },
            { "click": prayer(), "semitones": 0, "tempo": 1000 },
        ] }))
        .await
        .assert_redirect();

    let entries = SetlistSong::query().order_by(SetlistSong::position).get().await?;
    assert_eq!(entries.len(), 2);
    assert_eq!(entries[1].song_id, None);
    let click = entries[1].click.clone().expect("the click's settings");
    assert_eq!(click["title"], "Prayer");
    assert_eq!(click["timeSignature"], "6/8");
    assert_eq!(click["bars"], Value::Null);

    let musician = musician().await?;
    app.get(format!("/setlists/{}", setlist.id))
        .acting_as(&musician)
        .await
        .assert_inertia()
        .equals("entries.0.id", song.id)
        .equals("entries.1.click.title", "Prayer")
        .equals("entries.1.click.sound", "woodblock");
    app.get(format!("/setlists/{}/play", setlist.id))
        .acting_as(&musician)
        .await
        .assert_inertia()
        .equals("items.0.kind", "song")
        .equals("items.0.song.title", "Goodness of God")
        .equals("items.1.kind", "click")
        .equals("items.1.entryId", entries[1].id)
        .equals("items.1.click.bpm", 72);
    app.get("/setlists")
        .acting_as(&musician)
        .await
        .assert_inertia()
        .equals("setlists.0.songs.1.title", "Prayer")
        .equals("setlists.0.songs.1.click", true);
    app.get(format!("/setlists/{}/print", setlist.id))
        .acting_as(&musician)
        .await
        .assert_inertia()
        .equals("songs.1.title", "Prayer")
        .equals("songs.1.artist", "Click track · until the leader stops it")
        .equals("songs.1.timeSignature", "6/8")
        .equals("songs.1.notes", "Pads only");
    Ok(())
}

#[laravel::test]
async fn a_click_track_must_be_one_that_can_play(app: Application) -> laravel::Result<()> {
    let setlist = sunday().await?;
    let leader = leader().await?;
    let mut nonsense = prayer();
    nonsense["bpm"] = json!(500);
    nonsense["sound"] = json!("kazoo");
    nonsense["timeSignature"] = json!("4/3");

    app.put(format!("/setlists/{}/songs", setlist.id))
        .acting_as(&leader)
        .json(json!({ "songs": [{ "click": nonsense, "semitones": 0, "tempo": 1000 }] }))
        .await
        .assert_invalid(&[
            "songs.0.click.bpm",
            "songs.0.click.sound",
            "songs.0.click.timeSignature",
        ]);

    // 500 bars at 30 BPM would run over an hour: one that long plays until it's stopped instead.
    let mut marathon = prayer();
    marathon["bpm"] = json!(30);
    marathon["timeSignature"] = json!("4/4");
    marathon["subdivision"] = json!(1);
    marathon["bars"] = json!(500);
    app.put(format!("/setlists/{}/songs", setlist.id))
        .acting_as(&leader)
        .json(json!({ "songs": [{ "click": marathon, "semitones": 0, "tempo": 1000 }] }))
        .await
        .assert_invalid(&["songs.0.click.bars"]);

    assert_eq!(SetlistSong::query().count().await?, 0);
    Ok(())
}

#[laravel::test]
async fn the_phones_follow_a_click_track(app: Application) -> laravel::Result<()> {
    let setlist = sunday().await?;
    let click = create!(SetlistSong {
        setlist_id: setlist.id,
        position: 0u32,
        tempo: ORIGINAL_TEMPO,
        click: prayer(),
    })
    .await?;
    let leader = leader().await?;
    let drummer = joins(create!(User::factory() { name: "Dana" }).await?, "musician").await?;

    app.put("/live")
        .acting_as(&leader)
        .json(json!({
            "setlist_id": setlist.id,
            "entry_id": click.id,
            "song_id": null,
            "click": prayer(),
            "semitones": 0,
            "tempo": 1000,
            "playing": true,
            "position": 0.0,
            "starts_at": 1_800_000_000_000i64,
            "loop_start": 2.5,
            "loop_end": 12.5,
        }))
        .await
        .assert_ok()
        .assert_json_path("click.title", "Prayer")
        .assert_json_path("song", Value::Null)
        .assert_json_path("entryId", click.id);

    // There's nothing to download for a click, so every phone that checks in is ready.
    app.put("/live/listener")
        .acting_as(&drummer)
        .json(json!({ "song_id": null }))
        .await
        .assert_ok();
    app.get("/live")
        .acting_as(&drummer)
        .await
        .assert_inertia()
        .equals("live.click.bpm", 72)
        .equals("live.click.timeSignature", "6/8")
        .equals("live.loop.start", 2.5)
        .equals("live.listeners.0.name", "Dana")
        .equals("live.listeners.0.ready", true)
        .missing("live.tracks.0");
    app.get("/")
        .acting_as(&drummer)
        .await
        .assert_inertia()
        .equals("live.song", "Prayer");
    Ok(())
}

#[laravel::test]
async fn a_click_track_that_cannot_play_is_not_sent_to_the_phones(app: Application) -> laravel::Result<()> {
    let mut nonsense = prayer();
    nonsense["bpm"] = json!(5);

    app.put("/live")
        .acting_as(&leader().await?)
        .json(json!({
            "song_id": null,
            "click": nonsense,
            "semitones": 0,
            "tempo": 1000,
            "playing": true,
            "position": 0.0,
            "starts_at": 1_800_000_000_000i64,
        }))
        .await
        .assert_unprocessable();
    Ok(())
}

#[laravel::test]
async fn phones_download_the_song_after_a_click_track_while_it_plays(app: Application) -> laravel::Result<()> {
    let song = goodness_of_god().await?;
    let setlist = sunday().await?;
    let click = create!(SetlistSong {
        setlist_id: setlist.id,
        position: 0u32,
        tempo: ORIGINAL_TEMPO,
        click: prayer(),
    })
    .await?;
    let entry = create!(SetlistSong {
        setlist_id: setlist.id,
        song_id: song.id,
        position: 1u32,
        tempo: ORIGINAL_TEMPO,
    })
    .await?;
    let leader = leader().await?;
    let announcing = |entry_id: u64, song_id: Option<u64>, click: Option<Value>| {
        json!({
            "setlist_id": setlist.id,
            "entry_id": entry_id,
            "song_id": song_id,
            "click": click,
            "semitones": 0,
            "tempo": 1000,
            "playing": true,
            "position": 0.0,
            "starts_at": 1_800_000_000_000i64,
        })
    };

    app.put("/live")
        .acting_as(&leader)
        .json(announcing(click.id, None, Some(prayer())))
        .await
        .assert_ok()
        .assert_json_path("next.songId", song.id)
        .assert_json_path("next.tracks.0.url", format!("/live/audio/songs/{}/click.m4a", song.id));

    app.put("/live")
        .acting_as(&leader)
        .json(announcing(entry.id, Some(song.id), None))
        .await
        .assert_ok()
        .assert_json_path("next", Value::Null);
    Ok(())
}
