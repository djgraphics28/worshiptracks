//! Reads songs from downloaded multitracks: a folder or .zip per song, named like
//! "Way Maker - Sinach (E) 68bpm". Used by the `songs:import` command and the library's import.

use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};

use laravel::model::{create, update};
use laravel::storage;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use zip::ZipArchive;

use crate::models::{INSTRUMENTS, SONG_COLORS, SONG_DISK, Song, Track, audio_url, default_volume, guess_instrument};

pub const AUDIO: &[&str] = &["wav", "mp3", "m4a", "ogg", "flac", "aif", "aiff"];

/// Creates a song from what its name says; its stems are added with [`add_stem`].
pub async fn create_song(
    team_id: u64,
    details: &SongDetails,
    color: usize,
    created_by: Option<u64>,
) -> laravel::Result<Song> {
    create!(Song {
        team_id,
        title: details.title.chars().take(120).collect::<String>(),
        artist: details.artist.clone(),
        song_key: details.key.clone(),
        bpm: details.bpm,
        time_signature: "4/4",
        color: SONG_COLORS[color % SONG_COLORS.len()],
        sections: json!([]),
        notes: None::<String>,
        created_by,
    })
    .await
}

/// Stores one stem's audio as the song's next track.
pub async fn add_stem(
    song: &Song,
    position: usize,
    name: &str,
    extension: &str,
    bytes: Vec<u8>,
) -> laravel::Result<Track> {
    let disk = storage::disk(SONG_DISK)?;
    let size = bytes.len() as u64;
    let instrument = guess_instrument(name);
    let path = format!("songs/{}/{}-{}.{}", song.id, position + 1, slug(name), extension);
    disk.put(&path, bytes).await?;
    let url = audio_url(&path);

    create!(Track {
        song_id: song.id,
        name: name.chars().take(80).collect::<String>(),
        instrument,
        path,
        url,
        mime: mime_for(extension),
        size,
        volume: default_volume(instrument),
        pan: 0i32,
        position: position as u32,
    })
    .await
}

/// Names known to be artists: the library's, plus names that several of the new songs share.
pub fn known_artists<'a>(library: &[Song], names: impl IntoIterator<Item = &'a NameParts>) -> HashSet<String> {
    let mut artists: HashSet<String> = library
        .iter()
        .filter_map(|song| song.artist.as_ref().map(|artist| artist.to_lowercase()))
        .collect();
    artists.extend(names_in_several(names));
    artists
}

/// The stems in a zip, by their index in it.
pub fn zip_stems(zip: &Path) -> std::io::Result<Vec<Stem<usize>>> {
    let mut archive = ZipArchive::new(File::open(zip)?).map_err(std::io::Error::other)?;
    let mut entries = Vec::new();
    for index in 0..archive.len() {
        let file = archive.by_index(index).map_err(std::io::Error::other)?;
        if let Some(relative) = file.enclosed_name().filter(|_| !file.is_dir()) {
            entries.push((relative, index));
        }
    }
    Ok(pick_stems(entries))
}

/// What a zip exported by Worship Tracks says about its song, beyond the stems.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportedSong {
    time_signature: Option<String>,
    color: Option<String>,
    #[serde(default)]
    sections: Value,
    notes: Option<String>,
    chart: Option<ExportedChart>,
    #[serde(default)]
    tracks: Vec<ExportedTrack>,
}

#[derive(Deserialize)]
struct ExportedChart {
    text: String,
    #[serde(default)]
    timing: Value,
}

#[derive(Deserialize)]
struct ExportedTrack {
    file: String,
    name: String,
    instrument: String,
    volume: u32,
    pan: i32,
}

