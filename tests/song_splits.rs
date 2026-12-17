use std::io;

use app::click::{self, Beats};
use app::models::{SONG_DISK, SPLIT, SPLIT_FAILED, SPLITTING, Song, SongSplit, Track};
use app::separate::{self, Demucs, SPLIT_ON_THE_MAC};
use laravel::http::client::Attachment;
use laravel::model::{create, update};
use laravel::process::{self, Invocation};
use laravel::storage;
use laravel::testing::prelude::*;

mod support;
use support::{band, leader, musician};

/// A song waiting to be split, with its recording on the (faked) public disk.
async fn song_to_split(bpm: Option<u32>) -> laravel::Result<SongSplit> {
    let song = create!(Song::factory() { team_id: band().await?.id, title: "Firm Foundation", bpm: bpm }).await?;
    let source = format!("songs/{}/recording.wav", song.id);
    storage::disk(SONG_DISK)?
        .put(&source, b"RIFF-recording".to_vec())
        .await?;
    create!(SongSplit {
        song_id: song.id,
        source,
        add_click: true,
        status: SPLITTING
    })
    .await
}

/// Pretends to be Demucs: writes its six stems, with a steady 90 BPM beat for drums and nothing
/// at all for guitar.
fn demucs(invocation: &Invocation) -> process::FakeResult {
    let arguments = invocation.arguments();
    let out = arguments
        .iter()
        .position(|argument| argument == "-o")
        .map(|index| std::path::PathBuf::from(&arguments[index + 1]))
        .expect("an output folder");
    let folder = out.join("htdemucs_6s");
    std::fs::create_dir_all(&folder).expect("the stems folder");
    let beat = Beats {
        bpm: 90.0,
        first: 0.4,
        downbeat: 0,
    };
    let silence = Beats {
        bpm: 90.0,
        first: 1000.0,
        downbeat: 0,
    };
    for stem in ["drums", "bass", "guitar", "piano", "vocals", "other"] {
        let wav = click::render_click(if stem == "guitar" { &silence } else { &beat }, 4, 40.0, 8_000);
        std::fs::write(folder.join(format!("{stem}.wav")), wav).expect("a stem");
    }
    process::result()
}

fn encode(invocation: &Invocation) -> process::FakeResult {
    let output = invocation.arguments().last().expect("output path");
    std::fs::write(output, b"aac-audio").expect("write the encoded stem");
    process::result()
}

#[laravel::test]
async fn uploading_a_recording_adds_the_song_and_keeps_the_recording_to_split(app: Application) -> laravel::Result<()> {
    let disk = storage::fake(SONG_DISK)?;
    let _processes = process::fake().with("*", process::result().failed_to_start(io::ErrorKind::NotFound));
    app.swap(Demucs { installed: true });

    app.post("/song-splits")
        .acting_as(&leader().await?)
        .header("accept", "application/json")
        .attach(
            "recording",
            Attachment::from_data(b"ID3-mp3".to_vec(), "Firm Foundation.mp3"),
        )
        .form([
            ("title", "Firm Foundation"),
            ("artist", "Cody Carnes"),
            ("bpm", "86"),
            ("add_click", "1"),
        ])
        .await
        .assert_ok();

    let song = Song::query().first().await?.expect("song");
    assert_eq!(song.title, "Firm Foundation");
    assert_eq!(song.bpm, Some(86));
    let split = SongSplit::for_song(song.id).await?.expect("split");
    assert_eq!(split.source, format!("songs/{}/recording.mp3", song.id));
    assert!(split.add_click);
    disk.assert_exists(&split.source).await;
    Ok(())
}

