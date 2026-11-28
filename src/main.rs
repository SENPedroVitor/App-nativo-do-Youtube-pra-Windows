#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod config;

use config::AppConfig;
use serde::Deserialize;
use std::collections::HashMap;
use std::path::PathBuf;
use tao::{
    dpi::{LogicalSize, PhysicalPosition, PhysicalSize},
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy},
    window::{Fullscreen, Icon, Theme, Window, WindowBuilder},
};
use url::Url;
use wry::{Rect, WebContext, WebView, WebViewBuilder};

const FALLBACK_URL: &str = "https://www.youtube.com/feed/subscriptions";
const SHORTS_BLOCKER_JS: &str = include_str!("shorts_blocker.js");
const ICON_RGBA: &[u8] = include_bytes!("../assets/icon_64.rgba");

#[derive(Debug)]
enum UserEvent {
    TitleChanged { tab_id: String, title: String },
    NavigateTab { tab_id: String, url: String },
    TabIpc(TabIpcMsg),
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum TabIpcMsg {
    SwitchTab { id: String },
    UpdateConfig { config: AppConfig },
    Fullscreen { enabled: bool },
    ReloadAllTabs,
    DebugLog { msg: String },
}

fn window_theme_for(cfg: &AppConfig) -> Theme {
    if cfg.bar_theme == "light" {
        Theme::Light
    } else {
        Theme::Dark
    }
}

fn is_youtube_host(host: &str) -> bool {
    let h = host.to_ascii_lowercase();
    h == "youtube.com" || h.ends_with(".youtube.com") || h == "youtu.be"
}

fn is_allowed_in_app(url: &Url) -> bool {
    match url.scheme() {
        "about" | "blob" | "data" => return true,
        "http" | "https" => {}
        _ => return false,
    }

    let Some(host) = url.host_str() else {
        return false;
    };
    let h = host.to_ascii_lowercase();

    is_youtube_host(&h)
        || h == "google.com"
        || h.ends_with(".google.com")
        || h.ends_with(".google.com.br")
        || h.ends_with(".googleusercontent.com")
        || h.ends_with(".gstatic.com")
        || h.ends_with(".ggpht.com")
        || h.ends_with(".ytimg.com")
}

fn is_shorts_url(url: &Url) -> bool {
    let Some(host) = url.host_str() else {
        return false;
    };
    if !is_youtube_host(host) {
        return false;
    }
    let path = url.path().to_ascii_lowercase();
    path == "/shorts" || path.starts_with("/shorts/")
}

fn user_data_dir() -> PathBuf {
    if let Ok(custom) = std::env::var("YT_DATA_DIR") {
        if !custom.trim().is_empty() {
            return PathBuf::from(custom);
        }
    }
    let base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
    base.join("YouTubeNoShorts").join("WebView2")
}

fn build_init_script(cfg: &AppConfig, tab_id: &str) -> String {
    let cfg_json = serde_json::to_string(cfg).unwrap_or_else(|_| "{}".to_string());
    let id_json = serde_json::to_string(tab_id).unwrap_or_else(|_| "\"subscriptions\"".to_string());
    format!(
        "window.__YT_APP_CONFIG__ = {cfg_json};\nwindow.__YT_ACTIVE_TAB_ID__ = {id_json};\n{SHORTS_BLOCKER_JS}"
    )
}

fn full_window_rect(window: &Window) -> Rect {
    let size = window.inner_size();
    Rect {
        position: PhysicalPosition::new(0, 0).into(),
        size: PhysicalSize::new(size.width, size.height).into(),
    }
}

fn create_tab_webview(
    window: &Window,
    web_context: &mut WebContext,
    proxy: &EventLoopProxy<UserEvent>,
    cfg: &AppConfig,
    tab_id: &str,
    tab_url: &str,
    visible: bool,
) -> wry::Result<WebView> {
    let init_script = build_init_script(cfg, tab_id);
    let bounds = full_window_rect(window);

    let proxy_ipc = proxy.clone();
    let proxy_title = proxy.clone();
    let proxy_nav = proxy.clone();
    let proxy_popup = proxy.clone();
    let id_for_title = tab_id.to_string();
    let id_for_nav = tab_id.to_string();
    let id_for_popup = tab_id.to_string();

    WebViewBuilder::with_web_context(web_context)
        .with_url(tab_url)
        .with_bounds(bounds)
        .with_visible(visible)
        .with_initialization_script(&init_script)
        .with_devtools(cfg!(debug_assertions))
        .with_ipc_handler(move |req| {
            if let Ok(msg) = serde_json::from_str::<TabIpcMsg>(req.body()) {
                let _ = proxy_ipc.send_event(UserEvent::TabIpc(msg));
            }
        })
        .with_document_title_changed_handler(move |title| {
            let clean = if title.trim().is_empty() {
                "YouTube".to_string()
            } else {
                title
            };
            let _ = proxy_title.send_event(UserEvent::TitleChanged {
                tab_id: id_for_title.clone(),
                title: clean,
            });
        })
        .with_navigation_handler(move |raw_url| {
            let Ok(parsed) = Url::parse(&raw_url) else {
                return true;
            };

            if is_shorts_url(&parsed) {
                let _ = proxy_nav.send_event(UserEvent::NavigateTab {
                    tab_id: id_for_nav.clone(),
                    url: FALLBACK_URL.to_string(),
                });
                return false;
            }

            if is_allowed_in_app(&parsed) {
                true
            } else {
                let _ = open::that(&raw_url);
                false
            }
        })
        .with_new_window_req_handler(move |raw_url| {
            let Ok(parsed) = Url::parse(&raw_url) else {
                return false;
            };

            if is_shorts_url(&parsed) {
                return false;
            }

            if let Some(host) = parsed.host_str() {
                let h = host.to_ascii_lowercase();
                if h == "accounts.google.com" || h.ends_with(".accounts.google.com") {
                    return true;
                }
            }

            if is_allowed_in_app(&parsed) {
                let _ = proxy_popup.send_event(UserEvent::NavigateTab {
                    tab_id: id_for_popup.clone(),
                    url: raw_url,
                });
                false
            } else {
                let _ = open::that(&raw_url);
                false
            }
        })
        .build_as_child(window)
}

fn push_config_to_tabs(tabs: &HashMap<String, WebView>, cfg: &AppConfig) {
    if let Ok(cfg_json) = serde_json::to_string(cfg) {
        for (id, wv) in tabs {
            if let Ok(id_json) = serde_json::to_string(id) {
                let js = format!(
                    "window.__YT_APPLY_CONFIG__ && window.__YT_APPLY_CONFIG__({cfg_json}, {id_json});"
                );
                let _ = wv.evaluate_script(&js);
            }
        }
    }
}

fn main() -> wry::Result<()> {
    let mut cfg = AppConfig::load();
    let mut active_tab_id = cfg
        .enabled_tabs()
        .first()
        .map(|t| t.id.clone())
        .unwrap_or_else(|| "subscriptions".to_string());
    let mut tab_titles: HashMap<String, String> = HashMap::new();

    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    let icon = Icon::from_rgba(ICON_RGBA.to_vec(), 64, 64).ok();

    let window = WindowBuilder::new()
        .with_title("YouTube")
        .with_inner_size(LogicalSize::new(1360.0, 860.0))
        .with_min_inner_size(LogicalSize::new(720.0, 500.0))
        .with_theme(Some(window_theme_for(&cfg)))
        .with_window_icon(icon)
        .build(&event_loop)
        .expect("Failed to create application window");

    let data_dir = user_data_dir();
    let _ = std::fs::create_dir_all(&data_dir);
    let mut web_context = WebContext::new(Some(data_dir));

    let mut tab_webviews: HashMap<String, WebView> = HashMap::new();
    let tabs_to_create: Vec<(String, String)> = if cfg.preload_all_tabs {
        cfg.enabled_tabs()
            .into_iter()
            .map(|t| (t.id.clone(), t.url.clone()))
            .collect()
    } else {
        cfg.tabs
            .iter()
            .find(|t| t.id == active_tab_id)
            .map(|t| vec![(t.id.clone(), t.url.clone())])
            .unwrap_or_default()
    };

    for (id, url) in tabs_to_create {
        let visible = id == active_tab_id;
        if let Ok(wv) = create_tab_webview(
            &window,
            &mut web_context,
            &proxy,
            &cfg,
            &id,
            &url,
            visible,
        ) {
            tab_webviews.insert(id, wv);
        }
    }

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;

        match event {
            Event::UserEvent(UserEvent::TitleChanged { tab_id, title }) => {
                tab_titles.insert(tab_id.clone(), title.clone());
                if tab_id == active_tab_id {
                    window.set_title(&title);
                }
            }
            Event::UserEvent(UserEvent::NavigateTab { tab_id, url }) => {
                if let Some(wv) = tab_webviews.get(&tab_id) {
                    let _ = wv.load_url(&url);
                }
            }
            Event::UserEvent(UserEvent::TabIpc(msg)) => match msg {
                TabIpcMsg::DebugLog { msg } => {
                    #[cfg(debug_assertions)]
                    eprintln!("[YT-DEBUG] {msg}");
                    #[cfg(not(debug_assertions))]
                    let _ = msg;
                }
                TabIpcMsg::ReloadAllTabs => {
                    for wv in tab_webviews.values() {
                        let _ = wv.evaluate_script("window.location.reload();");
                    }
                }
                TabIpcMsg::Fullscreen { enabled } => {
                    if enabled {
                        window.set_fullscreen(Some(Fullscreen::Borderless(None)));
                    } else {
                        window.set_fullscreen(None);
                    }
                    let rect = full_window_rect(&window);
                    for wv in tab_webviews.values() {
                        let _ = wv.set_bounds(rect);
                    }
                }
                TabIpcMsg::SwitchTab { id } => {
                    if let Some(tab_cfg) = cfg.tabs.iter().find(|t| t.id == id && t.enabled).cloned() {
                        if !tab_webviews.contains_key(&id) {
                            if let Ok(wv) = create_tab_webview(
                                &window,
                                &mut web_context,
                                &proxy,
                                &cfg,
                                &tab_cfg.id,
                                &tab_cfg.url,
                                false,
                            ) {
                                tab_webviews.insert(id.clone(), wv);
                            }
                        }
                        if let Some(old_wv) = tab_webviews.get(&active_tab_id) {
                            let _ = old_wv.set_visible(false);
                        }
                        active_tab_id = id.clone();
                        if let Some(new_wv) = tab_webviews.get(&active_tab_id) {
                            let _ = new_wv.set_bounds(full_window_rect(&window));
                            let _ = new_wv.set_visible(true);
                        }
                        let title = tab_titles
                            .get(&active_tab_id)
                            .cloned()
                            .unwrap_or_else(|| format!("{} - YouTube", tab_cfg.label));
                        window.set_title(&title);
                    }
                }
                TabIpcMsg::UpdateConfig { config: new_cfg } => {
                    let theme_changed = cfg.bar_theme != new_cfg.bar_theme;
                    cfg = new_cfg;
                    cfg.save();

                    if theme_changed {
                        window.set_theme(Some(window_theme_for(&cfg)));
                    }

                    let enabled_ids: Vec<String> =
                        cfg.enabled_tabs().into_iter().map(|t| t.id.clone()).collect();
                    tab_webviews.retain(|id, _| enabled_ids.contains(id));

                    if !enabled_ids.contains(&active_tab_id) {
                        if let Some(first) = enabled_ids.first() {
                            active_tab_id = first.clone();
                            if let Some(wv) = tab_webviews.get(&active_tab_id) {
                                let _ = wv.set_bounds(full_window_rect(&window));
                                let _ = wv.set_visible(true);
                            }
                        }
                    }

                    if cfg.preload_all_tabs {
                        let missing: Vec<(String, String)> = cfg
                            .enabled_tabs()
                            .into_iter()
                            .filter(|t| !tab_webviews.contains_key(&t.id))
                            .map(|t| (t.id.clone(), t.url.clone()))
                            .collect();
                        for (id, url) in missing {
                            let vis = id == active_tab_id;
                            if let Ok(wv) = create_tab_webview(
                                &window,
                                &mut web_context,
                                &proxy,
                                &cfg,
                                &id,
                                &url,
                                vis,
                            ) {
                                tab_webviews.insert(id, wv);
                            }
                        }
                    }

                    push_config_to_tabs(&tab_webviews, &cfg);
                }
            },
            Event::WindowEvent {
                event: WindowEvent::Resized(_),
                ..
            } => {
                let rect = full_window_rect(&window);
                for wv in tab_webviews.values() {
                    let _ = wv.set_bounds(rect);
                }
            }
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                *control_flow = ControlFlow::Exit;
            }
            _ => {}
        }
    });
}
