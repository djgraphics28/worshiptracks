use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("setlists", |table| {
            table.id();
            table.string("title");
            table.date("service_on");
            table.json("covered_instruments");
            table.text("notes").nullable();
            table.foreign_id("created_by").nullable().references("users").null_on_delete();
            table.timestamps();

            table.index(["service_on"]);
        })
        .await?;

    tx.schema()
        .create("setlist_songs", |table| {
            table.id();
            table.foreign_id("setlist_id").constrained().cascade_on_delete();
            table.foreign_id("song_id").constrained().cascade_on_delete();
            table.integer("position").default(0);
            table.string("notes").nullable();
            table.timestamps();

            table.index(["setlist_id", "position"]);
        })
        .await
}
