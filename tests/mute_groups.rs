use app::models::MuteGroup;
use laravel::testing::prelude::*;

mod support;
use serde_json::json;
use support::{band, leader, musician};

#[laravel::test]
async fn the_team_starts_with_the_usual_band_sections(app: Application) -> laravel::Result<()> {
    let groups = MuteGroup::of_team(band().await?.id).await?;
    let names: Vec<&str> = groups.iter().map(|group| group.name.as_str()).collect();
    assert_eq!(names, ["Rhythm", "Guitars", "Keys", "Vocals"]);
    assert_eq!(groups[0].instruments, json!(["drums", "percussion", "bass"]));

    let member = musician().await?;
    app.get("/songs")
        .acting_as(&member)
        .await
        .assert_ok()
        .assert_see("muteGroups")
        .assert_see("Rhythm");
    Ok(())
}

#[laravel::test]
async fn a_leader_arranges_the_mute_groups(app: Application) -> laravel::Result<()> {
    app.put("/mute-groups")
        .acting_as(&leader().await?)
        .json(json!({ "groups": [
            { "name": " Band ", "instruments": ["drums", "bass", "electric"] },
            { "name": "Cues", "instruments": ["click", "guide"] },
        ] }))
        .await
        .assert_redirect();

    let groups = MuteGroup::of_team(band().await?.id).await?;
    assert_eq!(groups.len(), 2);
    assert_eq!((groups[0].name.as_str(), groups[0].position), ("Band", 0));
    assert_eq!(groups[1].instruments, json!(["click", "guide"]));
    Ok(())
}

#[laravel::test]
async fn mute_groups_only_hold_known_instruments(app: Application) -> laravel::Result<()> {
    for groups in [
        json!([{ "name": "Horns", "instruments": ["trumpet"] }]),
        json!([{ "name": "Empty", "instruments": [] }]),
    ] {
        app.put("/mute-groups")
            .acting_as(&leader().await?)
            .header("accept", "application/json")
            .json(json!({ "groups": groups }))
            .await
            .assert_unprocessable();
    }
    assert_eq!(MuteGroup::of_team(band().await?.id).await?.len(), 4);
    Ok(())
}

#[laravel::test]
async fn members_cannot_change_the_mute_groups(app: Application) -> laravel::Result<()> {
    let member = musician().await?;
    app.put("/mute-groups")
        .acting_as(&member)
        .json(json!({ "groups": [] }))
        .await
        .assert_forbidden();
    Ok(())
}
