use laravel::db::Transaction;

/// A team member's own version of a song: a copy they record their parts into, named like
/// "Sarah's version" and linked back to the song it came from.
pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("songs", |table| {
            table.foreign_id("based_on").nullable().references("songs").null_on_delete();
            table.string("version_name").nullable();
        })
        .await
}