/// Brings back the markers, notes, chord chart and mix of a song exported by Worship Tracks, from the
/// song.json in its zip. `added` pairs each stem's index in the zip with the track made from it.
/// Zips from anywhere else have no song.json and are left as imported.
pub async fn apply_exported(
    song: Song,
    archive: &mut ZipArchive<File>,
    added: &[(usize, Track)],
) -> laravel::Result<()> {
    let exported: ExportedSong = match archive.by_name(crate::export::DETAILS_FILE) {
        Ok(file) => match serde_json::from_reader(file) {
            Ok(exported) => exported,
            Err(_) => return Ok(()),
        },
        Err(_) => return Ok(()),
    };

    let mut song = song;
    let sections = if exported.sections.is_array() {
        exported.sections
    } else {
        json!([])
    };
    let (chart, chart_timing) = match exported
        .chart
        .filter(|chart| !chart.text.trim().is_empty() && chart.text.chars().count() <= 15_000)
    {
        Some(chart) => {
            let timing = if chart.timing.is_array() {
                chart.timing
            } else {
                json!([])
            };
            (Some(chart.text), Some(timing))
        }
        None => (None, None),
    };
    update!(song {
        time_signature: exported
            .time_signature
            .filter(|signature| signature.len() <= 8)
            .unwrap_or_else(|| song.time_signature.clone()),
        color: exported
            .color
            .filter(|color| SONG_COLORS.contains(&color.as_str()))
            .unwrap_or_else(|| song.color.clone()),
        sections,
        notes: exported.notes.filter(|notes| !notes.trim().is_empty()),
        chart,
        chart_timing,
    })
    .await?;

    for (index, track) in added {
        let file = archive
            .by_index(*index)
            .map_err(std::io::Error::other)?
            .enclosed_name()
            .and_then(|path| path.file_name().map(|name| name.to_string_lossy().into_owned()));
        let Some(details) = file.and_then(|file| exported.tracks.iter().find(|details| details.file == file)) else {
            continue;
        };
        let mut track = track.clone();
        let instrument = if INSTRUMENTS.contains(&details.instrument.as_str()) {
            details.instrument.clone()
        } else {
            track.instrument.clone()
        };
        update!(track {
            name: details.name.chars().take(80).collect::<String>(),
            instrument,
            volume: details.volume.min(100),
            pan: details.pan.clamp(-100, 100),
        })
        .await?;
    }
    Ok(())
}

pub fn read_zip_entry(archive: &mut ZipArchive<File>, index: usize) -> std::io::Result<Vec<u8>> {
    let mut file = archive.by_index(index).map_err(std::io::Error::other)?;
    let mut bytes = Vec::with_capacity(file.size() as usize);
    file.read_to_end(&mut bytes)?;
    Ok(bytes)
}

/// A song to import from disk: a folder or a zip, and the stems found in it.
pub struct Source {
    pub name: String,
    pub details: NameParts,
    pub archive: Option<PathBuf>,
    pub stems: Vec<Stem<Location>>,
}

/// An audio file picked as a stem, and where to find it: on disk, in a zip, or in an upload.
pub struct Stem<L> {
    pub name: String,
    pub extension: String,
    pub location: L,
}

pub enum Location {
    File(PathBuf),
    Zip(usize),
}

impl Stem<Location> {
    pub fn read(&self, archive: Option<&mut ZipArchive<File>>) -> std::io::Result<Vec<u8>> {
        match (&self.location, archive) {
            (Location::File(path), _) => std::fs::read(path),
            (Location::Zip(index), Some(archive)) => read_zip_entry(archive, *index),
            (Location::Zip(_), None) => Err(std::io::Error::other("the stem's zip is not open")),
        }
    }
}

pub fn find_sources(path: &Path) -> std::io::Result<Vec<Source>> {
    if is_zip(path) {
        return Ok(vec![zip_source(path)?]);
    }
    let mut entries: Vec<PathBuf> = std::fs::read_dir(path)?.flatten().map(|entry| entry.path()).collect();
    entries.sort();

    let mut sources = Vec::new();
    for entry in entries {
        if entry.is_dir() {
            sources.push(folder_source(&entry));
        } else if is_zip(&entry) {
            sources.push(zip_source(&entry)?);
        }
    }
    if sources.iter().all(|source| source.stems.is_empty()) {
        let own = folder_source(path);
        if !own.stems.is_empty() {
            return Ok(vec![own]);
        }
    }
    Ok(sources)
}

fn folder_source(folder: &Path) -> Source {
    let mut files = Vec::new();
    collect_files(folder, folder, &mut files);
    let entries = files
        .into_iter()
        .map(|(relative, path)| (relative, Location::File(path)))
        .collect();
    source(display_name(folder), None, entries)
}