#[laravel::test]
async fn splitting_adds_a_track_for_each_instrument_heard_and_a_click(app: Application) -> laravel::Result<()> {
    let disk = storage::fake(SONG_DISK)?;
    let processes = process::fake()
        .with("*demucs -n htdemucs_6s *", demucs)
        .with("afconvert -f m4af *", encode);
    let split = song_to_split(None).await?;

    separate::split(split.clone()).await?;

    processes.assert_ran_where(|process| process.command().contains("demucs -n htdemucs_6s -d cpu"));
    let split = SongSplit::for_song(split.song_id).await?.expect("split");
    assert_eq!(split.status, SPLIT, "{:?}", split.error);
    assert!(split.note.as_deref().unwrap_or_default().contains("No guitar"));
    disk.assert_missing(&split.source).await;

    let song = Song::find_or_fail(split.song_id).await?;
    let names: Vec<String> = song.stems().await?.into_iter().map(|track| track.name).collect();
    assert_eq!(names, ["Click", "Drums", "Bass", "Keys", "Vocals", "Other"]);
    let instruments: Vec<String> = song.stems().await?.into_iter().map(|track| track.instrument).collect();
    assert_eq!(instruments, ["click", "drums", "bass", "keys", "vocals", "other"]);
    assert_eq!(song.bpm, Some(90), "the tempo found for the click is saved");

    app.get(format!("/songs/{}", song.id))
        .acting_as(&leader().await?)
        .await
        .assert_inertia()
        .component("songs/Show")
        .equals("split.status", SPLIT)
        .equals("tracks.5.name", "Other");
    Ok(())
}

#[laravel::test]
async fn a_split_fails_with_a_clear_reason_when_demucs_is_missing(app: Application) -> laravel::Result<()> {
    let disk = storage::fake(SONG_DISK)?;
    let _processes = process::fake().with("*demucs *", process::result().failed_to_start(io::ErrorKind::NotFound));
    let split = song_to_split(Some(72)).await?;

    separate::split(split.clone()).await?;

    let split = SongSplit::for_song(split.song_id).await?.expect("split");
    assert_eq!(split.status, SPLIT_FAILED);
    assert!(split.error.unwrap_or_default().contains("Demucs isn't installed"));
    disk.assert_exists(&split.source).await;
    assert_eq!(Track::query().count().await?, 0);

    app.get("/songs")
        .acting_as(&leader().await?)
        .await
        .assert_inertia()
        .equals("songs.0.split.status", SPLIT_FAILED);
    Ok(())
}

#[laravel::test]
async fn a_server_without_demucs_refuses_a_split_and_adds_no_song(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    app.swap(Demucs { installed: false });
    let leader = leader().await?;

    app.get("/songs")
        .acting_as(&leader)
        .await
        .assert_inertia()
        .equals("splitsHere", false);
    app.post("/song-splits")
        .acting_as(&leader)
        .header("accept", "application/json")
        .attach(
            "recording",
            Attachment::from_data(b"ID3-mp3".to_vec(), "Firm Foundation.mp3"),
        )
        .form([("title", "Firm Foundation")])
        .await
        .assert_unprocessable()
        .assert_invalid_messages(&[("recording", SPLIT_ON_THE_MAC)]);

    assert_eq!(Song::query().count().await?, 0);
    assert_eq!(SongSplit::query().count().await?, 0);
    Ok(())
}

#[laravel::test]
async fn a_server_without_demucs_does_not_try_a_failed_split_again(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    let processes = process::fake();
    app.swap(Demucs { installed: false });
    let mut split = song_to_split(None).await?;
    update!(split { status: SPLIT_FAILED }).await?;
    let leader = leader().await?;

    app.get(format!("/songs/{}", split.song_id))
        .acting_as(&leader)
        .await
        .assert_inertia()
        .equals("splitsHere", false);
    app.put(format!("/songs/{}/split", split.song_id))
        .acting_as(&leader)
        .await
        .assert_redirect()
        .assert_session_has("error", SPLIT_ON_THE_MAC);

    let split = SongSplit::for_song(split.song_id).await?.expect("split");
    assert_eq!(split.status, SPLIT_FAILED);
    processes.assert_nothing_ran();
    Ok(())
}

#[laravel::test]
async fn members_cannot_split_songs(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    let member = musician().await?;

    app.post("/song-splits")
        .acting_as(&member)
        .attach("recording", Attachment::from_data(b"ID3-mp3".to_vec(), "Song.mp3"))
        .form([("title", "Song")])
        .await
        .assert_forbidden();
    assert_eq!(Song::query().count().await?, 0);
    Ok(())
}
