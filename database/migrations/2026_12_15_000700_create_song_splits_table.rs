use laravel::db::Transaction;

/// A song made by splitting a finished recording into stems. The recording is kept until the
/// split succeeds, so a failed split can be tried again.
pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("song_splits", |table| {
            table.id();
            table.foreign_id("song_id").constrained().cascade_on_delete();
            table.string("source");
            table.boolean("add_click").default(true);
            table.string("status").default("splitting");
            table.text("error").nullable();
            table.text("note").nullable();
            table.timestamps();

            table.unique(["song_id"]);
        })
        .await
}
