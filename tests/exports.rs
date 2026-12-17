use std::io::Write;

use app::models::{
    ORIGINAL_TEMPO, READY, SONG_DISK, Setlist, SetlistSong, Song, SongKey, Track, TrackRender, audio_url,
};
use laravel::http::client::Attachment;
use laravel::model::create;
use laravel::process::{self, Invocation};
use laravel::storage;
use laravel::testing::prelude::*;

mod support;
use serde_json::json;
use support::{band, leader, musician};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

/// "Way Maker" by Sinach in E at 68 BPM, with a verse marker, a note, and click and drums stems.
async fn way_maker() -> laravel::Result<(Song, Track, Track)> {
    let song = create!(Song::factory() {
        team_id: band().await?.id,
        title: "Way Maker",
        artist: "Sinach",
        song_key: "E",
        bpm: 68u32,
        sections: json!([{ "name": "Verse 1", "time": 10.0 }]),
        notes: "Start soft",
    })
    .await?;
    let disk = storage::disk(SONG_DISK)?;
    let mut stems = Vec::new();
    for (position, (name, instrument, volume)) in [("Click Track", "click", 70u32), ("Drums", "drums", 55)]
        .into_iter()
        .enumerate()
    {
        let path = format!("songs/{}/{instrument}.ogg", song.id);
        disk.put(&path, format!("OggS-{instrument}-audio").into_bytes()).await?;
        stems.push(
            create!(Track {
                song_id: song.id,
                name,
                instrument,
                url: audio_url(&path),
                path,
                size: 15u64,
                volume,
                pan: -20i32,
                position: position as u32,
            })
            .await?,
        );
    }
    let drums = stems.pop().expect("drums");
    let click = stems.pop().expect("click");
    Ok((song, click, drums))
}

#[laravel::test]
async fn a_song_downloads_as_a_zip_named_for_import_songs(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    let (song, ..) = way_maker().await?;

    let response = app
        .get(format!("/songs/{}/export", song.id))
        .acting_as(&leader().await?)
        .await;
    response.assert_ok().assert_download("Way Maker - Sinach (E) 68bpm.zip");
    let zip = response.text();
    for text in [
        "song.json",
        "\"title\": \"Way Maker\"",
        "\"name\": \"Verse 1\"",
        "\"notes\": \"Start soft\"",
        "\"file\": \"02 Drums.ogg\"",
        "\"volume\": 55",
        "01 Click Track.ogg",
        "OggS-click-audio",
        "OggS-drums-audio",
    ] {
        assert!(zip.contains(text), "the zip should contain {text}");
    }
    Ok(())
}

#[laravel::test]
async fn a_prepared_key_exports_its_own_stems_and_markers(app: Application) -> laravel::Result<()> {
    let disk = storage::fake(SONG_DISK)?;
    let (song, click, drums) = way_maker().await?;
    create!(SongKey {
        song_id: song.id,
        semitones: 2,
        tempo: 800,
        status: READY
    })
    .await?;
    for track in [&click, &drums] {
        let path = format!("songs/{}/keys/+2_800/{}.m4a", song.id, track.id);
        disk.put(&path, format!("m4a-{}-shifted", track.instrument).into_bytes())
            .await?;
        create!(TrackRender {
            track_id: track.id,
            semitones: 2,
            tempo: 800,
            url: audio_url(&path),
            path
        })
        .await?;
    }

    let response = app
        .get(format!("/songs/{}/export?semitones=2&tempo=800", song.id))
        .acting_as(&leader().await?)
        .await;
    response
        .assert_ok()
        .assert_download("Way Maker - Sinach (F#) 54bpm.zip");
    let zip = response.text();
    assert!(zip.contains("02 Drums.m4a") && zip.contains("m4a-drums-shifted"));
    assert!(!zip.contains("OggS-drums-audio"));
    assert!(zip.contains("\"time\": 12.5"), "markers move with the slower tempo");

    // A version that isn't prepared falls back to the song as recorded.
    app.get(format!("/songs/{}/export?semitones=-3&tempo=1000", song.id))
        .acting_as(&leader().await?)
        .await
        .assert_download("Way Maker - Sinach (E) 68bpm.zip");
    Ok(())
}

