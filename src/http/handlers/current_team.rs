use laravel::model::update;
use laravel::prelude::*;

use crate::models::{Team, User};

#[laravel::input]
#[validate(authenticated)]
pub struct TeamChoice {
    #[validate(required)]
    team_id: u64,
}

/// Switches to another of the user's teams.
pub async fn update(
    Authenticated(mut user): Authenticated<User>,
    Valid(choice): Valid<TeamChoice>,
) -> laravel::Result<Redirect> {
    let Some(team) = Team::find(choice.team_id).await? else {
        return Err(laravel::abort(404));
    };
    if !team.has_member(&user).await? {
        return Err(laravel::abort(404));
    }
    update!(user {
        current_team_id: Some(team.id)
    })
    .await?;

    Ok(Redirect::to("/").with("success", format!("Switched to {}.", team.name)))
}
