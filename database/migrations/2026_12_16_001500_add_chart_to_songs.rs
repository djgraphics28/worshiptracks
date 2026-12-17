use laravel::db::Transaction;

/// A song's chord chart: its chords and lyrics as text, and when each line is sung, stored as
/// `[{ "line": "amazing grace how sweet the sound", "time": 12.5 }]` in seconds at the recorded tempo.
pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("songs", |table| {
            table.text("chart").nullable();
            table.json("chart_timing").nullable();
        })
        .await
}