#[laravel::test]
async fn importing_an_exported_zip_brings_back_markers_notes_and_the_mix(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    let mut zip = ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    zip.start_file("song.json", options).unwrap();
    zip.write_all(
        json!({
            "title": "Way Maker", "timeSignature": "6/8", "color": "teal",
            "sections": [{ "name": "Chorus", "time": 42.0 }], "notes": "Build on the bridge",
            "tracks": [
                { "file": "01 Click Track.ogg", "name": "Click Track", "instrument": "click", "volume": 65, "pan": -100 },
                { "file": "02 Drums.ogg", "name": "Drums (Live)", "instrument": "drums", "volume": 55, "pan": 10 },
            ],
        })
        .to_string()
        .as_bytes(),
    )
    .unwrap();
    for file in ["01 Click Track.ogg", "02 Drums.ogg"] {
        zip.start_file(file, options).unwrap();
        zip.write_all(b"OggS-audio").unwrap();
    }
    let zip = zip.finish().unwrap().into_inner();

    app.post("/song-imports")
        .acting_as(&leader().await?)
        .header("accept", "application/json")
        .attach("zip", Attachment::from_data(zip, "Way Maker - Sinach (E) 68bpm.zip"))
        .form([
            ("title", "Way Maker"),
            ("artist", "Sinach"),
            ("key", "E"),
            ("bpm", "68"),
        ])
        .await
        .assert_ok();

    let song = Song::query().first().await?.expect("song");
    assert_eq!(song.time_signature, "6/8");
    assert_eq!(song.color, "teal");
    assert_eq!(song.sections, json!([{ "name": "Chorus", "time": 42.0 }]));
    assert_eq!(song.notes.as_deref(), Some("Build on the bridge"));
    let tracks = song.stems().await?;
    let mix: Vec<(&str, &str, u32, i32)> = tracks
        .iter()
        .map(|track| (track.name.as_str(), track.instrument.as_str(), track.volume, track.pan))
        .collect();
    assert_eq!(
        mix,
        [("Click Track", "click", 65, -100), ("Drums (Live)", "drums", 55, 10)]
    );
    Ok(())
}

#[laravel::test]
async fn the_library_downloads_as_one_zip_of_song_zips(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    way_maker().await?;
    create!(Song::factory() { team_id: band().await?.id, title: "Firm Foundation", artist: None::<String>, song_key: "G", bpm: 84u32 }).await?;

    let response = app.get("/library-export").acting_as(&leader().await?).await;
    response
        .assert_ok()
        .assert_header_contains("content-disposition", "Grace Worship library");
    let zip = response.text();
    for text in [
        "Read me.txt",
        "2 songs",
        "Firm Foundation (G) 84bpm.zip",
        "Way Maker - Sinach (E) 68bpm.zip",
        "OggS-drums-audio",
    ] {
        assert!(zip.contains(text), "the backup should contain {text}");
    }
    Ok(())
}

#[laravel::test]
async fn a_setlist_exports_its_songs_in_the_chosen_key_with_the_running_order(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    let (song, ..) = way_maker().await?;
    let setlist = create!(Setlist {
        team_id: band().await?.id,
        title: "Sunday Service",
        service_on: laravel::time::civil::date(2026, 12, 20),
        covered_instruments: json!(["drums"]),
    })
    .await?;
    create!(SetlistSong {
        setlist_id: setlist.id,
        song_id: song.id,
        semitones: 1,
        tempo: ORIGINAL_TEMPO,
        notes: "Two choruses at the end"
    })
    .await?;

    let response = app
        .get(format!("/setlists/{}/export", setlist.id))
        .acting_as(&leader().await?)
        .await;
    response.assert_ok().assert_download("Sunday Service 2026-12-20.zip");
    let zip = response.text();
    for text in [
        "Setlist.txt",
        "1. Way Maker — Sinach · Key E · 68 BPM",
        "As recorded: the key or tempo chosen for this service hasn't been prepared yet.",
        "Two choruses at the end",
        "Tracks cover: drums",
        "Way Maker - Sinach (E) 68bpm.zip",
    ] {
        assert!(zip.contains(text), "the setlist zip should contain {text}");
    }

    app.get(format!("/setlists/{}/print", setlist.id))
        .acting_as(&musician().await?)
        .await
        .assert_inertia()
        .component("setlists/Print")
        .equals("songs.0.key", "F")
        .equals("songs.0.notes", "Two choruses at the end")
        .equals("songs.0.sections.0", "Verse 1");
    Ok(())
}

#[laravel::test]
async fn members_can_download_mixdowns_but_not_stems(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    let processes = process::fake().with("afconvert -f m4af *", |invocation: &Invocation| {
        std::fs::write(invocation.arguments().last().expect("output"), b"aac-mixdown").expect("write the mixdown");
        process::result()
    });
    let (song, ..) = way_maker().await?;
    let member = musician().await?;

    for url in [format!("/songs/{}/export", song.id), "/library-export".to_owned()] {
        app.get(url).acting_as(&member).await.assert_forbidden();
    }

    app.post(format!("/songs/{}/mixdowns", song.id))
        .acting_as(&member)
        .attach("mix", Attachment::from_data(b"RIFF-mix".to_vec(), "mix.wav"))
        .form([("label", "No Drums, with click")])
        .await
        .assert_ok()
        .assert_download("Way Maker (No Drums, with click).m4a")
        .assert_see("aac-mixdown");
    processes.assert_ran_where(|process| process.command().starts_with("afconvert -f m4af -d aac -b 256000 "));
    Ok(())
}
