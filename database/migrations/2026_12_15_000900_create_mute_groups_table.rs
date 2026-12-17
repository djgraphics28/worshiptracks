use laravel::db::Transaction;

/// Named sets of instruments a leader mutes or unmutes in one press, like "Rhythm" for the drums,
/// percussion and bass. They apply to every song, and start with the usual band sections.
pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("mute_groups", |table| {
            table.id();
            table.string("name");
            table.json("instruments");
            table.integer("position").default(0);
            table.timestamps();
        })
        .await?;
    let now = laravel::time::Timestamp::now();
    for (position, (name, instruments)) in [
        ("Rhythm", r#"["drums","percussion","bass"]"#),
        ("Guitars", r#"["electric","acoustic"]"#),
        ("Keys", r#"["keys","piano","synth","pads","strings"]"#),
        ("Vocals", r#"["vocals","bgv"]"#),
    ]
    .into_iter()
    .enumerate()
    {
        let position = position as i64;
        laravel::db::query!(
            "INSERT INTO mute_groups (name, instruments, position, created_at, updated_at) \
             VALUES ({name}, {instruments}, {position}, {now}, {now})"
        )
        .insert()
        .await?;
    }
    Ok(())
}
