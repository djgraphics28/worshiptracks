use app::models::{Team, User};
use laravel::model::{create, update};
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;

mod support;
use support::{joins, leader, musician};

/// Gives `user` a passcode of their own, as if they had chosen it.
async fn with_passcode(mut user: User, passcode: &str) -> laravel::Result<User> {
    update!(user { password: passcode }).await?;
    Ok(user)
}

/// Gives `user` a temporary passcode from the team's admin, which they must replace.
async fn with_temporary_passcode(mut user: User, passcode: &str) -> laravel::Result<User> {
    update!(user {
        password: passcode,
        must_set_passcode: true,
    })
    .await?;
    Ok(user)
}

/// Signs in on the passcode form, as someone who tapped `user`'s name.
async fn sign_in(app: &Application, user: &User, passcode: &str) -> TestResponse {
    let id = user.id.to_string();
    app.post("/login/passcode")
        .form([("user_id", id.as_str()), ("passcode", passcode)])
        .await
}

#[laravel::test]
async fn the_sign_in_page_lists_the_team_by_name(app: Application) -> laravel::Result<()> {
    let owner = leader().await?;
    let member = musician().await?;

    app.get("/login")
        .await
        .assert_inertia()
        .component("auth/Login")
        .contains("people", json!({ "id": owner.id, "name": owner.name }))
        .contains("people", json!({ "id": member.id, "name": member.name }));

    Ok(())
}

#[laravel::test]
async fn members_sign_in_with_their_name_and_passcode(app: Application) -> laravel::Result<()> {
    let member = with_passcode(musician().await?, "246810").await?;

    sign_in(&app, &member, "135790")
        .await
        .assert_invalid(&["passcode"])
        .assert_guest();
    sign_in(&app, &member, "246810")
        .await
        .assert_redirect_to("/")
        .assert_authenticated_as(&member);

    Ok(())
}

#[laravel::test]
async fn a_temporary_passcode_leads_to_choosing_their_own(app: Application) -> laravel::Result<()> {
    let member = with_temporary_passcode(musician().await?, "123123123").await?;

    app.get("/live")
        .acting_as(&member)
        .header("accept", "text/html")
        .await
        .assert_redirect_to("/passcode")
        .assert_session_has("url.intended", "/live");
    app.get("/passcode")
        .acting_as(&member)
        .await
        .assert_inertia()
        .component("passcode/Edit")
        .equals("temporary", true);

    app.put("/passcode")
        .acting_as(&member)
        .form([("passcode", "123123123"), ("passcode_confirmation", "123123123")])
        .await
        .assert_invalid(&["passcode"]);
    app.put("/passcode")
        .acting_as(&member)
        .with_session(json!({ "url": { "intended": "/live" } }))
        .form([("passcode", "864209"), ("passcode_confirmation", "864209")])
        .await
        .assert_redirect_to("/live");

    let member = User::find_or_fail(member.id).await?;
    assert!(!member.must_set_passcode);
    app.get("/songs").acting_as(&member).await.assert_ok();
    sign_in(&app, &member, "123123123").await.assert_guest();
    sign_in(&app, &member, "864209").await.assert_authenticated_as(&member);

    Ok(())
}

#[laravel::test]
async fn a_passcode_is_six_to_twelve_numbers(app: Application) -> laravel::Result<()> {
    let member = with_temporary_passcode(musician().await?, "123123123").await?;

    for passcode in ["12345", "12345a", "1234567890123"] {
        app.put("/passcode")
            .acting_as(&member)
            .form([("passcode", passcode), ("passcode_confirmation", passcode)])
            .await
            .assert_invalid(&["passcode"]);
    }
    app.put("/passcode")
        .acting_as(&member)
        .form([("passcode", "246810"), ("passcode_confirmation", "246811")])
        .await
        .assert_invalid(&["passcode"]);

    Ok(())
}

#[laravel::test]
async fn changing_a_passcode_needs_the_current_one(app: Application) -> laravel::Result<()> {
    let member = with_passcode(musician().await?, "246810").await?;

    app.put("/passcode")
        .acting_as(&member)
        .form([("passcode", "975310"), ("passcode_confirmation", "975310")])
        .await
        .assert_invalid(&["current_passcode"]);
    app.put("/passcode")
        .acting_as(&member)
        .form([
            ("current_passcode", "246810"),
            ("passcode", "975310"),
            ("passcode_confirmation", "975310"),
        ])
        .await
        .assert_redirect_to("/");

    sign_in(&app, &member, "975310").await.assert_authenticated_as(&member);

    Ok(())
}

#[laravel::test]
async fn admins_give_someone_a_temporary_passcode(app: Application) -> laravel::Result<()> {
    let owner = leader().await?;
    let member = with_passcode(musician().await?, "246810").await?;
    let bandmate = musician().await?;
    let reset = format!("/team/members/{}/passcode", member.id);

    app.put(&reset)
        .acting_as(&bandmate)
        .form([("passcode", "555123")])
        .await
        .assert_forbidden();
    app.put(&reset)
        .acting_as(&owner)
        .form([("passcode", "55a123")])
        .await
        .assert_invalid(&["passcode"]);
    app.put(&reset)
        .acting_as(&owner)
        .form([("passcode", "555123")])
        .await
        .assert_redirect();

    assert!(User::find_or_fail(member.id).await?.must_set_passcode);
    sign_in(&app, &member, "246810").await.assert_guest();
    sign_in(&app, &member, "555123").await.assert_authenticated_as(&member);

    Ok(())
}

#[laravel::test]
async fn admins_cannot_take_over_the_owner_or_another_teams_people(app: Application) -> laravel::Result<()> {
    let owner = leader().await?;
    let admin = joins(create!(User::factory() {}).await?, "admin").await?;
    let mut runs_another_team = create!(User::factory() {}).await?;
    Team::start("Northside Worship", &mut runs_another_team).await?;
    let runs_another_team = joins(runs_another_team, "musician").await?;

    for person in [&owner, &runs_another_team] {
        app.put(format!("/team/members/{}/passcode", person.id))
            .acting_as(&admin)
            .form([("passcode", "555123")])
            .await
            .assert_redirect();
        assert!(!User::find_or_fail(person.id).await?.must_set_passcode);
        sign_in(&app, person, "555123").await.assert_guest();
    }

    Ok(())
}
