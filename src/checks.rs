use reqwest::{Client, Method, Url};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    net::SocketAddr,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::net::TcpStream;

pub const TOOLS: &[&str] = &["ports", "http_headers", "discovery", "http_methods", "cors"];

pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Scope {
    #[serde(default)]
    pub name: String,
    pub target: String,
    #[serde(default)]
    pub ports: Vec<u16>,
    #[serde(default)]
    pub authorization: String,
    #[serde(default)]
    pub expires_at: Option<u64>,
    #[serde(default)]
    pub notes: String,
    pub authorized: bool,
    #[serde(default)]
    pub root_domain: String,
    #[serde(default = "no_subdomains")]
    pub subdomain_mode: String,
    #[serde(default)]
    pub subdomains: Vec<String>,
    #[serde(default)]
    pub excluded_hosts: Vec<String>,
}

fn no_subdomains() -> String {
    "none".into()
}

pub fn hostname(value: &str) -> Result<String, String> {
    let value = value.trim().trim_end_matches('.').to_ascii_lowercase();
    let parsed = Url::parse(&format!("https://{value}/")).map_err(|_| "Invalid hostname")?;
    let host = parsed.host_str().ok_or("Invalid hostname")?;
    if host != value
        || parsed.path() != "/"
        || parsed.port().is_some()
        || !parsed.username().is_empty()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
    {
        return Err("Enter hostnames without schemes, ports, paths or wildcards".into());
    }
    Ok(host.to_owned())
}

fn under(host: &str, root: &str) -> bool {
    host == root || host.ends_with(&format!(".{root}"))
}

impl Scope {
    pub fn validate(&mut self) -> Result<Url, String> {
        if !self.authorized {
            return Err("Confirm that you are authorized to test this scope".into());
        }
        if self.name.len() > 120 || self.authorization.len() > 500 || self.notes.len() > 4000 {
            return Err(
                "Provide an engagement name and keep the scope fields within their length limits"
                    .into(),
            );
        }
        if self.expires_at.is_some_and(|expiry| expiry <= now()) {
            return Err("Choose a future expiry or leave the engagement open-ended".into());
        }
        let url = target_url(&self.target)?;
        if self.name.trim().is_empty() {
            self.name = format!("{} assessment", url.host_str().unwrap());
        }
        if self.ports.is_empty() {
            self.ports.push(url.port_or_known_default().unwrap());
        }
        if self.ports.len() > 16 || self.ports.contains(&0) {
            return Err("Choose 1–16 explicit TCP ports between 1 and 65535".into());
        }
        self.ports.sort_unstable();
        self.ports.dedup();
        if !self.ports.contains(&url.port_or_known_default().unwrap()) {
            return Err("Approved ports must include the target URL's HTTP(S) port".into());
        }
        self.target = url.to_string();
        if self.root_domain.trim().is_empty() {
            self.root_domain = url.host_str().unwrap().to_owned();
        }
        self.root_domain = hostname(&self.root_domain)?;
        if !under(url.host_str().unwrap(), &self.root_domain) {
            return Err("The target must be within the chosen root domain".into());
        }
        if !["none", "selected", "all"].contains(&self.subdomain_mode.as_str()) {
            return Err("Choose none, selected or all subdomains".into());
        }
        if self.subdomains.len() > 32 || self.excluded_hosts.len() > 100 {
            return Err("Use up to 32 known subdomains and 100 excluded hosts".into());
        }
        for host in &mut self.subdomains {
            *host = hostname(host)?;
            if !under(host, &self.root_domain) {
                return Err(format!("{host} is outside {}", self.root_domain));
            }
        }
        for host in &mut self.excluded_hosts {
            *host = hostname(host)?;
        }
        if self
            .excluded_hosts
            .iter()
            .any(|host| under(url.host_str().unwrap(), host))
        {
            return Err("The main target cannot also be excluded".into());
        }
        Ok(url)
    }

