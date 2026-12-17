use laravel::hash::Password;
use laravel::model::update;
use laravel::prelude::*;

use crate::models::{Membership, TeamMember, User};

#[laravel::input]
#[validate(authenticated)]
pub struct TemporaryPasscode {
    #[validate(required, digits_between(6, 12))]
    passcode: Password,
}

/// Gives someone a temporary passcode, for when they forgot theirs. It signs them out everywhere,
/// and they choose their own passcode the next time they sign in. Only people in no other team:
/// an admin here mustn't take over an account that runs another team.
pub async fn update(
    membership: Membership,
    mut user: User,
    Valid(form): Valid<TemporaryPasscode>,
) -> laravel::Result<Redirect> {
    let team = &membership.team;
    if !team.has_member(&user).await? {
        laravel::abort!(404);
    }
    if user.id == membership.user.id {
        return Ok(Redirect::back().with("error", "Change your own passcode from the menu."));
    }
    if user.id == team.owner_id {
        return Ok(Redirect::back().with("error", "Only the owner can change the owner's passcode."));
    }
    let teams = TeamMember::query()
        .filter(TeamMember::user_id.eq(user.id))
        .count()
        .await?;
    if teams > 1 {
        return Ok(Redirect::back().with(
            "error",
            format!(
                "{} is in another team too, so only they can change their passcode.",
                user.name
            ),
        ));
    }

    update!(user {
        password: &form.passcode,
        must_set_passcode: true,
    })
    .await?;

    Ok(Redirect::back().with(
        "success",
        format!(
            "{} signs in with that passcode once, then chooses their own.",
            user.name
        ),
    ))
}
