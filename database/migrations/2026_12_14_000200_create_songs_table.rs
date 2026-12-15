use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("songs", |table| {
            table.id();
            table.string("title");
            table.string("artist").nullable();
            table.string("song_key").nullable();
            table.integer("bpm").nullable();
            table.string("time_signature").default("4/4");
            table.string("color").default("violet");
            table.json("sections");
            table.text("notes").nullable();
            table.foreign_id("created_by").nullable().references("users").null_on_delete();
            table.timestamps();

            table.index(["title"]);
        })
        .await
}
