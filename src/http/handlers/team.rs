use laravel::hash::Password;
use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::validation::invalid;
use serde_json::json;

use crate::http::handlers::songs::blank_to_none;
use crate::models::{ADMIN, INSTRUMENTS, MEMBER, User};

#[laravel::input(fills = User)]
#[validate(authenticated)]
pub struct NewMember {
    #[validate(required, max_length(100))]
    name: String,
    #[validate(required, email, max_length(150), unique(User::email))]
    email: String,
    #[validate(required, min_length(8))]
    password: Password,
    #[validate(required)]
    role: String,
    instrument: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct MemberForm {
    #[validate(required, max_length(100))]
    name: String,
    #[validate(required)]
    role: String,
    instrument: Option<String>,
}

pub async fn index(Authenticated(me): Authenticated<User>) -> laravel::Result<Page> {
    let members: Vec<_> = User::query()
        .order_by(User::name)
        .get()
        .await?
        .into_iter()
        .map(|user| {
            json!({
                "id": user.id, "name": user.name, "email": user.email, "initials": user.initials(),
                "role": user.role, "instrument": user.instrument, "isMe": user.id == me.id,
            })
        })
        .collect();

    Ok(inertia::render(
        "team/Index",
        props! { members, instruments => INSTRUMENTS },
    ))
}

pub async fn store(Valid(form): Valid<NewMember>) -> laravel::Result<Redirect> {
    let role = checked_role(&form.role)?;
    let instrument = checked_instrument(form.instrument.clone())?;
    create!(User {
        name: form.name.trim().to_owned(),
        email: form.email.trim().to_lowercase(),
        password: form.password,
        role,
        instrument,
        email_verified_at: laravel::now(),
    })
    .await?;

    Ok(Redirect::back().with("success", "Team member added."))
}

pub async fn update(
    Authenticated(me): Authenticated<User>,
    mut user: User,
    Valid(form): Valid<MemberForm>,
) -> laravel::Result<Redirect> {
    let role = checked_role(&form.role)?;
    if user.id == me.id && role != ADMIN {
        invalid!(role => "You can't remove your own leader access.");
    }
    let instrument = checked_instrument(form.instrument)?;
    update!(user {
        name: form.name.trim().to_owned(),
        role,
        instrument,
    })
    .await?;

    Ok(Redirect::back().with("success", "Saved."))
}

pub async fn destroy(Authenticated(me): Authenticated<User>, user: User) -> laravel::Result<Redirect> {
    if user.id == me.id {
        return Ok(Redirect::back().with("error", "You can't remove yourself."));
    }
    let name = user.name.clone();
    user.delete().await?;

    Ok(Redirect::back().with("success", format!("{name} was removed from the team.")))
}

fn checked_role(role: &str) -> laravel::Result<String> {
    match role {
        ADMIN | MEMBER => Ok(role.to_owned()),
        _ => invalid!(role => "Choose Leader or Member."),
    }
}

fn checked_instrument(instrument: Option<String>) -> laravel::Result<Option<String>> {
    match blank_to_none(instrument) {
        Some(key) if !INSTRUMENTS.contains(&key.as_str()) => {
            invalid!(instrument => "Choose an instrument from the list.")
        }
        other => Ok(other),
    }
}
