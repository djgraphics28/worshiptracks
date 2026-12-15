mod handle_inertia_requests;

use laravel::auth::Auth;
use laravel::http::{Next, middleware};
use laravel::prelude::*;

pub use handle_inertia_requests::HandleInertiaRequests;

use crate::models::User;

/// Worship leaders only: managing songs, stems, setlists and the team.
#[middleware]
pub async fn admin(
    Authenticated(user): Authenticated<User>,
    request: Request,
    next: Next,
) -> laravel::Result<Response> {
    if !user.is_admin() {
        laravel::abort!(403, "Only worship leaders can change this.");
    }

    Ok(next.run(request).await)
}

/// The sign-in page is for guests: a signed-in member goes straight home.
#[middleware]
pub async fn guest(auth: Auth<User>, request: Request, next: Next) -> laravel::Result<Response> {
    if auth.check().await? {
        return Ok(Redirect::to("/").into_response());
    }

    Ok(next.run(request).await)
}
