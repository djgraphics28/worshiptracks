use laravel::auth::Auth;
use laravel::hash::Password;
use laravel::inertia::{self, Page, props};
use laravel::model::create;
use laravel::prelude::*;
use laravel::validation::invalid;
use serde_json::json;

use crate::http::handlers::invitations::accept;
use crate::http::handlers::songs::blank_to_none;
use crate::models::{Team, TeamInvitation, TeamRole, User};

#[laravel::query]
pub struct SignUpLink {
    invite: Option<String>,
}

#[laravel::input]
#[validate(anyone)]
pub struct SignUp {
    #[validate(required, max_length(100))]
    name: String,
    #[validate(required, email, max_length(150), unique(User::email))]
    email: String,
    #[validate(required, min_length(8))]
    password: Password,
    #[validate(max_length(80))]
    team_name: Option<String>,
    invite: Option<String>,
}

/// Signing up starts a team for a church or band, or joins the one an invite link is for.
pub async fn create(Query(link): Query<SignUpLink>) -> laravel::Result<Page> {
    let invitation = match open_invitation(link.invite.as_deref()).await? {
        Some(invitation) => {
            let team = Team::find_or_fail(invitation.team_id).await?;
            let role = TeamRole::find_or_fail(invitation.team_role_id).await?;
            json!({ "token": invitation.token, "team": team.name, "role": role.name })
        }
        None => serde_json::Value::Null,
    };

    Ok(inertia::render("auth/Register", props! { invitation }))
}

pub async fn store(auth: Auth<User>, Valid(form): Valid<SignUp>) -> laravel::Result<Response> {
    let invitation = open_invitation(form.invite.as_deref()).await?;
    if form.invite.is_some() && invitation.is_none() {
        invalid!(email => "This invite link has been used or has expired. Ask for a new one.");
    }
    let team_name = blank_to_none(form.team_name);
    if invitation.is_none() && team_name.is_none() {
        invalid!(team_name => "Name your church or band.");
    }

    let user = laravel::db::transaction(async |_| {
        let mut user = create!(User {
            name: form.name.trim().to_owned(),
            email: form.email.trim().to_lowercase(),
            password: &form.password,
        })
        .await?;
        match invitation {
            Some(invitation) => {
                accept(invitation, &mut user).await?;
            }
            None => {
                Team::start(team_name.as_deref().unwrap_or_default(), &mut user).await?;
            }
        }
        Ok(user)
    })
    .await?;
    auth.login(&user).await?;

    Ok(Redirect::to("/")
        .with("success", "Welcome! You're all set.")
        .into_response())
}

async fn open_invitation(token: Option<&str>) -> laravel::Result<Option<TeamInvitation>> {
    let Some(token) = token.filter(|token| !token.is_empty()) else {
        return Ok(None);
    };
    Ok(TeamInvitation::query()
        .filter(TeamInvitation::token.eq(token))
        .first()
        .await?
        .filter(TeamInvitation::is_open))
}
