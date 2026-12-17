use laravel::db::Transaction;

/// Live: the leader's playback that the band's phones follow, each phone playing its owner's
/// in-ear mix. `starts_at` is when `position` is heard while playing, in milliseconds on the
/// server's clock, which every phone syncs to.
pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("live_sessions", |table| {
            table.id();
            table.foreign_id("team_id").constrained().cascade_on_delete();
            table.foreign_id("conductor_id").references("users").cascade_on_delete();
            table.foreign_id("setlist_id").nullable().constrained().null_on_delete();
            table.foreign_id("song_id").nullable().constrained().null_on_delete();
            table.integer("semitones").default(0);
            table.integer("tempo").default(1000);
            table.boolean("playing").default(false);
            table.double("position").default(0);
            table.big_integer("starts_at").default(0);
            table.double("loop_start").nullable();
            table.double("loop_end").nullable();
            table.big_integer("revision").default(0);
            table.timestamps();

            table.unique(["team_id"]);
        })
        .await?;

    tx.schema()
        .create("live_listeners", |table| {
            table.id();
            table.foreign_id("team_id").constrained().cascade_on_delete();
            table.foreign_id("user_id").constrained().cascade_on_delete();
            table.foreign_id("song_id").nullable().constrained().null_on_delete();
            table.timestamp("seen_at");
            table.timestamps();

            table.unique(["team_id", "user_id"]);
        })
        .await?;

    tx.schema()
        .alter("team_members", |table| {
            table.json("monitor_mix").nullable();
        })
        .await
}
