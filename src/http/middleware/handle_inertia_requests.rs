use laravel::inertia::{self, Props, props};
use laravel::prelude::*;
use serde_json::json;

use crate::models::User;

pub struct HandleInertiaRequests;

impl inertia::Middleware for HandleInertiaRequests {
    async fn share(&self, request: &Request) -> laravel::Result<Props> {
        let user: Option<User> = request.user().await?;
        let flashed = |key: &str| request.session().ok().and_then(|session| session.get::<String>(key));

        Ok(props! {
            app => json!({ "name": laravel::config().app.name }),
            auth => json!({
                "user": user.map(|user| json!({
                    "id": user.id,
                    "name": user.name,
                    "email": user.email,
                    "initials": user.initials(),
                    "role": user.role,
                    "instrument": user.instrument,
                    "isAdmin": user.is_admin(),
                })),
            }),
            flash => json!({
                "success": flashed("success"),
                "error": flashed("error"),
            }),
        })
    }

    fn error_page(&self) -> Option<&str> {
        Some("Error")
    }
}
