use laravel::http::{Download, UploadedFile};
use laravel::prelude::*;

use crate::aac;
use crate::export::safe_file_name;
use crate::models::Song;

#[laravel::input]
#[validate(authenticated)]
pub struct Mixdown {
    #[validate(required, extensions("wav"), max_kilobytes(512000))]
    mix: UploadedFile,
    /// What makes this mix different, like "No drums" or "Key G".
    #[validate(max_length(120))]
    label: Option<String>,
}

/// Turns the mix the browser rendered, as WAV, into a small AAC file to share with the band.
pub async fn store(song: Song, Valid(form): Valid<Mixdown>) -> laravel::Result<Download> {
    let bytes = aac::encode(form.mix.path(), 256_000).await?;

    let mut name = song.title.clone();
    if let Some(label) = form.label.as_deref().map(str::trim).filter(|label| !label.is_empty()) {
        name.push_str(&format!(" ({label})"));
    }
    Ok(Download::new(format!("{}.m4a", safe_file_name(&name)), bytes))
}
