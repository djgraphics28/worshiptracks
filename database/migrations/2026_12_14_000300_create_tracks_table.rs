use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("tracks", |table| {
            table.id();
            table.foreign_id("song_id").constrained().cascade_on_delete();
            table.string("name");
            table.string("instrument");
            table.string("path");
            table.string("url");
            table.string("mime").nullable();
            table.big_integer("size").default(0);
            table.integer("volume").default(80);
            table.integer("pan").default(0);
            table.integer("position").default(0);
            table.timestamps();

            table.index(["song_id", "position"]);
        })
        .await
}
