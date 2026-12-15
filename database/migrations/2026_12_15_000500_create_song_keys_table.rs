use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("song_keys", |table| {
            table.id();
            table.foreign_id("song_id").constrained().cascade_on_delete();
            table.integer("semitones");
            table.string("status").default("preparing");
            table.text("error").nullable();
            table.timestamps();

            table.unique(["song_id", "semitones"]);
        })
        .await?;

    tx.schema()
        .create("track_renders", |table| {
            table.id();
            table.foreign_id("track_id").constrained().cascade_on_delete();
            table.integer("semitones");
            table.string("path");
            table.string("url");
            table.big_integer("size").default(0);
            table.timestamps();

            table.unique(["track_id", "semitones"]);
        })
        .await?;

    tx.schema()
        .alter("setlist_songs", |table| {
            table.integer("semitones").default(0);
        })
        .await
}
