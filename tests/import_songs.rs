use std::io::Write;
use std::path::{Path, PathBuf};

use app::models::{SONG_DISK, Song, Track};
use laravel::model::create;
use laravel::storage;
use laravel::testing::prelude::*;

mod support;
use support::{band, leader};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

fn song_folders(name: &str) -> PathBuf {
    let root = std::env::temp_dir().join(format!("worship-import-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    for (song, stems) in [
        (
            "Way Maker - Sinach (E) 68bpm",
            &["Click Track.ogg", "Drums.ogg", "AG 1.ogg", "notes.txt"][..],
        ),
        ("Grace Anthem", &["Bass.ogg"][..]),
        ("Empty Song", &[][..]),
    ] {
        let folder = root.join(song);
        std::fs::create_dir_all(&folder).unwrap();
        for stem in stems {
            std::fs::write(folder.join(stem), b"OggS-test-audio").unwrap();
        }
    }
    root
}

fn write_zip(path: &Path, files: &[&str]) {
    let mut zip = ZipWriter::new(std::fs::File::create(path).unwrap());
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    for file in files {
        zip.start_file(*file, options).unwrap();
        zip.write_all(b"RIFF-test-audio").unwrap();
    }
    zip.finish().unwrap();
}

#[laravel::test]
async fn songs_import_from_a_folder_of_song_folders(app: Application) -> laravel::Result<()> {
    let disk = storage::fake(SONG_DISK)?;
    let leader = leader().await?;
    create!(Song::factory() { team_id: band().await?.id, title: "Grace Anthem" }).await?;
    let root = song_folders("import");

    app.command_args(["songs:import", root.to_str().unwrap()])
        .await
        .assert_successful()
        .assert_error_output_contains("Way Maker — 3 stems")
        .assert_error_output_contains("Grace Anthem: already in the library")
        .assert_error_output_contains("Empty Song: no audio files");

    let song = Song::query()
        .filter(Song::title.eq("Way Maker"))
        .first()
        .await?
        .expect("imported song");
    assert_eq!(song.artist.as_deref(), Some("Sinach"));
    assert_eq!(song.song_key.as_deref(), Some("E"));
    assert_eq!(song.bpm, Some(68));
    assert_eq!(song.created_by, Some(leader.id));

    let stems = song.stems().await?;
    let instruments: Vec<&str> = stems.iter().map(|track| track.instrument.as_str()).collect();
    assert_eq!(instruments, ["click", "drums", "acoustic"]);
    assert_eq!(stems[0].name, "Click Track");
    disk.assert_exists(&stems[0].path).await;
    assert_eq!(Track::query().count().await?, 3);

    std::fs::remove_dir_all(root)?;
    Ok(())
}

#[laravel::test]
async fn a_dry_run_imports_nothing(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    band().await?;
    let root = song_folders("dry-run");

    app.command_args(["songs:import", root.to_str().unwrap(), "--dry-run"])
        .await
        .assert_successful()
        .assert_output_contains("Way Maker - Sinach (E) 68bpm")
        .assert_output_contains("Click Track, Drums, AG 1");
    assert_eq!(Song::query().count().await?, 0);

    std::fs::remove_dir_all(root)?;
    Ok(())
}

#[laravel::test]
async fn songs_import_from_multitrack_zips(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    band().await?;
    let root = std::env::temp_dir().join(format!("worship-import-zips-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    std::fs::create_dir_all(&root)?;
    write_zip(
        &root.join("Echo (In Jesus Name)-Charity Gayle-F major-125.zip"),
        &[
            "Echo-125.00bpm/Media/Reawaken - 06 D.mp3",
            "Echo-125.00bpm/MultiTracks/Drums (Live).wav",
            "Echo-125.00bpm/MultiTracks/Drums (Live).wav.asd",
            "Echo-125.00bpm/MultiTracks/Click Track.wav",
            "Echo-125.00bpm/__MACOSX/._Click Track.wav",
        ],
    );
    write_zip(
        &root.join("Charity Gayle - I Speak Jesus.zip"),
        &["MultiTracks/Bass.m4a", "MultiTracks/Guide.m4a"],
    );

    app.command_args(["songs:import", root.to_str().unwrap()])
        .await
        .assert_successful();

    let echo = Song::query()
        .filter(Song::title.eq("Echo (In Jesus Name)"))
        .first()
        .await?
        .expect("Echo imported");
    assert_eq!(echo.artist.as_deref(), Some("Charity Gayle"));
    assert_eq!(echo.song_key.as_deref(), Some("F"));
    assert_eq!(echo.bpm, Some(125));
    let stems: Vec<String> = echo.stems().await?.into_iter().map(|track| track.name).collect();
    assert_eq!(stems, ["Click Track", "Drums (Live)"]);

    let speak = Song::query()
        .filter(Song::title.eq("I Speak Jesus"))
        .first()
        .await?
        .expect("artist written first is still read as the artist");
    assert_eq!(speak.artist.as_deref(), Some("Charity Gayle"));
    assert_eq!(speak.stems().await?.len(), 2);

    std::fs::remove_dir_all(root)?;
    Ok(())
}
