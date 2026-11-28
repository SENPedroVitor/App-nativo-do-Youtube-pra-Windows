use serde::{Deserialize, Serialize};
use std::path::PathBuf;

const CURRENT_CONFIG_VERSION: u32 = 6;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TabConfig {
    pub id: String,
    pub label: String,
    pub url: String,
    pub enabled: bool,
    #[serde(default)]
    pub custom: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AppConfig {
    pub config_version: u32,
    pub hide_sidebar: bool,
    pub hide_watch_recommendations: bool,
    pub hide_home_feed: bool,
    pub auto_theater_mode: bool,
    pub hide_category_chips: bool,
    pub hide_header_extras: bool,
    pub preload_all_tabs: bool,
    pub bar_theme: String, // "dark" | "light"
    // Performance, privacy & RAM optimization options
    pub block_live_chat: bool,       // default: true (with on-page "Abrir chat" button)
    pub block_hover_previews: bool,  // default: false (opt-in toggle)
    pub lazy_comments: bool,         // default: true (load/show comments only on click)
    pub block_telemetry: bool,       // default: true (blocks Google/YT telemetry beacons)
    pub low_memory_mode: bool,       // default: false (1-click preset for low-RAM PCs)
    pub max_loaded_tabs: usize,      // 0 = unlimited, 1 = single SPA tab, 2 = up to 2 tabs
    pub suspend_inactive_tabs: bool, // default: true (uses native WebView2 TrySuspend + LOW memory target)
    pub lite_ui_mode: bool,          // default: false (disables GPU glass blur)
    pub max_video_quality: String,   // "auto" | "1080p" | "720p" | "480p"
    pub autohide_bar_on_watch: bool, // default: true (bar hides while watching, reveals on top hover)
    pub tabs: Vec<TabConfig>,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            config_version: CURRENT_CONFIG_VERSION,
            hide_sidebar: true,
            hide_watch_recommendations: true,
            hide_home_feed: true,
            auto_theater_mode: true,
            hide_category_chips: true,
            hide_header_extras: true,
            preload_all_tabs: true,
            bar_theme: "dark".into(),
            block_live_chat: true,
            block_hover_previews: false,
            lazy_comments: true,
            block_telemetry: true,
            low_memory_mode: false,
            max_loaded_tabs: 0,
            suspend_inactive_tabs: true,
            lite_ui_mode: false,
            max_video_quality: "auto".into(),
            autohide_bar_on_watch: true,
            tabs: vec![
                TabConfig {
                    id: "subscriptions".into(),
                    label: "Inscrições".into(),
                    url: "https://www.youtube.com/feed/subscriptions".into(),
                    enabled: true,
                    custom: false,
                },
                TabConfig {
                    id: "watch_later".into(),
                    label: "Assistir mais tarde".into(),
                    url: "https://www.youtube.com/playlist?list=WL".into(),
                    enabled: true,
                    custom: false,
                },
                TabConfig {
                    id: "history".into(),
                    label: "Histórico".into(),
                    url: "https://www.youtube.com/feed/history".into(),
                    enabled: true,
                    custom: false,
                },
                TabConfig {
                    id: "playlists".into(),
                    label: "Playlists".into(),
                    url: "https://www.youtube.com/feed/playlists".into(),
                    enabled: true,
                    custom: false,
                },
                TabConfig {
                    id: "channels".into(),
                    label: "Canais".into(),
                    url: "https://www.youtube.com/feed/channels".into(),
                    enabled: true,
                    custom: false,
                },
                TabConfig {
                    id: "music".into(),
                    label: "YouTube Music".into(),
                    url: "https://music.youtube.com/".into(),
                    enabled: true,
                    custom: false,
                },
                TabConfig {
                    id: "liked".into(),
                    label: "Gostei".into(),
                    url: "https://www.youtube.com/playlist?list=LL".into(),
                    enabled: false,
                    custom: false,
                },
                TabConfig {
                    id: "home".into(),
                    label: "Início".into(),
                    url: "https://www.youtube.com/".into(),
                    enabled: false,
                    custom: false,
                },
            ],
        }
    }
}

impl AppConfig {
    pub fn config_path() -> PathBuf {
        let base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
        base.join("YouTubeNoShorts").join("config.json")
    }

    pub fn load() -> Self {
        let path = Self::config_path();
        if let Ok(raw) = std::fs::read_to_string(&path) {
            if let Ok(mut cfg) = serde_json::from_str::<AppConfig>(&raw) {
                if cfg.config_version < CURRENT_CONFIG_VERSION {
                    if cfg.config_version < 3 {
                        let custom_tabs: Vec<TabConfig> =
                            cfg.tabs.into_iter().filter(|t| t.custom).collect();
                        let mut upgraded = AppConfig::default();
                        upgraded.bar_theme = cfg.bar_theme;
                        upgraded.tabs.extend(custom_tabs);
                        upgraded.save();
                        return upgraded;
                    }
                    // Upgrade v3/v4 -> v5/v6: apply new defaults & insert YouTube Music after Canais
                    if cfg.config_version < 5 {
                        cfg.block_live_chat = true;
                        cfg.block_hover_previews = cfg.low_memory_mode;
                        cfg.lazy_comments = true;
                        cfg.block_telemetry = true;
                    }
                    if !cfg.tabs.iter().any(|t| t.id == "music") {
                        let music_tab = TabConfig {
                            id: "music".into(),
                            label: "YouTube Music".into(),
                            url: "https://music.youtube.com/".into(),
                            enabled: true,
                            custom: false,
                        };
                        if let Some(pos) = cfg.tabs.iter().position(|t| t.id == "channels") {
                            cfg.tabs.insert(pos + 1, music_tab);
                        } else {
                            cfg.tabs.push(music_tab);
                        }
                    }
                    cfg.config_version = CURRENT_CONFIG_VERSION;
                    cfg.save();
                    return cfg;
                }
                if cfg.tabs.is_empty() {
                    cfg.tabs = AppConfig::default().tabs;
                }
                if !cfg.tabs.iter().any(|t| t.enabled) {
                    cfg.tabs[0].enabled = true;
                }
                return cfg;
            }
        }
        let default_cfg = Self::default();
        default_cfg.save();
        default_cfg
    }

    pub fn save(&self) {
        let path = Self::config_path();
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string_pretty(self) {
            let _ = std::fs::write(path, json);
        }
    }

    pub fn enabled_tabs(&self) -> Vec<&TabConfig> {
        self.tabs.iter().filter(|t| t.enabled).collect()
    }

    pub fn effective_max_tabs(&self) -> usize {
        if self.low_memory_mode {
            if self.max_loaded_tabs == 0 {
                1
            } else {
                self.max_loaded_tabs
            }
        } else {
            self.max_loaded_tabs
        }
    }
}