fn zip_source(zip: &Path) -> std::io::Result<Source> {
    let name = display_name(zip);
    Ok(Source {
        details: NameParts::parse(&name),
        name,
        archive: Some(zip.to_owned()),
        stems: zip_stems(zip)?
            .into_iter()
            .map(|stem| Stem {
                name: stem.name,
                extension: stem.extension,
                location: Location::Zip(stem.location),
            })
            .collect(),
    })
}

fn source(name: String, archive: Option<PathBuf>, entries: Vec<(PathBuf, Location)>) -> Source {
    Source {
        details: NameParts::parse(&name),
        name,
        archive,
        stems: pick_stems(entries),
    }
}

fn collect_files(root: &Path, folder: &Path, files: &mut Vec<(PathBuf, PathBuf)>) {
    let Ok(entries) = std::fs::read_dir(folder) else { return };
    for path in entries.flatten().map(|entry| entry.path()) {
        if path.is_dir() {
            collect_files(root, &path, files);
        } else if let Ok(relative) = path.strip_prefix(root) {
            files.push((relative.to_owned(), path.clone()));
        }
    }
}

/// Keeps the audio files, leaving out macOS metadata and, when the download has a
/// "MultiTracks" folder, the reference mixes kept beside it.
pub fn pick_stems<L>(entries: Vec<(PathBuf, L)>) -> Vec<Stem<L>> {
    let hidden = |path: &Path| {
        path.components().any(|part| {
            let part = part.as_os_str().to_string_lossy();
            part.starts_with('.') || part.eq_ignore_ascii_case("__MACOSX")
        })
    };
    let in_multitracks = |path: &Path| {
        path.parent().is_some_and(|parent| {
            parent.components().any(|part| {
                let part = part.as_os_str().to_string_lossy().to_lowercase();
                part == "multitracks" || part == "stems"
            })
        })
    };

    let audio: Vec<(PathBuf, L)> = entries
        .into_iter()
        .filter(|(path, _)| !hidden(path))
        .filter(|(path, _)| {
            path.extension()
                .is_some_and(|ext| AUDIO.contains(&ext.to_string_lossy().to_lowercase().as_str()))
        })
        .collect();
    let only_multitracks = audio.iter().any(|(path, _)| in_multitracks(path));

    let mut seen = HashSet::new();
    let mut stems: Vec<Stem<L>> = audio
        .into_iter()
        .filter(|(path, _)| !only_multitracks || in_multitracks(path))
        .filter_map(|(path, location)| {
            let name = path.file_stem()?.to_string_lossy().replace('_', " ").trim().to_owned();
            let extension = path.extension()?.to_string_lossy().to_lowercase();
            seen.insert(name.to_lowercase()).then_some(Stem {
                name,
                extension,
                location,
            })
        })
        .collect();
    stems.sort_by_key(|stem| {
        let instrument = guess_instrument(&stem.name);
        (
            INSTRUMENTS.iter().position(|known| *known == instrument),
            stem.name.to_lowercase(),
        )
    });
    stems
}

/// What a song's folder or zip name says: its title and artist in some order, a key and a tempo.
#[derive(Debug, Default, PartialEq)]
pub struct NameParts {
    names: Vec<String>,
    key: Option<String>,
    bpm: Option<u32>,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct SongDetails {
    pub title: String,
    pub artist: Option<String>,
    pub key: Option<String>,
    pub bpm: Option<u32>,
}

impl NameParts {
    pub fn parse(name: &str) -> Self {
        let name = without_drive_suffix(name);
        let parts: Vec<&str> = if name.contains(" - ") {
            name.split(" - ").collect()
        } else if let Some(separator) = ['_', '-']
            .into_iter()
            .find(|separator| name.contains(*separator) && name.split(*separator).any(is_tag))
        {
            name.split(separator).collect()
        } else {
            vec![name]
        };

        let mut parsed = Self::default();
        for part in parts.into_iter().map(str::trim).filter(|part| !part.is_empty()) {
            if let Some(key) = key_of(part) {
                parsed.key = Some(key);
            } else if let Some(bpm) = tempo_of(part) {
                parsed.bpm = Some(bpm);
            } else if !is_format(part) {
                parsed.read_words(part);
            }
        }
        parsed
    }

