(function () {
  "use strict";

  const host = window.location.hostname || "";
  if (!host.endsWith("youtube.com")) {
    return;
  }

  const FALLBACK_URL = "https://www.youtube.com/feed/subscriptions";
  const SVG_NS = "http://www.w3.org/2000/svg";

  // All module-level state & constants declared FIRST (zero TDZ risk)
  let shadowRoot = null;
  let settingsOpen = false;
  let activeModalTab = "profile"; // "profile" | "settings" | "system"
  let sweepScheduled = false;
  let themeObserverAttached = false;
  let lastAvatarSrc = "";
  let lastLoggedIn = null;
  let toastTimer = null;
  const refs = {};

  const PAGE_CSS = `
    /* === REPLACE NATIVE YOUTUBE MASTHEAD WITH OUR FLOATING GLASS BAR === */
    #masthead-container,
    ytd-masthead {
      display: none !important;
      height: 0 !important;
      min-height: 0 !important;
    }
    ytd-app {
      --ytd-masthead-height: 0px !important;
      --ytd-toolbar-height: 0px !important;
    }
    ytd-page-manager#page-manager {
      margin-top: 0 !important;
      padding-top: 66px !important;
    }
    ytd-watch-flexy[fullscreen] {
      padding-top: 0 !important;
    }
    html:has(:fullscreen) ytd-page-manager#page-manager,
    html:has(:-webkit-full-screen) ytd-page-manager#page-manager {
      padding-top: 0 !important;
    }
    html:has(:fullscreen) #yt-floating-dock-host,
    html:has(:-webkit-full-screen) #yt-floating-dock-host {
      display: none !important;
    }

    /* === FULL YOUTUBE LIGHT / DARK THEME SYNC === */
    html.yt-theme-light,
    html.yt-theme-light body,
    html.yt-theme-light ytd-app,
    html.yt-theme-light #content.ytd-app,
    html.yt-theme-light ytd-browse,
    html.yt-theme-light ytd-watch-flexy {
      background-color: #ffffff !important;
      color-scheme: light !important;
    }
    html.yt-theme-dark,
    html.yt-theme-dark body,
    html.yt-theme-dark ytd-app,
    html.yt-theme-dark #content.ytd-app {
      background-color: #0f0f0f !important;
      color-scheme: dark !important;
    }

    /* === OPTION: LITE UI MODE (DISABLE HEAVY HOVER VIDEO PREVIEWS & ANIMATIONS) === */
    html.yt-lite-ui ytd-moving-thumbnail-renderer,
    html.yt-lite-ui ytd-video-preview,
    html.yt-lite-ui #video-preview,
    html.yt-lite-ui #mouseover-overlay {
      display: none !important;
    }

    /* === ALWAYS-ON SHORTS BLOCKER === */
    ytd-guide-entry-renderer:has(a[title="Shorts"]),
    ytd-guide-entry-renderer:has(a[href="/shorts"]),
    ytd-guide-entry-renderer:has(a[href="/shorts/"]),
    ytd-mini-guide-entry-renderer:has(a[title="Shorts"]),
    ytd-mini-guide-entry-renderer:has(a[href="/shorts"]),
    ytd-mini-guide-entry-renderer:has(a[href="/shorts/"]),
    a.yt-simple-endpoint[title="Shorts"],

    ytd-reel-shelf-renderer,
    ytd-rich-shelf-renderer[is-shorts],
    ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts]),
    ytd-rich-section-renderer:has(ytd-reel-shelf-renderer),
    ytd-rich-section-renderer:has(ytm-shorts-lockup-view-model),
    ytd-rich-section-renderer:has(ytm-shorts-lockup-view-model-v2),
    ytd-rich-section-renderer:has(grid-shelf-view-model a[href*="/shorts/"]),
    grid-shelf-view-model:has(a[href*="/shorts/"]),
    grid-shelf-view-model:has(ytm-shorts-lockup-view-model),
    grid-shelf-view-model:has(ytm-shorts-lockup-view-model-v2),
    ytd-item-section-renderer:has(> #contents > ytd-reel-shelf-renderer),
    ytd-item-section-renderer:has(> #contents > grid-shelf-view-model a[href*="/shorts/"]),

    ytd-rich-item-renderer:has(a[href*="/shorts/"]),
    ytd-video-renderer:has(a[href*="/shorts/"]),
    ytd-grid-video-renderer:has(a[href*="/shorts/"]),
    ytd-compact-video-renderer:has(a[href*="/shorts/"]),
    yt-lockup-view-model:has(a[href*="/shorts/"]),
    ytm-shorts-lockup-view-model,
    ytm-shorts-lockup-view-model-v2,

    yt-tab-shape[tab-title="Shorts"],
    ytd-shorts,
    ytd-reel-video-renderer {
      display: none !important;
    }

    /* === OPTION: ALWAYS HIDE SIDEBAR === */
    html.yt-hide-sidebar ytd-mini-guide-renderer,
    html.yt-hide-sidebar tp-yt-app-drawer#guide,
    html.yt-hide-sidebar #guide-button,
    html.yt-hide-sidebar ytd-guide-renderer {
      display: none !important;
    }
    html.yt-hide-sidebar ytd-app {
      --app-drawer-width: 0px !important;
      --ytd-mini-guide-width: 0px !important;
    }
    html.yt-hide-sidebar ytd-page-manager#page-manager,
    html.yt-hide-sidebar #page-manager.ytd-app {
      margin-left: 0 !important;
    }

    /* === OPTION: HIDE WATCH PAGE RECOMMENDATIONS === */
    html.yt-hide-recs ytd-watch-flexy #secondary,
    html.yt-hide-recs ytd-watch-flexy #secondary-inner,
    html.yt-hide-recs ytd-watch-flexy #related,
    html.yt-hide-recs .ytp-endscreen-content,
    html.yt-hide-recs .ytp-ce-element,
    html.yt-hide-recs .ytp-suggestion-set,
    html.yt-hide-recs .ytp-autonav-endscreen-upnext-container {
      display: none !important;
    }
    html.yt-hide-recs ytd-watch-flexy[flexy]:not([fullscreen]) #columns {
      justify-content: center !important;
    }
    html.yt-hide-recs ytd-watch-flexy[flexy]:not([fullscreen]) #primary {
      max-width: 1120px !important;
      width: 100% !important;
      margin: 0 auto !important;
      padding-right: var(--ytd-margin-6x, 24px) !important;
    }

    /* === OPTION: AUTO THEATER MODE (CLEAN VIDEO PLAYER FEEL) === */
    html.yt-auto-theater ytd-watch-flexy[theater]:not([fullscreen]) #full-bleed-container,
    html.yt-auto-theater ytd-watch-flexy[theater]:not([fullscreen]) #player-full-bleed-container {
      height: calc(100vh - 84px) !important;
      max-height: calc(100vh - 84px) !important;
      min-height: 480px !important;
      background: #000 !important;
    }

    /* === OPTION: HIDE ALGORITHMIC HOME FEED === */
    html.yt-hide-home ytd-browse[page-subtype="home"] ytd-rich-grid-renderer,
    html.yt-hide-home ytd-browse[page-subtype="home"] #primary {
      display: none !important;
    }
    html.yt-hide-home ytd-browse[page-subtype="home"]::after {
      content: "Modo Foco ativo — use Inscrições, Assistir mais tarde ou a busca acima.";
      display: block;
      text-align: center;
      color: #888;
      font-size: 15px;
      margin-top: 22vh;
      font-family: "Segoe UI", system-ui, sans-serif;
    }

    /* === OPTION: HIDE HOME CATEGORY FILTER CHIPS === */
    html.yt-hide-chips ytd-browse[page-subtype="home"] ytd-feed-filter-chip-bar-renderer,
    html.yt-hide-chips ytd-browse[page-subtype="home"] #chips-wrapper,
    html.yt-hide-chips ytd-browse[page-subtype="home"] #frosted-glass.with-chipbar {
      display: none !important;
    }
  `;

  const DOCK_CSS = `
    :host {
      all: initial;
      display: block;
      position: fixed;
      top: 0;
      left: 0;
      right: 0;
      z-index: 2147483647;
      pointer-events: none;
      font-family: "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
    }

    .dock-shell {
      --pill-bg: rgba(34, 34, 40, 0.78);
      --pill-lite-bg: #1e1e24;
      --pill-border: rgba(255, 255, 255, 0.16);
      --pill-shadow: 0 8px 28px rgba(0, 0, 0, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.12);
      --pill-text: #f3f3f5;
      --pill-muted: rgba(243, 243, 245, 0.68);
      --pill-hover: rgba(255, 255, 255, 0.12);
      --pill-active-bg: rgba(255, 255, 255, 0.22);
      --pill-active-text: #ffffff;
      --divider: rgba(255, 255, 255, 0.14);
      --modal-bg: rgba(22, 22, 26, 0.94);
      --card-bg: rgba(255, 255, 255, 0.055);
      --input-bg: rgba(0, 0, 0, 0.35);
      --accent: #ff0033;
      --danger-bg: rgba(255, 59, 48, 0.14);
      --danger-text: #ff6b6b;
      display: block;
      width: 100%;
    }

    .dock-shell.light {
      --pill-bg: rgba(255, 255, 255, 0.80);
      --pill-lite-bg: #f4f4f7;
      --pill-border: rgba(0, 0, 0, 0.08);
      --pill-shadow: 0 6px 24px rgba(0, 0, 0, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.95);
      --pill-text: #141416;
      --pill-muted: #575760;
      --pill-hover: rgba(0, 0, 0, 0.06);
      --pill-active-bg: rgba(0, 0, 0, 0.09);
      --pill-active-text: #000000;
      --divider: rgba(0, 0, 0, 0.10);
      --modal-bg: rgba(250, 250, 252, 0.96);
      --card-bg: rgba(0, 0, 0, 0.04);
      --input-bg: rgba(255, 255, 255, 0.95);
      --accent: #e6002e;
      --danger-bg: rgba(220, 38, 38, 0.10);
      --danger-text: #dc2626;
    }

    .dock-shell.lite .pill {
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      background: var(--pill-lite-bg) !important;
      box-shadow: 0 2px 10px rgba(0, 0, 0, 0.20) !important;
      transition: none !important;
    }
    .dock-shell.lite .modal-backdrop {
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
    }

    .floating-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 12px 16px 6px;
      width: 100%;
      box-sizing: border-box;
    }

    .pill {
      pointer-events: auto;
      display: inline-flex;
      align-items: center;
      height: 40px;
      padding: 4px;
      border-radius: 999px;
      background: var(--pill-bg);
      border: 1px solid var(--pill-border);
      box-shadow: var(--pill-shadow);
      backdrop-filter: blur(22px) saturate(180%);
      -webkit-backdrop-filter: blur(22px) saturate(180%);
      box-sizing: border-box;
      transition: background 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
    }

    .left-group { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
    .center-group { display: flex; align-items: center; justify-content: center; min-width: 0; flex: 1; }
    .right-group { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }

    .nav-pill { padding: 4px 5px; gap: 2px; }

    .icon-btn {
      width: 32px;
      height: 32px;
      border-radius: 999px;
      border: none;
      background: transparent;
      color: var(--pill-text);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      padding: 0;
      overflow: hidden;
      transition: background 0.14s, color 0.14s;
    }
    .icon-btn:hover { background: var(--pill-hover); }
    .icon-btn svg {
      width: 17px;
      height: 17px;
      stroke: currentColor;
      fill: none;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .icon-btn.fill-svg svg { fill: currentColor; stroke: none; }
    .avatar-mini {
      width: 26px;
      height: 26px;
      border-radius: 999px;
      object-fit: cover;
      display: block;
    }

    .v-sep {
      width: 1px;
      height: 18px;
      background: var(--divider);
      margin: 0 2px;
      flex-shrink: 0;
    }

    .tabs-pill {
      max-width: 100%;
      overflow-x: auto;
      scrollbar-width: none;
      padding: 4px 5px;
      gap: 2px;
    }
    .tabs-pill::-webkit-scrollbar { display: none; }

    .tab-btn {
      height: 32px;
      padding: 0 14px;
      border-radius: 999px;
      border: none;
      background: transparent;
      color: var(--pill-text);
      font-size: 13.5px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      transition: background 0.14s, color 0.14s;
      font-family: inherit;
    }
    .tab-btn:hover { background: var(--pill-hover); }
    .tab-btn.active {
      background: var(--pill-active-bg);
      color: var(--pill-active-text);
      font-weight: 600;
    }

    .circle-pill { width: 40px; height: 40px; padding: 0; justify-content: center; }

    .search-pill {
      padding: 0 14px;
      gap: 8px;
      width: 230px;
      transition: width 0.2s ease, background 0.18s ease;
    }
    .search-pill:focus-within { width: 290px; }
    .search-pill svg {
      width: 16px;
      height: 16px;
      stroke: var(--pill-muted);
      fill: none;
      stroke-width: 2;
      flex-shrink: 0;
    }
    .search-input {
      border: none;
      outline: none;
      background: transparent;
      color: var(--pill-text);
      font-size: 13.5px;
      font-family: inherit;
      width: 100%;
    }
    .search-input::placeholder { color: var(--pill-muted); }

    .actions-pill { padding: 4px 6px; gap: 4px; }

    /* Toast notification */
    .toast {
      position: fixed;
      bottom: 22px;
      left: 50%;
      transform: translateX(-50%) translateY(16px);
      opacity: 0;
      pointer-events: none;
      background: var(--modal-bg);
      color: var(--pill-text);
      border: 1px solid var(--pill-border);
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.45);
      padding: 11px 18px;
      border-radius: 14px;
      font-size: 13px;
      max-width: 560px;
      text-align: center;
      line-height: 1.4;
      transition: opacity 0.18s ease, transform 0.18s ease;
      z-index: 2147483647;
    }
    .toast.show {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }

    /* Modal Backdrop & Card */
    .modal-backdrop {
      display: none;
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.50);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      pointer-events: auto;
      align-items: center;
      justify-content: center;
      padding: 24px;
      box-sizing: border-box;
    }
    .modal-backdrop.open { display: flex; }

    .modal {
      width: 100%;
      max-width: 660px;
      max-height: 86vh;
      overflow-y: auto;
      background: var(--modal-bg);
      color: var(--pill-text);
      border: 1px solid var(--pill-border);
      border-radius: 22px;
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.45);
      padding: 22px 24px;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }

    .modal-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .modal-tabs {
      display: inline-flex;
      background: var(--card-bg);
      border: 1px solid var(--pill-border);
      border-radius: 999px;
      padding: 3px;
      gap: 3px;
    }
    .modal-tab-btn {
      padding: 6px 14px;
      border-radius: 999px;
      border: none;
      background: transparent;
      color: var(--pill-muted);
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      font-family: inherit;
      transition: background 0.14s, color 0.14s;
    }
    .modal-tab-btn.active {
      background: var(--pill-active-bg);
      color: var(--pill-active-text);
    }
    .close-btn {
      padding: 6px 14px;
      border-radius: 999px;
      border: 1px solid var(--pill-border);
      background: var(--card-bg);
      color: var(--pill-text);
      font-size: 12.5px;
      cursor: pointer;
      font-family: inherit;
    }
    .close-btn:hover { background: var(--pill-hover); }

    .pane { display: none; flex-direction: column; gap: 14px; }
    .pane.active { display: flex; }

    .section {
      background: var(--card-bg);
      border: 1px solid var(--pill-border);
      border-radius: 14px;
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .sec-title {
      margin: 0;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--pill-muted);
    }

    /* Profile Card */
    .profile-hero {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
    }
    .profile-hero-left {
      display: flex;
      align-items: center;
      gap: 14px;
      min-width: 0;
    }
    .profile-avatar-lg {
      width: 48px;
      height: 48px;
      border-radius: 999px;
      background: var(--pill-active-bg);
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      flex-shrink: 0;
      border: 1px solid var(--pill-border);
    }
    .profile-avatar-lg img { width: 100%; height: 100%; object-fit: cover; }
    .profile-avatar-lg svg { width: 24px; height: 24px; stroke: var(--pill-text); fill: none; stroke-width: 2; }
    .profile-meta { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
    .profile-status {
      font-size: 15px;
      font-weight: 600;
      color: var(--pill-text);
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .premium-badge {
      font-size: 10.5px;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 999px;
      background: var(--accent);
      color: #fff;
      letter-spacing: 0.02em;
    }
    .profile-sub { font-size: 12px; color: var(--pill-muted); }

    .profile-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    .profile-action {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 12px;
      border-radius: 12px;
      border: 1px solid var(--pill-border);
      background: var(--card-bg);
      color: var(--pill-text);
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      text-align: left;
      font-family: inherit;
      transition: background 0.14s;
    }
    .profile-action:hover { background: var(--pill-hover); }
    .profile-action.primary {
      background: var(--accent);
      color: #fff;
      border-color: transparent;
      justify-content: center;
      grid-column: span 2;
      font-weight: 600;
      padding: 12px;
    }
    .profile-action.danger {
      background: var(--danger-bg);
      color: var(--danger-text);
      border-color: transparent;
    }
    .profile-action svg {
      width: 16px;
      height: 16px;
      stroke: currentColor;
      fill: none;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
      flex-shrink: 0;
    }

    .seg-grid-2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
    .seg-grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .seg-grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
    .seg-opt {
      padding: 8px 10px;
      border-radius: 10px;
      border: 1px solid var(--pill-border);
      background: var(--card-bg);
      color: var(--pill-text);
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
      font-family: inherit;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      text-align: center;
    }
    .seg-opt:hover { background: var(--pill-hover); }
    .seg-opt.active {
      background: var(--pill-active-bg);
      border-color: var(--accent);
      font-weight: 600;
    }

    .mem-bar-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 12px;
      border-radius: 12px;
      background: var(--card-bg);
      border: 1px solid var(--pill-border);
    }
    .mem-stat-label { font-size: 13px; font-weight: 600; }
    .mem-stat-sub { font-size: 11.5px; color: var(--pill-muted); }

    .toggle-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
    }
    .toggle-text { display: flex; flex-direction: column; gap: 2px; }
    .toggle-name { font-size: 13.5px; font-weight: 500; }
    .toggle-desc { font-size: 11.5px; color: var(--pill-muted); }

    .switch { position: relative; width: 40px; height: 22px; flex-shrink: 0; }
    .switch input { opacity: 0; width: 0; height: 0; }
    .slider {
      position: absolute;
      inset: 0;
      background: rgba(128, 128, 128, 0.4);
      border-radius: 999px;
      cursor: pointer;
      transition: background 0.16s;
    }
    .slider::before {
      content: "";
      position: absolute;
      width: 16px;
      height: 16px;
      left: 3px;
      top: 3px;
      background: #fff;
      border-radius: 50%;
      transition: transform 0.16s;
    }
    .switch input:checked + .slider { background: var(--accent); }
    .switch input:checked + .slider::before { transform: translateX(18px); }

    .tab-cfg-list { display: flex; flex-direction: column; gap: 7px; }
    .tab-cfg-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 10px;
      border-radius: 10px;
      background: var(--card-bg);
    }
    .tab-cfg-left { display: flex; align-items: center; gap: 9px; min-width: 0; flex: 1; }
    .tab-cfg-left input[type="checkbox"] {
      width: 15px;
      height: 15px;
      accent-color: var(--accent);
      cursor: pointer;
    }
    .tab-cfg-meta { display: flex; flex-direction: column; min-width: 0; }
    .tab-cfg-lbl { font-size: 13px; font-weight: 500; }
    .tab-cfg-url {
      font-size: 11px;
      color: var(--pill-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .tab-cfg-btns { display: flex; gap: 4px; }
    .mini-btn {
      width: 24px;
      height: 24px;
      border-radius: 6px;
      border: 1px solid var(--pill-border);
      background: transparent;
      color: var(--pill-text);
      cursor: pointer;
      font-size: 11px;
    }
    .mini-btn:hover { background: var(--pill-hover); }

    .add-row { display: flex; gap: 8px; }
    .add-row input {
      background: var(--input-bg);
      border: 1px solid var(--pill-border);
      border-radius: 10px;
      padding: 7px 10px;
      color: var(--pill-text);
      font-size: 12.5px;
      outline: none;
      font-family: inherit;
    }
    .add-row input.in-name { width: 145px; }
    .add-row input.in-url { flex: 1; }
    .add-btn {
      padding: 7px 14px;
      border-radius: 10px;
      border: none;
      background: var(--accent);
      color: #fff;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      font-family: inherit;
    }
  `;

  function sendIpc(payload) {
    try {
      if (window.ipc && typeof window.ipc.postMessage === "function") {
        window.ipc.postMessage(
          typeof payload === "string" ? payload : JSON.stringify(payload)
        );
      }
    } catch (_) {}
  }

  function showToast(msg) {
    if (!refs.toast) return;
    refs.toast.textContent = msg;
    refs.toast.classList.add("show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (refs.toast) refs.toast.classList.remove("show");
    }, 5200);
  }

  window.__YT_NOTIFY__ = showToast;
  window.__YT_SET_MEM_STATS__ = function (stats) {
    window.__YT_MEM_STATS__ = stats;
    if (settingsOpen && activeModalTab === "system") {
      renderSystemPane();
    }
  };

  function el(tag, props, children) {
    const node = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (k === "className") node.className = v;
        else if (k === "text") node.textContent = v;
        else if (k === "id") node.id = v;
        else if (k === "title") node.title = v;
        else if (k === "type") node.type = v;
        else if (k === "placeholder") node.placeholder = v;
        else if (k === "disabled") node.disabled = v;
        else if (k === "checked") node.checked = v;
        else if (k === "src") node.src = v;
        else if (k === "alt") node.alt = v;
        else if (k.startsWith("on") && typeof v === "function") {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else {
          node.setAttribute(k, v);
        }
      }
    }
    if (children) {
      for (const c of Array.isArray(children) ? children : [children]) {
        if (c != null)
          node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
      }
    }
    return node;
  }

  function svgEl(tag, attrs, children) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        node.setAttribute(k, String(v));
      }
    }
    if (children) {
      for (const c of Array.isArray(children) ? children : [children]) {
        if (c != null) node.appendChild(c);
      }
    }
    return node;
  }

  function moonIconSvg() {
    return svgEl(
      "svg",
      { viewBox: "0 0 24 24" },
      svgEl("path", { d: "M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" })
    );
  }

  function sunIconSvg() {
    return svgEl("svg", { viewBox: "0 0 24 24" }, [
      svgEl("circle", { cx: 12, cy: 12, r: 4 }),
      svgEl("line", { x1: 12, y1: 2, x2: 12, y2: 5 }),
      svgEl("line", { x1: 12, y1: 19, x2: 12, y2: 22 }),
      svgEl("line", { x1: 4.22, y1: 4.22, x2: 6.34, y2: 6.34 }),
      svgEl("line", { x1: 17.66, y1: 17.66, x2: 19.78, y2: 19.78 }),
      svgEl("line", { x1: 2, y1: 12, x2: 5, y2: 12 }),
      svgEl("line", { x1: 19, y1: 12, x2: 22, y2: 12 }),
      svgEl("line", { x1: 4.22, y1: 19.78, x2: 6.34, y2: 17.66 }),
      svgEl("line", { x1: 17.66, y1: 6.34, x2: 19.78, y2: 4.22 }),
    ]);
  }

  function userIconSvg() {
    return svgEl("svg", { viewBox: "0 0 24 24" }, [
      svgEl("circle", { cx: 12, cy: 8, r: 4 }),
      svgEl("path", { d: "M4 20c0-4 3.6-7 8-7s8 3 8 7" }),
    ]);
  }

  function isShortsPath(pathname) {
    return typeof pathname === "string" && /^\/shorts(\/|$|\?)/i.test(pathname);
  }

  function isShortsUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return false;
    try {
      const u = new URL(rawUrl, window.location.origin);
      return u.hostname.endsWith("youtube.com") && isShortsPath(u.pathname);
    } catch (_) {
      return /^\/shorts(\/|$|\?)/i.test(rawUrl);
    }
  }

  function redirectIfShorts() {
    if (isShortsPath(window.location.pathname)) {
      window.location.replace(FALLBACK_URL);
      return true;
    }
    return false;
  }

  if (redirectIfShorts()) {
    return;
  }

  function setPrefThemeCookie(isLight) {
    try {
      const cookies = document.cookie ? document.cookie.split("; ") : [];
      let prefVal = "";
      for (const c of cookies) {
        if (c.startsWith("PREF=")) {
          prefVal = c.slice(5);
          break;
        }
      }
      const pairs = prefVal
        ? prefVal.split("&").filter((p) => p && !p.startsWith("f6="))
        : [];
      pairs.push(isLight ? "f6=80000" : "f6=400");
      document.cookie =
        "PREF=" +
        pairs.join("&") +
        "; domain=.youtube.com; path=/; max-age=31536000; SameSite=Lax";
    } catch (_) {}
  }

  function syncYouTubeTheme(theme) {
    const isLight = theme === "light";
    setPrefThemeCookie(isLight);

    const html = document.documentElement;
    if (!html) return;

    html.classList.toggle("yt-theme-light", isLight);
    html.classList.toggle("yt-theme-dark", !isLight);
    html.style.colorScheme = isLight ? "light" : "dark";

    if (isLight) {
      if (html.hasAttribute("dark")) html.removeAttribute("dark");
      document
        .querySelectorAll("ytd-app[dark], ytd-browse[dark], ytd-watch-flexy[dark]")
        .forEach((n) => n.removeAttribute("dark"));
    } else {
      if (!html.hasAttribute("dark")) html.setAttribute("dark", "");
    }

    if (!themeObserverAttached) {
      themeObserverAttached = true;
      const attrObs = new MutationObserver(() => {
        const cfg = window.__YT_APP_CONFIG__;
        if (!cfg) return;
        const wantLight = cfg.bar_theme === "light";
        if (wantLight && html.hasAttribute("dark")) {
          html.removeAttribute("dark");
        } else if (!wantLight && !html.hasAttribute("dark")) {
          html.setAttribute("dark", "");
        }
      });
      attrObs.observe(html, { attributes: true, attributeFilter: ["dark"] });
    }
  }

  function applyMaxVideoQuality() {
    const cfg = window.__YT_APP_CONFIG__;
    if (!cfg || !cfg.max_video_quality || cfg.max_video_quality === "auto") return;
    if (!window.location.pathname.startsWith("/watch")) return;

    const map = { "1080p": "hd1080", "720p": "hd720", "480p": "large" };
    const target = map[cfg.max_video_quality];
    if (!target) return;

    try {
      const player = document.getElementById("movie_player");
      if (player && typeof player.setPlaybackQualityRange === "function") {
        player.setPlaybackQualityRange(target, target);
      }
    } catch (_) {}
  }

  function detectAccountInfo() {
    let loggedIn = false;
    let avatarSrc = "";
    let isPremium = false;

    try {
      if (window.ytcfg && typeof window.ytcfg.get === "function") {
        loggedIn = !!window.ytcfg.get("LOGGED_IN");
      }
    } catch (_) {}

    const avatarImg = document.querySelector(
      "#avatar-btn img#img, ytd-topbar-menu-button-renderer #avatar-btn img, button#avatar-btn img"
    );
    if (avatarImg && avatarImg.src && !avatarImg.src.startsWith("data:")) {
      avatarSrc = avatarImg.src;
      loggedIn = true;
    }

    if (
      document.querySelector(
        "ytd-topbar-logo-renderer[is-premium], #logo-icon yt-icon[icon*='premium'], ytd-logo[icon-name*='PREMIUM']"
      ) ||
      (document.querySelector("#country-code") &&
        document.querySelector("#logo a[title*='Premium']"))
    ) {
      isPremium = true;
    }

    return { loggedIn, avatarSrc, isPremium };
  }

  function updateAvatarButton() {
    if (!refs.btnProfile) return;
    const info = detectAccountInfo();
    if (info.avatarSrc === lastAvatarSrc && info.loggedIn === lastLoggedIn) return;
    lastAvatarSrc = info.avatarSrc;
    lastLoggedIn = info.loggedIn;

    if (info.avatarSrc) {
      refs.btnProfile.replaceChildren(
        el("img", { className: "avatar-mini", src: info.avatarSrc, alt: "Perfil" })
      );
    } else {
      refs.btnProfile.replaceChildren(userIconSvg());
    }
    if (settingsOpen && activeModalTab === "profile") {
      renderProfilePane();
    }
  }

  function ensureTheaterMode() {
    const cfg = window.__YT_APP_CONFIG__;
    if (!cfg || !cfg.auto_theater_mode) return;

    try {
      if (!document.cookie.includes("wide=1")) {
        document.cookie =
          "wide=1; domain=.youtube.com; path=/; max-age=31536000; SameSite=Lax";
      }
    } catch (_) {}

    if (!window.location.pathname.startsWith("/watch")) return;
    const flexy = document.querySelector("ytd-watch-flexy");
    if (!flexy || flexy.hasAttribute("fullscreen")) return;

    if (!flexy.hasAttribute("theater")) {
      const sizeBtn = document.querySelector(".ytp-size-button");
      if (sizeBtn) sizeBtn.click();
    }
  }

  function buildToggleRow(id, name, desc, cfgKey, onCustomToggle) {
    const input = el("input", {
      type: "checkbox",
      id,
      onChange: (e) => {
        const cfg = window.__YT_APP_CONFIG__;
        if (!cfg) return;
        if (onCustomToggle) {
          onCustomToggle(cfg, e.target.checked);
        } else {
          cfg[cfgKey] = e.target.checked;
        }
        saveConfig(cfg);
      },
    });
    refs[cfgKey] = input;
    return el("div", { className: "toggle-row" }, [
      el("div", { className: "toggle-text" }, [
        el("span", { className: "toggle-name", text: name }),
        el("span", { className: "toggle-desc", text: desc }),
      ]),
      el("label", { className: "switch" }, [input, el("span", { className: "slider" })]),
    ]);
  }

  function setModalTab(tabName) {
    activeModalTab = tabName;
    if (refs.tabBtnProfile) refs.tabBtnProfile.classList.toggle("active", tabName === "profile");
    if (refs.tabBtnSettings) refs.tabBtnSettings.classList.toggle("active", tabName === "settings");
    if (refs.tabBtnSystem) refs.tabBtnSystem.classList.toggle("active", tabName === "system");
    if (refs.paneProfile) refs.paneProfile.classList.toggle("active", tabName === "profile");
    if (refs.paneSettings) refs.paneSettings.classList.toggle("active", tabName === "settings");
    if (refs.paneSystem) refs.paneSystem.classList.toggle("active", tabName === "system");
    if (tabName === "profile") renderProfilePane();
    else if (tabName === "settings") renderSettingsPane();
    else renderSystemPane();
  }

  function setTheme(theme) {
    const cfg = window.__YT_APP_CONFIG__;
    if (!cfg) return;
    cfg.bar_theme = theme;
    saveConfig(cfg);
  }

  function navigateAndClose(url) {
    settingsOpen = false;
    if (refs.backdrop) refs.backdrop.classList.remove("open");
    window.location.href = url;
  }

  function renderProfilePane() {
    if (!refs.paneProfile) return;
    const cfg = window.__YT_APP_CONFIG__ || { bar_theme: "dark" };
    const info = detectAccountInfo();

    const avatarBox = el(
      "div",
      { className: "profile-avatar-lg" },
      info.avatarSrc ? el("img", { src: info.avatarSrc, alt: "Avatar" }) : userIconSvg()
    );

    const statusLine = el("div", { className: "profile-status" }, [
      info.loggedIn ? "Conta Google conectada" : "Não conectado",
      info.isPremium ? el("span", { className: "premium-badge", text: "Premium" }) : null,
    ]);

    const subText = el("span", {
      className: "profile-sub",
      text: info.loggedIn
        ? "Gerencie seu perfil, conta YouTube, assinatura e preferências."
        : "Entre na sua conta Google para sincronizar inscrições e YouTube Premium.",
    });

    const reloadAllBtn = el("button", {
      className: "close-btn",
      text: "Recarregar abas",
      title: "Atualiza todas as abas carregadas (útil após trocar de conta)",
      onClick: () => {
        sendIpc({ type: "reload_all_tabs" });
        settingsOpen = false;
        if (refs.backdrop) refs.backdrop.classList.remove("open");
      },
    });

    const hero = el("div", { className: "profile-hero" }, [
      el("div", { className: "profile-hero-left" }, [
        avatarBox,
        el("div", { className: "profile-meta" }, [statusLine, subText]),
      ]),
      reloadAllBtn,
    ]);

    const makeAction = (label, url, iconSvg, extraClass) =>
      el(
        "button",
        {
          className: "profile-action" + (extraClass ? " " + extraClass : ""),
          onClick: () => navigateAndClose(url),
        },
        [iconSvg, el("span", { text: label })]
      );

    const actions = [];
    if (info.loggedIn) {
      actions.push(
        makeAction("Meu canal / Você", "https://www.youtube.com/feed/you", userIconSvg()),
        makeAction(
          "Trocar de conta",
          "https://accounts.google.com/AccountChooser?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2Ffeed%2Fsubscriptions",
          svgEl("svg", { viewBox: "0 0 24 24" }, [
            svgEl("path", { d: "M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" }),
            svgEl("circle", { cx: 8.5, cy: 7, r: 4 }),
            svgEl("polyline", { points: "17 11 19 13 23 9" }),
          ])
        ),
        makeAction(
          "Configurações do YouTube",
          "https://www.youtube.com/account",
          svgEl("svg", { viewBox: "0 0 24 24" }, [
            svgEl("circle", { cx: 12, cy: 12, r: 3 }),
            svgEl("path", {
              d: "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z",
            }),
          ])
        ),
        makeAction(
          "Assinatura YouTube Premium",
          "https://www.youtube.com/paid_memberships",
          svgEl("svg", { viewBox: "0 0 24 24" }, [
            svgEl("polygon", {
              points:
                "12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2",
            }),
          ])
        ),
        makeAction(
          "YouTube Studio",
          "https://studio.youtube.com/",
          svgEl("svg", { viewBox: "0 0 24 24" }, [
            svgEl("rect", { x: 2, y: 4, width: 20, height: 16, rx: 2 }),
            svgEl("polygon", { points: "10 9 15 12 10 15 10 9" }),
          ])
        ),
        makeAction(
          "Notificações",
          "https://www.youtube.com/account_notifications",
          svgEl("svg", { viewBox: "0 0 24 24" }, [
            svgEl("path", { d: "M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" }),
            svgEl("path", { d: "M13.73 21a2 2 0 0 1-3.46 0" }),
          ])
        ),
        makeAction(
          "Gerenciar Conta Google",
          "https://myaccount.google.com/",
          svgEl("svg", { viewBox: "0 0 24 24" }, [
            svgEl("path", { d: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" }),
          ])
        ),
        makeAction(
          "Sair da conta",
          "https://www.youtube.com/logout",
          svgEl("svg", { viewBox: "0 0 24 24" }, [
            svgEl("path", { d: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" }),
            svgEl("polyline", { points: "16 17 21 12 16 7" }),
            svgEl("line", { x1: 21, y1: 12, x2: 9, y2: 12 }),
          ]),
          "danger"
        )
      );
    } else {
      actions.push(
        makeAction(
          "Entrar com Conta Google (YouTube Premium)",
          "https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2Ffeed%2Fsubscriptions",
          userIconSvg(),
          "primary"
        )
      );
    }

    const themeSection = el("div", { className: "section" }, [
      el("p", { className: "sec-title", text: "Aparência do YouTube & Barra" }),
      el("div", { className: "seg-grid-2" }, [
        el(
          "button",
          {
            className: "seg-opt" + (cfg.bar_theme === "light" ? " active" : ""),
            onClick: () => setTheme("light"),
          },
          el("span", { text: "☀️ Modo Claro" })
        ),
        el(
          "button",
          {
            className: "seg-opt" + (cfg.bar_theme !== "light" ? " active" : ""),
            onClick: () => setTheme("dark"),
          },
          el("span", { text: "🌙 Modo Escuro" })
        ),
      ]),
    ]);

    refs.paneProfile.replaceChildren(
      el("div", { className: "section" }, [hero, el("div", { className: "profile-grid" }, actions)]),
      themeSection
    );
  }

  function renderSystemPane() {
    if (!refs.paneSystem) return;
    const cfg = window.__YT_APP_CONFIG__;
    if (!cfg) return;
    const stats = window.__YT_MEM_STATS__ || { loaded: 1, total: cfg.tabs.filter((t) => t.enabled).length };

    const memStatus = el("div", { className: "mem-bar-row" }, [
      el("div", { className: "toggle-text" }, [
        el("span", {
          className: "mem-stat-label",
          text: `Abas carregadas na RAM: ${stats.loaded} de ${stats.total}`,
        }),
        el("span", {
          className: "mem-stat-sub",
          text:
            cfg.low_memory_mode
              ? "Modo Economia de Memória ativo — mínimo consumo de RAM."
              : "Cada aba carregada mantém seu WebView2 ativo para troca instantânea.",
        }),
      ]),
      el("button", {
        className: "close-btn",
        text: "Liberar RAM agora",
        onClick: () => sendIpc({ type: "free_memory_now" }),
      }),
    ]);

    const lowMemToggle = buildToggleRow(
      "opt-low-mem",
      "Modo Economia de Memória (PCs com pouca RAM)",
      "Desliga o pré-carregamento, limita a 1 aba na RAM, pausa vídeos ocultos e ativa interface leve.",
      "low_memory_mode",
      (c, enabled) => {
        c.low_memory_mode = enabled;
        if (enabled) {
          c.preload_all_tabs = false;
          c.max_loaded_tabs = 1;
          c.suspend_inactive_tabs = true;
          c.lite_ui_mode = true;
        } else {
          c.max_loaded_tabs = 0;
          c.lite_ui_mode = false;
          c.preload_all_tabs = true;
        }
      }
    );
    refs.low_memory_mode.checked = !!cfg.low_memory_mode;

    const suspendToggle = buildToggleRow(
      "opt-suspend-tabs",
      "Pausar vídeos automaticamente ao trocar de aba",
      "Evita decodificação de vídeo/áudio em abas escondidas em segundo plano.",
      "suspend_inactive_tabs"
    );
    refs.suspend_inactive_tabs.checked = !!cfg.suspend_inactive_tabs;

    const liteToggle = buildToggleRow(
      "opt-lite-ui",
      "Interface leve (sem blur e sem prévia ao passar o mouse)",
      "Remove efeito vidro fosco (GPU) e previews animados nas miniaturas.",
      "lite_ui_mode"
    );
    refs.lite_ui_mode.checked = !!cfg.lite_ui_mode;

    const limitButtons = [
      { val: 0, label: "Ilimitado" },
      { val: 2, label: "Máx. 2 abas" },
      { val: 1, label: "1 aba (Mín. RAM)" },
    ].map((opt) =>
      el("button", {
        className: "seg-opt" + ((cfg.max_loaded_tabs || 0) === opt.val ? " active" : ""),
        text: opt.label,
        onClick: () => {
          cfg.max_loaded_tabs = opt.val;
          if (opt.val === 1) cfg.preload_all_tabs = false;
          saveConfig(cfg);
        },
      })
    );

    const qualityButtons = [
      { val: "auto", label: "Auto" },
      { val: "1080p", label: "1080p" },
      { val: "720p", label: "720p" },
      { val: "480p", label: "480p" },
    ].map((opt) =>
      el("button", {
        className: "seg-opt" + ((cfg.max_video_quality || "auto") === opt.val ? " active" : ""),
        text: opt.label,
        onClick: () => {
          cfg.max_video_quality = opt.val;
          saveConfig(cfg);
          applyMaxVideoQuality();
        },
      })
    );

    const ramSection = el("div", { className: "section" }, [
      el("p", { className: "sec-title", text: "Desempenho & Economia de Memória (RAM)" }),
      memStatus,
      lowMemToggle,
      suspendToggle,
      liteToggle,
      el("div", { className: "toggle-text" }, [
        el("span", { className: "toggle-name", text: "Limite de abas simultâneas na memória" }),
        el("span", {
          className: "toggle-desc",
          text: "Abas antigas são descarregadas automaticamente quando o limite é atingido.",
        }),
      ]),
      el("div", { className: "seg-grid-3" }, limitButtons),
      el("div", { className: "toggle-text" }, [
        el("span", { className: "toggle-name", text: "Qualidade máxima de vídeo (economiza RAM e CPU)" }),
      ]),
      el("div", { className: "seg-grid-4" }, qualityButtons),
    ]);

    const winSection = el("div", { className: "section" }, [
      el("p", { className: "sec-title", text: "Integração com o Windows (App Comum)" }),
      el("span", {
        className: "toggle-desc",
        text: "Instala o YouTube Desktop em AppData\\Local\\Programs, registra em Aplicativos Instalados e cria atalhos com ícone para abrir pelo Menu Iniciar ou fixar na Barra de Tarefas.",
      }),
      el("div", { className: "seg-grid-2" }, [
        el("button", {
          className: "profile-action",
          onClick: () => sendIpc({ type: "install_windows_shortcuts", desktop: false }),
        }, [
          svgEl("svg", { viewBox: "0 0 24 24" }, [
            svgEl("rect", { x: 3, y: 3, width: 8, height: 8, rx: 1 }),
            svgEl("rect", { x: 13, y: 3, width: 8, height: 8, rx: 1 }),
            svgEl("rect", { x: 3, y: 13, width: 8, height: 8, rx: 1 }),
            svgEl("rect", { x: 13, y: 13, width: 8, height: 8, rx: 1 }),
          ]),
          el("span", { text: "Instalar no Menu Iniciar" }),
        ]),
        el("button", {
          className: "profile-action",
          onClick: () => sendIpc({ type: "install_windows_shortcuts", desktop: true }),
        }, [
          svgEl("svg", { viewBox: "0 0 24 24" }, [
            svgEl("rect", { x: 2, y: 4, width: 20, height: 14, rx: 2 }),
            svgEl("line", { x1: 8, y1: 21, x2: 16, y2: 21 }),
            svgEl("line", { x1: 12, y1: 18, x2: 12, y2: 21 }),
          ]),
          el("span", { text: "Menu Iniciar + Área de Trabalho" }),
        ]),
      ]),
    ]);

    refs.paneSystem.replaceChildren(ramSection, winSection);
  }

  function ensureDockMounted() {
    if (!document.documentElement) return null;
    let hostEl = document.getElementById("yt-floating-dock-host");
    if (hostEl && shadowRoot) return shadowRoot;

    hostEl = document.createElement("div");
    hostEl.id = "yt-floating-dock-host";
    hostEl.style.display = "block";
    hostEl.style.position = "fixed";
    hostEl.style.top = "0";
    hostEl.style.left = "0";
    hostEl.style.right = "0";
    hostEl.style.zIndex = "2147483647";
    hostEl.style.pointerEvents = "none";

    shadowRoot = hostEl.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = DOCK_CSS;
    shadowRoot.appendChild(style);

    // Left pill: < | >
    const btnBack = el(
      "button",
      { className: "icon-btn", title: "Voltar", onClick: () => history.back() },
      svgEl("svg", { viewBox: "0 0 24 24" }, svgEl("polyline", { points: "15 18 9 12 15 6" }))
    );
    const btnFwd = el(
      "button",
      { className: "icon-btn", title: "Avançar", onClick: () => history.forward() },
      svgEl("svg", { viewBox: "0 0 24 24" }, svgEl("polyline", { points: "9 18 15 12 9 6" }))
    );
    const leftGroup = el(
      "div",
      { className: "left-group" },
      el("div", { className: "pill nav-pill" }, [btnBack, el("span", { className: "v-sep" }), btnFwd])
    );

    // Center pill: tabs
    const tabsPill = el("div", { className: "pill tabs-pill", id: "tabs-pill" });
    refs.tabsPill = tabsPill;
    const centerGroup = el("div", { className: "center-group" }, tabsPill);

    // Right group: [monitor] [search] [theme | profile]
    const btnCinema = el(
      "button",
      {
        className: "icon-btn",
        title: "Modo Cinema (no vídeo) / Recarregar",
        onClick: () => {
          if (window.location.pathname.startsWith("/watch")) {
            const sizeBtn = document.querySelector(".ytp-size-button");
            if (sizeBtn) sizeBtn.click();
          } else {
            window.location.reload();
          }
        },
      },
      svgEl("svg", { viewBox: "0 0 24 24" }, [
        svgEl("rect", { x: 2, y: 4, width: 20, height: 14, rx: 2 }),
        svgEl("line", { x1: 8, y1: 21, x2: 16, y2: 21 }),
        svgEl("line", { x1: 12, y1: 18, x2: 12, y2: 21 }),
      ])
    );

    const searchInput = el("input", {
      type: "text",
      className: "search-input",
      placeholder: "Buscar no YouTube",
    });
    searchInput.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        const q = searchInput.value.trim();
        if (q) {
          window.location.href =
            "https://www.youtube.com/results?search_query=" + encodeURIComponent(q);
          searchInput.blur();
        }
      }
    });
    searchInput.addEventListener("keyup", (e) => e.stopPropagation());
    searchInput.addEventListener("keypress", (e) => e.stopPropagation());

    const searchPill = el("div", { className: "pill search-pill" }, [
      svgEl("svg", { viewBox: "0 0 24 24" }, [
        svgEl("circle", { cx: 11, cy: 11, r: 7 }),
        svgEl("line", { x1: 21, y1: 21, x2: 16.65, y2: 16.65 }),
      ]),
      searchInput,
    ]);

    const btnTheme = el(
      "button",
      {
        className: "icon-btn",
        title: "Alternar Modo Claro / Escuro",
        onClick: () => {
          const cfg = window.__YT_APP_CONFIG__;
          if (!cfg) return;
          setTheme(cfg.bar_theme === "light" ? "dark" : "light");
        },
      },
      sunIconSvg()
    );
    refs.btnTheme = btnTheme;

    const btnProfile = el(
      "button",
      {
        className: "icon-btn",
        title: "Perfil, Configurações & Memória",
        onClick: () => {
          settingsOpen = !settingsOpen;
          refs.backdrop.classList.toggle("open", settingsOpen);
          if (settingsOpen) setModalTab(activeModalTab);
        },
      },
      userIconSvg()
    );
    refs.btnProfile = btnProfile;

    const rightGroup = el("div", { className: "right-group" }, [
      el("div", { className: "pill circle-pill" }, btnCinema),
      searchPill,
      el("div", { className: "pill actions-pill" }, [btnTheme, btnProfile]),
    ]);

    const floatingBar = el("div", { className: "floating-bar" }, [
      leftGroup,
      centerGroup,
      rightGroup,
    ]);
    refs.floatingBar = floatingBar;

    // Modal header with 3 tabs: Perfil & Conta | Interface | Memória & Windows
    const tabBtnProfile = el("button", {
      className: "modal-tab-btn active",
      text: "Perfil & Conta",
      onClick: () => setModalTab("profile"),
    });
    const tabBtnSettings = el("button", {
      className: "modal-tab-btn",
      text: "Interface & Abas",
      onClick: () => setModalTab("settings"),
    });
    const tabBtnSystem = el("button", {
      className: "modal-tab-btn",
      text: "Memória & Windows",
      onClick: () => setModalTab("system"),
    });
    refs.tabBtnProfile = tabBtnProfile;
    refs.tabBtnSettings = tabBtnSettings;
    refs.tabBtnSystem = tabBtnSystem;

    const closeModal = () => {
      settingsOpen = false;
      refs.backdrop.classList.remove("open");
    };

    const paneProfile = el("div", { className: "pane active" });
    refs.paneProfile = paneProfile;

    const paneSystem = el("div", { className: "pane" });
    refs.paneSystem = paneSystem;

    // Settings pane
    const tabCfgList = el("div", { className: "tab-cfg-list" });
    refs.tabCfgList = tabCfgList;

    const addName = el("input", {
      type: "text",
      className: "in-name",
      placeholder: "Nome (ex: Podcast)",
    });
    const addUrl = el("input", {
      type: "text",
      className: "in-url",
      placeholder: "https://www.youtube.com/@canal",
    });
    [addName, addUrl].forEach((inp) => {
      inp.addEventListener("keydown", (e) => e.stopPropagation());
      inp.addEventListener("keyup", (e) => e.stopPropagation());
      inp.addEventListener("keypress", (e) => e.stopPropagation());
    });

    const addBtn = el("button", {
      className: "add-btn",
      text: "+ Adicionar",
      onClick: () => {
        const cfg = window.__YT_APP_CONFIG__;
        if (!cfg) return;
        const label = addName.value.trim();
        let url = addUrl.value.trim();
        if (!label || !url) return;
        if (!/^https?:\/\//i.test(url)) {
          if (url.startsWith("/")) url = "https://www.youtube.com" + url;
          else if (url.startsWith("@")) url = "https://www.youtube.com/" + url;
          else url = "https://" + url;
        }
        try {
          const parsed = new URL(url);
          if (!parsed.hostname.endsWith("youtube.com")) return;
        } catch (_) {
          return;
        }
        cfg.tabs.push({
          id: "custom_" + Date.now(),
          label,
          url,
          enabled: true,
          custom: true,
        });
        addName.value = "";
        addUrl.value = "";
        saveConfig(cfg);
        renderSettingsPane();
      },
    });

    const paneSettings = el("div", { className: "pane" }, [
      el("div", { className: "section" }, [
        el("p", { className: "sec-title", text: "Foco & Player" }),
        buildToggleRow(
          "opt-hide-sidebar",
          "Sempre ocultar barra lateral (Sidebar)",
          "Remove a sidebar original do YouTube — navegação só pela barra flutuante.",
          "hide_sidebar"
        ),
        buildToggleRow(
          "opt-hide-recs",
          "Remover indicações na página do vídeo",
          "Remove vídeos recomendados laterais e telas finais enquanto você assiste.",
          "hide_watch_recommendations"
        ),
        buildToggleRow(
          "opt-hide-home",
          "Ocultar feed da Home (sem home maluca)",
          "Mantém o foco em Inscrições, Assistir mais tarde e Busca.",
          "hide_home_feed"
        ),
        buildToggleRow(
          "opt-auto-theater",
          "Modo cinema automático",
          "Abre todo vídeo em player amplo como um player de vídeo normal.",
          "auto_theater_mode"
        ),
        buildToggleRow(
          "opt-preload",
          "Pré-carregar todas as abas",
          "Mantém todas as abas da barra flutuante pré-carregadas (usa mais RAM).",
          "preload_all_tabs",
          (c, enabled) => {
            c.preload_all_tabs = enabled;
            if (enabled) {
              c.low_memory_mode = false;
              if (c.max_loaded_tabs === 1) c.max_loaded_tabs = 0;
            }
          }
        ),
      ]),
      el("div", { className: "section" }, [
        el("p", { className: "sec-title", text: "Páginas na Barra Flutuante" }),
        tabCfgList,
        el("div", { className: "add-row" }, [addName, addUrl, addBtn]),
      ]),
    ]);
    refs.paneSettings = paneSettings;

    const modalCard = el("div", { className: "modal" }, [
      el("div", { className: "modal-head" }, [
        el("div", { className: "modal-tabs" }, [tabBtnProfile, tabBtnSettings, tabBtnSystem]),
        el("button", { className: "close-btn", text: "Fechar (Esc)", onClick: closeModal }),
      ]),
      paneProfile,
      paneSettings,
      paneSystem,
    ]);

    const backdrop = el(
      "div",
      {
        className: "modal-backdrop",
        onClick: (e) => {
          if (e.target === backdrop) closeModal();
        },
      },
      modalCard
    );
    refs.backdrop = backdrop;

    const toast = el("div", { className: "toast" });
    refs.toast = toast;

    const shell = el("div", { className: "dock-shell" }, [floatingBar, backdrop, toast]);
    refs.shell = shell;

    shadowRoot.appendChild(shell);
    (document.body || document.documentElement).appendChild(hostEl);
    return shadowRoot;
  }

  function renderFloatingBar() {
    try {
      const sr = ensureDockMounted();
      const cfg = window.__YT_APP_CONFIG__;
      if (!sr || !cfg || !refs.shell || !refs.tabsPill) return;

      const isLight = cfg.bar_theme === "light";
      refs.shell.classList.toggle("light", isLight);
      refs.shell.classList.toggle("lite", !!cfg.lite_ui_mode);

      if (refs.btnTheme) {
        refs.btnTheme.classList.toggle("fill-svg", isLight);
        refs.btnTheme.title = isLight ? "Mudar para Modo Escuro" : "Mudar para Modo Claro";
        refs.btnTheme.replaceChildren(isLight ? moonIconSvg() : sunIconSvg());
      }

      const enabled = (cfg.tabs || []).filter((t) => t.enabled);
      const activeId = window.__YT_ACTIVE_TAB_ID__ || (enabled[0] && enabled[0].id);

      const nodes = [];
      enabled.forEach((tab, idx) => {
        if (idx > 0) nodes.push(el("span", { className: "v-sep" }));
        nodes.push(
          el("button", {
            className: "tab-btn" + (tab.id === activeId ? " active" : ""),
            text: tab.label,
            onClick: () => {
              if (tab.id === activeId) {
                if (window.location.href !== tab.url) {
                  window.location.href = tab.url;
                }
              } else {
                sendIpc({ type: "switch_tab", id: tab.id });
              }
            },
          })
        );
      });
      refs.tabsPill.replaceChildren(...nodes);
      updateAvatarButton();

      if (settingsOpen) {
        if (activeModalTab === "profile") renderProfilePane();
        else if (activeModalTab === "settings") renderSettingsPane();
        else renderSystemPane();
      }
    } catch (err) {
      sendIpc({ type: "debug_log", msg: "renderFloatingBar error: " + String(err) });
    }
  }

  function renderSettingsPane() {
    const cfg = window.__YT_APP_CONFIG__;
    if (!cfg || !refs.tabCfgList) return;

    if (refs.hide_sidebar) refs.hide_sidebar.checked = !!cfg.hide_sidebar;
    if (refs.hide_watch_recommendations)
      refs.hide_watch_recommendations.checked = !!cfg.hide_watch_recommendations;
    if (refs.hide_home_feed) refs.hide_home_feed.checked = !!cfg.hide_home_feed;
    if (refs.auto_theater_mode) refs.auto_theater_mode.checked = !!cfg.auto_theater_mode;
    if (refs.preload_all_tabs) refs.preload_all_tabs.checked = !!cfg.preload_all_tabs;

    const enabledCount = cfg.tabs.filter((t) => t.enabled).length;
    const rows = cfg.tabs.map((tab, idx) => {
      const chk = el("input", {
        type: "checkbox",
        checked: !!tab.enabled,
        onChange: () => {
          if (!chk.checked && enabledCount <= 1) {
            chk.checked = true;
            return;
          }
          tab.enabled = chk.checked;
          saveConfig(cfg);
        },
      });

      const btns = [
        el("button", {
          className: "mini-btn",
          text: "↑",
          disabled: idx === 0,
          onClick: () => {
            if (idx > 0) {
              [cfg.tabs[idx - 1], cfg.tabs[idx]] = [cfg.tabs[idx], cfg.tabs[idx - 1]];
              saveConfig(cfg);
            }
          },
        }),
        el("button", {
          className: "mini-btn",
          text: "↓",
          disabled: idx === cfg.tabs.length - 1,
          onClick: () => {
            if (idx < cfg.tabs.length - 1) {
              [cfg.tabs[idx + 1], cfg.tabs[idx]] = [cfg.tabs[idx], cfg.tabs[idx + 1]];
              saveConfig(cfg);
            }
          },
        }),
      ];

      if (tab.custom) {
        btns.push(
          el("button", {
            className: "mini-btn",
            text: "✕",
            onClick: () => {
              if (tab.enabled && enabledCount <= 1) return;
              cfg.tabs.splice(idx, 1);
              saveConfig(cfg);
            },
          })
        );
      }

      return el("div", { className: "tab-cfg-row" }, [
        el("div", { className: "tab-cfg-left" }, [
          chk,
          el("div", { className: "tab-cfg-meta" }, [
            el("span", { className: "tab-cfg-lbl", text: tab.label }),
            el("span", { className: "tab-cfg-url", text: tab.url }),
          ]),
        ]),
        el("div", { className: "tab-cfg-btns" }, btns),
      ]);
    });

    refs.tabCfgList.replaceChildren(...rows);
  }

  function applyConfig(cfg) {
    if (!cfg || !document.documentElement) return;
    const cl = document.documentElement.classList;
    cl.toggle("yt-hide-sidebar", !!cfg.hide_sidebar);
    cl.toggle("yt-hide-recs", !!cfg.hide_watch_recommendations);
    cl.toggle("yt-hide-home", !!cfg.hide_home_feed);
    cl.toggle("yt-auto-theater", !!cfg.auto_theater_mode);
    cl.toggle("yt-hide-chips", !!cfg.hide_category_chips);
    cl.toggle("yt-hide-extras", !!cfg.hide_header_extras);
    cl.toggle("yt-lite-ui", !!cfg.lite_ui_mode);
    syncYouTubeTheme(cfg.bar_theme || "dark");
    if (cfg.auto_theater_mode) {
      ensureTheaterMode();
    }
    applyMaxVideoQuality();
    renderFloatingBar();
  }

  function saveConfig(newCfg) {
    window.__YT_APP_CONFIG__ = newCfg;
    applyConfig(newCfg);
    sendIpc({ type: "update_config", config: newCfg });
  }

  window.__YT_APPLY_CONFIG__ = function (cfg, activeTabId) {
    window.__YT_APP_CONFIG__ = cfg;
    if (activeTabId) window.__YT_ACTIVE_TAB_ID__ = activeTabId;
    applyConfig(cfg);
  };

  function injectPageStyle() {
    if (!document.head && !document.documentElement) return;
    if (!document.getElementById("yt-no-shorts-style")) {
      const style = document.createElement("style");
      style.id = "yt-no-shorts-style";
      style.textContent = PAGE_CSS;
      (document.head || document.documentElement).appendChild(style);
    }
    if (window.__YT_APP_CONFIG__) {
      applyConfig(window.__YT_APP_CONFIG__);
    }
  }

  function sweepDom() {
    injectPageStyle();
    if (!document.getElementById("yt-floating-dock-host")) {
      renderFloatingBar();
    }
    updateAvatarButton();
    const chips = document.querySelectorAll(
      "yt-chip-cloud-chip-renderer, yt-tab-shape, tp-yt-paper-tab"
    );
    for (const elNode of chips) {
      if (elNode.dataset.ytNoShortsChecked === "1") continue;
      const text = (elNode.textContent || "").trim();
      if (text === "Shorts") {
        elNode.style.setProperty("display", "none", "important");
      }
      elNode.dataset.ytNoShortsChecked = "1";
    }
  }

  function scheduleSweep() {
    if (sweepScheduled) return;
    sweepScheduled = true;
    requestAnimationFrame(() => {
      sweepScheduled = false;
      redirectIfShorts();
      sweepDom();
    });
  }

  function startObserver() {
    sweepDom();
    renderFloatingBar();
    ensureTheaterMode();
    applyMaxVideoQuality();
    const root = document.body || document.documentElement;
    if (!root) return;
    const observer = new MutationObserver(scheduleSweep);
    observer.observe(root, { childList: true, subtree: true });
    setTimeout(updateAvatarButton, 1500);
    setTimeout(updateAvatarButton, 4000);
  }

  // Intercept SPA history transitions to /shorts
  const origPushState = history.pushState;
  history.pushState = function (state, title, url) {
    if (isShortsUrl(url)) {
      window.location.replace(FALLBACK_URL);
      return;
    }
    return origPushState.apply(this, arguments);
  };

  const origReplaceState = history.replaceState;
  history.replaceState = function (state, title, url) {
    if (isShortsUrl(url)) {
      window.location.replace(FALLBACK_URL);
      return;
    }
    return origReplaceState.apply(this, arguments);
  };

  window.addEventListener("popstate", redirectIfShorts, true);
  window.addEventListener(
    "yt-navigate-start",
    (e) => {
      const dest = e && e.detail && e.detail.url;
      if (isShortsUrl(dest) || isShortsPath(window.location.pathname)) {
        e.preventDefault();
        e.stopPropagation();
        window.location.replace(FALLBACK_URL);
      }
    },
    true
  );
  window.addEventListener(
    "yt-navigate-finish",
    () => {
      redirectIfShorts();
      sweepDom();
      ensureTheaterMode();
      applyMaxVideoQuality();
      setTimeout(() => {
        ensureTheaterMode();
        applyMaxVideoQuality();
      }, 450);
      setTimeout(() => {
        ensureTheaterMode();
        applyMaxVideoQuality();
      }, 1300);
    },
    true
  );

  // Block clicks on any link pointing to /shorts
  document.addEventListener(
    "click",
    (e) => {
      const anchor = e.target && e.target.closest ? e.target.closest("a") : null;
      if (anchor && isShortsUrl(anchor.getAttribute("href"))) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    },
    true
  );

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && settingsOpen && refs.backdrop) {
      settingsOpen = false;
      refs.backdrop.classList.remove("open");
    }
  });

  // Sync HTML5 video fullscreen with native Windows window fullscreen
  document.addEventListener("fullscreenchange", () => {
    sendIpc({
      type: "fullscreen",
      enabled: !!document.fullscreenElement,
    });
  });

  // Kick off only AFTER every const/let above is initialized!
  injectPageStyle();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startObserver, { once: true });
  } else {
    startObserver();
  }
})();
