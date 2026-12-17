use laravel::db::Transaction;

/// A setlist item can be a click track on its own instead of a song. Its `song_id` is then null
/// and `click` holds its settings, such as `{"title": "Prayer", "bpm": 72, "timeSignature": "6/8"}`.
pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("setlist_songs", |table| {
            table.foreign_id("song_id").nullable().change();
            table.json("click").nullable();
        })
        .await
}
