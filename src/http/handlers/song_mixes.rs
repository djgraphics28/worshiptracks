use laravel::model::update;
use laravel::prelude::*;

use crate::models::Song;

#[laravel::input]
#[validate(authenticated)]
pub struct MixForm {
    #[validate(max_items(64))]
    tracks: Vec<TrackMix>,
}

#[laravel::input]
pub struct TrackMix {
    id: u64,
    #[validate(min_value(0), max_value(100))]
    volume: u32,
    #[validate(min_value(-100), max_value(100))]
    pan: i32,
}

/// Saves the current fader and pan positions as the song's starting mix for everyone.
pub async fn update(song: Song, Valid(form): Valid<MixForm>) -> laravel::Result<Redirect> {
    for mut track in song.stems().await? {
        if let Some(mix) = form.tracks.iter().find(|mix| mix.id == track.id) {
            update!(track {
                volume: mix.volume,
                pan: mix.pan
            })
            .await?;
        }
    }

    Ok(Redirect::back().with("success", "Saved as the default mix."))
}
