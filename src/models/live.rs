use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, UdpSocket};
use std::sync::{Arc, LazyLock, Mutex, PoisonError};
use std::time::UNIX_EPOCH;

use laravel::model::model;
use laravel::prelude::*;
use laravel::storage;
use laravel::time::Timestamp;
use serde_json::{Value, json};
use tokio::sync::broadcast;

use super::{SONG_DISK, SetlistSong, Song, SongKey, User};
use crate::aac;

/// How long a phone counts as listening after it last checked in. Phones check in every 10 seconds.
const LISTENING_SECONDS: i64 = 25;
/// Bits per second of the copies phones download: plenty for in-ear monitoring.
const PHONE_BITRATE: u32 = 128_000;
const MAX_STEM_BYTES: u64 = 600 * 1024 * 1024;
/// Formats phones download as they are. Anything else, like WAV, they get as a far smaller AAC copy.
const COMPRESSED: [&str; 6] = ["m4a", "mp3", "aac", "ogg", "opus", "webm"];

/// The leader's playback that the band's phones follow: the song, the version of it being played,
/// and where it is. While playing, `position` is heard at `starts_at`, in milliseconds on the
/// server's clock.
#[model]
pub struct LiveSession {
    pub id: u64,
    pub team_id: u64,
    pub conductor_id: u64,
    /// The device leading, as it named itself: another device of the same leader must take over.
    pub conductor_device: Option<String>,
    pub setlist_id: Option<u64>,
    pub song_id: Option<u64>,
    #[default]
    pub semitones: i32,
    pub tempo: i32,
    #[default]
    pub playing: bool,
    #[default]
    pub position: f64,
    #[default]
    pub starts_at: i64,
    pub loop_start: Option<f64>,
    pub loop_end: Option<f64>,
    #[default]
    pub revision: i64,
    /// A setlist's click track playing instead of a song: its settings, for phones to make it.
    pub click: Option<Value>,
    /// The setlist item playing, when the leader plays from a setlist.
    pub entry_id: Option<u64>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

/// A phone following its team's live session, and the song it has ready to play.
#[model]
pub struct LiveListener {
    pub id: u64,
    pub team_id: u64,
    pub user_id: u64,
    pub song_id: Option<u64>,
    pub seen_at: Timestamp,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

/// Wakes the open live pages of a team when its session changes. Pages also look again every few
/// seconds, so they still catch up when the change was made by another server process.
static CHANGES: LazyLock<broadcast::Sender<u64>> = LazyLock::new(|| broadcast::channel(256).0);

impl LiveSession {
    pub async fn of_team(team_id: u64) -> laravel::Result<Option<LiveSession>> {
        LiveSession::query()
            .filter(LiveSession::team_id.eq(team_id))
            .first()
            .await
    }

    pub fn announce(team_id: u64) {
        let _ = CHANGES.send(team_id);
    }

    pub fn changes() -> broadcast::Receiver<u64> {
        CHANGES.subscribe()
    }

