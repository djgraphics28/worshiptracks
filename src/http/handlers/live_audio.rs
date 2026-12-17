use laravel::prelude::*;
use laravel::storage::{self, FileResponse};

use super::audio::ensure_playable;
use crate::models::{SONG_DISK, User, phone_copy};

/// A song's audio file as a phone in Live downloads it: a WAV comes as a far smaller AAC copy.
pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(path): Params<String>,
) -> laravel::Result<FileResponse> {
    ensure_playable(&user, &path).await?;
    storage::disk(SONG_DISK)?.response(&phone_copy(&path).await?)
}
