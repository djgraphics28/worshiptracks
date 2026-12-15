use app::models::{ADMIN, Setlist, SetlistSong, Song, Track, User};
use laravel::http::client::Attachment;
use laravel::model::create;
use laravel::storage;
use laravel::testing::prelude::*;

async fn leader() -> laravel::Result<User> {
    create!(User::factory() { role: ADMIN }).await
}

async fn member() -> laravel::Result<User> {
    create!(User::factory() {}).await
}

fn tiny_wav() -> Vec<u8> {
    let samples = vec![0u8; 2000];
    let mut bytes = Vec::new();
    bytes.extend_from_slice(b"RIFF");
    bytes.extend_from_slice(&(36 + samples.len() as u32).to_le_bytes());
    bytes.extend_from_slice(b"WAVEfmt ");
    bytes.extend_from_slice(&16u32.to_le_bytes());
    bytes.extend_from_slice(&1u16.to_le_bytes());
    bytes.extend_from_slice(&1u16.to_le_bytes());
    bytes.extend_from_slice(&22_050u32.to_le_bytes());
    bytes.extend_from_slice(&44_100u32.to_le_bytes());
    bytes.extend_from_slice(&2u16.to_le_bytes());
    bytes.extend_from_slice(&16u16.to_le_bytes());
    bytes.extend_from_slice(b"data");
    bytes.extend_from_slice(&(samples.len() as u32).to_le_bytes());
    bytes.extend_from_slice(&samples);
    bytes
}

#[laravel::test]
async fn guests_are_sent_to_sign_in(app: Application) {
    app.get("/songs").await.assert_redirect_to("/login");
}

#[laravel::test]
async fn members_can_open_the_library_but_not_change_it(app: Application) -> laravel::Result<()> {
    let user = member().await?;

    app.get("/songs").acting_as(&user).await.assert_ok();
    app.post("/songs")
        .acting_as(&user)
        .json(json!({ "title": "Nope" }))
        .await
        .assert_forbidden();
    app.get("/team").acting_as(&user).await.assert_forbidden();

    Ok(())
}

#[laravel::test]
async fn a_leader_adds_a_song_and_uploads_a_stem(app: Application) -> laravel::Result<()> {
    let disk = storage::fake("public")?;
    let user = leader().await?;

    app.post("/songs")
        .acting_as(&user)
        .json(json!({ "title": "Amazing Grace", "song_key": "G", "bpm": 72, "color": "amber" }))
        .await
        .assert_redirect();
    let song = Song::query().first().await?.expect("song");
    assert_eq!(song.title, "Amazing Grace");

    app.post(format!("/songs/{}/tracks", song.id))
        .acting_as(&user)
        .attach("file", Attachment::from_data(tiny_wav(), "02_Drums.wav"))
        .await
        .assert_redirect();

    let track = Track::query().first().await?.expect("track");
    assert_eq!(track.instrument, "drums");
    assert_eq!(track.name, "02 Drums");
    assert!(track.url.starts_with("/storage/songs/"));
    disk.assert_exists(&track.path).await;

    app.get(format!("/songs/{}", song.id))
        .acting_as(&user)
        .await
        .assert_inertia()
        .component("songs/Show")
        .equals("tracks.0.instrument", "drums");

    Ok(())
}

/// The first page of an Ogg Vorbis file: enough for the server to recognise the format.
fn tiny_ogg() -> Vec<u8> {
    let mut identification = vec![1u8];
    identification.extend_from_slice(b"vorbis");
    identification.extend_from_slice(&0u32.to_le_bytes());
    identification.push(2);
    identification.extend_from_slice(&44_100u32.to_le_bytes());
    identification.extend_from_slice(&[0; 12]);
    identification.extend_from_slice(&[0xb8, 1]);

    let mut bytes = b"OggS".to_vec();
    bytes.extend_from_slice(&[0, 2]);
    bytes.extend_from_slice(&[0; 8]);
    bytes.extend_from_slice(&1u32.to_le_bytes());
    bytes.extend_from_slice(&[0; 8]);
    bytes.push(1);
    bytes.push(identification.len() as u8);
    bytes.extend_from_slice(&identification);
    bytes
}

#[laravel::test]
async fn ogg_stems_from_a_multitrack_download_upload(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake("public")?;
    let user = leader().await?;
    let song = create!(Song::factory() {}).await?;

    for file in ["AG 1.ogg", "Click Track.ogg", "Lap Steel.ogg"] {
        app.post(format!("/songs/{}/tracks", song.id))
            .acting_as(&user)
            .attach("file", Attachment::from_data(tiny_ogg(), file))
            .await
            .assert_redirect();
    }

    let instruments: Vec<String> = Track::query()
        .order_by(Track::position)
        .get()
        .await?
        .into_iter()
        .map(|track| track.instrument)
        .collect();
    assert_eq!(instruments, ["acoustic", "click", "electric"]);

    Ok(())
}

#[laravel::test]
async fn a_setlist_remembers_which_parts_the_tracks_cover(app: Application) -> laravel::Result<()> {
    let user = leader().await?;
    let song = create!(Song::factory() {}).await?;

    app.post("/setlists")
        .acting_as(&user)
        .json(json!({ "title": "Sunday", "service_on": "2026-12-20" }))
        .await
        .assert_redirect();
    let setlist = Setlist::query().first().await?.expect("setlist");

    app.put(format!("/setlists/{}", setlist.id))
        .acting_as(&user)
        .json(json!({
            "title": "Sunday Worship",
            "service_on": "2026-12-20",
            "covered_instruments": ["drums", "not-an-instrument", "bass"],
        }))
        .await
        .assert_redirect();
    app.put(format!("/setlists/{}/songs", setlist.id))
        .acting_as(&user)
        .json(json!({ "songs": [
            { "id": song.id, "semitones": 0, "tempo": 1000 },
            { "id": 99999, "semitones": 0, "tempo": 1000 },
        ] }))
        .await
        .assert_redirect();

    let setlist = Setlist::find(setlist.id).await?.expect("setlist");
    assert_eq!(setlist.covered(), vec!["drums".to_owned(), "bass".to_owned()]);
    assert_eq!(SetlistSong::query().count().await?, 1);

    app.get(format!("/setlists/{}/play", setlist.id))
        .acting_as(&member().await?)
        .await
        .assert_inertia()
        .component("setlists/Play")
        .equals("songs.0.song.title", song.title.as_str());

    Ok(())
}

#[laravel::test]
async fn section_markers_are_saved_in_time_order(app: Application) -> laravel::Result<()> {
    let user = leader().await?;
    let song = create!(Song::factory() {}).await?;

    app.put(format!("/songs/{}/sections", song.id))
        .acting_as(&user)
        .json(json!({ "sections": [{ "name": "Chorus", "time": 40.123 }, { "name": "Intro", "time": 0 }] }))
        .await
        .assert_redirect();

    let song = Song::find(song.id).await?.expect("song");
    assert_eq!(
        song.sections,
        json!([{ "name": "Intro", "time": 0.0 }, { "name": "Chorus", "time": 40.12 }])
    );

    Ok(())
}
