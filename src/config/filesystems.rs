use laravel::config::filesystems::{Filesystems, LocalDisk};
use laravel::config::{self, Env};

use crate::models::SONG_DISK;

#[config::section]
fn filesystems(env: &Env) -> Filesystems {
    let mut filesystems = Filesystems::from_env(env);

    // Song audio stays in storage/app/private unless the environment brings a disk of that name:
    // on Laravel Cloud, the Object Storage bucket attached as `songs`. Cloud empties a container's
    // own folders on every deploy, so there no folder stands in for a missing bucket.
    let on_laravel_cloud = env.get("LARAVEL_CLOUD").unwrap_or(false);
    if !on_laravel_cloud && !filesystems.disks.contains_key(SONG_DISK) {
        filesystems.add_disk(SONG_DISK, LocalDisk::new("storage/app/private"));
    }

    filesystems
}
