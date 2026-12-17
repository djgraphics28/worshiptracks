use laravel::db::Transaction;

/// Prepared versions can change the tempo as well as the key. Tempo is stored in thousandths of
/// the original (1000 = as recorded, 900 = 10% slower), so every existing version stays as it is.
pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("song_keys", |table| {
            table.integer("tempo").default(1000);
            table.unique(["song_id", "semitones", "tempo"]);
            table.drop_unique(["song_id", "semitones"]);
        })
        .await?;

    tx.schema()
        .alter("track_renders", |table| {
            table.integer("tempo").default(1000);
            table.unique(["track_id", "semitones", "tempo"]);
            table.drop_unique(["track_id", "semitones"]);
        })
        .await?;

    tx.schema()
        .alter("setlist_songs", |table| {
            table.integer("tempo").default(1000);
        })
        .await
}