    /// Reads one part word by word, taking out a bracketed key like "(E)" and a tempo like "68bpm".
    fn read_words(&mut self, part: &str) {
        let mut words: Vec<&str> = Vec::new();
        for word in part.split_whitespace() {
            let bare = word.trim_matches(['(', ')', '[', ']', ',']);
            let lower = bare.to_lowercase();
            if let Some(bpm) = lower.strip_suffix("bpm").and_then(|n| n.parse::<f32>().ok()) {
                self.bpm = Some(bpm.round() as u32);
            } else if lower == "bpm" && words.last().is_some_and(|n| n.parse::<u32>().is_ok()) {
                self.bpm = words.pop().and_then(|n| n.parse().ok());
            } else if bare != word && is_key(bare) {
                self.key = Some(bare.to_owned());
            } else {
                words.push(word);
            }
        }
        let text = words.join(" ").replace('_', " ");
        if !text.is_empty() {
            self.names.push(text);
        }
    }

    /// Tells the title from the artist: a name already known as an artist (in the library, or
    /// shared by several downloads) is the artist; otherwise the title comes first.
    pub fn resolve(&self, artists: &HashSet<String>) -> SongDetails {
        let mut names = self.names.clone();
        if names.len() >= 2 && artists.contains(&names[0].to_lowercase()) && !artists.contains(&names[1].to_lowercase())
        {
            names.swap(0, 1);
        }
        let mut names = names.into_iter();
        SongDetails {
            title: names.next().unwrap_or_default(),
            artist: names.next(),
            key: self.key.clone(),
            bpm: self.bpm,
        }
    }
}

fn names_in_several<'a>(songs: impl IntoIterator<Item = &'a NameParts>) -> HashSet<String> {
    let mut counts: HashMap<String, usize> = HashMap::new();
    for details in songs {
        let unique: HashSet<String> = details.names.iter().map(|name| name.to_lowercase()).collect();
        for name in unique {
            *counts.entry(name).or_default() += 1;
        }
    }
    counts
        .into_iter()
        .filter(|(_, count)| *count > 1)
        .map(|(name, _)| name)
        .collect()
}

/// Google Drive names a downloaded zip like "Song-20261214T221253Z-1-001".
fn without_drive_suffix(name: &str) -> &str {
    let mut pieces = name.rsplitn(4, '-');
    let (Some(part), Some(number), Some(stamp), Some(rest)) =
        (pieces.next(), pieces.next(), pieces.next(), pieces.next())
    else {
        return name;
    };
    let is_stamp =
        stamp.len() == 16 && stamp.ends_with('Z') && stamp.chars().filter(char::is_ascii_digit).count() == 14;
    let numbers = [part, number]
        .iter()
        .all(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit()));
    if is_stamp && numbers { rest } else { name }
}

fn is_tag(part: &str) -> bool {
    key_of(part).is_some() || tempo_of(part).is_some() || is_format(part)
}

fn is_format(part: &str) -> bool {
    let lower = part.trim().to_lowercase();
    AUDIO.contains(&lower.as_str()) || matches!(lower.as_str(), "stems" | "multitracks" | "multitrack" | "mp4")
}

/// "Ab", "F major", "C# minor", "Key=Ab" or "Key: Bm" → the key, written like "Ab" or "C#m".
fn key_of(part: &str) -> Option<String> {
    let part = part.trim();
    let part = match part.get(..3) {
        Some(prefix) if prefix.eq_ignore_ascii_case("key") => {
            let rest = part[3..].trim_start_matches([' ', '=', ':']);
            if rest.len() == part.len() - 3 {
                return None;
            }
            rest
        }
        _ => part,
    };
    let mut words = part.split_whitespace();
    let note = words.next()?;
    let quality = words.next().map(str::to_lowercase);
    if words.next().is_some() || !is_key(note) {
        return None;
    }
    match quality.as_deref() {
        None | Some("major" | "maj") => Some(note.to_owned()),
        Some("minor" | "min") if !note.ends_with('m') => Some(format!("{note}m")),
        _ => None,
    }
}