    /// What the phones need: the song with the stems of the version being played, where the
    /// leader is, and who is listening. `null` while the team isn't live.
    pub async fn state(team_id: u64) -> laravel::Result<Value> {
        let Some(live) = LiveSession::of_team(team_id).await? else {
            return Ok(Value::Null);
        };
        let conductor = User::find(live.conductor_id).await?;
        let song = match live.song_id {
            Some(id) => Song::find(id).await?,
            None => None,
        };
        let (song, tracks, chart) = match song {
            Some(song) => {
                let stems = song.stems().await?;
                let tracks = tracks_as_played(&song, live.semitones, live.tempo).await?;
                let chart = song.chart_summary();
                (
                    song.summary_as_played(&stems, live.semitones, live.tempo),
                    tracks,
                    chart,
                )
            }
            None => (Value::Null, Vec::new(), Value::Null),
        };

        Ok(json!({
            "revision": live.revision,
            "conductor": conductor.map(|user| json!({ "id": user.id, "name": user.name, "device": live.conductor_device })),
            "setlistId": live.setlist_id,
            "song": song,
            "chart": chart,
            "tracks": tracks,
            "semitones": live.semitones,
            "tempo": live.tempo,
            "playing": live.playing,
            "position": live.position,
            "startsAt": live.starts_at,
            "loop": live.loop_start.zip(live.loop_end).map(|(start, end)| json!({ "start": start, "end": end })),
            "click": live.click,
            "entryId": live.entry_id,
            "listeners": listeners(team_id, live.song_id, live.click.is_some()).await?,
            "next": up_next(&live).await?,
        }))
    }
}

/// The song's stems in the version with `semitones` and `tempo`, at the addresses phones download
/// them from. A version not made yet plays its stems as recorded.
async fn tracks_as_played(song: &Song, semitones: i32, tempo: i32) -> laravel::Result<Vec<Value>> {
    let stems = song.stems().await?;
    let keys = SongKey::for_song(song.id).await?;
    let versions = SongKey::versions(&keys, &stems).await?;
    let urls = &versions[format!("{semitones}:{tempo}")];
    Ok(stems
        .iter()
        .map(|track| {
            let url = urls[track.id.to_string()].as_str().unwrap_or(&track.url);
            let url = url
                .strip_prefix("/audio/")
                .map_or_else(|| url.to_string(), |path| format!("/live/audio/{path}"));
            json!({ "id": track.id, "name": track.name, "instrument": track.instrument, "url": url })
        })
        .collect())
}

/// The song after the leader's item in their setlist, in its planned version, so phones can
/// download it while this one plays. A click track comes next with nothing to download.
async fn up_next(live: &LiveSession) -> laravel::Result<Value> {
    let Some(setlist_id) = live.setlist_id else {
        return Ok(Value::Null);
    };
    let entries = SetlistSong::query()
        .filter(SetlistSong::setlist_id.eq(setlist_id))
        .order_by(SetlistSong::position)
        .order_by(SetlistSong::id)
        .get()
        .await?;
    let playing = live
        .entry_id
        .and_then(|id| entries.iter().position(|entry| entry.id == id))
        .or_else(|| {
            let song_id = live.song_id?;
            entries.iter().position(|entry| entry.song_id == Some(song_id))
        });
    let Some(entry) = playing.and_then(|index| entries.get(index + 1)) else {
        return Ok(Value::Null);
    };
    let Some(song_id) = entry.song_id else {
        return Ok(Value::Null);
    };
    let Some(song) = Song::find(song_id).await? else {
        return Ok(Value::Null);
    };
    Ok(json!({ "songId": song.id, "tracks": tracks_as_played(&song, entry.semitones, entry.tempo).await? }))
}

/// Copies being made, so phones asking for one file at once wait for a single copy.
static COPYING: LazyLock<Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>> = LazyLock::new(Default::default);

/// The file phones download for the song file at `path`: the file itself when it is compressed,
/// otherwise an AAC copy beside it, made the first time a phone asks. The copy is named after the
/// file's last change, so a file that changes gets a new copy.
pub async fn phone_copy(path: &str) -> laravel::Result<String> {
    // Laravel Cloud has no `afconvert`. Trying there would only load the whole file into memory
    // first, for every stem of a song at once, so phones get the file itself.
    if laravel::config().app.laravel_cloud {
        return Ok(path.to_string());
    }
    let (folder, file) = path.rsplit_once('/').unwrap_or(("", path));
    let extension = file
        .rsplit_once('.')
        .map(|(_, extension)| extension.to_ascii_lowercase())
        .unwrap_or_default();
    let disk = storage::disk(SONG_DISK)?;
    if COMPRESSED.contains(&extension.as_str()) || disk.missing(path).await? {
        return Ok(path.to_string());
    }
    let changed = disk
        .last_modified(path)
        .await?
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |since| since.as_secs());
    let copy = format!("{folder}/phone/{file}.{changed}.m4a");

