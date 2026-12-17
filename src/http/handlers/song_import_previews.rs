use std::collections::HashSet;
use std::path::PathBuf;

use laravel::prelude::*;
use serde_json::{Value, json};

use crate::import::{NameParts, known_artists, pick_stems};
use crate::models::{Membership, Song};

#[laravel::input]
#[validate(authenticated)]
pub struct ImportPlan {
    #[validate(required, max_items(200))]
    sources: Vec<PlannedSource>,
}

/// A song the browser found: a folder with its files' paths inside it, or a zip.
#[laravel::input]
pub struct PlannedSource {
    #[validate(required, max_length(255))]
    name: String,
    #[validate(max_items(1000))]
    files: Vec<String>,
    zip: bool,
}

/// Shows how each chosen folder or zip will be imported, before anything is uploaded: its title,
/// artist, key and tempo, and for a folder which of its files are stems, in upload order.
pub async fn store(membership: Membership, Valid(plan): Valid<ImportPlan>) -> laravel::Result<Json<Vec<Value>>> {
    let library = Song::query().filter(Song::team_id.eq(membership.team.id)).get().await?;
    let parsed: Vec<NameParts> = plan
        .sources
        .iter()
        .map(|source| NameParts::parse(&source.name))
        .collect();
    let artists = known_artists(&library, &parsed);
    let mut titles: HashSet<String> = library.iter().map(|song| song.title.to_lowercase()).collect();

    let rows = plan
        .sources
        .iter()
        .zip(&parsed)
        .map(|(source, parts)| {
            let details = parts.resolve(&artists);
            let duplicate = !titles.insert(details.title.to_lowercase());
            let stems = (!source.zip).then(|| {
                let entries = source
                    .files
                    .iter()
                    .map(|file| (PathBuf::from(file), file.clone()))
                    .collect();
                pick_stems(entries)
                    .into_iter()
                    .map(|stem| json!({ "name": stem.name, "file": stem.location }))
                    .collect::<Vec<_>>()
            });
            json!({ "name": source.name, "details": details, "duplicate": duplicate, "stems": stems })
        })
        .collect();
    Ok(Json(rows))
}
