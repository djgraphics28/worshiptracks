use laravel::db::Transaction;

/// Churches and bands sign up as teams. Every song, setlist and mute group belongs to one team,
/// and people belong to teams with a role that says what they may change. Whatever the app
/// already holds becomes the first team, owned by its first worship leader.
pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("teams", |table| {
            table.id();
            table.string("name");
            table.foreign_id("owner_id").references("users").cascade_on_delete();
            table.timestamps();
        })
        .await?;
    tx.schema()
        .create("team_roles", |table| {
            table.id();
            table.foreign_id("team_id").references("teams").cascade_on_delete();
            table.string("name");
            table.string("preset").nullable();
            table.json("permissions");
            table.integer("position").default(0);
            table.timestamps();
        })
        .await?;
    tx.schema()
        .create("team_members", |table| {
            table.id();
            table.foreign_id("team_id").references("teams").cascade_on_delete();
            table.foreign_id("user_id").references("users").cascade_on_delete();
            table.foreign_id("team_role_id").references("team_roles");
            table.timestamps();
            table.unique(["team_id", "user_id"]);
        })
        .await?;
    tx.schema()
        .create("team_invitations", |table| {
            table.id();
            table.foreign_id("team_id").references("teams").cascade_on_delete();
            table.foreign_id("team_role_id").references("team_roles").cascade_on_delete();
            table.string("token").unique();
            table.string("note").nullable();
            table.foreign_id("invited_by").nullable().references("users").null_on_delete();
            table.foreign_id("accepted_by").nullable().references("users").null_on_delete();
            table.timestamp("accepted_at").nullable();
            table.timestamp("expires_at");
            table.timestamps();
        })
        .await?;
    tx.schema()
        .alter("users", |table| {
            table.foreign_id("current_team_id").nullable().references("teams").null_on_delete();
        })
        .await?;
    for name in ["songs", "setlists", "mute_groups"] {
        tx.schema()
            .alter(name, |table| {
                table.foreign_id("team_id").nullable().references("teams").cascade_on_delete();
            })
            .await?;
    }

    move_into_first_team().await?;

    tx.schema()
        .alter("users", |table| {
            table.drop_column("role");
        })
        .await?;
    Ok(())
}

async fn move_into_first_team() -> laravel::Result<()> {
    let owner = laravel::db::query!(
        "SELECT id FROM users ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, id LIMIT 1"
    )
    .scalar::<i64>()
    .await?;
    let Some(owner) = owner else {
        return Ok(());
    };
    let now = laravel::time::Timestamp::now();
    let name = "Worship Team";
    laravel::db::query!("INSERT INTO teams (name, owner_id, created_at, updated_at) VALUES ({name}, {owner}, {now}, {now})")
        .insert()
        .await?;
    let team = laravel::db::query!("SELECT MAX(id) FROM teams")
        .scalar::<i64>()
        .await?
        .expect("the new team's id");

    let all = r#"["manage_songs","manage_setlists","record","manage_team"]"#;
    let mut roles = Vec::new();
    for (position, (preset, name, permissions)) in [
        ("owner", "Owner", all),
        ("admin", "Admin", all),
        ("leader", "Leader", r#"["manage_songs","manage_setlists","record"]"#),
        ("musician", "Musician", r#"["record"]"#),
        ("viewer", "Viewer", "[]"),
    ]
    .into_iter()
    .enumerate()
    {
        let position = position as i64;
        laravel::db::query!(
            "INSERT INTO team_roles (team_id, name, preset, permissions, position, created_at, updated_at) \
             VALUES ({team}, {name}, {preset}, {permissions}, {position}, {now}, {now})"
        )
        .insert()
        .await?;
        let id = laravel::db::query!("SELECT MAX(id) FROM team_roles")
            .scalar::<i64>()
            .await?
            .expect("the new role's id");
        roles.push(id);
    }
    let (owner_role, admin_role, musician_role) = (roles[0], roles[1], roles[3]);

    laravel::db::query!(
        "INSERT INTO team_members (team_id, user_id, team_role_id, created_at, updated_at) \
         SELECT {team}, id, CASE WHEN id = {owner} THEN {owner_role} WHEN role = 'admin' THEN {admin_role} \
         ELSE {musician_role} END, {now}, {now} FROM users"
    )
    .insert()
    .await?;
    laravel::db::query!("UPDATE users SET current_team_id = {team}").update().await?;
    laravel::db::query!("UPDATE songs SET team_id = {team}").update().await?;
    laravel::db::query!("UPDATE setlists SET team_id = {team}").update().await?;
    laravel::db::query!("UPDATE mute_groups SET team_id = {team}").update().await?;
    Ok(())
}
