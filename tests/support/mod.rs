//! The band the tests play in, and the people in it.
#![allow(dead_code)]

use app::models::{Team, User};
use laravel::model::create;

/// The band every test plays in, started by its worship leader on first use.
pub async fn band() -> laravel::Result<Team> {
    if let Some(team) = Team::query().order_by(Team::id).first().await? {
        return Ok(team);
    }
    let mut owner = create!(User::factory() { name: "Worship Leader" }).await?;
    Team::start("Grace Worship", &mut owner).await
}

/// The band's owner, who may do everything.
pub async fn leader() -> laravel::Result<User> {
    User::find_or_fail(band().await?.owner_id).await
}

/// Someone new in the band who plays and records, but changes only their own songs.
pub async fn musician() -> laravel::Result<User> {
    joins(create!(User::factory() {}).await?, "musician").await
}

/// Adds `user` to the band with one of its starting roles: admin, leader, musician or viewer.
pub async fn joins(mut user: User, role: &str) -> laravel::Result<User> {
    let team = band().await?;
    team.add(&mut user, &team.role(role).await?).await?;
    Ok(user)
}
