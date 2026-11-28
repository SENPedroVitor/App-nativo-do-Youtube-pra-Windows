#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
// Vitor não saiu da Matrix.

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

#[cfg(target_os = "windows")]
use wry::{WebViewBuilderExtWindows, WebViewExtWindows};

const FALLBACK_URL: &str = "https://www.youtube.com/feed/subscriptions";
const SHORTS_BLOCKER_JS: &str = include_str!("shorts_blocker.js");
const ICON_RGBA: &[u8] = include_bytes!("../assets/icon_64.rgba");

// Consistent lightweight Chromium/Edge flags shared across all WebViews in this WebContext
#[cfg(target_os = "windows")]
const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,Translate,AutofillServerCommunication --disable-component-update --disable-domain-reliability --disable-background-networking";

#[cfg(target_os = "windows")]
fn set_windows_app_id() {
    #[link(name = "shell32")]
    extern "system" {
        fn SetCurrentProcessExplicitAppUserModelID(app_id: *const u16) -> i32;
    }
    let id: Vec<u16> = "SENPedroVitor.YouTubeDesktop\0".encode_utf16().collect();
    unsafe {
        let _ = SetCurrentProcessExplicitAppUserModelID(id.as_ptr());
    }
}

#[cfg(not(target_os = "windows"))]
fn set_windows_app_id() {}

