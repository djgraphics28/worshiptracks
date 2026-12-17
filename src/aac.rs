//! Encodes audio to AAC with macOS's `afconvert`, the format the library keeps its stems in.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use laravel::process::Process;
use laravel::time::ToSpan;

static ENCODES: AtomicU64 = AtomicU64::new(0);

/// The file at `input` (WAV, AIFF…) as AAC in an M4A file, at `bitrate` bits per second.
pub async fn encode(input: &Path, bitrate: u32) -> laravel::Result<Vec<u8>> {
    let output = scratch("m4a");
    let bitrate = bitrate.to_string();
    let result = Process::new([
        "afconvert",
        "-f",
        "m4af",
        "-d",
        "aac",
        "-b",
        &bitrate,
        input.to_str().unwrap_or_default(),
        output.to_str().unwrap_or_default(),
    ])
    .timeout(10.minutes())
    .run()
    .await;
    let bytes = match result {
        Ok(run) => match run.ensure_successful() {
            Ok(_) => tokio::fs::read(&output).await.map_err(laravel::Error::from),
            Err(error) => Err(error.into()),
        },
        Err(error) => Err(error),
    };
    let _ = tokio::fs::remove_file(&output).await;
    bytes
}

/// Like [`encode`], for audio in memory, such as a file read from a disk: `extension` says its format.
pub async fn encode_bytes(audio: &[u8], extension: &str, bitrate: u32) -> laravel::Result<Vec<u8>> {
    let input = scratch(extension);
    tokio::fs::write(&input, audio).await?;
    let encoded = encode(&input, bitrate).await;
    let _ = tokio::fs::remove_file(&input).await;
    encoded
}

fn scratch(extension: &str) -> PathBuf {
    std::env::temp_dir().join(format!(
        "worshiptracks-{}-{}.{extension}",
        std::process::id(),
        ENCODES.fetch_add(1, Ordering::Relaxed)
    ))
}
