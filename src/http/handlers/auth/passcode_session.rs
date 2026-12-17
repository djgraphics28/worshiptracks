use laravel::auth::Auth;
use laravel::hash::Password;
use laravel::prelude::*;
use laravel::rate_limit::{self, Limit};
use laravel::validation::{ValidRequest, invalid};

use super::session::attempts_key;
use crate::models::User;

#[laravel::input]
#[validate(anyone)]
pub struct PasscodeLogin {
    #[validate(required)]
    user_id: u64,
    #[validate(required)]
    passcode: Password,
    remember: Option<bool>,
}

/// Signs in someone who tapped their name on the sign-in page and typed their passcode.
pub async fn store(
    auth: Auth<User>,
    session: Session,
    login: ValidRequest<PasscodeLogin>,
) -> laravel::Result<Response> {
    let person = User::query().filter(User::id.eq(login.user_id)).first().await?;
    let Some(person) = person else {
        invalid!(user_id => "Tap your name first.");
    };
    let limit = Limit::per_minute(5);
    let key = attempts_key(&person.email, login.request().ip());

    if let Err(limited) = rate_limit::check(&key, limit).await? {
        invalid!(passcode => format!("Too many tries. Try again in {} seconds.", limited.retry_after().as_secs()));
    }

    let Some(user) = auth.validate(&person.email, &login.passcode).await? else {
        rate_limit::hit(&key, limit).await?;
        invalid!(passcode => "That passcode isn't right.");
    };
    rate_limit::clear(&key).await?;

    let intended = session.pull::<String>("url.intended").filter(|url| !url.is_empty());
    auth.login(&user).remember(login.remember.unwrap_or(false)).await?;

    Ok(Redirect::to(intended.unwrap_or_else(|| "/".to_owned())).into_response())
}
