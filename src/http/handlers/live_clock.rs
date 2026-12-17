use laravel::prelude::*;
use laravel::time::Timestamp;
use serde_json::{Value, json};

/// The server's clock, in milliseconds, which every phone lines its playback up with.
pub async fn show() -> Json<Value> {
    Json(json!({ "now": Timestamp::now().as_microsecond() as f64 / 1000.0 }))
}
