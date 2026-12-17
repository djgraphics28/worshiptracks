use std::io::Write;

use app::models::{SONG_DISK, Song, Track};
use laravel::http::client::Attachment;
use laravel::model::create;
use laravel::storage;
use laravel::testing::prelude::*;

mod support;
use support::{band, leader, musician};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

fn tiny_wav() -> Vec<u8> {
    let mut wav = Vec::new();
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&36u32.to_le_bytes());
    wav.extend_from_slice(b"WAVEfmt ");
    wav.extend_from_slice(&16u32.to_le_bytes());
    wav.extend_from_slice(&1u16.to_le_bytes());
    wav.extend_from_slice(&1u16.to_le_bytes());
    wav.extend_from_slice(&8000u32.to_le_bytes());
    wav.extend_from_slice(&16000u32.to_le_bytes());
    wav.extend_from_slice(&2u16.to_le_bytes());
    wav.extend_from_slice(&16u16.to_le_bytes());
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&0u32.to_le_bytes());
    wav
}

fn zip_of(files: &[&str]) -> Vec<u8> {
    let mut zip = ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    for file in files {
        zip.start_file(*file, options).unwrap();
        zip.write_all(b"RIFF-test-audio").unwrap();
    }
    zip.finish().unwrap().into_inner()
}

#[laravel::test]
async fn the_preview_reads_each_songs_name_and_picks_its_stems(app: Application) -> laravel::Result<()> {
    create!(Song::factory() { team_id: band().await?.id, title: "Grace Anthem" }).await?;

    app.post("/song-import-previews")
        .acting_as(&leader().await?)
        .json(json!({ "sources": [
            {
                "name": "Way Maker - Sinach (E) 68bpm",
                "zip": false,
                "files": [
                    "MultiTracks/Drums.wav",
                    "MultiTracks/Click Track.wav",
                    "MultiTracks/._Drums.wav",
                    "Media/Way Maker (Full Mix).mp3",
                    "notes.txt",
                ],
            },
            { "name": "Grace Anthem", "zip": false, "files": ["Bass.ogg"] },
            { "name": "Echo-Charity Gayle-F major-125", "zip": true, "files": [] },
        ] }))
        .await
        .assert_ok()
        .assert_json(json!([
            {
                "details": { "title": "Way Maker", "artist": "Sinach", "key": "E", "bpm": 68 },
                "duplicate": false,
                "stems": [
                    { "name": "Click Track", "file": "MultiTracks/Click Track.wav" },
                    { "name": "Drums", "file": "MultiTracks/Drums.wav" },
                ],
            },
            { "details": { "title": "Grace Anthem" }, "duplicate": true },
            {
                "details": { "title": "Echo", "artist": "Charity Gayle", "key": "F", "bpm": 125 },
                "stems": null,
            },
        ]));
    Ok(())
}

#[laravel::test]
async fn a_zip_imports_as_a_song_with_its_stems(app: Application) -> laravel::Result<()> {
    let disk = storage::fake(SONG_DISK)?;
    let zip = zip_of(&[
        "Echo/MultiTracks/Drums.wav",
        "Echo/MultiTracks/Bass.wav",
        "Echo/Media/Echo.mp3",
        "__MACOSX/Echo/MultiTracks/._Drums.wav",
    ]);

    app.post("/song-imports")
        .acting_as(&leader().await?)
        .attach("zip", Attachment::from_data(zip, "Echo.zip"))
        .form([
            ("title", "Echo"),
            ("artist", "Charity Gayle"),
            ("key", "F"),
            ("bpm", "125"),
        ])
        .await
        .assert_ok()
        .assert_json_path("stems", 2);

    let song = Song::query().first().await?.expect("song");
    assert_eq!(
        (
            song.title.as_str(),
            song.artist.as_deref(),
            song.song_key.as_deref(),
            song.bpm
        ),
        ("Echo", Some("Charity Gayle"), Some("F"), Some(125))
    );
    let tracks = Track::query().order_by(Track::position).get().await?;
    let names: Vec<&str> = tracks.iter().map(|track| track.name.as_str()).collect();
    assert_eq!(names, ["Drums", "Bass"]);
    disk.assert_exists(&tracks[0].path).await;
    Ok(())
}

#[laravel::test]
async fn a_folder_import_creates_the_song_for_its_stems_to_follow(app: Application) -> laravel::Result<()> {
    let user = leader().await?;
    app.post("/song-imports")
        .acting_as(&user)
        .json(json!({ "title": "Way Maker", "artist": " ", "key": "E", "bpm": 68 }))
        .await
        .assert_ok()
        .assert_json_path("stems", 0);

    let song = Song::query().first().await?.expect("song");
    assert_eq!(song.artist, None);
    assert_eq!(song.created_by, Some(user.id));
    assert_eq!(Track::query().count().await?, 0);
    Ok(())
}

#[laravel::test]
async fn a_zip_without_audio_is_turned_down(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    app.post("/song-imports")
        .acting_as(&leader().await?)
        .header("accept", "application/json")
        .attach("zip", Attachment::from_data(zip_of(&["Chart.pdf"]), "Charts.zip"))
        .form([("title", "Charts")])
        .await
        .assert_unprocessable();

    assert_eq!(Song::query().count().await?, 0);
    Ok(())
}

#[laravel::test]
async fn members_cannot_import_songs(app: Application) -> laravel::Result<()> {
    let member = musician().await?;
    app.post("/song-imports")
        .acting_as(&member)
        .json(json!({ "title": "Way Maker" }))
        .await
        .assert_forbidden();
    app.post("/song-import-previews")
        .acting_as(&member)
        .json(json!({ "sources": [] }))
        .await
        .assert_forbidden();
    Ok(())
}

#[laravel::test]
async fn a_zip_unpacked_several_stems_at_a_time_keeps_their_order(app: Application) -> laravel::Result<()> {
    let disk = storage::fake(SONG_DISK)?;
    let names = ["Click", "Guide", "Drums", "Bass", "Keys", "Pads", "Vocals"];
    let files: Vec<String> = names.iter().map(|name| format!("Joy/{name}.wav")).collect();
    let zip = zip_of(&files.iter().map(String::as_str).collect::<Vec<_>>());

    app.post("/song-imports")
        .acting_as(&leader().await?)
        .attach("zip", Attachment::from_data(zip, "Joy.zip"))
        .form([("title", "Joy")])
        .await
        .assert_ok()
        .assert_json_path("stems", 7);

    let tracks = Track::query().order_by(Track::position).get().await?;
    let stored: Vec<(&str, u32)> = tracks
        .iter()
        .map(|track| (track.name.as_str(), track.position))
        .collect();
    assert_eq!(stored, names.iter().copied().zip(0..).collect::<Vec<_>>());
    for track in &tracks {
        assert_eq!(&disk.get(&track.path).await?[..], b"RIFF-test-audio");
    }
    Ok(())
}

#[laravel::test]
async fn stems_uploaded_side_by_side_keep_the_folders_order(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    let user = leader().await?;
    let song = create!(Song::factory() { team_id: band().await?.id, title: "Way Maker" }).await?;

    for (file, position) in [("Bass.wav", "1"), ("Drums.wav", "0")] {
        app.post(format!("/songs/{}/tracks", song.id))
            .acting_as(&user)
            .attach("file", Attachment::from_data(tiny_wav(), file))
            .form([("position", position)])
            .await
            .assert_redirect();
    }

    let tracks = Track::query().order_by(Track::position).get().await?;
    let names: Vec<&str> = tracks.iter().map(|track| track.name.as_str()).collect();
    assert_eq!(names, ["Drums", "Bass"]);
    Ok(())
}
