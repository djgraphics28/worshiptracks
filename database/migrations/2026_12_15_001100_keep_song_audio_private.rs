use std::path::Path;

use laravel::db::Transaction;

/// Song audio leaves the public disk so that only a song's team can play it. The files move from
/// storage/app/public/songs to the private disk, and their addresses from /storage to /audio.
pub async fn migrate(_tx: &mut Transaction<'_>) -> laravel::Result<()> {
    let songs = laravel::db::query!("SELECT COUNT(*) FROM songs").scalar::<i64>().await?;
    if songs.unwrap_or(0) == 0 {
        return Ok(());
    }

    let public = Path::new("storage/app/public/songs");
    if public.exists() {
        move_into(public, Path::new("storage/app/private/songs"))?;
    }
    laravel::db::query!("UPDATE tracks SET url = REPLACE(url, '/storage/songs/', '/audio/songs/')")
        .update()
        .await?;
    laravel::db::query!("UPDATE track_renders SET url = REPLACE(url, '/storage/songs/', '/audio/songs/')")
        .update()
        .await?;
    Ok(())
}

/// Moves a file or folder, merging into a folder that is already there.
fn move_into(from: &Path, to: &Path) -> std::io::Result<()> {
    if !to.exists() {
        if let Some(parent) = to.parent() {
            std::fs::create_dir_all(parent)?;
        }
        return std::fs::rename(from, to);
    }
    if from.is_dir() {
        for entry in std::fs::read_dir(from)? {
            let entry = entry?;
            move_into(&entry.path(), &to.join(entry.file_name()))?;
        }
        return std::fs::remove_dir(from);
    }
    std::fs::rename(from, to)
}
