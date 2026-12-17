use app::models::{
    MuteGroup, SONG_DISK, Setlist, SetlistSong, Song, Team, TeamInvitation, TeamMember, TeamRole, User, audio_url,
};
use laravel::model::create;
use laravel::storage;
use laravel::testing::prelude::*;

mod support;
use support::{band, joins, leader, musician};

/// Another church, with its own owner, songs and setlists.
async fn northside() -> laravel::Result<Team> {
    let mut owner = create!(User::factory() { name: "Northside Owner" }).await?;
    Team::start("Northside Band", &mut owner).await
}

async fn role_of(user: &User, team: &Team) -> laravel::Result<TeamRole> {
    let member = TeamMember::query()
        .filter(TeamMember::team_id.eq(team.id) & TeamMember::user_id.eq(user.id))
        .first()
        .await?
        .expect("a member of the team");
    TeamRole::find_or_fail(member.team_role_id).await
}

#[laravel::test]
async fn signing_up_starts_a_team_for_the_church_or_band(app: Application) -> laravel::Result<()> {
    app.post("/register")
        .header("accept", "application/json")
        .json(json!({ "name": "Ana Cruz", "email": "ana@example.com", "password": "worship-time", "team_name": " " }))
        .await
        .assert_unprocessable();

    app.post("/register")
        .json(json!({
            "name": "Ana Cruz",
            "email": "Ana@Example.com",
            "password": "worship-time",
            "team_name": "Northside Band",
        }))
        .await
        .assert_redirect_to("/");

    let ana = User::query()
        .filter(User::email.eq("ana@example.com"))
        .first()
        .await?
        .expect("ana");
    let team = Team::query().first().await?.expect("the team");
    assert_eq!((team.name.as_str(), team.owner_id), ("Northside Band", ana.id));
    assert_eq!(ana.current_team_id, Some(team.id));
    assert!(role_of(&ana, &team).await?.is_owner());
    assert_eq!(team.roles().await?.len(), 5);
    assert_eq!(MuteGroup::of_team(team.id).await?.len(), 4);

    app.get("/")
        .acting_as(&ana)
        .await
        .assert_inertia()
        .component("Dashboard")
        .equals("team.name", "Northside Band")
        .equals("team.role", "Owner");
    Ok(())
}

#[laravel::test]
async fn an_invite_link_brings_someone_in_with_its_role(app: Application) -> laravel::Result<()> {
    let team = band().await?;
    let keys = team.role("leader").await?;
    app.post("/team/invitations")
        .acting_as(&leader().await?)
        .json(json!({ "team_role_id": keys.id, "note": "Sarah, keys" }))
        .await
        .assert_redirect();
    let invitation = TeamInvitation::query().first().await?.expect("the invitation");
    assert_eq!(invitation.note.as_deref(), Some("Sarah, keys"));

    app.get(format!("/invitations/{}", invitation.token))
        .await
        .assert_inertia()
        .component("invitations/Show")
        .equals("invitation.team", "Grace Worship")
        .equals("invitation.role", "Leader")
        .equals("invitation.open", true);

    app.post("/register")
        .json(json!({
            "name": "Sarah Lee",
            "email": "sarah@example.com",
            "password": "worship-time",
            "invite": invitation.token,
        }))
        .await
        .assert_redirect_to("/");
    let sarah = User::query()
        .filter(User::email.eq("sarah@example.com"))
        .first()
        .await?
        .expect("sarah");
    assert_eq!(role_of(&sarah, &team).await?.id, keys.id);
    assert_eq!(sarah.current_team_id, Some(team.id));
    assert_eq!(Team::query().count().await?, 1, "joining starts no team of their own");
    let invitation = TeamInvitation::find_or_fail(invitation.id).await?;
    assert_eq!(invitation.accepted_by, Some(sarah.id));

    app.post("/register")
        .header("accept", "application/json")
        .json(json!({
            "name": "Someone Else",
            "email": "else@example.com",
            "password": "worship-time",
            "invite": invitation.token,
        }))
        .await
        .assert_unprocessable();
    Ok(())
}

