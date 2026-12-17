use app::models::{SONG_DISK, Song};
use laravel::config::filesystems::DiskConfig;
use laravel::model::create;
use laravel::testing::prelude::*;
use laravel::{process, storage};
use serde_json::Value;

mod support;
use support::{band, leader};

/// The bucket Laravel Cloud describes when one is attached to the environment as `songs`.
const SONGS_BUCKET: &str = r#"[{"disk":"songs","bucket":"worshiptracks-songs","endpoint":"https://account.r2.cloudflarestorage.com","access_key_id":"key","access_key_secret":"secret","url":null,"is_default":false}]"#;

fn on_laravel_cloud() -> Application {
    app::testing::configure()
        .with_env("LARAVEL_CLOUD", "1")
        .with_env("LARAVEL_CLOUD_DISK_CONFIG", SONGS_BUCKET)
        .create()
}

fn on_laravel_cloud_without_a_bucket() -> Application {
    app::testing::configure().with_env("LARAVEL_CLOUD", "1").create()
}

#[laravel::test]
async fn song_audio_stays_in_the_apps_own_storage_folder(app: Application) {
    let DiskConfig::Local(songs) = &app.config().filesystems.disks[SONG_DISK] else {
        panic!("songs are kept in a folder on this computer");
    };
    assert_eq!(songs.root, std::path::Path::new("storage/app/private"));
}

#[laravel::test(app = on_laravel_cloud)]
async fn on_laravel_cloud_song_audio_goes_to_the_songs_bucket(app: Application) {
    let DiskConfig::LaravelCloud(songs) = &app.config().filesystems.disks[SONG_DISK] else {
        panic!("songs are kept in the bucket attached as `songs`");
    };
    assert_eq!(songs.bucket, "worshiptracks-songs");
}

#[laravel::test(app = on_laravel_cloud_without_a_bucket)]
async fn on_laravel_cloud_songs_never_land_in_the_container(_app: Application) {
    assert!(storage::disk(SONG_DISK).is_err());
}

#[laravel::test(app = on_laravel_cloud)]
async fn on_laravel_cloud_phones_get_a_wav_as_it_is_without_trying_to_convert_it(
    app: Application,
) -> laravel::Result<()> {
    let disk = storage::fake(SONG_DISK)?;
    let processes = process::fake();
    let song = create!(Song::factory() { team_id: band().await?.id }).await?;
    let guide = format!("songs/{}/guide.wav", song.id);
    disk.put(&guide, b"RIFF-guide".to_vec()).await?;

    let download = app
        .get(format!("/live/audio/{guide}"))
        .acting_as(&leader().await?)
        .await;

    download.assert_ok();
    assert_eq!(download.text(), "RIFF-guide");
    processes.assert_nothing_ran();
    Ok(())
}

#[laravel::test]
async fn only_the_teams_own_browsers_may_keep_its_song_audio(app: Application) -> laravel::Result<()> {
    let disk = storage::fake(SONG_DISK)?;
    let song = create!(Song::factory() { team_id: band().await?.id }).await?;
    let drums = format!("songs/{}/drums.m4a", song.id);
    disk.put(&drums, b"m4a-drums".to_vec()).await?;

    for address in [format!("/audio/{drums}"), format!("/live/audio/{drums}")] {
        app.get(address)
            .acting_as(&leader().await?)
            .await
            .assert_ok()
            .assert_header("cache-control", "private");
    }
    Ok(())
}

#[laravel::test]
async fn only_herd_on_this_computer_may_say_a_request_came_over_https(app: Application) {
    app.get("http://localhost:8000/songs")
        .with_ip([127, 0, 0, 1])
        .header("X-Forwarded-Proto", "https")
        .await
        .assert_redirect_to("https://localhost:8000/login");
    app.get("http://localhost:8000/songs")
        .with_ip([10, 0, 10, 117])
        .header("X-Forwarded-Proto", "https")
        .await
        .assert_redirect_to("http://localhost:8000/login");
}

#[laravel::test(app = on_laravel_cloud)]
async fn on_laravel_cloud_its_load_balancer_says_a_request_came_over_https(app: Application) {
    app.get("http://localhost:8000/songs")
        .with_ip([10, 42, 0, 9])
        .header("X-Forwarded-Proto", "https")
        .await
        .assert_redirect_to("https://localhost:8000/login");
}

#[laravel::test(app = on_laravel_cloud)]
async fn on_laravel_cloud_phones_join_at_the_apps_own_address(app: Application) -> laravel::Result<()> {
    app.get("/live")
        .acting_as(&leader().await?)
        .await
        .assert_inertia()
        .equals("canLead", true)
        .equals("lanAddress", Value::Null);

    Ok(())
}