    pub fn allows_host(&self, host: &str) -> bool {
        let Ok(host) = hostname(host) else {
            return false;
        };
        if self
            .excluded_hosts
            .iter()
            .any(|excluded| under(&host, excluded))
        {
            return false;
        }
        let Ok(url) = target_url(&self.target) else {
            return false;
        };
        host == url.host_str().unwrap()
            || match self.subdomain_mode.as_str() {
                "all" => under(&host, &self.root_domain),
                "selected" => self.subdomains.contains(&host),
                _ => false,
            }
    }

    pub fn origins(&self) -> Result<Vec<String>, String> {
        let base = target_url(&self.target)?;
        let mut origins = vec![base.to_string()];
        if self.subdomain_mode != "none" {
            for host in &self.subdomains {
                if self.allows_host(host) {
                    let mut url = base.clone();
                    url.set_host(Some(host)).map_err(|_| "Invalid subdomain")?;
                    let origin = url.to_string();
                    if !origins.contains(&origin) {
                        origins.push(origin);
                    }
                }
            }
        }
        Ok(origins)
    }
}

pub fn target_url(value: &str) -> Result<Url, String> {
    let url = Url::parse(value.trim())
        .map_err(|_| "Use an HTTP(S) target such as https://test.company.example")?;
    if !matches!(url.scheme(), "http" | "https")
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.path() != "/"
    {
        return Err(
            "Scope must be one HTTP(S) origin, without credentials, path, query or fragment".into(),
        );
    }
    Ok(url)
}

#[derive(Clone)]
pub struct Control {
    pub stop: Arc<AtomicBool>,
    pub expires_at: Option<u64>,
}

impl Control {
    pub fn check(&self) -> Result<(), String> {
        if self.stop.load(Ordering::Relaxed) {
            return Err("Stopped by the operator".into());
        }
        if self.expires_at.is_some_and(|expiry| now() >= expiry) {
            return Err("Authorization window has expired".into());
        }
        Ok(())
    }
}

pub struct Target {
    pub url: Url,
    pub addresses: Vec<SocketAddr>,
    client: Client,
}