#[laravel::test]
async fn people_in_several_teams_accept_invites_and_switch(app: Application) -> laravel::Result<()> {
    let ours = band().await?;
    let leader = leader().await?;
    let theirs = northside().await?;
    let invitation = create!(TeamInvitation {
        team_id: theirs.id,
        team_role_id: theirs.role("musician").await?.id,
        token: "join-northside",
        expires_at: laravel::time::Timestamp::now() + laravel::time::ToSpan::hours(7 * 24),
    })
    .await?;

    app.put(format!("/invitations/{}", invitation.token))
        .acting_as(&leader)
        .await
        .assert_redirect_to("/");
    let leader = User::find_or_fail(leader.id).await?;
    assert_eq!(leader.current_team_id, Some(theirs.id));
    assert_eq!(role_of(&leader, &theirs).await?.name, "Musician");
    app.get("/")
        .acting_as(&leader)
        .await
        .assert_inertia()
        .equals("team.name", "Northside Band")
        .equals("teams.1.name", "Northside Band");

    app.put("/current-team")
        .acting_as(&leader)
        .json(json!({ "team_id": ours.id }))
        .await
        .assert_redirect_to("/");
    assert_eq!(User::find_or_fail(leader.id).await?.current_team_id, Some(ours.id));

    let stranger = create!(User::factory() {}).await?;
    app.put("/current-team")
        .acting_as(&stranger)
        .json(json!({ "team_id": ours.id }))
        .await
        .assert_not_found();
    Ok(())
}

#[laravel::test]
async fn teams_only_see_their_own_songs_and_setlists(app: Application) -> laravel::Result<()> {
    let ours = band().await?;
    let leader = leader().await?;
    create!(Song::factory() { team_id: ours.id, title: "Way Maker" }).await?;
    let theirs = northside().await?;
    let other = create!(Song::factory() { team_id: theirs.id, title: "Northside Anthem" }).await?;
    let setlist = create!(Setlist {
        team_id: theirs.id,
        title: "Their Sunday",
        service_on: laravel::time::today(),
        covered_instruments: json!([]),
    })
    .await?;

    app.get("/songs")
        .acting_as(&leader)
        .await
        .assert_inertia()
        .equals("songs.0.title", "Way Maker")
        .missing("songs.1");
    app.get(format!("/songs/{}", other.id))
        .acting_as(&leader)
        .await
        .assert_not_found();
    app.get(format!("/songs/{}/edit", other.id))
        .acting_as(&leader)
        .await
        .assert_not_found();
    app.delete(format!("/songs/{}", other.id))
        .acting_as(&leader)
        .await
        .assert_not_found();
    app.get(format!("/setlists/{}", setlist.id))
        .acting_as(&leader)
        .await
        .assert_not_found();

    app.post("/setlists")
        .acting_as(&leader)
        .json(json!({ "title": "Our Sunday", "service_on": "2026-12-20" }))
        .await
        .assert_redirect();
    let ours_setlist = Setlist::query()
        .filter(Setlist::team_id.eq(ours.id))
        .first()
        .await?
        .expect("setlist");
    app.put(format!("/setlists/{}/songs", ours_setlist.id))
        .acting_as(&leader)
        .json(json!({ "songs": [{ "id": other.id, "semitones": 0, "tempo": 1000 }] }))
        .await
        .assert_redirect();
    assert_eq!(
        SetlistSong::query().count().await?,
        0,
        "another team's song can't be added"
    );
    Ok(())
}

