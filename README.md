# Worship Tracks

A multitrack player for our church's worship and media team, built with **Laravel for Rust** and **React + Inertia**.

Upload each song's stems (click, guide, drums, bass, keys, pads…), plan the setlist, and mark which players are away. In **service mode** only the missing parts play from the track, plus the click and guide for the band's in-ears, so the live band sounds full even when the drummer is absent.

## Features

- **Multitrack player**: every stem plays sample-locked through the Web Audio API, with a vertical mixer (faders, pan, mute, solo, level meters), master volume and a waveform timeline.
- **Who's playing today?**: tap a part (Drums, Bass, Keys…) and its track switches on to cover the absent player.
- **In-ear split**: click and guide to the left output (in-ears), music to the right (front of house).
- **Section markers**: Intro, Verse, Chorus… Jump with `1`–`9` or `← →`, and loop a section for rehearsal with `L`.
- **Setlists and service mode**: a full-screen player with the song list, "up next" and auto-play.
- **Song library and stem uploads**: drag and drop WAV, MP3, M4A, FLAC or OGG files. The instrument is detected from the file name (`Drums.wav`, `EG1.wav`, `BGVs.wav`).
- **Team roles**: leaders manage songs, setlists and the team; members rehearse and run tracks.

## Running it

```sh
npm install
npm run build
cargo run -- migrate:fresh --seed   # demo team, 3 demo songs with generated stems, Sunday's setlist
cargo run                           # http://localhost:8000
```

Demo sign-in (development only): `leader@church.test` / `password` (leader), `drums@church.test` / `password` (member).

For development with hot reload, run `npm run dev`.

The database is SQLite (`storage/app/database.sqlite`). Stems are stored in `storage/app/public/songs/` and served from `/storage`.

## Importing many songs at once

Leaders can import from the browser: on the **Song Library** page, click **Import songs**, then choose your downloaded `.zip` files or a folder holding a folder or zip per song. Each song's title, artist, key and BPM are read from its name (see below) and shown for you to check and correct, and songs already in the library are left unticked. Then click **Import** and keep the window open while each song uploads. A zip can be up to 1 GB; for a bigger one, unzip it and choose the folder instead. The same import works from the command line too, as below.

Put your songs in one main folder, as subfolders or as the `.zip` files you downloaded (no need to unzip). Every audio file inside becomes a stem (WAV, MP3, M4A, OGG, FLAC, AIFF). When a download has a `MultiTracks` folder, only the stems in it are used, so reference mixes and `__MACOSX` files are left out.

The song's details come from its folder or zip name, in any of these styles:

| Name | Title | Artist | Key | BPM |
|---|---|---|---|---|
| `Way Maker - Sinach (E) 68bpm` | Way Maker | Sinach | E | 68 |
| `Goodness of God_Bethel_Key=Ab_OGG_` | Goodness of God | Bethel | Ab | |
| `Echo (In Jesus Name)-Charity Gayle-F major-125` | Echo (In Jesus Name) | Charity Gayle | F | 125 |
| `Charity Gayle - I Speak Jesus` | I Speak Jesus | Charity Gayle | | |
| `Build My Life` | Build My Life | | | |

An artist written first is recognised when the same name is already an artist in the library or appears in several downloads. Songs already in the library (same title) are skipped, so the import is safe to run again. Always preview first:

```shell
cargo run -- songs:import "/path/to/Worship Songs" --dry-run   # preview
cargo run -- songs:import "/path/to/Worship Songs"             # import
```

Anything read wrong can be fixed afterwards under Edit song.

## Changing a song's key or tempo

Open a song and click the **Key** button. Leaders can prepare any key up to six semitones up or down; the stems are pitch-shifted on the server with [Rubber Band](https://breakfastquay.com/rubberband/) (same tempo, natural-sounding voices) and saved as AAC, which takes about a minute per song. Click and guide stems are never shifted. Once a key is ready, anyone can switch to it, even mid-song.

The same menu has a **Tempo** control: step it down or up a BPM at a time (or 5% at a time for songs without a BPM), between 25% slower and 25% faster, then prepare the key you want at that tempo. At a new tempo every stem is stretched, click and guide included, so the click stays with the band, and section markers move to match. Markers can only be edited at the original tempo.

In a setlist, choose each song's key and tempo and save: keys that aren't ready start preparing straight away, and service mode opens each song in its setlist key.

The server needs Rubber Band, and macOS's built-in `afconvert`:

```shell
brew install rubberband
```

Changing a song's stems clears its prepared keys and tempos, since they no longer match.

## Tests

```sh
cargo test
npm run check
```
