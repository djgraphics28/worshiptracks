use std::io::Write;

use app::models::{ORIGINAL_TEMPO, READY, SONG_DISK, Setlist, SetlistSong, Song, SongKey};
use laravel::http::client::Attachment;
use laravel::model::create;
use laravel::storage;
use laravel::testing::prelude::*;
use serde_json::{Value, json};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

mod support;
use support::{band, leader, musician};

const AMAZING_GRACE: &str = "Verse 1\nG           C          G\nAmazing grace how sweet the sound";

/// "Amazing Grace" in G, with a chart whose first line is sung 12.5 seconds in.
async fn amazing_grace() -> laravel::Result<Song> {
    create!(Song::factory() {
        team_id: band().await?.id,
        title: "Amazing Grace",
        song_key: "G",
        chart: AMAZING_GRACE,
        chart_timing: json!([{ "line": "amazing grace how sweet the sound", "time": 12.5 }]),
    })
    .await
}

#[laravel::test]
async fn a_leader_saves_a_chart_and_when_its_lines_are_sung(app: Application) -> laravel::Result<()> {
    let song = create!(Song::factory() { team_id: band().await?.id }).await?;

    app.put(format!("/songs/{}/chart", song.id))
        .acting_as(&leader().await?)
        .json(json!({
            "chart": "Verse 1\nG\nAmazing grace  \n\n",
            "timing": [{ "line": "amazing grace", "time": 12.346 }],
        }))
        .await
        .assert_redirect();

    let song = Song::find(song.id).await?.expect("song");
    assert_eq!(song.chart.as_deref(), Some("Verse 1\nG\nAmazing grace"));
    assert_eq!(
        song.chart_timing,
        Some(json!([{ "line": "amazing grace", "time": 12.35 }]))
    );

    app.get(format!("/songs/{}", song.id))
        .acting_as(&musician().await?)
        .await
        .assert_inertia()
        .component("songs/Show")
        .equals("chart.text", "Verse 1\nG\nAmazing grace")
        .equals("chart.timing.0.line", "amazing grace")
        .equals("chart.timing.0.time", 12.35);

    Ok(())
}

#[laravel::test]
async fn an_empty_chart_removes_it(app: Application) -> laravel::Result<()> {
    let song = amazing_grace().await?;

    app.put(format!("/songs/{}/chart", song.id))
        .acting_as(&leader().await?)
        .json(json!({ "chart": "  \n ", "timing": [{ "line": "amazing grace", "time": 3 }] }))
        .await
        .assert_redirect();

    let song = Song::find(song.id).await?.expect("song");
    assert_eq!(song.chart, None);
    assert_eq!(song.chart_timing, None);
    app.get(format!("/songs/{}", song.id))
        .acting_as(&leader().await?)
        .await
        .assert_inertia()
        .equals("chart", Value::Null);

    Ok(())
}

#[laravel::test]
async fn only_those_who_change_the_song_change_its_chart(app: Application) -> laravel::Result<()> {
    let song = amazing_grace().await?;

    app.put(format!("/songs/{}/chart", song.id))
        .acting_as(&musician().await?)
        .json(json!({ "chart": "Mine now" }))
        .await
        .assert_forbidden();

    let song = Song::find(song.id).await?.expect("song");
    assert_eq!(song.chart.as_deref(), Some(AMAZING_GRACE));

    Ok(())
}

#[laravel::test]
async fn each_line_needs_its_words_and_a_time_in_the_song(app: Application) -> laravel::Result<()> {
    let song = amazing_grace().await?;

    app.put(format!("/songs/{}/chart", song.id))
        .acting_as(&leader().await?)
        .json(json!({ "chart": "Amazing grace", "timing": [{ "line": "", "time": -1 }] }))
        .await
        .assert_invalid(&["timing.0.line", "timing.0.time"]);

    let song = Song::find(song.id).await?.expect("song");
    assert_eq!(song.chart.as_deref(), Some(AMAZING_GRACE));

    Ok(())
}