    let lock = COPYING
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .entry(copy.clone())
        .or_default()
        .clone();
    let copying = lock.lock().await;
    let made = if disk.missing(&copy).await? {
        let audio = disk.get_with_limit(path, MAX_STEM_BYTES).await?;
        match aac::encode_bytes(&audio, &extension, PHONE_BITRATE).await {
            Ok(encoded) => disk.put(&copy, encoded).await.map(|()| true),
            Err(error) => {
                tracing::warn!(%error, path, "could not make a phone copy; phones get the original");
                Ok(false)
            }
        }
    } else {
        Ok(true)
    };
    drop(copying);
    COPYING.lock().unwrap_or_else(PoisonError::into_inner).remove(&copy);
    Ok(if made? { copy } else { path.to_string() })
}

/// The phones that checked in lately, and whether each has the leader's song ready. A click track
/// is always ready: phones make it themselves.
async fn listeners(team_id: u64, song_id: Option<u64>, clicking: bool) -> laravel::Result<Vec<Value>> {
    let since = Timestamp::now() - LISTENING_SECONDS.seconds();
    let listening = LiveListener::query()
        .filter(LiveListener::team_id.eq(team_id) & LiveListener::seen_at.gt(since))
        .get()
        .await?;
    let users = User::query()
        .filter(User::id.is_in(listening.iter().map(|listener| listener.user_id).collect::<Vec<_>>()))
        .order_by(User::name)
        .get()
        .await?;
    Ok(users
        .iter()
        .filter_map(|user| {
            let listener = listening.iter().find(|listener| listener.user_id == user.id)?;
            Some(json!({
                "id": user.id,
                "name": user.name,
                "instrument": user.instrument,
                "ready": clicking || (song_id.is_some() && listener.song_id == song_id),
            }))
        })
        .collect())
}

/// The address phones on the same network open, when the app listens beyond this computer. On
/// Laravel Cloud there is none: phones open the app's own address, which the leader's page shows.
pub fn lan_address() -> Option<String> {
    let config = laravel::config();
    if config.app.laravel_cloud {
        return None;
    }
    let server = &config.server;
    let host: IpAddr = server.host.parse().ok()?;
    if host.is_loopback() {
        return None;
    }
    let ip = if host.is_unspecified() { network_ip()? } else { host };
    Some(format!("http://{ip}:{}", server.port))
}

/// This computer's address on the Wi-Fi or wired network it shares with the band's phones.
fn network_ip() -> Option<IpAddr> {
    let routed = routed_ip();
    let addresses = network_addresses();
    if addresses.is_empty() {
        return routed.filter(|ip| !ip.is_loopback() && !ip.is_unspecified());
    }
    lan_ip(&addresses, routed).map(IpAddr::V4)
}

/// An IPv4 address of one of this computer's network interfaces that are up.
struct NetworkAddress {
    interface: String,
    ip: Ipv4Addr,
    /// A link to a single other end, as a VPN tunnel is, rather than a network phones share.
    point_to_point: bool,
}

/// Interfaces of networks that live inside this computer or lead away from the room: virtual
/// machines' and containers' networks, VPN tunnels, and Apple's device-to-device links.
const VIRTUAL_INTERFACES: &[&str] = &[
    "bridge", "vmnet", "vboxnet", "vnic", "docker", "br-", "veth", "virbr", "utun", "tun", "tap", "ppp", "ipsec", "wg",
    "zt", "awdl", "llw", "anpi",
];

/// The address phones on the same network open: the one this computer's traffic leaves from when
/// that is a network they share, otherwise the first private one. A connected VPN takes the
/// traffic through its tunnel, which phones can't reach.
fn lan_ip(addresses: &[NetworkAddress], routed: Option<IpAddr>) -> Option<Ipv4Addr> {
    let shared: Vec<Ipv4Addr> = addresses
        .iter()
        .filter(|address| {
            let ip = address.ip;
            !address.point_to_point
                && !ip.is_loopback()
                && !ip.is_link_local()
                && !ip.is_unspecified()
                && !VIRTUAL_INTERFACES
                    .iter()
                    .any(|prefix| address.interface.starts_with(prefix))
        })
        .map(|address| address.ip)
        .collect();
    shared
        .iter()
        .find(|ip| routed == Some(IpAddr::V4(**ip)))
        .or_else(|| shared.iter().find(|ip| ip.is_private()))
        .or_else(|| shared.first())
        .copied()
}

/// The address this computer's traffic to other networks leaves from. Connecting a UDP socket
/// sends nothing: it only picks the route.
fn routed_ip() -> Option<IpAddr> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("10.254.254.254:1").ok()?;
    socket.local_addr().ok().map(|address| address.ip())
}

