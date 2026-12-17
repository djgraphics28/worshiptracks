use laravel::db::Transaction;

/// The device that leads Live, so a second device signed in as the same leader doesn't lead too
/// unless it takes over.
pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("live_sessions", |table| {
            table.string("conductor_device").nullable();
        })
        .await
}