#[laravel::test]
async fn the_chart_shows_in_service_mode_and_on_the_bands_phones(app: Application) -> laravel::Result<()> {
    let song = amazing_grace().await?;
    let setlist = create!(Setlist {
        team_id: band().await?.id,
        title: "Sunday Service",
        service_on: laravel::time::civil::date(2026, 12, 20),
        covered_instruments: json!([]),
    })
    .await?;
    create!(SetlistSong {
        setlist_id: setlist.id,
        song_id: song.id,
        semitones: 2,
        tempo: ORIGINAL_TEMPO,
    })
    .await?;

    app.get(format!("/setlists/{}/play", setlist.id))
        .acting_as(&leader().await?)
        .await
        .assert_inertia()
        .component("setlists/Play")
        .equals("items.0.chart.text", AMAZING_GRACE)
        .equals("items.0.semitones", 2);

    app.put("/live")
        .acting_as(&leader().await?)
        .json(json!({
            "song_id": song.id,
            "semitones": 0,
            "tempo": 1000,
            "playing": true,
            "position": 12.5,
            "starts_at": 1_800_000_000_000i64,
        }))
        .await
        .assert_ok()
        .assert_json_path("chart.text", AMAZING_GRACE);

    app.get("/live")
        .acting_as(&musician().await?)
        .await
        .assert_inertia()
        .equals("live.chart.text", AMAZING_GRACE)
        .equals("live.chart.timing.0.time", 12.5);

    Ok(())
}

#[laravel::test]
async fn the_chart_travels_in_the_song_zip_in_its_own_key(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    let song = amazing_grace().await?;
    for (semitones, tempo) in [(0, 800), (2, ORIGINAL_TEMPO)] {
        create!(SongKey {
            song_id: song.id,
            semitones,
            tempo,
            status: READY
        })
        .await?;
    }

    let response = app
        .get(format!("/songs/{}/export?semitones=0&tempo=800", song.id))
        .acting_as(&leader().await?)
        .await;
    let zip = response.assert_ok().text();
    assert!(zip.contains("Amazing grace how sweet the sound"));
    assert!(zip.contains("\"time\": 15.63"), "line times move with the slower tempo");

    // Chords are written in the song's own key, so a zip in another key leaves them out.
    let response = app
        .get(format!("/songs/{}/export?semitones=2&tempo=1000", song.id))
        .acting_as(&leader().await?)
        .await;
    let zip = response.assert_ok().text();
    assert!(zip.contains("\"chart\": null"));
    assert!(!zip.contains("Amazing grace how sweet the sound"));

    Ok(())
}

#[laravel::test]
async fn importing_an_exported_zip_brings_back_the_chart(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    let mut zip = ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    zip.start_file("song.json", options).unwrap();
    zip.write_all(
        json!({
            "title": "Amazing Grace",
            "chart": {
                "text": AMAZING_GRACE,
                "timing": [{ "line": "amazing grace how sweet the sound", "time": 12.5 }],
            },
            "tracks": [{ "file": "01 Click Track.ogg", "name": "Click Track", "instrument": "click", "volume": 70, "pan": 0 }],
        })
        .to_string()
        .as_bytes(),
    )
    .unwrap();
    zip.start_file("01 Click Track.ogg", options).unwrap();
    zip.write_all(b"OggS-audio").unwrap();
    let zip = zip.finish().unwrap().into_inner();

    app.post("/song-imports")
        .acting_as(&leader().await?)
        .header("accept", "application/json")
        .attach(
            "zip",
            Attachment::from_data(zip, "Amazing Grace - John Newton (G) 72bpm.zip"),
        )
        .form([("title", "Amazing Grace"), ("key", "G")])
        .await
        .assert_ok();

    let song = Song::query().first().await?.expect("song");
    assert_eq!(song.chart.as_deref(), Some(AMAZING_GRACE));
    assert_eq!(
        song.chart_timing,
        Some(json!([{ "line": "amazing grace how sweet the sound", "time": 12.5 }]))
    );

    Ok(())
}

#[laravel::test]
async fn a_members_own_version_keeps_the_chart(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    let song = amazing_grace().await?;

    app.post(format!("/songs/{}/versions", song.id))
        .acting_as(&musician().await?)
        .await
        .assert_redirect();

    let version = Song::query()
        .filter(Song::based_on.eq(song.id))
        .first()
        .await?
        .expect("the version");
    assert_eq!(version.chart.as_deref(), Some(AMAZING_GRACE));
    assert_eq!(version.chart_timing, song.chart_timing);

    Ok(())
}
