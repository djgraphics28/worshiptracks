use laravel::db::Transaction;

/// Live can play a setlist's click track: phones make the same click from its settings in
/// `click`. `entry_id` is the setlist item playing, so phones know which song comes next.
pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("live_sessions", |table| {
            table.json("click").nullable();
            table.big_integer("entry_id").unsigned().nullable();
        })
        .await
}
