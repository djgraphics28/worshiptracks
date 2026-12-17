use laravel::http::NoContent;
use laravel::http::sse::{Event, EventStream};
use laravel::prelude::*;
use laravel::task;
use laravel::validation::InvalidInput;
use serde_json::{Value, json};
use tokio::sync::broadcast::Receiver;
use tokio::sync::broadcast::error::RecvError;

use crate::models::{LiveSession, LiveSignal, Membership};

/// The longest message, in bytes. A connection offer lists every network address of its device.
const MAX_BYTES: usize = 16 * 1024;

#[laravel::query]
pub struct Listener {
    /// The name the device chose for itself.
    #[validate(max_length(64), not_one_of("*"))]
    peer: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Signal {
    #[validate(required, max_length(64), not_one_of("*"))]
    from: String,
    /// The device it is for, or `*` for every phone.
    #[validate(required, max_length(64))]
    to: String,
    data: Value,
}

/// The talkback messages for one device as they arrive, so the leader's browser and the phones
/// can connect. It starts with `joined`: from then on, nothing sent to the device is missed.
pub async fn show(membership: Membership, Query(listener): Query<Listener>) -> laravel::Result<EventStream> {
    speaks_for(&membership, &listener.peer).await?;

    let team_id = membership.team.id;
    Ok(EventStream::channel(async move |sender| {
        let mut sent = LiveSignal::sent();
        let mut after = LiveSignal::latest(team_id).await?;
        sender
            .send(Event::new("joined", Json(json!({ "peer": listener.peer }))))
            .await?;
        loop {
            for signal in LiveSignal::waiting_for(team_id, &listener.peer, after).await? {
                after = signal.id;
                sender
                    .send(Event::new(
                        "signal",
                        Json(json!({ "from": signal.sender, "data": signal.body })),
                    ))
                    .await?;
            }
            tokio::select! {
                () = arrived(&mut sent, team_id) => {}
                () = task::sleep(1.seconds()) => {}
            }
        }
    }))
}

/// Passes a talkback message from one device to another, or to every phone.
pub async fn store(membership: Membership, Valid(signal): Valid<Signal>) -> laravel::Result<NoContent> {
    speaks_for(&membership, &signal.from).await?;
    if !signal.data.is_object() || signal.data.to_string().len() > MAX_BYTES {
        let mut errors = InvalidInput::new();
        errors.add("data", "The talkback message isn't one the app sends.");
        return Err(errors.into());
    }

    LiveSignal::send(membership.team.id, signal.from, signal.to, signal.data).await?;

    Ok(NoContent)
}

/// Phones connect to the device leading Live: only the leader may speak for it.
async fn speaks_for(membership: &Membership, peer: &str) -> laravel::Result<()> {
    let Some(live) = LiveSession::of_team(membership.team.id).await? else {
        return Ok(());
    };
    if live.conductor_device.as_deref() == Some(peer) && live.conductor_id != membership.user.id {
        return Err(laravel::abort(403));
    }

    Ok(())
}

async fn arrived(sent: &mut Receiver<u64>, team_id: u64) {
    loop {
        match sent.recv().await {
            Ok(id) if id == team_id => return,
            Ok(_) => {}
            Err(RecvError::Lagged(_)) => return,
            Err(RecvError::Closed) => std::future::pending().await,
        }
    }
}