#[laravel::test]
async fn only_the_songs_team_can_play_its_audio(app: Application) -> laravel::Result<()> {
    let disk = storage::fake(SONG_DISK)?;
    let ours = create!(Song::factory() { team_id: band().await?.id }).await?;
    let our_stem = format!("songs/{}/drums.m4a", ours.id);
    disk.put(&our_stem, b"drum stem".to_vec()).await?;
    let theirs = northside().await?;
    let their_song = create!(Song::factory() { team_id: theirs.id }).await?;
    let their_stem = format!("songs/{}/drums.m4a", their_song.id);
    disk.put(&their_stem, b"their drums".to_vec()).await?;
    let drummer = musician().await?;
    let mut stranger = create!(User::factory() { name: "Northside Drummer" }).await?;
    theirs.add(&mut stranger, &theirs.role("musician").await?).await?;

    app.get(audio_url(&our_stem))
        .acting_as(&drummer)
        .await
        .assert_ok()
        .assert_see("drum stem");
    app.get(audio_url(&our_stem))
        .acting_as(&drummer)
        .header("range", "bytes=5-8")
        .await
        .assert_status(206)
        .assert_header("content-range", "bytes 5-8/9");
    app.get(audio_url(&their_stem)).acting_as(&stranger).await.assert_ok();

    app.get(audio_url(&their_stem))
        .acting_as(&drummer)
        .await
        .assert_not_found();
    app.get(audio_url(&our_stem))
        .acting_as(&stranger)
        .await
        .assert_not_found();
    let through_our_song = format!("/audio/songs/{}/..%2F{}%2Fdrums.m4a", ours.id, their_song.id);
    app.get(through_our_song).acting_as(&drummer).await.assert_not_found();
    app.get(audio_url(&our_stem)).await.assert_redirect_to("/login");

    Ok(())
}

#[laravel::test]
async fn roles_decide_what_people_can_change(app: Application) -> laravel::Result<()> {
    let team = band().await?;
    let leader = leader().await?;
    let song = create!(Song::factory() { team_id: team.id }).await?;
    let viewer = joins(create!(User::factory() {}).await?, "viewer").await?;

    app.get("/songs").acting_as(&viewer).await.assert_ok();
    app.get("/studio").acting_as(&viewer).await.assert_forbidden();
    app.post(format!("/songs/{}/versions", song.id))
        .acting_as(&viewer)
        .await
        .assert_forbidden();

    let player = musician().await?;
    let musicians = team.role("musician").await?;
    app.post("/setlists")
        .acting_as(&player)
        .json(json!({ "title": "Sunday", "service_on": "2026-12-20" }))
        .await
        .assert_forbidden();
    app.put(format!("/team/roles/{}", musicians.id))
        .acting_as(&leader)
        .json(json!({ "name": "Musician", "permissions": ["record", "manage_setlists"] }))
        .await
        .assert_redirect();
    app.post("/setlists")
        .acting_as(&player)
        .json(json!({ "title": "Sunday", "service_on": "2026-12-20" }))
        .await
        .assert_redirect();

    let owners = team.role("owner").await?;
    app.put(format!("/team/roles/{}", owners.id))
        .acting_as(&leader)
        .header("accept", "application/json")
        .json(json!({ "name": "Boss", "permissions": [] }))
        .await
        .assert_unprocessable();
    let admin = joins(create!(User::factory() {}).await?, "admin").await?;
    app.put(format!("/team/roles/{}", team.role("admin").await?.id))
        .acting_as(&admin)
        .header("accept", "application/json")
        .json(json!({ "name": "Admin", "permissions": ["record"] }))
        .await
        .assert_unprocessable();

    app.post("/team/roles")
        .acting_as(&leader)
        .json(json!({ "name": "Sound Tech", "permissions": ["manage_setlists", "fly"] }))
        .await
        .assert_redirect();
    let sound = TeamRole::query()
        .filter(TeamRole::name.eq("Sound Tech"))
        .first()
        .await?
        .expect("role");
    assert_eq!(sound.permissions, json!(["manage_setlists"]));
    app.delete(format!("/team/roles/{}", musicians.id))
        .acting_as(&leader)
        .await
        .assert_redirect();
    assert!(
        TeamRole::find(musicians.id).await?.is_some(),
        "a role someone has stays"
    );
    app.delete(format!("/team/roles/{}", sound.id))
        .acting_as(&leader)
        .await
        .assert_redirect();
    assert!(TeamRole::find(sound.id).await?.is_none());
    Ok(())
}