#[cfg(unix)]
fn network_addresses() -> Vec<NetworkAddress> {
    use std::ffi::CStr;

    let mut list: *mut libc::ifaddrs = std::ptr::null_mut();
    // SAFETY: on success `list` holds a linked list the system made, valid until `freeifaddrs`.
    if unsafe { libc::getifaddrs(&mut list) } != 0 {
        return Vec::new();
    }
    let up = (libc::IFF_UP | libc::IFF_RUNNING) as libc::c_uint;
    let mut addresses = Vec::new();
    let mut entry = list;
    while !entry.is_null() {
        // SAFETY: `entry` is a node of that list, which is freed only after this loop.
        let interface = unsafe { &*entry };
        entry = interface.ifa_next;
        if interface.ifa_flags & up != up || interface.ifa_addr.is_null() {
            continue;
        }
        // SAFETY: a non-null `ifa_addr` points to a socket address, whose family says its kind.
        if i32::from(unsafe { (*interface.ifa_addr).sa_family }) != libc::AF_INET {
            continue;
        }
        // SAFETY: an `AF_INET` address is a `sockaddr_in`, and `ifa_name` is a C string.
        let (address, name) = unsafe {
            (
                &*interface.ifa_addr.cast::<libc::sockaddr_in>(),
                CStr::from_ptr(interface.ifa_name),
            )
        };
        addresses.push(NetworkAddress {
            interface: name.to_string_lossy().into_owned(),
            ip: Ipv4Addr::from(u32::from_be(address.sin_addr.s_addr)),
            point_to_point: interface.ifa_flags & (libc::IFF_POINTOPOINT as libc::c_uint) != 0,
        });
    }
    // SAFETY: the list came from `getifaddrs`, and nothing borrowed from it is used after this.
    unsafe { libc::freeifaddrs(list) };
    addresses
}

#[cfg(not(unix))]
fn network_addresses() -> Vec<NetworkAddress> {
    Vec::new()
}

#[cfg(test)]
mod tests {
    use std::net::{IpAddr, Ipv4Addr};

    use super::{NetworkAddress, lan_ip};

    fn address(interface: &str, ip: [u8; 4], point_to_point: bool) -> NetworkAddress {
        NetworkAddress {
            interface: interface.to_owned(),
            ip: Ipv4Addr::from(ip),
            point_to_point,
        }
    }

    #[test]
    fn finds_the_wifi_address_while_a_vpn_takes_the_traffic() {
        let addresses = [
            address("en0", [10, 0, 10, 120], false),
            address("bridge100", [172, 16, 43, 1], false),
            address("utun6", [192, 168, 11, 21], true),
        ];
        let routed = Some(IpAddr::from([192, 168, 11, 21]));
        assert_eq!(lan_ip(&addresses, routed), Some(Ipv4Addr::new(10, 0, 10, 120)));
    }

    #[test]
    fn prefers_the_network_the_traffic_leaves_from() {
        let addresses = [
            address("en0", [192, 168, 1, 20], false),
            address("en7", [10, 0, 0, 7], false),
        ];
        let routed = Some(IpAddr::from([10, 0, 0, 7]));
        assert_eq!(lan_ip(&addresses, routed), Some(Ipv4Addr::new(10, 0, 0, 7)));
        assert_eq!(lan_ip(&addresses, None), Some(Ipv4Addr::new(192, 168, 1, 20)));
    }

    #[test]
    fn skips_self_assigned_and_virtual_machine_addresses() {
        let addresses = [
            address("en0", [169, 254, 3, 9], false),
            address("vmnet8", [172, 16, 5, 1], false),
            address("en1", [192, 168, 0, 14], false),
        ];
        assert_eq!(lan_ip(&addresses, None), Some(Ipv4Addr::new(192, 168, 0, 14)));
        assert_eq!(lan_ip(&addresses[..2], None), None);
    }

    #[cfg(unix)]
    #[test]
    fn reads_this_computers_interfaces() {
        let addresses = super::network_addresses();
        assert!(
            addresses.iter().any(|address| address.ip == Ipv4Addr::LOCALHOST
                && address.interface.starts_with("lo")
                && !address.point_to_point),
            "the loopback interface is up on every computer"
        );
    }
}
