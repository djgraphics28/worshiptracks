mod handle_inertia_requests;

use laravel::auth::Auth;
use laravel::http::{Method, Next, middleware};
use laravel::prelude::*;

pub use handle_inertia_requests::HandleInertiaRequests;

use crate::models::{MANAGE_SETLISTS, MANAGE_SONGS, MANAGE_TEAM, Membership, RECORD, Setlist, Song, User};

/// Deleting a song: those whose role deletes songs, or the member whose own version it is.
#[middleware]
pub async fn delete_song(
    membership: Membership,
    song: Song,
    request: Request,
    next: Next,
) -> laravel::Result<Response> {
    if !song.can_be_deleted_by(&membership) {
        laravel::abort!(
            403,
            "Only those whose role deletes songs, or the member whose own song this is, can delete it."
        );
    }

    Ok(next.run(request).await)
}

/// Pages that show a team's songs and setlists need a team: someone without one starts one first.
#[middleware]
pub async fn in_team(
    Authenticated(user): Authenticated<User>,
    request: Request,
    next: Next,
) -> laravel::Result<Response> {
    if Membership::of(user).await?.is_none() {
        return Ok(Redirect::to("/teams/create").into_response());
    }

    Ok(next.run(request).await)
}

/// A song in the address must be one of the current team's: others don't exist for this user.
#[middleware]
pub async fn song_in_team(
    membership: Membership,
    song: Song,
    request: Request,
    next: Next,
) -> laravel::Result<Response> {
    if song.team_id != membership.team.id {
        laravel::abort!(404);
    }

    Ok(next.run(request).await)
}

#[middleware]
pub async fn setlist_in_team(
    membership: Membership,
    setlist: Setlist,
    request: Request,
    next: Next,
) -> laravel::Result<Response> {
    if setlist.team_id != membership.team.id {
        laravel::abort!(404);
    }

    Ok(next.run(request).await)
}

#[middleware]
pub async fn manage_songs(membership: Membership, request: Request, next: Next) -> laravel::Result<Response> {
    membership.authorize(MANAGE_SONGS)?;
    Ok(next.run(request).await)
}

#[middleware]
pub async fn manage_setlists(membership: Membership, request: Request, next: Next) -> laravel::Result<Response> {
    membership.authorize(MANAGE_SETLISTS)?;
    Ok(next.run(request).await)
}

#[middleware]
pub async fn record(membership: Membership, request: Request, next: Next) -> laravel::Result<Response> {
    membership.authorize(RECORD)?;
    Ok(next.run(request).await)
}

#[middleware]
pub async fn manage_team(membership: Membership, request: Request, next: Next) -> laravel::Result<Response> {
    membership.authorize(MANAGE_TEAM)?;
    Ok(next.run(request).await)
}

/// Changing a song: those whose role manages songs, or the member whose own version it is.
#[middleware]
pub async fn manage_song(
    membership: Membership,
    song: Song,
    request: Request,
    next: Next,
) -> laravel::Result<Response> {
    if !song.can_be_managed_by(&membership) {
        laravel::abort!(
            403,
            "Only those who manage songs, or the member whose own song this is, can change it."
        );
    }

    Ok(next.run(request).await)
}

/// Someone who signed in with a temporary passcode chooses their own before anything else, then
/// goes on to the page they were opening.
#[middleware]
pub async fn own_passcode(
    Authenticated(user): Authenticated<User>,
    session: Session,
    request: Request,
    next: Next,
) -> laravel::Result<Response> {
    if user.must_set_passcode {
        let opening_page = request.method() == Method::GET
            && request
                .header("accept")
                .is_some_and(|accept| accept.contains("text/html"));
        if opening_page {
            session.put("url.intended", request.path());
        }
        return Ok(Redirect::to("/passcode").into_response());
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
