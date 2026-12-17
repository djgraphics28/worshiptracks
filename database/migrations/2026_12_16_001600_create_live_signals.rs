use laravel::db::Transaction;

/// Talkback: the messages that connect the leader's microphone to the band's phones. They pass
/// through the database because the leader and the phones may be on different server processes,
/// and each is kept only a minute.
pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("live_signals", |table| {
            table.id();
            table.foreign_id("team_id").constrained().cascade_on_delete();
            table.string("sender").length(64);
            table.string("recipient").length(64);
            table.json("body");
            table.timestamp("created_at");

            table.index(["team_id", "recipient", "id"]);
        })
        .await
}
