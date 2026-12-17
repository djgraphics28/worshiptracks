use laravel::axum::extract::FromRequestParts;
use laravel::axum::http::request::Parts;
use laravel::model::{BelongsTo, Faker, IntoCreate, create, factory, model, update};
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde_json::{Value, json};

use super::{MuteGroup, User};

pub const MANAGE_SONGS: &str = "manage_songs";
pub const DELETE_SONGS: &str = "delete_songs";
pub const MANAGE_SETLISTS: &str = "manage_setlists";
pub const RECORD: &str = "record";
pub const MANAGE_TEAM: &str = "manage_team";

/// Everything a role can allow, with how the roles page explains it. Everyone in a team may
/// open its songs and setlists, play them and download mixdowns.
pub const PERMISSIONS: [(&str, &str, &str); 5] = [
    (
        MANAGE_SONGS,
        "Manage songs",
        "Add, import, split and edit songs and their stems, and set the mute groups",
    ),
    (
        DELETE_SONGS,
        "Delete songs",
        "Delete songs from the library with all their stems and keys. Members can always delete their own versions",
    ),
    (MANAGE_SETLISTS, "Plan setlists", "Create, change and export setlists"),
    (
        RECORD,
        "Record in the Studio",
        "Start songs, make their own versions and record parts",
    ),
    (
        MANAGE_TEAM,
        "Manage the team",
        "Invite people, change their roles, and edit roles and permissions",
    ),
];

pub const OWNER: &str = "owner";

/// The roles every team starts with. The owner's is fixed; the rest can be changed.
const PRESETS: [(&str, &str, &[&str]); 5] = [
    (
        OWNER,
        "Owner",
        &[MANAGE_SONGS, DELETE_SONGS, MANAGE_SETLISTS, RECORD, MANAGE_TEAM],
    ),
    (
        "admin",
        "Admin",
        &[MANAGE_SONGS, DELETE_SONGS, MANAGE_SETLISTS, RECORD, MANAGE_TEAM],
    ),
    (
        "leader",
        "Leader",
        &[MANAGE_SONGS, DELETE_SONGS, MANAGE_SETLISTS, RECORD],
    ),
    ("musician", "Musician", &[RECORD]),
    ("viewer", "Viewer", &[]),
];

/// A church or band: everything in the app belongs to one.
#[model]
pub struct Team {
    pub id: u64,
    pub name: String,
    pub owner_id: u64,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to]
    pub owner: BelongsTo<User>,
}

/// What its members may do in a team, like "Leader" or a custom "Sound Tech".
#[model]
pub struct TeamRole {
    pub id: u64,
    pub team_id: u64,
    pub name: String,
    /// Which starting role this is, if it is one; `owner` can't be changed.
    pub preset: Option<String>,
    pub permissions: Value,
    #[default]
    pub position: u32,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[model]
pub struct TeamMember {
    pub id: u64,
    pub team_id: u64,
    pub user_id: u64,
    pub team_role_id: u64,
    /// Their in-ear mix for Live, as [`TeamMember::in_ear_mix`] reads it.
    pub monitor_mix: Option<Value>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

/// A link to join a team with a role, used once, within a week.
#[model]
pub struct TeamInvitation {
    pub id: u64,
    pub team_id: u64,
    pub team_role_id: u64,
    pub token: String,
    /// Who it's for, so the team page can tell links apart.
    pub note: Option<String>,
    pub invited_by: Option<u64>,
    pub accepted_by: Option<u64>,
    pub accepted_at: Option<Timestamp>,
    pub expires_at: Timestamp,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl Team {
    /// Starts a team for `owner`, with the starting roles and mute groups, and makes it theirs.
    pub async fn start(name: &str, owner: &mut User) -> laravel::Result<Team> {
        laravel::db::transaction(async |_| {
            let team = create!(Team {
                name: name.trim().chars().take(80).collect::<String>(),
                owner_id: owner.id,
            })
            .await?;
            let mut owner_role = None;
            for (position, (preset, name, permissions)) in PRESETS.iter().enumerate() {
                let role = create!(TeamRole {
                    team_id: team.id,
                    name: *name,
                    preset: Some(*preset),
                    permissions: json!(permissions),
                    position: position as u32,
                })
                .await?;
                if *preset == OWNER {
                    owner_role = Some(role);
                }
            }
            MuteGroup::start_for(team.id).await?;
            let owner_role = owner_role.expect("every team has an owner role");
            team.add(owner, &owner_role).await?;
            Ok(team)
        })
        .await
    }

    /// Makes `user` a member with `role`, and this their current team.
    pub async fn add(&self, user: &mut User, role: &TeamRole) -> laravel::Result<()> {
        create!(TeamMember {
            team_id: self.id,
            user_id: user.id,
            team_role_id: role.id,
        })
        .await?;
        update!(user {
            current_team_id: Some(self.id)
        })
        .await?;
        Ok(())
    }

    pub async fn role(&self, preset: &str) -> laravel::Result<TeamRole> {
        TeamRole::query()
            .filter(TeamRole::team_id.eq(self.id) & TeamRole::preset.eq(preset))
            .first()
            .await?
            .ok_or_else(|| laravel::abort(404))
    }

    pub async fn roles(&self) -> laravel::Result<Vec<TeamRole>> {
        TeamRole::query()
            .filter(TeamRole::team_id.eq(self.id))
            .order_by(TeamRole::position)
            .get()
            .await
    }

    pub async fn has_member(&self, user: &User) -> laravel::Result<bool> {
        Ok(TeamMember::query()
            .filter(TeamMember::team_id.eq(self.id) & TeamMember::user_id.eq(user.id))
            .count()
            .await?
            > 0)
    }
}

impl TeamMember {
    /// The member's in-ear mix for Live: a level from 0 (off) to 100 for each kind of stem, and
    /// the master level. Until they change it, the click and the guide.
    pub fn in_ear_mix(&self) -> Value {
        match &self.monitor_mix {
            Some(mix) if mix.is_object() => mix.clone(),
            _ => json!({ "levels": { "click": 100, "guide": 80 }, "master": 80 }),
        }
    }
}

impl TeamRole {
    pub fn is_owner(&self) -> bool {
        self.preset.as_deref() == Some(OWNER)
    }

