use laravel::model::update;
use laravel::prelude::*;
use serde_json::json;

use crate::models::Song;

#[laravel::input]
#[validate(authenticated)]
pub struct SectionsForm {
    #[validate(max_items(60))]
    sections: Vec<Section>,
}

#[laravel::input]
pub struct Section {
    #[validate(required, max_length(30))]
    name: String,
    #[validate(min_value(0))]
    time: f64,
}

/// Saves the song's timeline markers (Intro, Verse, Chorus…), sorted by time.
pub async fn update(mut song: Song, Valid(form): Valid<SectionsForm>) -> laravel::Result<Redirect> {
    let mut sections = form.sections;
    sections.sort_by(|a, b| a.time.total_cmp(&b.time));
    let sections: Vec<_> = sections
        .into_iter()
        .map(|section| json!({ "name": section.name.trim(), "time": (section.time * 100.0).round() / 100.0 }))
        .collect();

    update!(song {
        sections: json!(sections)
    })
    .await?;

    Ok(Redirect::back().with("success", "Sections saved."))
}
