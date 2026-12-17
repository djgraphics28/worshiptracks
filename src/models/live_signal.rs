use std::sync::LazyLock;

use laravel::model::{create, model};
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde_json::Value;
use tokio::sync::broadcast;

/// How long a talkback message waits for the leader or phone it is for.
const KEEP_SECONDS: i64 = 60;

/// A talkback message on its way between the leader and a phone of the same team, as their
/// browsers connect the leader's microphone to the phone. `sender` and `recipient` are the names
/// the devices chose for themselves, and `*` is every phone.
#[model]
pub struct LiveSignal {
    pub id: u64,
    pub team_id: u64,
    pub sender: String,
    pub recipient: String,
    pub body: Value,
    pub created_at: Timestamp,
}

/// Wakes the talkback streams of a team on this server when it gets a message. Streams also look
/// every second, for messages that came in through another server process.
static SENT: LazyLock<broadcast::Sender<u64>> = LazyLock::new(|| broadcast::channel(256).0);

impl LiveSignal {
    pub const EVERYONE: &str = "*";

    pub async fn send(team_id: u64, sender: String, recipient: String, body: Value) -> laravel::Result<LiveSignal> {
        let signal = create!(LiveSignal {
            team_id,
            sender,
            recipient,
            body,
        })
        .await?;
        LiveSignal::query()
            .filter(LiveSignal::created_at.lt(Timestamp::now() - KEEP_SECONDS.seconds()))
            .delete()
            .await?;
        let _ = SENT.send(team_id);

        Ok(signal)
    }

    pub fn sent() -> broadcast::Receiver<u64> {
        SENT.subscribe()
    }

    /// The team's newest message, for a device that starts listening after it.
    pub async fn latest(team_id: u64) -> laravel::Result<u64> {
        let latest = LiveSignal::query()
            .filter(LiveSignal::team_id.eq(team_id))
            .max(LiveSignal::id)
            .await?;

        Ok(latest.unwrap_or(0))
    }

    /// The messages after `after` that are for `peer`, or for everyone, but not from it.
    pub async fn waiting_for(team_id: u64, peer: &str, after: u64) -> laravel::Result<Vec<LiveSignal>> {
        LiveSignal::query()
            .filter(
                LiveSignal::team_id.eq(team_id)
                    & LiveSignal::id.gt(after)
                    & (LiveSignal::recipient.eq(peer) | LiveSignal::recipient.eq(Self::EVERYONE))
                    & LiveSignal::sender.ne(peer),
            )
            .order_by(LiveSignal::id)
            .get()
            .await
    }
}
