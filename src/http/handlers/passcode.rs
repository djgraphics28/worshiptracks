use laravel::auth::Auth;
use laravel::hash::{self, Password};
use laravel::inertia::{self, Page, props};
use laravel::model::update;
use laravel::prelude::*;
use laravel::validation::invalid;

use crate::models::User;

#[laravel::input]
#[validate(authenticated)]
pub struct PasscodeForm {
    current_passcode: Option<Password>,
    #[validate(required, digits_between(6, 12), confirmed)]
    passcode: Password,
}

/// Where someone chooses their passcode: right after signing in with a temporary one, or any
/// time from the menu.
pub async fn edit(Authenticated(user): Authenticated<User>) -> Page {
    inertia::render("passcode/Edit", props! { temporary => user.must_set_passcode })
}

/// Saves their new passcode, which signs them out on their other devices, then goes on to the page
/// they were opening.
pub async fn update(
    auth: Auth<User>,
    session: Session,
    Authenticated(mut user): Authenticated<User>,
    Valid(form): Valid<PasscodeForm>,
) -> laravel::Result<Redirect> {
    if user.must_set_passcode {
        if hash::check(&form.passcode, &user.password).await {
            invalid!(passcode => "Choose your own passcode, not the temporary one.");
        }
    } else {
        let knows_current = match &form.current_passcode {
            Some(current) => hash::check(current, &user.password).await,
            None => false,
        };
        if !knows_current {
            invalid!(current_passcode => "Type the passcode you sign in with now.");
        }
    }

    auth.update_password(&form.passcode).await?;
    if user.must_set_passcode {
        update!(user {
            must_set_passcode: false
        })
        .await?;
    }
    let intended = session.pull::<String>("url.intended").filter(|url| !url.is_empty());

    Ok(Redirect::to(intended.unwrap_or_else(|| "/".to_owned())).with("success", "Your passcode is saved."))
}
