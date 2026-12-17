use laravel::auth::Authenticate;
use laravel::http::middleware::{CacheHeaders, LimitUploads, Throttle};
use laravel::prelude::*;

use crate::http::handlers::auth::{passcode_session, registration, session};
use crate::http::handlers::{
    audio, current_team, dashboard, invitations, library_exports, live, live_audio, live_events, live_listeners,
    live_mixes, live_signals, mute_groups, passcode, setlist_exports, setlist_players, setlist_prints, setlist_songs,
    setlists, song_charts, song_clicks, song_exports, song_import_previews, song_imports, song_keys, song_mixdowns,
    song_mixes, song_recordings, song_sections, song_splits, song_versions, songs, studio, studio_songs, team,
    team_invitations, team_member_passcodes, team_members, team_roles, teams, tracks,
};
use crate::http::middleware::{
    delete_song, guest, in_team, manage_setlists, manage_song, manage_songs, manage_team, own_passcode, record,
    setlist_in_team, song_in_team,
};

pub fn routes(route: &mut Router) {
    route.middleware(guest).group(|route| {
        route.get("/login", session::create);
        route
            .post("/login", session::store)
            .middleware(Throttle::per_minute(10).bucket("login"));
        route
            .post("/login/passcode", passcode_session::store)
            .middleware(Throttle::per_minute(10).bucket("login"));
        route.get("/register", registration::create);
        route
            .post("/register", registration::store)
            .middleware(Throttle::per_minute(5).bucket("register"));
    });

    // Invite links open for guests too, who sign up or sign in to accept them.
    route.get("/invitations/{team_invitation:token}", invitations::show);

    route.middleware(Authenticate).group(|route| {
        route.post("/logout", session::destroy);
        route.get("/passcode", passcode::edit);
        route.put("/passcode", passcode::update);

        route.middleware(own_passcode).group(|route| {
            route.put("/invitations/{team_invitation:token}", invitations::update);
            route.get("/teams/create", teams::create);
            route.post("/teams", teams::store);
            route.put("/current-team", current_team::update);

            route.middleware(in_team).group(team_routes);
        });
    });

    route.fallback(async || laravel::abort(404));
}

/// Everything inside the signed-in user's current team. A song or setlist from another team is
/// not found.
fn team_routes(route: &mut Router) {
    route.get("/", dashboard::show);
    // Only the team may hear its songs, so a cache in front of the app, like Laravel Cloud's edge,
    // must not keep them.
    route
        .get("/audio/{*path}", audio::show)
        .middleware(CacheHeaders::new().private());
    route
        .get("/live/audio/{*path}", live_audio::show)
        .middleware(CacheHeaders::new().private());
    route.get("/songs", songs::index);
    route.get("/setlists", setlists::index);
    route.get("/live", live::show);
    route.get("/live/events", live_events::show);
    route.put("/live/mix", live_mixes::update);
    route.put("/live/listener", live_listeners::update);
    route.get("/live/signals", live_signals::show);
    route.post("/live/signals", live_signals::store);
    route.put("/live", live::update).middleware(manage_setlists);
    route.delete("/live", live::destroy).middleware(manage_setlists);

    route.middleware(song_in_team).group(|route| {
        route.get("/songs/{song}", songs::show);
        route
            .post("/songs/{song}/mixdowns", song_mixdowns::store)
            .middleware(LimitUploads::megabytes(510));
        route
            .post("/songs/{song}/versions", song_versions::store)
            .middleware(record);

        // Those who manage songs, or the member whose own song or version this is.
        route.middleware(manage_song).group(|route| {
            route.get("/studio/{song}", studio::show);
            route.get("/songs/{song}/export", song_exports::show);
            route.get("/songs/{song}/edit", songs::edit);
            route.put("/songs/{song}", songs::update);
            route
                .post("/songs/{song}/tracks", tracks::store)
                .middleware(LimitUploads::megabytes(310));
            route
                .post("/songs/{song}/recordings", song_recordings::store)
                .middleware(LimitUploads::megabytes(1010));
            route.post("/songs/{song}/click", song_clicks::store);
            route.put("/songs/{song}/tracks/{track}", tracks::update);
            route.delete("/songs/{song}/tracks/{track}", tracks::destroy);
            route.put("/songs/{song}/sections", song_sections::update);
            route.put("/songs/{song}/chart", song_charts::update);
            route.put("/songs/{song}/mix", song_mixes::update);
            route.post("/songs/{song}/keys", song_keys::store);
            route.delete("/songs/{song}/keys/{song_key}", song_keys::destroy);
        });

        route
            .put("/songs/{song}/split", song_splits::update)
            .middleware(manage_songs);
        route.delete("/songs/{song}", songs::destroy).middleware(delete_song);
    });

    route.middleware(setlist_in_team).group(|route| {
        route.get("/setlists/{setlist}", setlists::show);
        route.get("/setlists/{setlist}/play", setlist_players::show);
        route.get("/setlists/{setlist}/print", setlist_prints::show);

        route.middleware(manage_setlists).group(|route| {
            route.get("/setlists/{setlist}/export", setlist_exports::show);
            route.put("/setlists/{setlist}", setlists::update);
            route.delete("/setlists/{setlist}", setlists::destroy);
            route.put("/setlists/{setlist}/songs", setlist_songs::update);
        });
    });

    route.middleware(record).group(|route| {
        route.get("/studio", studio::index);
        route.post("/studio/songs", studio_songs::store);
    });

    route.middleware(manage_songs).group(|route| {
        route.post("/songs", songs::store);
        route.post("/song-import-previews", song_import_previews::store);
        route.get("/library-export", library_exports::show);
        route
            .post("/song-imports", song_imports::store)
            .middleware(LimitUploads::megabytes(3010));
        route
            .post("/song-splits", song_splits::store)
            .middleware(LimitUploads::megabytes(310));
        route.put("/mute-groups", mute_groups::update);
    });

    route.post("/setlists", setlists::store).middleware(manage_setlists);

    route.middleware(manage_team).group(|route| {
        route.get("/team", team::show);
        route.put("/team", team::update);
        route.put("/team/members/{user}", team_members::update);
        route.delete("/team/members/{user}", team_members::destroy);
        route.put("/team/members/{user}/passcode", team_member_passcodes::update);
        route.post("/team/roles", team_roles::store);
        route.put("/team/roles/{team_role}", team_roles::update);
        route.delete("/team/roles/{team_role}", team_roles::destroy);
        route.post("/team/invitations", team_invitations::store);
        route.delete("/team/invitations/{team_invitation}", team_invitations::destroy);
    });
}
