use laravel::auth::Auth;
use laravel::hash::Password;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::rate_limit::{self, Limit};
use laravel::validation::{ValidRequest, invalid};
use serde_json::json;

use crate::models::User;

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
pub async fn create() -> Page {
    let demo_accounts = if laravel::config().app.env.is_production() {
        json!([])
    } else {
        json!([
            { "label": "Worship Leader", "email": "leader@church.test" },
            { "label": "Drummer", "email": "drums@church.test" },
            { "label": "Media Team", "email": "media@church.test" },
        ])
    };

    inertia::render("auth/Login", props! { demoAccounts => demo_accounts })
}

pub async fn store(auth: Auth<User>, session: Session, login: ValidRequest<Login>) -> laravel::Result<Response> {
    let limit = Limit::per_minute(5);
    let key = format!("login:{}|{}", login.email.to_lowercase(), login.request().ip());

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
