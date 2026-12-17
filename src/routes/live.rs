use laravel::prelude::*;

use crate::http::handlers::live_clock;

/// The clock every phone syncs to for Live. It runs no session or sign-in middleware, so it
/// answers as fast as it can: the quicker the round trip, the closer phones line up.
pub fn routes(route: &mut Router) {
    route.get("/live/clock", live_clock::show);
}