#[cfg(target_os = "windows")]
fn set_webview_memory_level(wv: &WebView, low: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows_core::Interface;

    unsafe {
        let controller = wv.controller();
        if let Ok(core) = controller.CoreWebView2() {
            if let Ok(wv19) = core.cast::<ICoreWebView2_19>() {
                let level = if low {
                    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
                } else {
                    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
                };
                let _ = wv19.SetMemoryUsageTargetLevel(level);
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn set_webview_memory_level(_wv: &WebView, _low: bool) {}

#[cfg(target_os = "windows")]
fn suspend_webview(wv: &WebView) {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_3;
    use webview2_com::TrySuspendCompletedHandler;
    use windows_core::Interface;

    set_webview_memory_level(wv, true);
    unsafe {
        let controller = wv.controller();
        if let Ok(core) = controller.CoreWebView2() {
            if let Ok(wv3) = core.cast::<ICoreWebView2_3>() {
                let handler = TrySuspendCompletedHandler::create(Box::new(|_, _| Ok(())));
                let _ = wv3.TrySuspend(&handler);
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn suspend_webview(_wv: &WebView) {}

#[cfg(target_os = "windows")]
fn resume_webview(wv: &WebView, keep_low_memory: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_3;
    use windows_core::Interface;

    unsafe {
        let controller = wv.controller();
        if let Ok(core) = controller.CoreWebView2() {
            if let Ok(wv3) = core.cast::<ICoreWebView2_3>() {
                let _ = wv3.Resume();
            }
        }
    }
    set_webview_memory_level(wv, keep_low_memory);
}

#[cfg(not(target_os = "windows"))]
fn resume_webview(_wv: &WebView, _keep_low_memory: bool) {}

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
    FreeMemoryNow,
    InstallWindowsShortcuts { desktop: bool },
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

fn install_windows_app(create_desktop: bool) -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;

        const CREATE_NO_WINDOW: u32 = 0x0800_0000;

        let current_exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let local_app = dirs::data_local_dir().ok_or("LOCALAPPDATA não encontrado")?;
        let install_dir = local_app.join("Programs").join("YouTubeDesktop");
        std::fs::create_dir_all(&install_dir).map_err(|e| e.to_string())?;
        let target_exe = install_dir.join("YouTube.exe");

        let same_file = current_exe
            .canonicalize()
            .ok()
            .zip(target_exe.canonicalize().ok())
            .map(|(a, b)| a == b)
            .unwrap_or(false);

        if !same_file {
            let _ = std::fs::copy(&current_exe, &target_exe);
        }

        let target_str = target_exe.to_string_lossy().replace('\'', "''");
        let dir_str = install_dir.to_string_lossy().replace('\'', "''");
        let desktop_flag = if create_desktop { "$true" } else { "$false" };

        let ps_script = format!(
            r#"
$target = '{target_str}'
$dir = '{dir_str}'
$wsh = New-Object -ComObject WScript.Shell

$startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\YouTube.lnk'
$sc = $wsh.CreateShortcut($startMenu)
$sc.TargetPath = $target
$sc.WorkingDirectory = $dir
$sc.IconLocation = "$target,0"
$sc.Description = 'YouTube Desktop (Sem Shorts)'
$sc.Save()

if ({desktop_flag}) {{
    $desk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'YouTube.lnk'
    $sc2 = $wsh.CreateShortcut($desk)
    $sc2.TargetPath = $target
    $sc2.WorkingDirectory = $dir
    $sc2.IconLocation = "$target,0"
    $sc2.Description = 'YouTube Desktop (Sem Shorts)'
    $sc2.Save()
}}

$regPath = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\YouTubeDesktop'
New-Item -Path $regPath -Force | Out-Null
Set-ItemProperty -Path $regPath -Name 'DisplayName' -Value 'YouTube Desktop (Sem Shorts)'
Set-ItemProperty -Path $regPath -Name 'DisplayIcon' -Value "$target,0"
Set-ItemProperty -Path $regPath -Name 'Publisher' -Value 'SENPedroVitor'
Set-ItemProperty -Path $regPath -Name 'DisplayVersion' -Value '0.8.0'
Set-ItemProperty -Path $regPath -Name 'InstallLocation' -Value $dir
Set-ItemProperty -Path $regPath -Name 'NoModify' -Value 1 -Type DWord
Set-ItemProperty -Path $regPath -Name 'NoRepair' -Value 1 -Type DWord
$uninst = "powershell.exe -NoProfile -WindowStyle Hidden -Command `"Remove-Item -Force -ErrorAction SilentlyContinue '$startMenu', (Join-Path ([Environment]::GetFolderPath('Desktop')) 'YouTube.lnk'); Remove-Item -Recurse -Force -ErrorAction SilentlyContinue '$dir'; Remove-Item -Recurse -Force -ErrorAction SilentlyContinue '$regPath'`""
Set-ItemProperty -Path $regPath -Name 'UninstallString' -Value $uninst
"#
        );

        let status = Command::new("powershell")
            .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &ps_script])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| e.to_string())?;

        if status.success() {
            if create_desktop {
                Ok("Instalado no Menu Iniciar e Área de Trabalho! Para fixar na barra de tarefas, clique com o botão direito no ícone aberto na barra → Fixar na barra de tarefas.".into())
            } else {
                Ok("Instalado no Menu Iniciar! Aperte a tecla Windows e digite YouTube (ou clique com o botão direito no ícone na barra → Fixar na barra de tarefas).".into())
            }
        } else {
            Err("Falha ao criar os atalhos no Windows.".into())
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = create_desktop;
        Err("Somente suportado no Windows.".into())
    }
}

fn build_init_script(cfg: &AppConfig, tab_id: &str, loaded_count: usize) -> String {
    let cfg_json = serde_json::to_string(cfg).unwrap_or_else(|_| "{}".to_string());
    let id_json = serde_json::to_string(tab_id).unwrap_or_else(|_| "\"subscriptions\"".to_string());
    let total = cfg.enabled_tabs().len().max(1);
    format!(
        "window.__YT_APP_CONFIG__ = {cfg_json};\nwindow.__YT_ACTIVE_TAB_ID__ = {id_json};\nwindow.__YT_MEM_STATS__ = {{ loaded: {loaded_count}, total: {total} }};\n{SHORTS_BLOCKER_JS}"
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
    loaded_count: usize,
) -> wry::Result<WebView> {
    let init_script = build_init_script(cfg, tab_id, loaded_count);
    let bounds = full_window_rect(window);

    let proxy_ipc = proxy.clone();
    let proxy_title = proxy.clone();
    let proxy_nav = proxy.clone();
    let proxy_popup = proxy.clone();
    let id_for_title = tab_id.to_string();
    let id_for_nav = tab_id.to_string();
    let id_for_popup = tab_id.to_string();

    let builder = WebViewBuilder::with_web_context(web_context)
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
        });

    #[cfg(target_os = "windows")]
    let builder = builder.with_additional_browser_args(BROWSER_ARGS);

    let wv = builder.build_as_child(window)?;

    // Native WebView2 memory target: LOW for background tabs or when low_memory_mode is enabled
    if !visible || cfg.low_memory_mode {
        set_webview_memory_level(&wv, true);
    }

    Ok(wv)
}

fn touch_tab_lru(lru: &mut Vec<String>, tab_id: &str) {
    lru.retain(|id| id != tab_id);
    lru.push(tab_id.to_string());
}

fn enforce_tab_limit(
    tab_webviews: &mut HashMap<String, WebView>,
    lru: &mut Vec<String>,
    active_tab_id: &str,
    max_tabs: usize,
) {
    if max_tabs == 0 {
        return;
    }
    while tab_webviews.len() > max_tabs {
        if let Some(pos) = lru.iter().position(|id| id != active_tab_id) {
            let evict_id = lru.remove(pos);
            tab_webviews.remove(&evict_id);
        } else {
            break;
        }
    }
}

fn push_mem_stats_to_tabs(tabs: &HashMap<String, WebView>, cfg: &AppConfig) {
    let loaded = tabs.len();
    let total = cfg.enabled_tabs().len().max(1);
    let js = format!(
        "window.__YT_SET_MEM_STATS__ && window.__YT_SET_MEM_STATS__({{ loaded: {loaded}, total: {total} }});"
    );
    for wv in tabs.values() {
        let _ = wv.evaluate_script(&js);
    }
}

fn push_config_to_tabs(tabs: &HashMap<String, WebView>, cfg: &AppConfig, active_tab_id: &str) {
    if let Ok(cfg_json) = serde_json::to_string(cfg) {
        let single_mode = cfg.effective_max_tabs() == 1;
        for (id, wv) in tabs {
            let target_id = if single_mode { active_tab_id } else { id.as_str() };
            if let Ok(id_json) = serde_json::to_string(target_id) {
                let js = format!(
                    "window.__YT_APPLY_CONFIG__ && window.__YT_APPLY_CONFIG__({cfg_json}, {id_json});"
                );
                let _ = wv.evaluate_script(&js);
            }
        }
    }
    push_mem_stats_to_tabs(tabs, cfg);
}

fn notify_active_tab(tabs: &HashMap<String, WebView>, active_id: &str, message: &str) {
    if let (Some(wv), Ok(msg_json)) = (tabs.get(active_id), serde_json::to_string(message)) {
        let js = format!("window.__YT_NOTIFY__ && window.__YT_NOTIFY__({msg_json});");
        let _ = wv.evaluate_script(&js);
    }
}

fn main() -> wry::Result<()> {
    set_windows_app_id();

    let mut cfg = AppConfig::load();
    let mut active_tab_id = cfg
        .enabled_tabs()
        .first()
        .map(|t| t.id.clone())
        .unwrap_or_else(|| "subscriptions".to_string());
    let mut tab_titles: HashMap<String, String> = HashMap::new();
    let mut tab_lru: Vec<String> = Vec::new();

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
    let max_tabs = cfg.effective_max_tabs();
    let should_preload = cfg.preload_all_tabs && !cfg.low_memory_mode && max_tabs != 1;

    let mut tabs_to_create: Vec<(String, String)> = if should_preload {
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

    if max_tabs > 0 && tabs_to_create.len() > max_tabs {
        tabs_to_create.truncate(max_tabs);
    }

    let initial_count = tabs_to_create.len().max(1);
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
            initial_count,
        ) {
            touch_tab_lru(&mut tab_lru, &id);
            tab_webviews.insert(id, wv);
        }
    }
    touch_tab_lru(&mut tab_lru, &active_tab_id);

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;

        match event {
            Event::UserEvent(UserEvent::TitleChanged { tab_id, title }) => {
                tab_titles.insert(tab_id.clone(), title.clone());
                if tab_id == active_tab_id || cfg.effective_max_tabs() == 1 {
                    window.set_title(&title);
                }
            }
            Event::UserEvent(UserEvent::NavigateTab { tab_id, url }) => {
                if let Some(wv) = tab_webviews.get(&tab_id).or_else(|| tab_webviews.get(&active_tab_id)) {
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
                    for (id, wv) in &tab_webviews {
                        if id != &active_tab_id {
                            resume_webview(wv, true);
                        }
                        let _ = wv.evaluate_script("window.location.reload();");
                    }
                }
                TabIpcMsg::FreeMemoryNow => {
                    let before = tab_webviews.len();
                    tab_webviews.retain(|id, _| id == &active_tab_id);
                    tab_lru.retain(|id| id == &active_tab_id);
                    if let Some(active_wv) = tab_webviews.get(&active_tab_id) {
                        set_webview_memory_level(active_wv, true);
                        if !cfg.low_memory_mode {
                            set_webview_memory_level(active_wv, false);
                        }
                    }
                    let freed = before.saturating_sub(tab_webviews.len());
                    push_mem_stats_to_tabs(&tab_webviews, &cfg);
                    let notice = if freed > 0 {
                        format!(
                            "Memória liberada: {freed} aba(s) inativa(s) descarregada(s) da RAM."
                        )
                    } else {
                        "Memória otimizada no WebView2 (somente a aba ativa carregada).".to_string()
                    };
                    notify_active_tab(&tab_webviews, &active_tab_id, &notice);
                }
                TabIpcMsg::InstallWindowsShortcuts { desktop } => {
                    let res = install_windows_app(desktop);
                    match res {
                        Ok(ok_msg) => notify_active_tab(&tab_webviews, &active_tab_id, &ok_msg),
                        Err(err_msg) => notify_active_tab(&tab_webviews, &active_tab_id, &err_msg),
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
                    if let Some(tab_cfg) = cfg.tabs.iter().find(|t| t.id == id && t.enabled).cloned()
                    {
                        // Single-WebView SPA mode when limited to 1 tab: reuse the single WebView instead of cold-recreating it!
                        if cfg.effective_max_tabs() == 1 {
                            if let Some(wv) = tab_webviews.remove(&active_tab_id) {
                                active_tab_id = id.clone();
                                tab_lru.clear();
                                tab_lru.push(active_tab_id.clone());
                                if let (Ok(id_json), Ok(url_json)) = (
                                    serde_json::to_string(&active_tab_id),
                                    serde_json::to_string(&tab_cfg.url),
                                ) {
                                    let js = format!(
                                        "window.__YT_SPA_NAVIGATE__ ? window.__YT_SPA_NAVIGATE__({url_json}, {id_json}) : (window.location.href = {url_json});"
                                    );
                                    let _ = wv.evaluate_script(&js);
                                }
                                tab_webviews.insert(active_tab_id.clone(), wv);
                                push_mem_stats_to_tabs(&tab_webviews, &cfg);
                                window.set_title(&format!("{} - YouTube", tab_cfg.label));
                                return;
                            }
                        }

                        // Multi-tab mode: pause & natively suspend hidden WebView2 tab (TrySuspend + LOW memory target)
                        if let Some(old_wv) = tab_webviews.get(&active_tab_id) {
                            if cfg.suspend_inactive_tabs || cfg.low_memory_mode {
                                let _ = old_wv.evaluate_script(
                                    "document.querySelectorAll('video').forEach(v => { try { v.pause(); } catch(_){} });",
                                );
                            }
                            let _ = old_wv.set_visible(false);
                            if cfg.suspend_inactive_tabs || cfg.low_memory_mode {
                                suspend_webview(old_wv);
                            } else {
                                set_webview_memory_level(old_wv, true);
                            }
                        }

                        if !tab_webviews.contains_key(&id) {
                            let next_count = tab_webviews.len() + 1;
                            if let Ok(wv) = create_tab_webview(
                                &window,
                                &mut web_context,
                                &proxy,
                                &cfg,
                                &tab_cfg.id,
                                &tab_cfg.url,
                                false,
                                next_count,
                            ) {
                                tab_webviews.insert(id.clone(), wv);
                            }
                        }

                        active_tab_id = id.clone();
                        touch_tab_lru(&mut tab_lru, &active_tab_id);
                        enforce_tab_limit(
                            &mut tab_webviews,
                            &mut tab_lru,
                            &active_tab_id,
                            cfg.effective_max_tabs(),
                        );

                        if let Some(new_wv) = tab_webviews.get(&active_tab_id) {
                            resume_webview(new_wv, cfg.low_memory_mode);
                            let _ = new_wv.set_bounds(full_window_rect(&window));
                            let _ = new_wv.set_visible(true);
                        }
                        push_mem_stats_to_tabs(&tab_webviews, &cfg);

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
                    tab_lru.retain(|id| enabled_ids.contains(id));

                    if !enabled_ids.contains(&active_tab_id) {
                        if let Some(first) = enabled_ids.first() {
                            active_tab_id = first.clone();
                            if !tab_webviews.contains_key(&active_tab_id) {
                                if let Some(t) =
                                    cfg.tabs.iter().find(|t| t.id == active_tab_id).cloned()
                                {
                                    if let Ok(wv) = create_tab_webview(
                                        &window,
                                        &mut web_context,
                                        &proxy,
                                        &cfg,
                                        &t.id,
                                        &t.url,
                                        true,
                                        tab_webviews.len() + 1,
                                    ) {
                                        tab_webviews.insert(t.id, wv);
                                    }
                                }
                            }
                            if let Some(wv) = tab_webviews.get(&active_tab_id) {
                                resume_webview(wv, cfg.low_memory_mode);
                                let _ = wv.set_bounds(full_window_rect(&window));
                                let _ = wv.set_visible(true);
                            }
                        }
                    }

                    touch_tab_lru(&mut tab_lru, &active_tab_id);

                    let limit = cfg.effective_max_tabs();
                    if cfg.preload_all_tabs && !cfg.low_memory_mode && limit != 1 {
                        let missing: Vec<(String, String)> = cfg
                            .enabled_tabs()
                            .into_iter()
                            .filter(|t| !tab_webviews.contains_key(&t.id))
                            .map(|t| (t.id.clone(), t.url.clone()))
                            .collect();
                        for (id, url) in missing {
                            if limit > 0 && tab_webviews.len() >= limit {
                                break;
                            }
                            let vis = id == active_tab_id;
                            if let Ok(wv) = create_tab_webview(
                                &window,
                                &mut web_context,
                                &proxy,
                                &cfg,
                                &id,
                                &url,
                                vis,
                                tab_webviews.len() + 1,
                            ) {
                                tab_webviews.insert(id.clone(), wv);
                                if !tab_lru.contains(&id) {
                                    tab_lru.insert(0, id);
                                }
                            }
                        }
                    }

                    enforce_tab_limit(&mut tab_webviews, &mut tab_lru, &active_tab_id, limit);

                    // Update WebView2 native memory target level on all live WebViews
                    for (id, wv) in &tab_webviews {
                        let low = cfg.low_memory_mode || id != &active_tab_id;
                        set_webview_memory_level(wv, low);
                    }

                    push_config_to_tabs(&tab_webviews, &cfg, &active_tab_id);

                    if theme_changed {
                        for (id, wv) in &tab_webviews {
                            if id != &active_tab_id {
                                resume_webview(wv, true);
                            }
                            let _ = wv.evaluate_script(
                                "setTimeout(() => window.location.reload(), 60);",
                            );
                        }
                    }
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
