use laravel::auth::Authenticate;
use laravel::http::middleware::{LimitUploads, Throttle};
use laravel::prelude::*;

use crate::http::handlers::auth::session;
use crate::http::handlers::{
    dashboard, setlist_players, setlist_songs, setlists, song_import_previews, song_imports, song_keys, song_mixes,
    song_sections, songs, team, tracks,
};
use crate::http::middleware::{admin, guest};

pub fn routes(route: &mut Router) {
    route.middleware(guest).group(|route| {
        route.get("/login", session::create);
        route
            .post("/login", session::store)
            .middleware(Throttle::per_minute(10).bucket("login"));
    });

    route.middleware(Authenticate).group(|route| {
        route.post("/logout", session::destroy);
        route.get("/", dashboard::show);

        route.get("/songs", songs::index);
        route.get("/songs/{song}", songs::show);
        route.get("/setlists", setlists::index);
        route.get("/setlists/{setlist}", setlists::show);
        route.get("/setlists/{setlist}/play", setlist_players::show);

        route.middleware(admin).group(|route| {
            route.post("/songs", songs::store);
            route.post("/song-import-previews", song_import_previews::store);
            route
                .post("/song-imports", song_imports::store)
                .middleware(LimitUploads::megabytes(1010));
            route.get("/songs/{song}/edit", songs::edit);
            route.put("/songs/{song}", songs::update);
            route.delete("/songs/{song}", songs::destroy);
            route
                .post("/songs/{song}/tracks", tracks::store)
                .middleware(LimitUploads::megabytes(310));
            route.put("/songs/{song}/tracks/{track}", tracks::update);
            route.delete("/songs/{song}/tracks/{track}", tracks::destroy);
            route.put("/songs/{song}/sections", song_sections::update);
            route.put("/songs/{song}/mix", song_mixes::update);
            route.post("/songs/{song}/keys", song_keys::store);
            route.delete("/songs/{song}/keys/{song_key}", song_keys::destroy);

            route.post("/setlists", setlists::store);
            route.put("/setlists/{setlist}", setlists::update);
            route.delete("/setlists/{setlist}", setlists::destroy);
            route.put("/setlists/{setlist}/songs", setlist_songs::update);

            route.get("/team", team::index);
            route.post("/team", team::store);
            route.put("/team/{user}", team::update);
            route.delete("/team/{user}", team::destroy);
        });
    });

    route.fallback(async || laravel::abort(404));
}
