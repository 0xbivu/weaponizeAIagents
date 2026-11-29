use reqwest::{Client, Url};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::time::Duration;

pub static GUIDE: std::sync::LazyLock<String> = std::sync::LazyLock::new(|| {
    format!(
        "{}\n\n{}{}",
        include_str!("guide.md"),
        include_str!("methodology.md"),
        crate::testing::model_instructions()
    )
});

#[derive(Clone, Deserialize, Serialize, Default)]
pub struct ModelConfig {
    #[serde(default = "api_kind")]
    pub kind: String,
    #[serde(default)]
    pub base_url: String,
    #[serde(default)]
    pub model: String,
    #[serde(default, skip_serializing)]
    pub api_key: String,
    #[serde(default = "output_limit")]
    pub max_tokens: u32,
    #[serde(default)]
    pub thinking: Option<bool>,
}

fn output_limit() -> u32 {
    8192
}

fn api_kind() -> String {
    "api".into()
}

pub fn endpoint(config: &ModelConfig) -> Result<Url, String> {
    if config.kind != "api" && !config.kind.is_empty() {
        return Err(
            "This connection type is no longer supported. Create a model API connection.".into(),
        );
    }
    let mut url = Url::parse(config.base_url.trim()).map_err(|_| "Invalid model base URL")?;
    if url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("Use a model base URL without credentials, query or fragment".into());
    }
    let host = url.host_str().unwrap().trim_matches(['[', ']']);
    let local = host == "host.docker.internal"
        || host.parse::<std::net::IpAddr>().is_ok_and(|ip| match ip {
            std::net::IpAddr::V4(ip) => ip.is_loopback() || ip.is_private(),
            std::net::IpAddr::V6(ip) => ip.is_loopback() || ip.is_unique_local(),
        })
        || (!host.contains('.') && !host.contains(':'));
    if url.scheme() != "https" && !(url.scheme() == "http" && local) {
        return Err(
            "Use HTTPS for public model servers; HTTP is supported on private networks and local container hosts".into(),
        );
    }
    if config.model.trim().is_empty() || config.model.len() > 200 || config.api_key.len() > 4096 {
        return Err("Provide a model ID (up to 200 characters) and a valid API key".into());
    }
    if !(128..=32768).contains(&config.max_tokens) {
        return Err("Output token limit must be between 128 and 32768".into());
    }
    let path = format!("{}/chat/completions", url.path().trim_end_matches('/'));
    url.set_path(&path);
    Ok(url)
}

pub async fn ask(config: &ModelConfig, prompt: &str) -> Result<String, String> {
    let url = endpoint(config)?;
    let client = Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|_| "Cannot create model client")?;
    let mut body = json!({
        "model": config.model.trim(), "stream": false, "max_tokens": config.max_tokens,
        "messages": [{"role": "system", "content": GUIDE.as_str()}, {"role": "user", "content": prompt}]
    });
    if let Some(enabled) = config.thinking {
        body["thinking"] = json!({"type":if enabled{"enabled"}else{"disabled"}});
    }
    let mut request = client.post(url).json(&body);
    if !config.api_key.is_empty() {
        request = request.bearer_auth(&config.api_key);
    }
    let mut response = request.send().await.map_err(
        |_| "Model connection failed or timed out. Check the server, model ID and TLS certificate.",
    )?;
    if !response.status().is_success() {
        return Err(format!(
            "Model server returned HTTP {}. Check model availability, credentials and quota.",
            response.status().as_u16()
        ));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Could not read model response")?
    {
        if bytes.len() + chunk.len() > 512_000 {
            return Err("Model response exceeds 512 KB".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let body: Value =
        serde_json::from_slice(&bytes).map_err(|_| "Model server did not return JSON")?;
    if body["choices"][0]["finish_reason"] == "length" {
        return Err("The model reached its output limit. Increase the token limit, disable reasoning if supported, or choose a model with sufficient context.".into());
    }
    let content = body["choices"][0]["message"]["content"]
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .ok_or(
            "Model returned no text. Use a chat/instruction model with a working chat template.",
        )?;
    let content = final_text(content)?;
    if content.is_empty() {
        return Err("Model returned no final answer after its reasoning".into());
    }
    Ok(content.chars().take(40_000).collect())
}

pub fn validate(config: &ModelConfig) -> Result<(), String> {
    endpoint(config).map(|_| ())
}

pub async fn models(config: &ModelConfig) -> Result<Vec<String>, String> {
    let mut config = config.clone();
    config.model = "discovery".into();
    let mut url = endpoint(&config)?;
    url.set_path(&format!(
        "{}/models",
        config
            .base_url
            .trim_end_matches('/')
            .parse::<Url>()
            .map_err(|_| "Invalid URL")?
            .path()
            .trim_end_matches('/')
    ));
    let client = Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|_| "Cannot create model client")?;
    let mut request = client.get(url);
    if !config.api_key.is_empty() {
        request = request.bearer_auth(&config.api_key);
    }
    let mut response = request
        .send()
        .await
        .map_err(|_| "Cannot reach model catalog")?;
    if !response.status().is_success() {
        return Err(format!(
            "Model catalog returned HTTP {}. You can enter a served model ID manually.",
            response.status().as_u16()
        ));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Could not read catalog")?
    {
        if bytes.len() + chunk.len() > 2_000_000 {
            return Err("Model catalog exceeds 2 MB; enter a model ID manually".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let data: Value = serde_json::from_slice(&bytes).map_err(|_| "Invalid model catalog")?;
    let mut ids: Vec<_> = data["data"]
        .as_array()
        .ok_or("This provider does not expose a compatible model catalog; enter an ID manually")?
        .iter()
        .filter_map(|v| v["id"].as_str())
        .take(2000)
        .map(str::to_owned)
        .collect();
    ids.sort();
    ids.dedup();
    Ok(ids)
}

pub fn tool_order(answer: &str, available: &[&str]) -> Result<(Vec<String>, String), String> {
    let value = json_reply(answer)?;
    let proposed = value["order"]
        .as_array()
        .ok_or("Planner omitted tool order; using the built-in plan")?;
    let mut order = Vec::new();
    for item in proposed {
        let name = item.as_str().ok_or("Invalid tool name in plan")?;
        if !available.contains(&name) {
            return Err(format!(
                "Planner requested unsupported tool: {name}; using the built-in plan"
            ));
        }
        if !order.iter().any(|s| s == name) {
            order.push(name.to_owned());
        }
    }
    for name in available {
        if !order.iter().any(|s| s == name) {
            order.push((*name).to_owned());
        }
    }
    let focus = value["focus"]
        .as_str()
        .unwrap_or("Run the scoped baseline checks.")
        .chars()
        .take(1500)
        .collect();
    Ok((order, focus))
}

pub fn json_reply(answer: &str) -> Result<Value, String> {
    let text = final_text(answer)?
        .trim_start_matches("```json")
        .trim_start_matches("```")
        .trim_end_matches("```")
        .trim();
    serde_json::from_str(text).map_err(|_| {
        "The model did not return valid action JSON; no proposed action was executed".into()
    })
}

fn final_text(answer: &str) -> Result<&str, String> {
    let mut text = answer.trim();
    while let Some(reasoning) = text.strip_prefix("<think>") {
        let (_,final_answer)=reasoning.split_once("</think>").ok_or("The model did not finish its reasoning. Increase the output token limit or disable reasoning.")?;
        text = final_answer.trim_start();
    }
    Ok(text)
}
