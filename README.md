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

Leaders can import from the browser: on the **Song Library** page, click **Import songs**, then choose your downloaded `.zip` files or a folder holding a folder or zip per song. Each song's title, artist, key and BPM are read from its name (see below) and shown for you to check and correct, and songs already in the library are left unticked. Then click **Import** and keep the window open while each song uploads. A zip can be up to 3 GB; for a bigger one, unzip it and choose the folder instead. The same import works from the command line too, as below.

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

## Exporting

- **A song's stems:** in the player, **Export → Stems as a zip**. The zip is named like
  `Way Maker - Sinach (E) 68bpm.zip` and holds the stems plus a `song.json` with the markers,
  notes and mix, so **Import songs** brings the song back as it was. When the player is in a
  prepared key or tempo, **Stems in Key G · 120 BPM** exports those stems instead.
- **A mixdown:** **Export → Mixdown of this mix** renders what you hear (muted parts, faders,
  key and tempo) into one M4A, named like `Way Maker (No Drums, with click).m4a`. Every team
  member can do this, to rehearse with at home.
- **The whole library:** **Back up library** in the Song Library downloads one zip with a zip
  per song. To restore it, unzip it and choose the folder in **Import songs**.
- **A setlist:** **Export** on a setlist downloads its songs in the keys and tempos chosen for
  that service, with a `Setlist.txt` running order. **Print** shows a running order with keys,
  tempos, sections and notes to print or save as PDF.

Zips are streamed as they're written, so even a large library downloads without filling the
disk. Exporting stems and backups is for leaders; a song zip can be imported if it's up to 3 GB.

## Recording your own parts: the Studio

**Studio** in the sidebar is the recording room, open to everyone on the team:

- **Start a new song** with a title, key, tempo and time signature. It begins with a click at
  that tempo, named like "New Mercies · Sarah's song".
- **Make your version of a song** copies a library song into one named like
  "Way Maker · Sarah's version". The stems are linked rather than copied, so a version takes no
  extra disk space, and the original stays as it is.
- **Your songs** lists both. Only you (and the leaders) can change them. Leaders can also record
  straight into the original songs: **Open in Studio** on any song's player.

In a song, every stem is a lane under one transport (play, stop, record, the bar and beat, the
click and the count-in), like a home recording app:

1. Press a lane's **●** to arm it, and choose the input channel (or stereo pair) it records from;
   its meter shows the level. Arm an existing stem to record over part of it, or **Add track** for
   a new one. Arm several to record several players at once, such as vocals on input 1 and
   acoustic guitar on input 2.
2. Click the ruler or a lane where to start, then press **Record** (or R). The count-in plays,
   and the take draws into its lanes as you play. Press **Stop** or Space when done.
3. Listen back with play, then **Keep take** or **Discard**. Recording over a stem replaces only
   the stretch you recorded and keeps the rest.

The input button at the right of the transport chooses the audio interface and sets the **delay
compensation** that keeps takes in time. Sound takes a few milliseconds to leave the computer,
reach the musician and come back in, so takes are moved earlier by that much. The browser's
estimate is a start; for the exact figure, send the computer's sound back into one input (on the
mixer, route the computer's channel to an aux that feeds the interface) and press **Measure**.

### With a Behringer XR16

The XR16 can't send its channels to a computer: its USB port only records stereo to a USB stick
(the XR18 is the model with a USB audio interface). Two ways to record with it:

- **Through an audio interface:** send each musician's channel to an XR16 aux output (post-fader
  sends, or direct outs on the aux), and connect those outputs to the line inputs of a USB audio
  interface on the computer. In Chrome, the Studio records two inputs at a time (Chrome gives web
  pages only the first two channels of an interface), so record two parts per pass and layer them.
  Monitor through the XR16 as usual: the recorder doesn't play inputs back.
- **From the USB stick:** record the stereo mix on the XR16 while the band plays to the app's
  click, then add the file as a stem in **Edit song**.

Recording needs a secure page, so open the app on the recording computer at
`http://localhost:8000` (or over HTTPS), and allow the microphone when the browser asks.

## Mute groups

Over the track list, the team's mute groups (Rhythm, Guitars, Keys and Vocals to start with) mute
every stem of their instruments in one press, and bring them back with the next. Leaders change
the groups with the settings button beside them; the groups apply to every song.

## Splitting a song into stems

For a song that never came as multitracks, **Split a song** in the library takes one finished
recording (MP3, M4A, WAV, FLAC or OGG). The server separates it with
[Demucs](https://github.com/facebookresearch/demucs) into Drums, Bass, Guitar, Keys, Vocals and
Other, in about two minutes per song. Stems with nothing in them are left out. Songs are split one
at a time, and the recording is kept until the split works, so a failed one can be tried again.

With **Add a click track** ticked, a click is made by following the drums' beat. It needs a song
with one steady tempo. Typing the BPM helps; without it the tempo is found too, though it may come
out at half or double (63 instead of 126). If the drums don't keep a steady tempo, the song gets no
click and its page says why.

Split stems are good enough to cover a missing player, but not studio quality: expect a little
bleed between them, and the Keys stem is the roughest. Only upload recordings your church has the
rights to use.

Demucs runs from a Python 3.12 virtualenv in `.demucs` (about 530 MB, plus the model on first use):

```shell
brew install python@3.12
python3.12 -m venv .demucs
.demucs/bin/pip install "torch==2.5.1" "torchaudio==2.5.1" soundfile demucs
```

To use a Demucs installed elsewhere, set `DEMUCS_BIN` to its path.

## Tests

```sh
cargo test
npm run check
```
