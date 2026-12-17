use std::collections::BTreeMap;

use laravel::model::update;
use laravel::prelude::*;
use serde_json::{Value, json};

use crate::models::{INSTRUMENTS, Membership, TeamMember};

#[laravel::input]
#[validate(authenticated)]
pub struct MonitorMix {
    levels: BTreeMap<String, u32>,
    #[validate(max_value(100))]
    master: u32,
}

/// Saves the member's in-ear mix: how loud each kind of stem plays on their phone.
pub async fn update(membership: Membership, Valid(form): Valid<MonitorMix>) -> laravel::Result<Json<Value>> {
    let mut member = TeamMember::query()
        .filter(TeamMember::team_id.eq(membership.team.id) & TeamMember::user_id.eq(membership.user.id))
        .first()
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let levels: BTreeMap<String, u32> = form
        .levels
        .into_iter()
        .filter(|(kind, _)| INSTRUMENTS.contains(&kind.as_str()))
        .map(|(kind, level)| (kind, level.min(100)))
        .collect();

    update!(member {
        monitor_mix: Some(json!({ "levels": levels, "master": form.master }))
    })
    .await?;

    Ok(Json(member.in_ear_mix()))
}