    pub fn allows(&self, permission: &str) -> bool {
        self.is_owner()
            || self
                .permissions
                .as_array()
                .is_some_and(|granted| granted.iter().any(|item| item.as_str() == Some(permission)))
    }

    pub fn permission_keys(&self) -> Vec<&'static str> {
        PERMISSIONS
            .iter()
            .map(|(key, ..)| *key)
            .filter(|key| self.allows(key))
            .collect()
    }

    pub fn summary(&self) -> Value {
        json!({
            "id": self.id,
            "name": self.name,
            "preset": self.preset,
            "isOwner": self.is_owner(),
            "permissions": self.permission_keys(),
        })
    }
}

impl TeamInvitation {
    pub fn is_open(&self) -> bool {
        self.accepted_at.is_none() && self.expires_at > Timestamp::now()
    }
}

/// The logged-in user in their current team, with their role there. Handlers take it to see
/// only that team's songs and setlists, and to check what the user may change.
#[derive(Debug, Clone)]
pub struct Membership {
    pub user: User,
    pub team: Team,
    pub role: TeamRole,
}

impl Membership {
    /// The user's current team, or their first one if they have left it; none if they have no team.
    pub async fn of(mut user: User) -> laravel::Result<Option<Membership>> {
        let members = TeamMember::query()
            .filter(TeamMember::user_id.eq(user.id))
            .order_by(TeamMember::id)
            .get()
            .await?;
        let Some(member) = members
            .iter()
            .find(|member| Some(member.team_id) == user.current_team_id)
            .or(members.first())
        else {
            return Ok(None);
        };
        if user.current_team_id != Some(member.team_id) {
            update!(user {
                current_team_id: Some(member.team_id)
            })
            .await?;
        }
        let team = Team::find_or_fail(member.team_id).await?;
        let role = TeamRole::find_or_fail(member.team_role_id).await?;
        Ok(Some(Membership { user, team, role }))
    }

    pub fn can(&self, permission: &str) -> bool {
        self.role.allows(permission)
    }

    /// Stops the request unless the user's role allows `permission`.
    pub fn authorize(&self, permission: &str) -> laravel::Result<()> {
        if self.can(permission) {
            return Ok(());
        }
        let (_, label, _) = PERMISSIONS
            .iter()
            .find(|(key, ..)| *key == permission)
            .copied()
            .unwrap_or((permission, "do that", ""));
        Err(laravel::abort_with(
            403,
            format!(
                "Your role in {} doesn't allow this ({}).",
                self.team.name,
                label.to_lowercase()
            ),
        ))
    }
}

impl<S: Send + Sync> FromRequestParts<S> for Membership {
    type Rejection = laravel::Error;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> laravel::Result<Self> {
        let Authenticated(user) = Authenticated::<User>::from_request_parts(parts, state).await?;
        Membership::of(user)
            .await?
            .ok_or_else(|| laravel::abort_with(403, "Join a team, or start one, first."))
    }
}

#[factory(Team)]
pub struct TeamFactory;

impl TeamFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<Team> {
        create!(Team {
            name: format!("{} Band", fake.words(1)),
            owner: User::factory(),
        })
    }
}
