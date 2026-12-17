use laravel::http::sse::{Event, EventStream};
use laravel::prelude::*;
use laravel::task;
use tokio::sync::broadcast::Receiver;
use tokio::sync::broadcast::error::RecvError;

use crate::models::{LiveSession, Membership};

/// The team's live session each time it changes, for the phones following it and the leader.
pub async fn show(membership: Membership) -> EventStream {
    let team_id = membership.team.id;
    EventStream::channel(async move |sender| {
        let mut changes = LiveSession::changes();
        let mut sent = None;
        loop {
            let state = LiveSession::state(team_id).await?;
            if sent.as_ref() != Some(&state) {
                sender.send(Event::new("state", Json(state.clone()))).await?;
                sent = Some(state);
            }
            tokio::select! {
                () = changed(&mut changes, team_id) => {}
                () = task::sleep(3.seconds()) => {}
            }
        }
    })
}

async fn changed(changes: &mut Receiver<u64>, team_id: u64) {
    loop {
        match changes.recv().await {
            Ok(id) if id == team_id => return,
            Ok(_) => {}
            Err(RecvError::Lagged(_)) => return,
            Err(RecvError::Closed) => std::future::pending().await,
        }
    }
}
