use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::storage;
use serde_json::{Value, json};

use crate::models::{
    INSTRUMENTS, MANAGE_SONGS, Membership, RECORD, SONG_COLORS, SONG_DISK, Song, SongKey, SongSplit, Track,
};
use crate::separate::Demucs;

#[laravel::query]
pub struct SongSearch {
    q: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct SongForm {
    #[validate(required, max_length(150))]
    title: String,
    #[validate(max_length(150))]
    artist: Option<String>,
    #[validate(max_length(8))]
    song_key: Option<String>,
    #[validate(min_value(20), max_value(300))]
    bpm: Option<u32>,
    #[validate(max_length(8))]
    time_signature: Option<String>,
    #[validate(max_length(20))]
    color: Option<String>,
    #[validate(max_length(5000))]
    notes: Option<String>,
}

pub async fn index(
    membership: Membership,
    demucs: Inject<Demucs>,
    Query(search): Query<SongSearch>,
) -> laravel::Result<Page> {
    let mut query = Song::query()
        .filter(Song::team_id.eq(membership.team.id))
        .order_by(Song::title);
    if let Some(term) = search.q.as_deref().map(str::trim).filter(|term| !term.is_empty()) {
        let like = format!("%{term}%");
        query = query.filter(Song::title.like(like.clone()) | Song::artist.like(like));
    }
    let songs = query.get().await?;
    let ids: Vec<u64> = songs.iter().map(|song| song.id).collect();
    let mut tracks = Track::for_songs(&ids).await?;
    let mut splits = SongSplit::unfinished(&ids).await?;
    let rows: Vec<Value> = songs
        .iter()
        .map(|song| {
            let mut row = song.summary(&tracks.remove(&song.id).unwrap_or_default());
            row["split"] = json!(splits.remove(&song.id).map(|split| split.summary()));
            row
        })
        .collect();

    Ok(inertia::render(
        "songs/Index",
        props! {
            songs => rows,
            search => search.q,
            colors => SONG_COLORS,
            canManage => membership.can(MANAGE_SONGS),
            splitsHere => demucs.installed,
            deletable => songs.iter().filter(|song| song.can_be_deleted_by(&membership)).map(|song| song.id).collect::<Vec<_>>(),
        },
    ))
}

pub async fn show(membership: Membership, demucs: Inject<Demucs>, song: Song) -> laravel::Result<Page> {
    let user = &membership.user;
    let tracks = song.stems().await?;
    let keys = SongKey::for_song(song.id).await?;
    let split = SongSplit::for_song(song.id).await?;
    let original = match song.based_on {
        Some(id) => Song::query().filter(Song::id.eq(id)).first().await?,
        None => None,
    };
    let song_versions: Vec<Value> = Song::query()
        .filter(Song::based_on.eq(song.id))
        .order_by(Song::version_name)
        .get()
        .await?
        .iter()
        .map(|version| json!({ "id": version.id, "name": version.version_name, "mine": version.created_by == Some(user.id) }))
        .collect();

    Ok(inertia::render(
        "songs/Show",
        props! {
            song => song.summary(&tracks),
            split => split.as_ref().map(SongSplit::summary),
            splitsHere => demucs.installed,
            keys => keys.iter().map(SongKey::summary).collect::<Vec<_>>(),
            versions => SongKey::versions(&keys, &tracks).await?,
            tracks,
            canManage => song.can_be_managed_by(&membership),
            canDelete => song.can_be_deleted_by(&membership),
            canRecord => membership.can(RECORD),
            chart => song.chart_summary(),
            notes => song.notes,
            original => original.map(|original| json!({ "id": original.id, "title": original.title, "versionName": original.version_name })),
            songVersions => song_versions,
        },
    ))
}

pub async fn store(membership: Membership, Valid(form): Valid<SongForm>) -> laravel::Result<Redirect> {
    let song = create!(Song {
        team_id: membership.team.id,
        title: form.title.trim().to_owned(),
        artist: blank_to_none(form.artist),
        song_key: blank_to_none(form.song_key),
        bpm: form.bpm,
        time_signature: form.time_signature.unwrap_or_else(|| "4/4".to_owned()),
        color: color_or_default(form.color),
        sections: json!([]),
        notes: blank_to_none(form.notes),
        created_by: membership.user.id,
    })
    .await?;

    Ok(Redirect::to(format!("/songs/{}/edit", song.id)).with("success", "Song added. Now upload its stems."))
}

pub async fn edit(membership: Membership, song: Song) -> laravel::Result<Page> {
    let tracks = song.stems().await?;
    let can_delete = song.can_be_deleted_by(&membership);

    Ok(inertia::render(
        "songs/Edit",
        props! {
            song => song.summary(&tracks),
            notes => song.notes,
            tracks,
            instruments => INSTRUMENTS,
            colors => SONG_COLORS,
            canDelete => can_delete,
        },
    ))
}

pub async fn update(mut song: Song, Valid(form): Valid<SongForm>) -> laravel::Result<Redirect> {
    update!(song {
        title: form.title.trim().to_owned(),
        artist: blank_to_none(form.artist),
        song_key: blank_to_none(form.song_key),
        bpm: form.bpm,
        time_signature: form.time_signature.unwrap_or_else(|| "4/4".to_owned()),
        color: color_or_default(form.color),
        notes: blank_to_none(form.notes),
    })
    .await?;

    Ok(Redirect::back().with("success", "Song saved."))
}

pub async fn destroy(song: Song) -> laravel::Result<Redirect> {
    SongKey::forget_song(song.id).await?;
    storage::disk(SONG_DISK)?
        .delete_directory(&format!("songs/{}", song.id))
        .await?;
    let title = song.title.clone();
    song.delete().await?;

    Ok(Redirect::to("/songs").with("success", format!("“{title}” was deleted.")))
}

pub(crate) fn blank_to_none(value: Option<String>) -> Option<String> {
    value
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
}

fn color_or_default(color: Option<String>) -> String {
    color
        .filter(|color| SONG_COLORS.contains(&color.as_str()))
        .unwrap_or_else(|| "violet".to_owned())
}
