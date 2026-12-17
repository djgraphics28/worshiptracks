use laravel::auth::Auth;
use laravel::hash::Password;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::rate_limit::{self, Limit};
use laravel::validation::{ValidRequest, invalid};
use serde_json::{Value, json};

use crate::models::{TeamMember, User};

#[laravel::input]
#[validate(anyone)]
pub struct Login {
    #[validate(required, email)]
    email: String,
    #[validate(required)]
    password: Password,
    remember: Option<bool>,
}

#[laravel::auth::page(login)]
pub async fn create() -> laravel::Result<Page> {
    Ok(inertia::render("auth/Login", props! { people => people().await? }))
}

/// Everyone in a team, by name, for the sign-in page's "tap your name" list.
async fn people() -> laravel::Result<Vec<Value>> {
    let ids: Vec<u64> = TeamMember::query()
        .get()
        .await?
        .iter()
        .map(|member| member.user_id)
        .collect();
    let mut people = User::query().filter(User::id.is_in(ids)).get().await?;
    people.sort_by_key(|user| user.name.to_lowercase());

    Ok(people
        .iter()
        .map(|user| json!({ "id": user.id, "name": user.name }))
        .collect())
}

/// What counts one person's wrong tries from one place, on either sign-in form, so switching
/// forms doesn't buy more guesses.
pub(super) fn attempts_key(email: &str, ip: impl std::fmt::Display) -> String {
    format!("login:{}|{ip}", email.to_lowercase())
}

pub async fn store(auth: Auth<User>, session: Session, login: ValidRequest<Login>) -> laravel::Result<Response> {
    let limit = Limit::per_minute(5);
    let key = attempts_key(&login.email, login.request().ip());

    if let Err(limited) = rate_limit::check(&key, limit).await? {
        invalid!(email => format!("Too many sign-in attempts. Try again in {} seconds.", limited.retry_after().as_secs()));
    }

    let Some(user) = auth.validate(&login.email, &login.password).await? else {
        rate_limit::hit(&key, limit).await?;
        invalid!(email => "Incorrect email or password.");
    };
    rate_limit::clear(&key).await?;

    let intended = session.pull::<String>("url.intended").filter(|url| !url.is_empty());
    auth.login(&user).remember(login.remember.unwrap_or(false)).await?;

    Ok(Redirect::to(intended.unwrap_or_else(|| "/".to_owned())).into_response())
}

pub async fn destroy(auth: Auth<User>) -> laravel::Result<Response> {
    auth.logout().await?;

    Ok(inertia::location("/login")?.into_response())
}
