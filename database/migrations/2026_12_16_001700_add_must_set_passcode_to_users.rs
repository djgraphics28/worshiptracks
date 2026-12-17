use laravel::db::Transaction;

/// Someone who signs in with a temporary passcode, given by their team's admin, chooses their own
/// before they go on.
pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("users", |table| {
            table.boolean("must_set_passcode").default(false);
        })
        .await
}