/// "125", "125bpm" or "125.00 BPM" → 125, for tempos a worship song could have.
fn tempo_of(part: &str) -> Option<u32> {
    let lower = part.trim().to_lowercase();
    let number = lower.strip_suffix("bpm").unwrap_or(&lower).trim();
    let bpm = number.parse::<f32>().ok()?.round() as u32;
    (30..=300).contains(&bpm).then_some(bpm)
}

fn is_key(word: &str) -> bool {
    let mut chars = word.chars();
    chars.next().is_some_and(|note| ('A'..='G').contains(&note))
        && matches!(chars.as_str(), "" | "b" | "#" | "m" | "bm" | "#m")
}

fn is_zip(path: &Path) -> bool {
    path.is_file() && path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("zip"))
}

pub fn display_name(path: &Path) -> String {
    let name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    match name.rsplit_once('.') {
        Some((stem, ext)) if ext.eq_ignore_ascii_case("zip") => stem.to_owned(),
        _ => name,
    }
}

pub(crate) fn slug(name: &str) -> String {
    let slug: String = name
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    slug.split('-')
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("-")
}

fn mime_for(extension: &str) -> &'static str {
    match extension {
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "ogg" => "audio/ogg",
        "flac" => "audio/flac",
        "aif" | "aiff" => "audio/aiff",
        _ => "audio/wav",
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::{NameParts, SongDetails};

    fn read(name: &str, artists: &[&str]) -> SongDetails {
        let artists: HashSet<String> = artists.iter().map(|artist| artist.to_lowercase()).collect();
        NameParts::parse(name).resolve(&artists)
    }

    fn song(title: &str, artist: Option<&str>, key: Option<&str>, bpm: Option<u32>) -> SongDetails {
        SongDetails {
            title: title.to_owned(),
            artist: artist.map(str::to_owned),
            key: key.map(str::to_owned),
            bpm,
        }
    }

    #[test]
    fn reads_song_details_from_many_naming_styles() {
        for (name, expected) in [
            (
                "Way Maker - Sinach (E) 68bpm",
                song("Way Maker", Some("Sinach"), Some("E"), Some(68)),
            ),
            (
                "Goodness of God [Ab] 63 BPM",
                song("Goodness of God", None, Some("Ab"), Some(63)),
            ),
            (
                "Goodness of God_Bethel_Key=Ab_OGG_",
                song("Goodness of God", Some("Bethel"), Some("Ab"), None),
            ),
            (
                "Goodness of God_Bethel_Key=Ab_OGG_-20261214T221253Z-1-001",
                song("Goodness of God", Some("Bethel"), Some("Ab"), None),
            ),
            (
                "Echo (In Jesus Name)-Charity Gayle-F major-125",
                song("Echo (In Jesus Name)", Some("Charity Gayle"), Some("F"), Some(125)),
            ),
            (
                "Jireh_Elevation Worship_WAV",
                song("Jireh", Some("Elevation Worship"), None, None),
            ),
            ("Build_My_Life", song("Build My Life", None, None, None)),
            ("Keystone_Hillsong_OGG", song("Keystone", Some("Hillsong"), None, None)),
            (
                "Oceans-Hillsong-D minor",
                song("Oceans", Some("Hillsong"), Some("Dm"), None),
            ),
            ("Spirit-Filled Life", song("Spirit-Filled Life", None, None, None)),
            ("01. 10,000 Reasons", song("01. 10,000 Reasons", None, None, None)),
        ] {
            assert_eq!(read(name, &[]), expected, "{name}");
        }
    }

    #[test]
    fn a_known_artist_written_first_is_not_taken_for_the_title() {
        assert_eq!(
            read("Charity Gayle - I Speak Jesus", &["Charity Gayle"]),
            song("I Speak Jesus", Some("Charity Gayle"), None, None)
        );
        assert_eq!(
            read("Charity Gayle - I Speak Jesus", &[]),
            song("Charity Gayle", Some("I Speak Jesus"), None, None)
        );
    }
}