#[laravel::test]
async fn the_team_page_changes_roles_and_removes_people(app: Application) -> laravel::Result<()> {
    let team = band().await?;
    let leader = leader().await?;
    let player = musician().await?;

    app.get("/team")
        .acting_as(&leader)
        .await
        .assert_inertia()
        .component("team/Show")
        .has("members.1")
        .equals("roles.0.isOwner", true);
    app.get("/team").acting_as(&player).await.assert_forbidden();

    let leaders = team.role("leader").await?;
    app.put(format!("/team/members/{}", player.id))
        .acting_as(&leader)
        .json(json!({ "team_role_id": leaders.id, "instrument": "keys" }))
        .await
        .assert_redirect();
    assert_eq!(role_of(&player, &team).await?.id, leaders.id);
    assert_eq!(User::find_or_fail(player.id).await?.instrument.as_deref(), Some("keys"));

    app.put(format!("/team/members/{}", player.id))
        .acting_as(&leader)
        .header("accept", "application/json")
        .json(json!({ "team_role_id": team.role("owner").await?.id }))
        .await
        .assert_unprocessable();
    app.delete(format!("/team/members/{}", leader.id))
        .acting_as(&leader)
        .await
        .assert_redirect();
    assert_eq!(TeamMember::query().count().await?, 2, "the owner stays");

    app.delete(format!("/team/members/{}", player.id))
        .acting_as(&leader)
        .await
        .assert_redirect();
    assert_eq!(TeamMember::query().count().await?, 1);
    app.get("/songs")
        .acting_as(&player)
        .await
        .assert_redirect_to("/teams/create");

    app.post("/teams")
        .acting_as(&player)
        .json(json!({ "name": "Player's Trio" }))
        .await
        .assert_redirect_to("/");
    app.get("/songs").acting_as(&player).await.assert_ok();
    Ok(())
}

#[laravel::test]
async fn deleting_songs_is_a_permission_of_its_own(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(SONG_DISK)?;
    let team = band().await?;
    let leader = leader().await?;
    let volunteer = musician().await?;
    let musicians = team.role("musician").await?;
    let song = create!(Song::factory() { team_id: team.id, title: "Way Maker" }).await?;

    app.put(format!("/team/roles/{}", musicians.id))
        .acting_as(&leader)
        .json(json!({ "name": "Musician", "permissions": ["record", "manage_songs"] }))
        .await
        .assert_redirect();
    app.get(format!("/songs/{}/edit", song.id))
        .acting_as(&volunteer)
        .await
        .assert_inertia()
        .equals("canDelete", false);
    app.get("/songs")
        .acting_as(&volunteer)
        .await
        .assert_inertia()
        .equals("deletable", json!([]));
    app.delete(format!("/songs/{}", song.id))
        .acting_as(&volunteer)
        .await
        .assert_forbidden();
    assert!(Song::find(song.id).await?.is_some());

    app.put(format!("/team/roles/{}", musicians.id))
        .acting_as(&leader)
        .json(json!({ "name": "Musician", "permissions": ["record", "delete_songs"] }))
        .await
        .assert_redirect();
    app.get(format!("/songs/{}", song.id))
        .acting_as(&volunteer)
        .await
        .assert_inertia()
        .equals("canManage", false)
        .equals("canDelete", true);
    app.delete(format!("/songs/{}", song.id))
        .acting_as(&volunteer)
        .await
        .assert_redirect_to("/songs");
    assert!(Song::find(song.id).await?.is_none());

    app.get("/team")
        .acting_as(&leader)
        .await
        .assert_inertia()
        .equals("permissions.1.key", "delete_songs");
    Ok(())
}
