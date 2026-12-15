mod demo_audio;

use laravel::db::seeder;
use laravel::model::create;
use laravel::storage;
use laravel::time::ToSpan;
use serde_json::json;

use crate::http::handlers::tracks::public_path;
use crate::models::{ADMIN, MEMBER, Setlist, SetlistSong, Song, Track, User};

#[seeder(default, without_events)]
pub async fn database() -> laravel::Result<()> {
    let leader = create!(User::factory() {
        name: "Worship Leader",
        email: "leader@church.test",
        role: ADMIN,
        instrument: "vocals",
    })
    .await?;
    for (name, email, instrument) in [
        ("Drummer", "drums@church.test", "drums"),
        ("Media Team", "media@church.test", "other"),
        ("Bass Player", "bass@church.test", "bass"),
        ("Keys Player", "keys@church.test", "keys"),
    ] {
        create!(User::factory() { name, email, role: MEMBER, instrument }).await?;
    }

    demo_songs(&leader).await
}

/// Three original demo songs with synthesised stems and a setlist for this coming Sunday...
async fn demo_songs(leader: &User) -> laravel::Result<()> {
    let disk = storage::disk("public")?;
    let mut song_ids = Vec::new();

    for demo in demo_audio::SONGS {
        let sections: Vec<_> = demo
            .markers()
            .into_iter()
            .map(|(name, time)| json!({ "name": name, "time": (time * 100.0).round() / 100.0 }))
            .collect();
        let song = create!(Song {
            title: demo.title,
            artist: "Demo Band",
            song_key: demo.key,
            bpm: demo.bpm,
            time_signature: "4/4",
            color: demo.color,
            sections: json!(sections),
            notes: "Synthesised demo stems. Upload your own multitracks from Edit song.",
            created_by: leader.id,
        })
        .await?;

        for (position, stem) in demo.stems().into_iter().enumerate() {
            let path = format!("songs/{}/{}.wav", song.id, stem.instrument);
            let size = stem.wav.len() as u64;
            disk.put(&path, stem.wav).await?;
            let url = public_path(&disk.url(&path).await?);
            create!(Track {
                song_id: song.id,
                name: stem.name,
                instrument: stem.instrument,
                path,
                url,
                mime: "audio/wav",
                size,
                volume: stem.volume,
                pan: 0i32,
                position: position as u32,
            })
            .await?;
        }
        song_ids.push(song.id);
    }

    let today = laravel::time::today();
    let days_to_sunday = (7 - today.weekday().to_sunday_zero_offset() as i64) % 7;
    let sunday = today.checked_add(days_to_sunday.days()).unwrap_or(today);
    let setlist = create!(Setlist {
        title: "Sunday Worship",
        service_on: sunday,
        covered_instruments: json!(["drums"]),
        notes: "Our drummer is away this week, so the drum stem plays from the tracks.",
        created_by: leader.id,
    })
    .await?;
    for (position, song_id) in song_ids.into_iter().enumerate() {
        create!(SetlistSong {
            setlist_id: setlist.id,
            song_id,
            position: position as u32,
            tempo: crate::models::ORIGINAL_TEMPO,
        })
        .await?;
    }

    Ok(())
}
