use app::models::{LiveSignal, Song, Team, User};
use laravel::model::create;
use laravel::testing::prelude::*;
use laravel::time::Timestamp;
use serde_json::json;

mod support;
use support::{band, leader, musician};

#[laravel::test]
async fn a_phone_reaches_the_device_leading(app: Application) -> laravel::Result<()> {
    let team = band().await?;

    app.post("/live/signals")
        .acting_as(&musician().await?)
        .json(json!({ "from": "drummer-phone", "to": "leader-mac", "data": { "type": "hello" } }))
        .await
        .assert_no_content();

    let waiting = LiveSignal::waiting_for(team.id, "leader-mac", 0).await?;
    assert_eq!(waiting.len(), 1);
    assert_eq!(waiting[0].sender, "drummer-phone");
    assert_eq!(waiting[0].body, json!({ "type": "hello" }));
    assert!(LiveSignal::waiting_for(team.id, "bass-phone", 0).await?.is_empty());

    Ok(())
}

#[laravel::test]
async fn the_leader_reaches_every_phone_but_not_itself(app: Application) -> laravel::Result<()> {
    let team = band().await?;

    app.post("/live/signals")
        .acting_as(&leader().await?)
        .json(json!({ "from": "leader-mac", "to": "*", "data": { "type": "ready" } }))
        .await
        .assert_no_content();

    assert_eq!(LiveSignal::waiting_for(team.id, "drummer-phone", 0).await?.len(), 1);
    assert_eq!(LiveSignal::waiting_for(team.id, "bass-phone", 0).await?.len(), 1);
    assert!(LiveSignal::waiting_for(team.id, "leader-mac", 0).await?.is_empty());

    let latest = LiveSignal::latest(team.id).await?;
    assert!(
        LiveSignal::waiting_for(team.id, "drummer-phone", latest)
            .await?
            .is_empty()
    );

    Ok(())
}

#[laravel::test]
async fn only_the_leader_speaks_for_the_device_leading_live(app: Application) -> laravel::Result<()> {
    let song = create!(Song::factory() { team_id: band().await?.id }).await?;
    let leader = leader().await?;
    let drummer = musician().await?;
    app.put("/live")
        .acting_as(&leader)
        .json(json!({
            "device": "leader-mac",
            "song_id": song.id,
            "semitones": 0,
            "tempo": 1000,
            "playing": false,
            "position": 0,
            "starts_at": 0,
        }))
        .await
        .assert_ok();
    let ready = json!({ "from": "leader-mac", "to": "*", "data": { "type": "ready" } });

    app.post("/live/signals")
        .acting_as(&drummer)
        .json(ready.clone())
        .await
        .assert_forbidden();
    app.get("/live/signals?peer=leader-mac")
        .acting_as(&drummer)
        .await
        .assert_forbidden();
    app.post("/live/signals")
        .acting_as(&leader)
        .json(ready)
        .await
        .assert_no_content();

    Ok(())
}

#[laravel::test]
async fn talkback_messages_are_checked(app: Application) -> laravel::Result<()> {
    let drummer = musician().await?;

    for message in [
        json!({ "to": "leader-mac", "data": { "type": "hello" } }),
        json!({ "from": "*", "to": "leader-mac", "data": { "type": "hello" } }),
        json!({ "from": "drummer-phone", "to": "leader-mac", "data": "hello" }),
        json!({ "from": "drummer-phone", "to": "leader-mac", "data": { "sdp": "a".repeat(20_000) } }),
    ] {
        app.post("/live/signals")
            .acting_as(&drummer)
            .json(message)
            .await
            .assert_unprocessable();
    }
    app.get("/live/signals").acting_as(&drummer).await.assert_bad_request();
    app.get("/live/signals?peer=*")
        .acting_as(&drummer)
        .await
        .assert_bad_request();
    assert_eq!(LiveSignal::query().count().await?, 0);

    Ok(())
}

#[laravel::test]
async fn another_band_never_hears_our_talkback(app: Application) -> laravel::Result<()> {
    let team = band().await?;
    let mut owner = create!(User::factory() { name: "Northside Owner" }).await?;
    let northside = Team::start("Northside Band", &mut owner).await?;

    app.post("/live/signals")
        .acting_as(&owner)
        .json(json!({ "from": "northside-mac", "to": "*", "data": { "type": "ready" } }))
        .await
        .assert_no_content();

    assert!(LiveSignal::waiting_for(team.id, "drummer-phone", 0).await?.is_empty());
    assert_eq!(LiveSignal::waiting_for(northside.id, "their-phone", 0).await?.len(), 1);

    Ok(())
}

#[laravel::test]
async fn talkback_messages_are_kept_a_minute(app: Application) -> laravel::Result<()> {
    create!(LiveSignal {
        team_id: band().await?.id,
        sender: "leader-mac",
        recipient: "*",
        body: json!({ "type": "ready" }),
        created_at: Timestamp::now() - 120.seconds(),
    })
    .await?;

    app.post("/live/signals")
        .acting_as(&musician().await?)
        .json(json!({ "from": "drummer-phone", "to": "leader-mac", "data": { "type": "hello" } }))
        .await
        .assert_no_content();

    let senders: Vec<String> = LiveSignal::query()
        .get()
        .await?
        .into_iter()
        .map(|signal| signal.sender)
        .collect();
    assert_eq!(senders, ["drummer-phone"]);

    Ok(())
}
