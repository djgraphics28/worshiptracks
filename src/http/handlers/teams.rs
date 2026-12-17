use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::models::{Team, TeamMember, User};

#[laravel::input]
#[validate(authenticated)]
pub struct NewTeam {
    #[validate(required, max_length(80))]
    name: String,
}

/// Starts another team, or a first one for someone who isn't in any.
pub async fn create(Authenticated(user): Authenticated<User>) -> laravel::Result<Page> {
    let in_a_team = TeamMember::query()
        .filter(TeamMember::user_id.eq(user.id))
        .count()
        .await?
        > 0;

    Ok(inertia::render("teams/Create", props! { inATeam => in_a_team }))
}

pub async fn store(
    Authenticated(mut user): Authenticated<User>,
    Valid(form): Valid<NewTeam>,
) -> laravel::Result<Redirect> {
    let team = Team::start(&form.name, &mut user).await?;

    Ok(Redirect::to("/").with(
        "success",
        format!(
            "{} is ready. Invite the rest of the team from the Team page.",
            team.name
        ),
    ))
}
