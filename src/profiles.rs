use crate::{
    ApiError, App, bad,
    checks::now,
    internal,
    model::{self, ModelConfig},
};
use axum::{
    Json,
    extract::{Path, State},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

#[derive(Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Agents {
    pub planner: Option<String>,
    pub reviewer: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub config: ModelConfig,
    #[serde(default)]
    pub api_key_env: String,
    pub verified_at: Option<u64>,
}

#[derive(Deserialize)]
pub struct Input {
    #[serde(default)]
    pub name: String,
    #[serde(flatten)]
    pub config: ModelConfig,
    #[serde(default)]
    pub api_key_env: String,
    #[serde(default)]
    pub clear_key: bool,
}

impl App {
    pub fn profile_config(&self, id: &str) -> Result<ModelConfig, String> {
        let profile = self
            .store
            .lock()
            .map_err(|_| "State lock failed")?
            .profiles
            .get(id)
            .cloned()
            .ok_or("Model connection not found")?;
        let mut config = profile.config;
        if !profile.api_key_env.is_empty() {
            config.api_key = std::env::var(&profile.api_key_env)
                .ok()
                .filter(|key| !key.trim().is_empty())
                .ok_or_else(|| {
                    format!(
                        "Environment variable {} is missing or empty",
                        profile.api_key_env
                    )
                })?;
        } else {
            config.api_key = self
                .keys
                .lock()
                .map_err(|_| "Credential lock failed")?
                .get(id)
                .cloned()
                .unwrap_or_default();
        }
        Ok(config)
    }

    pub fn validate_agents(&self, agents: &Agents) -> Result<(), String> {
        let store = self.store.lock().map_err(|_| "State lock failed")?;
        for id in [&agents.planner, &agents.reviewer].into_iter().flatten() {
            if !store.profiles.contains_key(id) {
                return Err("An assigned model connection no longer exists".into());
            }
        }
        Ok(())
    }
}

pub async fn list(State(app): State<App>) -> Result<Json<Value>, ApiError> {
    let profiles: Vec<_> = app
        .store
        .lock()
        .map_err(|_| internal("State lock failed"))?
        .profiles
        .values()
        .cloned()
        .collect();
    let keys = app
        .keys
        .lock()
        .map_err(|_| internal("Credential lock failed"))?;
    Ok(Json(json!(profiles.into_iter().map(|p| {
        let has_key = if p.api_key_env.is_empty() { keys.get(&p.id).is_some_and(|v| !v.is_empty()) } else { std::env::var(&p.api_key_env).is_ok_and(|v| !v.is_empty()) };
        json!({"id":p.id,"name":p.name,"config":p.config,"api_key_env":p.api_key_env,"verified_at":p.verified_at,"has_key":has_key})
    }).collect::<Vec<_>>())))
}

fn save(app: &App, id: String, mut input: Input, existing: bool) -> Result<Profile, ApiError> {
    model::validate(&input.config).map_err(bad)?;
    if input.name.trim().is_empty() {
        input.name = if input.config.model.is_empty() {
            input.config.kind.clone()
        } else {
            input.config.model.clone()
        };
    }
    if input.name.len() > 120
        || input.api_key_env.len() > 128
        || (!input.api_key_env.is_empty()
            && (!input
                .api_key_env
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_')
                || input.api_key_env.as_bytes()[0].is_ascii_digit()))
    {
        return Err(bad(
            "Use a short connection name and a valid environment variable name",
        ));
    }
    let key = std::mem::take(&mut input.config.api_key);
    let profile = Profile {
        id: id.clone(),
        name: input.name.trim().into(),
        config: input.config,
        api_key_env: input.api_key_env.trim().into(),
        verified_at: None,
    };
    let clear = app
        .change(|store| {
            if existing && !store.profiles.contains_key(&id) {
                return Err("Model connection not found".into());
            }
            let changed_endpoint = store.profiles.get(&id).is_some_and(|p| {
                p.config.base_url != profile.config.base_url || p.config.kind != profile.config.kind
            });
            store.profiles.insert(id.clone(), profile.clone());
            Ok(changed_endpoint || input.clear_key)
        })
        .map_err(internal)?;
    let mut keys = app
        .keys
        .lock()
        .map_err(|_| internal("Credential lock failed"))?;
    if clear {
        keys.remove(&id);
    }
    if !key.is_empty() {
        keys.insert(id, key);
    }
    Ok(profile)
}

pub async fn create(
    State(app): State<App>,
    Json(input): Json<Input>,
) -> Result<Json<Profile>, ApiError> {
    save(&app, Uuid::new_v4().to_string(), input, false).map(Json)
}

pub async fn update(
    State(app): State<App>,
    Path(id): Path<String>,
    Json(input): Json<Input>,
) -> Result<Json<Profile>, ApiError> {
    save(&app, id, input, true).map(Json)
}

pub async fn delete(
    State(app): State<App>,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    app.change(|store| {
        if store.assessments.values().any(|a| {
            a.agents.planner.as_ref() == Some(&id) || a.agents.reviewer.as_ref() == Some(&id)
        }) {
            return Err(
                "This connection is assigned to an engagement. Change its agent assignments first."
                    .into(),
            );
        }
        store
            .profiles
            .remove(&id)
            .ok_or("Model connection not found")?;
        Ok(())
    })
    .map_err(bad)?;
    app.keys
        .lock()
        .map_err(|_| internal("Credential lock failed"))?
        .remove(&id);
    Ok(Json(json!({"deleted":true})))
}

pub async fn test(State(app): State<App>, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    let config = app.profile_config(&id).map_err(bad)?;
    let answer = model::ask(
        &config,
        "Connection check only. Do not use tools. Reply: Agent Guide is ready.",
    )
    .await
    .map_err(bad)?;
    app.change(|store| {
        store
            .profiles
            .get_mut(&id)
            .ok_or("Model connection not found")?
            .verified_at = Some(now());
        Ok(())
    })
    .map_err(internal)?;
    Ok(Json(json!({"message":answer})))
}

pub async fn discover(Json(config): Json<ModelConfig>) -> Result<Json<Value>, ApiError> {
    model::models(&config)
        .await
        .map(|models| Json(json!({"models":models})))
        .map_err(bad)
}

pub async fn saved_models(
    State(app): State<App>,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let config = app.profile_config(&id).map_err(bad)?;
    model::models(&config)
        .await
        .map(|models| Json(json!({"models":models})))
        .map_err(bad)
}