impl Target {
    pub async fn resolve(scope: &Scope, control: &Control) -> Result<Self, String> {
        control.check()?;
        let url = target_url(&scope.target)?;
        let host = url.host_str().unwrap().trim_matches(['[', ']']);
        let mut addresses: Vec<_> = tokio::time::timeout(
            Duration::from_secs(8),
            tokio::net::lookup_host((host, url.port_or_known_default().unwrap())),
        )
        .await
        .map_err(|_| "DNS lookup timed out")?
        .map_err(|_| "DNS lookup failed")?
        .collect();
        addresses.sort_unstable();
        addresses.dedup();
        if addresses.is_empty()
            || addresses.len() > 32
            || addresses
                .iter()
                .any(|a| a.ip().is_unspecified() || a.ip().is_multicast())
        {
            return Err("Target resolved to no addresses, too many addresses, or an invalid unicast address".into());
        }
        // Pin DNS once so target responses and DNS changes cannot expand the run's network scope.
        let client = Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(8))
            .connect_timeout(Duration::from_secs(4))
            .user_agent("AgentGuide/0.1 authorized-assessment")
            .resolve_to_addrs(host, &addresses)
            .build()
            .map_err(|_| "Cannot create target client")?;
        Ok(Self {
            url,
            addresses,
            client,
        })
    }

    async fn request(
        &self,
        method: Method,
        path: &str,
        origin: bool,
        control: &Control,
    ) -> Result<Value, String> {
        control.check()?;
        let url = self.url.join(path).map_err(|_| "Invalid check path")?;
        if url.origin() != self.url.origin() {
            return Err("Check would leave the authorized origin".into());
        }
        let mut request = self.client.request(method.clone(), url.clone());
        if origin {
            request = request.header("Origin", "https://agent-guide.invalid");
        }
        let response = request.send().await.map_err(|e| {
            if e.is_timeout() {
                "Request timed out; check coverage is incomplete".to_owned()
            } else if e.is_connect() {
                "Connection or TLS validation failed; no insecure retry was attempted".to_owned()
            } else {
                "HTTP request failed; check coverage is incomplete".to_owned()
            }
        })?;
        let mut headers = serde_json::Map::new();
        for name in [
            "content-type",
            "content-length",
            "server",
            "strict-transport-security",
            "content-security-policy",
            "x-frame-options",
            "x-content-type-options",
            "referrer-policy",
            "permissions-policy",
            "allow",
            "access-control-allow-origin",
            "access-control-allow-credentials",
            "access-control-allow-methods",
        ] {
            if let Some(value) = response.headers().get(name) {
                headers.insert(
                    name.into(),
                    json!(
                        value
                            .to_str()
                            .unwrap_or("[non-text header]")
                            .chars()
                            .take(2000)
                            .collect::<String>()
                    ),
                );
            }
        }
        let cookies: Vec<_> = response.headers().get_all("set-cookie").iter().take(20).map(|cookie| {
            let value = cookie.to_str().unwrap_or("").to_ascii_lowercase();
            let attributes: Vec<_> = value.split(';').skip(1).map(str::trim).collect();
            json!({"secure": attributes.contains(&"secure"), "http_only": attributes.contains(&"httponly"),
                "same_site": attributes.iter().find_map(|s| s.strip_prefix("samesite=")).unwrap_or("not specified")})
        }).collect();
        // No response bodies, cookie values or redirect URLs are stored or forwarded to the model.
        Ok(
            json!({"method": method.as_str(), "url": url.as_str(), "status": response.status().as_u16(),
            "headers": headers, "cookie_flags": cookies, "redirect_followed": false,
            "tls": if url.scheme() == "https" { "Verified HTTPS connection" } else { "Plain HTTP" }}),
        )
    }

    pub async fn run(&self, tool: &str, scope: &Scope, control: &Control) -> Result<Value, String> {
        control.check()?;
        match tool {
            "ports" => {
                // shortcut: TCP checks use the first pinned IP, expand only when per-address coverage is required.
                let mut rows = Vec::new();
                for port in &scope.ports {
                    control.check()?;
                    let address = SocketAddr::new(self.addresses[0].ip(), *port);
                    let outcome = match tokio::time::timeout(
                        Duration::from_millis(1200),
                        TcpStream::connect(address),
                    )
                    .await
                    {
                        Ok(Ok(_)) => "open",
                        Ok(Err(e)) if e.kind() == std::io::ErrorKind::ConnectionRefused => {
                            "refused"
                        }
                        Ok(Err(_)) => "connection failed",
                        Err(_) => "timeout; reachability unknown",
                    };
                    rows.push(json!({"port": port, "result": outcome}));
                    tokio::time::sleep(Duration::from_millis(150)).await;
                }
                Ok(
                    json!({"ip": self.addresses[0].ip().to_string(), "protocol": "TCP connect only", "ports": rows,
                    "limitation": "No service fingerprinting; first resolved IP only"}),
                )
            }
            "http_headers" => self.request(Method::HEAD, "/", false, control).await,
            "http_methods" => self.request(Method::OPTIONS, "/", false, control).await,
            "cors" => self.request(Method::HEAD, "/", true, control).await,
            "discovery" => {
                let mut results = Vec::new();
                for path in ["/robots.txt", "/sitemap.xml", "/.well-known/security.txt"] {
                    control.check()?;
                    match self.request(Method::HEAD, path, false, control).await {
                        Ok(value) => results.push(value),
                        Err(error) => results.push(json!({"path": path, "error": error})),
                    }
                    tokio::time::sleep(Duration::from_millis(300)).await;
                }
                Ok(
                    json!({"resources": results, "limitation": "HEAD metadata only; presence is not proof of sensitive disclosure"}),
                )
            }
            _ => Err("Unsupported tool".into()),
        }
    }
}
