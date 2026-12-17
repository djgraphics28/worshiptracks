use laravel::model::update;
use laravel::prelude::*;
use serde_json::json;

use crate::models::Song;

#[laravel::input]
#[validate(authenticated)]
pub struct ChartForm {
    #[validate(max_length(15000))]
    chart: Option<String>,
    #[serde(default)]
    #[validate(max_items(2000))]
    timing: Vec<Cue>,
}

/// When a line of the chart is sung, in seconds at the recorded tempo.
#[laravel::input]
pub struct Cue {
    #[validate(required, max_length(300))]
    line: String,
    #[validate(min_value(0), max_value(7200))]
    time: f64,
}

/// Saves the song's chords and lyrics, and when each line is sung. An empty chart removes it.
pub async fn update(mut song: Song, Valid(form): Valid<ChartForm>) -> laravel::Result<Redirect> {
    let chart = form
        .chart
        .map(|chart| chart.trim_end().to_owned())
        .filter(|chart| !chart.trim().is_empty());
    let timing = chart.as_ref().map(|_| {
        let cues: Vec<_> = form
            .timing
            .iter()
            .map(|cue| json!({ "line": cue.line, "time": (cue.time * 100.0).round() / 100.0 }))
            .collect();
        json!(cues)
    });
    let message = if chart.is_some() {
        "Chart saved."
    } else {
        "Chart removed."
    };

    update!(song {
        chart,
        chart_timing: timing,
    })
    .await?;

    Ok(Redirect::back().with("success", message))
}
