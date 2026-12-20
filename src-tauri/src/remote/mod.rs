use serde::{Deserialize, Serialize};

pub const DEFAULT_HOST_PORT: u16 = 18480;
pub const DEFAULT_UDP_DISCOVERY_PORT: u16 = 18481;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteHostConfig {
    pub enabled: bool,
    pub bind_addr: String,
    pub port: u16,
    pub discovery_port: u16,
    pub require_password: bool,
}

impl Default for RemoteHostConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            bind_addr: "0.0.0.0".to_string(),
            port: DEFAULT_HOST_PORT,
            discovery_port: DEFAULT_UDP_DISCOVERY_PORT,
            require_password: true,
        }
    }
}
