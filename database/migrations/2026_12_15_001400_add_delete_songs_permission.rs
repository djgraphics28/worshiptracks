use laravel::db::{self, Transaction};
use serde_json::json;

/// Deleting songs became a permission of its own. Every role that managed songs could delete them
/// too, so each keeps that until the team changes it on the team page.
pub async fn migrate(_tx: &mut Transaction<'_>) -> laravel::Result<()> {
    let roles = db::query!("SELECT id, CAST(permissions AS CHAR) AS permissions FROM team_roles")
        .select()
        .await?;
    for role in roles {
        let id: i64 = role.try_get("id")?;
        let granted: String = role.try_get("permissions")?;
        let mut permissions: Vec<String> = serde_json::from_str(&granted).unwrap_or_default();
        if permissions.iter().any(|key| key == "manage_songs") && !permissions.iter().any(|key| key == "delete_songs") {
            permissions.push("delete_songs".to_owned());
            let permissions = json!(permissions).to_string();
            db::query!("UPDATE team_roles SET permissions = {permissions} WHERE id = {id}")
                .update()
                .await?;
        }
    }
    Ok(())
}
