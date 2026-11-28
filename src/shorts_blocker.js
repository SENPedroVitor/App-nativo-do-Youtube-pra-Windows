// Vitor não saiu da Matrix.
(function () {
  "use strict";

  const host = window.location.hostname || "";
  if (!host.endsWith("youtube.com")) {
    return;
  }

  const FALLBACK_URL = "https://www.youtube.com/feed/subscriptions";
  const SVG_NS = "http://www.w3.org/2000/svg";
  const IS_MUSIC = host === "music.youtube.com";

  // All module-level state & constants declared FIRST (zero TDZ risk)
  let shadowRoot = null;
  let popoverOpen = false;
  let popoverView = "main"; // "main" | "focus" | "tabs" | "system"
  let sweepScheduled = false;
  let themeObserverAttached = false;
  let lastAvatarSrc = "";
  let lastLoggedIn = null;
  let lastWatchVideoId = "";
  let toastTimer = null;
  let blockedTelemetryCount = 0;
  let dockRevealed = false;
  let dockHideTimer = null;
  const refs = {};

  // === 0. GOOGLE / YOUTUBE TELEMETRY BLOCKER (AT DOCUMENT_START, PRESERVES WATCH HISTORY & PREMIUM) ===
  function isTelemetryUrl(rawUrl) {
    const cfg = window.__YT_APP_CONFIG__;
    if (cfg && cfg.block_telemetry === false) return false;
    if (!rawUrl || typeof rawUrl !== "string") return false;

    const u = rawUrl.toLowerCase();
    // Always preserve watch history / resume timestamp and BotGuard/Auth
    if (
      u.includes("/api/stats/watchtime") ||
      u.includes("/api/stats/playback") ||
      u.includes("jnn-pa.googleapis.com") ||
      u.includes("accounts.google.com")
    ) {
      return false;
    }

    return (
      u.includes("/youtubei/v1/log_event") ||
      u.includes("/api/stats/qoe") ||
      u.includes("/api/stats/atr") ||
      u.includes("/ptracking") ||
      u.includes("play.google.com/log") ||
      u.includes("google-analytics.com") ||
      u.includes("analytics.google.com") ||
      u.includes("doubleclick.net") ||
      u.includes("googlesyndication.com")
    );
  }

  function installTelemetryBlocker() {
    try {
      if (navigator && typeof navigator.sendBeacon === "function") {
        const origBeacon = navigator.sendBeacon.bind(navigator);
        navigator.sendBeacon = function (url, data) {
          if (isTelemetryUrl(typeof url === "string" ? url : String(url))) {
            blockedTelemetryCount++;
            return true;
          }
          return origBeacon(url, data);
        };
      }
    } catch (_) {}

    try {
      if (typeof window.fetch === "function") {
        const origFetch = window.fetch.bind(window);
        window.fetch = function (input, init) {
          const url = typeof input === "string" ? input : input && input.url ? input.url : "";
          if (isTelemetryUrl(url)) {
            blockedTelemetryCount++;
            return Promise.resolve(new Response("", { status: 204 }));
          }
          return origFetch(input, init);
        };
      }
    } catch (_) {}

    try {
      const origOpen = XMLHttpRequest.prototype.open;
      const origSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function (method, url) {
        this.__ytBlockedTelemetry = isTelemetryUrl(typeof url === "string" ? url : String(url));
        return origOpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.send = function () {
        if (this.__ytBlockedTelemetry) {
          blockedTelemetryCount++;
          try {
            Object.defineProperty(this, "readyState", { value: 4 });
            Object.defineProperty(this, "status", { value: 204 });
            if (typeof this.onreadystatechange === "function") this.onreadystatechange();
            if (typeof this.onload === "function") this.onload();
          } catch (_) {}
          return;
        }
        return origSend.apply(this, arguments);
      };
    } catch (_) {}
  }

  installTelemetryBlocker();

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
      padding-top: 64px !important;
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

    /* === YOUTUBE MUSIC INTEGRATION === */
    html.yt-is-music ytmusic-nav-bar {
      display: none !important;
    }
    html.yt-is-music ytmusic-app-layout {
      --ytmusic-nav-bar-height: 0px !important;
    }
    html.yt-is-music ytmusic-app-layout #content,
    html.yt-is-music ytmusic-browse-response,
    html.yt-is-music ytmusic-search-page {
      padding-top: 60px !important;
    }
    html.yt-is-music #guide-wrapper.ytmusic-app-layout,
    html.yt-is-music ytmusic-guide-renderer {
      padding-top: 56px !important;
    }

    /* === FULL YOUTUBE LIGHT / DARK THEME TOKENS === */
    html.yt-theme-light:not(.yt-is-music),
    html.yt-theme-light:not(.yt-is-music) body,
    html.yt-theme-light:not(.yt-is-music) ytd-app,
    html.yt-theme-light:not(.yt-is-music) #content.ytd-app,
    html.yt-theme-light:not(.yt-is-music) ytd-browse,
    html.yt-theme-light:not(.yt-is-music) ytd-watch-flexy,
    html.yt-theme-light:not(.yt-is-music) ytd-search,
    html.yt-theme-light:not(.yt-is-music) ytd-rich-grid-renderer,
    html.yt-theme-light:not(.yt-is-music) ytd-rich-item-renderer,
    html.yt-theme-light:not(.yt-is-music) ytd-video-renderer,
    html.yt-theme-light:not(.yt-is-music) ytd-grid-video-renderer,
    html.yt-theme-light:not(.yt-is-music) ytd-playlist-video-renderer,
    html.yt-theme-light:not(.yt-is-music) ytd-channel-renderer,
    html.yt-theme-light:not(.yt-is-music) ytd-watch-metadata,
    html.yt-theme-light:not(.yt-is-music) ytd-comments,
    html.yt-theme-light:not(.yt-is-music) tp-yt-paper-dialog {
      --yt-spec-base-background: #ffffff !important;
      --yt-spec-raised-background: #ffffff !important;
      --yt-spec-menu-background: #ffffff !important;
      --yt-spec-inverted-background: #0f0f0f !important;
      --yt-spec-additive-background: rgba(0, 0, 0, 0.05) !important;
      --yt-spec-outline: rgba(0, 0, 0, 0.1) !important;
      --yt-spec-text-primary: #0f0f0f !important;
      --yt-spec-text-secondary: #606060 !important;
      --yt-spec-text-disabled: #909090 !important;
      --yt-spec-text-primary-inverse: #ffffff !important;
      --yt-spec-call-to-action: #065fd4 !important;
      --yt-spec-icon-active-other: #0f0f0f !important;
      --yt-spec-icon-inactive: #606060 !important;
      --yt-spec-icon-disabled: #909090 !important;
      --yt-spec-badge-chip-background: rgba(0, 0, 0, 0.05) !important;
      --yt-spec-button-chip-background-hover: rgba(0, 0, 0, 0.1) !important;
      --yt-spec-10-percent-layer: rgba(0, 0, 0, 0.1) !important;
      --yt-spec-general-background-a: #f9f9f9 !important;
      --yt-spec-general-background-b: #f1f1f1 !important;
      --yt-spec-general-background-c: #e5e5e5 !important;
      --yt-spec-brand-background-solid: #ffffff !important;
      --yt-spec-brand-background-primary: rgba(255, 255, 255, 0.98) !important;
      --yt-spec-brand-background-secondary: rgba(255, 255, 255, 0.95) !important;
      background-color: #ffffff !important;
      color-scheme: light !important;
    }
    html.yt-theme-light #video-title,
    html.yt-theme-light #video-title yt-formatted-string,
    html.yt-theme-light a#video-title-link,
    html.yt-theme-light a#video-title,
    html.yt-theme-light h3.ytd-rich-grid-media a,
    html.yt-theme-light .yt-lockup-metadata-view-model-wiz__title,
    html.yt-theme-light .yt-lockup-metadata-view-model__title,
    html.yt-theme-light ytd-watch-metadata h1,
    html.yt-theme-light ytd-watch-metadata yt-formatted-string,
    html.yt-theme-light #author-text,
    html.yt-theme-light #content-text {
      color: #0f0f0f !important;
    }
    html.yt-theme-light #metadata-line,
    html.yt-theme-light #metadata-line span,
    html.yt-theme-light ytd-channel-name,
    html.yt-theme-light ytd-channel-name a,
    html.yt-theme-light .yt-content-metadata-view-model-wiz__metadata-text,
    html.yt-theme-light .yt-content-metadata-view-model__metadata-text {
      color: #606060 !important;
    }

    html.yt-theme-dark,
    html.yt-theme-dark body,
    html.yt-theme-dark ytd-app,
    html.yt-theme-dark #content.ytd-app {
      background-color: #0f0f0f !important;
      color-scheme: dark !important;
    }

    /* === UNIFIED SUBSCRIPTIONS PAGE === */
    ytd-browse[page-subtype="subscriptions"] ytd-rich-grid-renderer > #header,
    ytd-browse[page-subtype="subscriptions"] ytd-shelf-renderer #title-container,
    ytd-browse[page-subtype="subscriptions"] ytd-shelf-renderer #menu,
    ytd-browse[page-subtype="subscriptions"] ytd-rich-shelf-renderer #rich-shelf-header,
    ytd-browse[page-subtype="subscriptions"] ytd-rich-shelf-renderer #button-container,
    ytd-browse[page-subtype="subscriptions"] ytd-rich-shelf-renderer #show-more-button,
    ytd-browse[page-subtype="subscriptions"] ytd-rich-shelf-renderer #more-button,
    ytd-browse[page-subtype="subscriptions"] ytd-rich-shelf-renderer .more-button,
    ytd-browse[page-subtype="subscriptions"] ytd-button-renderer:has(a[href="/feed/channels"]),
    ytd-browse[page-subtype="subscriptions"] a[href="/feed/channels"] {
      display: none !important;
    }
    ytd-browse[page-subtype="subscriptions"] ytd-rich-section-renderer,
    ytd-browse[page-subtype="subscriptions"] ytd-rich-shelf-renderer,
    ytd-browse[page-subtype="subscriptions"] ytd-rich-shelf-renderer #dismissible {
      margin-top: 0 !important;
      margin-bottom: 0 !important;
      padding-top: 0 !important;
      padding-bottom: 0 !important;
      border-top: none !important;
      border-bottom: none !important;
    }
    ytd-browse[page-subtype="subscriptions"] ytd-rich-shelf-renderer #contents {
      margin-top: 0 !important;
      margin-bottom: 0 !important;
    }

    /* === OPTION: BLOCK HOVER VIDEO PREVIEWS (OPT-IN, OFF BY DEFAULT) === */
    html.yt-block-previews ytd-moving-thumbnail-renderer,
    html.yt-block-previews ytd-video-preview,
    html.yt-block-previews #video-preview,
    html.yt-block-previews #mouseover-overlay {
      display: none !important;
    }

    /* === OPTION: BLOCK LIVE CHAT AUTOMATICALLY (ON BY DEFAULT, WITH ON-PAGE UNLOCK BUTTON) === */
    html.yt-block-chat:not(.yt-chat-unlocked) ytd-live-chat-frame,
    html.yt-block-chat:not(.yt-chat-unlocked) #chat-container,
    html.yt-block-chat:not(.yt-chat-unlocked) #chat {
      display: none !important;
    }

    /* === OPTION: LAZY COMMENTS ON CLICK (ON BY DEFAULT) === */
    html.yt-lazy-comments:not(.yt-comments-open) ytd-comments#comments {
      display: none !important;
    }

    /* Clean inline on-page action buttons (Live Chat / Lazy Comments) */
    .yt-inline-action-wrap {
      display: flex;
      align-items: center;
      gap: 10px;
      margin: 14px 0 8px;
      font-family: "Segoe UI", system-ui, sans-serif;
    }
    .yt-inline-action-btn {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 9px 18px;
      border-radius: 999px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(255, 255, 255, 0.08);
      color: #f1f1f1;
      font-size: 13.5px;
      font-weight: 500;
      cursor: pointer;
      font-family: inherit;
      transition: background 0.14s ease;
    }
    .yt-inline-action-btn:hover {
      background: rgba(255, 255, 255, 0.15);
    }
    html.yt-theme-light .yt-inline-action-btn {
      border-color: rgba(0, 0, 0, 0.12);
      background: rgba(0, 0, 0, 0.05);
      color: #0f0f0f;
    }
    html.yt-theme-light .yt-inline-action-btn:hover {
      background: rgba(0, 0, 0, 0.10);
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

    /* === OPTION: HIDE WATCH PAGE RECOMMENDATIONS (STILL ALLOWS LIVE CHAT IF EXPLICITLY UNLOCKED!) === */
    html.yt-hide-recs ytd-watch-flexy #related,
    html.yt-hide-recs ytd-watch-flexy ytd-watch-next-secondary-results-renderer,
    html.yt-hide-recs .ytp-endscreen-content,
    html.yt-hide-recs .ytp-ce-element,
    html.yt-hide-recs .ytp-suggestion-set,
    html.yt-hide-recs .ytp-autonav-endscreen-upnext-container {
      display: none !important;
    }
    html.yt-hide-recs:not(.yt-chat-visible) ytd-watch-flexy #secondary,
    html.yt-hide-recs:not(.yt-chat-visible) ytd-watch-flexy #secondary-inner {
      display: none !important;
    }
    html.yt-hide-recs:not(.yt-chat-visible) ytd-watch-flexy[flexy]:not([fullscreen]) #columns {
      justify-content: center !important;
    }
    html.yt-hide-recs:not(.yt-chat-visible) ytd-watch-flexy[flexy]:not([fullscreen]) #primary {
      max-width: 1120px !important;
      width: 100% !important;
      margin: 0 auto !important;
      padding-right: var(--ytd-margin-6x, 24px) !important;
    }

    /* === OPTION: AUTO THEATER MODE (AMBIENT MODE INTACT!) === */
    html.yt-auto-theater ytd-watch-flexy[theater]:not([fullscreen]) #full-bleed-container,
    html.yt-auto-theater ytd-watch-flexy[theater]:not([fullscreen]) #player-full-bleed-container {
      height: calc(100vh - 82px) !important;
      max-height: calc(100vh - 82px) !important;
      min-height: 480px !important;
      background: #000 !important;
    }

    /* === WATCH PAGE: BAR AUTO-HIDES, VIDEO USES THE FULL WINDOW === */
    html.yt-on-watch ytd-page-manager#page-manager {
      padding-top: 0 !important;
    }
    html.yt-on-watch.yt-auto-theater ytd-watch-flexy[theater]:not([fullscreen]) #full-bleed-container,
    html.yt-on-watch.yt-auto-theater ytd-watch-flexy[theater]:not([fullscreen]) #player-full-bleed-container {
      height: 100vh !important;
      max-height: 100vh !important;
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
      --pill-bg: rgba(28, 28, 32, 0.76);
      --pill-lite-bg: #1c1c20;
      --pill-border: rgba(255, 255, 255, 0.10);
      --pill-shadow: 0 2px 12px rgba(0, 0, 0, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.06);
      --pill-text: #f2f2f5;
      --pill-muted: rgba(242, 242, 245, 0.62);
      --pill-hover: rgba(255, 255, 255, 0.09);
      --pill-active-bg: rgba(255, 255, 255, 0.16);
      --pill-active-text: #ffffff;
      --divider: rgba(255, 255, 255, 0.10);
      --pop-bg: rgba(26, 26, 30, 0.90);
      --pop-shadow: 0 12px 36px rgba(0, 0, 0, 0.42), 0 1px 3px rgba(0, 0, 0, 0.2);
      --input-bg: rgba(255, 255, 255, 0.06);
      --accent: #ff0033;
      --danger: #ff6b6b;
      display: block;
      width: 100%;
    }

    .dock-shell.light {
      --pill-bg: rgba(255, 255, 255, 0.84);
      --pill-lite-bg: #f6f6f8;
      --pill-border: rgba(0, 0, 0, 0.07);
      --pill-shadow: 0 2px 10px rgba(0, 0, 0, 0.06), 0 1px 2px rgba(0, 0, 0, 0.04);
      --pill-text: #141416;
      --pill-muted: #606068;
      --pill-hover: rgba(0, 0, 0, 0.055);
      --pill-active-bg: rgba(0, 0, 0, 0.085);
      --pill-active-text: #000000;
      --divider: rgba(0, 0, 0, 0.08);
      --pop-bg: rgba(255, 255, 255, 0.94);
      --pop-shadow: 0 10px 30px rgba(0, 0, 0, 0.12), 0 1px 3px rgba(0, 0, 0, 0.06);
      --input-bg: rgba(0, 0, 0, 0.045);
      --accent: #e6002e;
      --danger: #d93025;
    }

    .dock-shell.lite .pill,
    .dock-shell.lite .popover {
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      background: var(--pill-lite-bg) !important;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.14) !important;
      transition: none !important;
    }

    .floating-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 12px 18px 6px;
      width: 100%;
      box-sizing: border-box;
      transition: transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.18s ease;
    }
    .dock-shell.autohide .floating-bar {
      transform: translateY(-120%);
      opacity: 0;
    }
    .dock-shell.autohide.reveal .floating-bar {
      transform: translateY(0);
      opacity: 1;
    }

    .pill {
      pointer-events: auto;
      display: inline-flex;
      align-items: center;
      height: 38px;
      padding: 3px;
      border-radius: 999px;
      background: var(--pill-bg);
      border: 1px solid var(--pill-border);
      box-shadow: var(--pill-shadow);
      backdrop-filter: blur(20px) saturate(165%);
      -webkit-backdrop-filter: blur(20px) saturate(165%);
      box-sizing: border-box;
      transition: background 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease;
    }

    .center-group { display: flex; align-items: center; min-width: 0; flex: 1; }
    .right-group { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }

    .icon-btn {
      width: 30px;
      height: 30px;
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
      transition: background 0.13s ease, color 0.13s ease;
    }
    .icon-btn:hover { background: var(--pill-hover); }
    .icon-btn svg {
      width: 16px;
      height: 16px;
      stroke: currentColor;
      fill: none;
      stroke-width: 1.9;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .icon-btn.fill-svg svg { fill: currentColor; stroke: none; }
    .avatar-mini { width: 24px; height: 24px; border-radius: 999px; object-fit: cover; display: block; }

    .v-sep { width: 1px; height: 16px; background: var(--divider); margin: 0 2px; flex-shrink: 0; }

    .tabs-pill {
      max-width: 100%;
      overflow-x: auto;
      scrollbar-width: none;
      padding: 3px 4px;
      gap: 2px;
    }
    .tabs-pill::-webkit-scrollbar { display: none; }

    .tab-btn {
      height: 30px;
      padding: 0 13px;
      border-radius: 999px;
      border: none;
      background: transparent;
      color: var(--pill-text);
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      transition: background 0.13s ease, color 0.13s ease;
      font-family: inherit;
    }
    .tab-btn:hover { background: var(--pill-hover); }
    .tab-btn.active {
      background: var(--pill-active-bg);
      color: var(--pill-active-text);
      font-weight: 600;
    }

    .circle-pill { width: 38px; height: 38px; padding: 0; justify-content: center; }

    .search-pill {
      padding: 0 13px;
      gap: 8px;
      width: 220px;
      transition: width 0.2s ease, background 0.16s ease;
    }
    .search-pill:focus-within { width: 280px; }
    .search-pill svg {
      width: 15px;
      height: 15px;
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
      font-size: 13px;
      font-family: inherit;
      width: 100%;
    }
    .search-input::placeholder { color: var(--pill-muted); }

    .actions-pill { padding: 3px 5px; gap: 3px; }

    /* Sleek Floating Popover */
    .click-catcher {
      display: none;
      position: fixed;
      inset: 0;
      pointer-events: auto;
      background: transparent;
    }
    .click-catcher.open { display: block; }

    .popover {
      display: none;
      position: fixed;
      top: 58px;
      right: 18px;
      width: 326px;
      max-height: calc(100vh - 76px);
      overflow-y: auto;
      pointer-events: auto;
      background: var(--pop-bg);
      color: var(--pill-text);
      border: 1px solid var(--pill-border);
      border-radius: 16px;
      box-shadow: var(--pop-shadow);
      backdrop-filter: blur(26px) saturate(180%);
      -webkit-backdrop-filter: blur(26px) saturate(180%);
      padding: 8px;
      box-sizing: border-box;
      scrollbar-width: thin;
    }
    .popover.open {
      display: block;
      animation: popIn 0.14s cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    @keyframes popIn {
      from { opacity: 0; transform: translateY(-6px) scale(0.98); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }

    .pop-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 8px 8px 10px;
    }
    .pop-head-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .pop-avatar {
      width: 36px;
      height: 36px;
      border-radius: 999px;
      background: var(--pill-active-bg);
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      flex-shrink: 0;
    }
    .pop-avatar img { width: 100%; height: 100%; object-fit: cover; }
    .pop-avatar svg { width: 18px; height: 18px; stroke: var(--pill-text); fill: none; stroke-width: 1.9; }
    .pop-user-info { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
    .pop-user-title { font-size: 13.5px; font-weight: 600; display: flex; align-items: center; gap: 6px; }
    .pop-user-sub { font-size: 11.5px; color: var(--pill-muted); }
    .prem-dot {
      font-size: 10px;
      font-weight: 600;
      padding: 1px 6px;
      border-radius: 999px;
      background: rgba(255, 0, 51, 0.14);
      color: var(--accent);
    }

    .pop-subhead { display: flex; align-items: center; gap: 6px; padding: 4px 4px 8px; }
    .pop-subhead-title { font-size: 13px; font-weight: 600; color: var(--pill-text); }

    .h-sep { height: 1px; background: var(--divider); margin: 6px 4px; }

    .menu-item {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 8px 10px;
      border: none;
      border-radius: 10px;
      background: transparent;
      color: var(--pill-text);
      font-size: 13px;
      font-weight: 450;
      cursor: pointer;
      text-align: left;
      font-family: inherit;
      transition: background 0.12s ease;
    }
    .menu-item:hover { background: var(--pill-hover); }
    .menu-item.danger { color: var(--danger); }
    .menu-item.primary {
      background: var(--accent);
      color: #fff;
      justify-content: center;
      font-weight: 600;
      margin: 4px 0;
    }
    .menu-item.primary:hover { opacity: 0.92; }
    .menu-item-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .menu-item svg {
      width: 15px;
      height: 15px;
      stroke: currentColor;
      fill: none;
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
      opacity: 0.82;
      flex-shrink: 0;
    }
    .chev { opacity: 0.45; font-size: 15px; line-height: 1; }

    .pop-group-label {
      font-size: 10.5px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--pill-muted);
      padding: 6px 10px 4px;
    }

    .toggle-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 7px 10px;
      border-radius: 10px;
    }
    .toggle-row:hover { background: var(--pill-hover); }
    .toggle-text { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
    .toggle-name { font-size: 12.5px; font-weight: 500; }
    .toggle-desc { font-size: 11px; color: var(--pill-muted); line-height: 1.3; }

    .switch { position: relative; width: 34px; height: 20px; flex-shrink: 0; }
    .switch input { opacity: 0; width: 0; height: 0; }
    .slider {
      position: absolute;
      inset: 0;
      background: rgba(128, 128, 128, 0.36);
      border-radius: 999px;
      cursor: pointer;
      transition: background 0.15s;
    }
    .slider::before {
      content: "";
      position: absolute;
      width: 14px;
      height: 14px;
      left: 3px;
      top: 3px;
      background: #fff;
      border-radius: 50%;
      transition: transform 0.15s;
    }
    .switch input:checked + .slider { background: var(--accent); }
    .switch input:checked + .slider::before { transform: translateX(14px); }

    .seg-bar {
      display: flex;
      gap: 4px;
      padding: 3px;
      margin: 4px 8px 6px;
      background: var(--input-bg);
      border-radius: 10px;
    }
    .seg-opt {
      flex: 1;
      padding: 6px 6px;
      border-radius: 7px;
      border: none;
      background: transparent;
      color: var(--pill-muted);
      font-size: 11.5px;
      font-weight: 500;
      cursor: pointer;
      font-family: inherit;
    }
    .seg-opt.active {
      background: var(--pill-active-bg);
      color: var(--pill-active-text);
      font-weight: 600;
    }

    .mem-chip {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 10px;
      margin: 2px 4px 6px;
      border-radius: 10px;
      background: var(--input-bg);
      font-size: 11.5px;
    }
    .mem-chip-col { display: flex; flex-direction: column; gap: 2px; }
    .mem-chip-sub { font-size: 10.5px; color: var(--pill-muted); }
    .mini-pill-btn {
      padding: 4px 10px;
      border-radius: 999px;
      border: 1px solid var(--pill-border);
      background: transparent;
      color: var(--pill-text);
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
      font-family: inherit;
      flex-shrink: 0;
    }
    .mini-pill-btn:hover { background: var(--pill-hover); }

    .tab-cfg-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 8px;
      border-radius: 9px;
    }
    .tab-cfg-row:hover { background: var(--pill-hover); }
    .tab-cfg-left { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; }
    .tab-cfg-left input[type="checkbox"] { width: 14px; height: 14px; accent-color: var(--accent); cursor: pointer; }
    .tab-cfg-lbl { font-size: 12.5px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .tab-cfg-btns { display: flex; gap: 3px; }
    .mini-btn {
      width: 22px;
      height: 22px;
      border-radius: 6px;
      border: 1px solid var(--pill-border);
      background: transparent;
      color: var(--pill-text);
      cursor: pointer;
      font-size: 11px;
    }
    .mini-btn:hover { background: var(--pill-hover); }

    .add-col { display: flex; flex-direction: column; gap: 6px; padding: 6px 8px 4px; }
    .add-col input {
      background: var(--input-bg);
      border: 1px solid var(--pill-border);
      border-radius: 9px;
      padding: 7px 10px;
      color: var(--pill-text);
      font-size: 12px;
      outline: none;
      font-family: inherit;
    }
    .add-btn {
      padding: 7px 12px;
      border-radius: 9px;
      border: none;
      background: var(--accent);
      color: #fff;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      font-family: inherit;
    }

    .toast {
      position: fixed;
      bottom: 22px;
      left: 50%;
      transform: translateX(-50%) translateY(14px);
      opacity: 0;
      pointer-events: none;
      background: var(--pop-bg);
      color: var(--pill-text);
      border: 1px solid var(--pill-border);
      box-shadow: var(--pop-shadow);
      backdrop-filter: blur(18px);
      -webkit-backdrop-filter: blur(18px);
      padding: 10px 16px;
      border-radius: 12px;
      font-size: 12.5px;
      max-width: 520px;
      text-align: center;
      line-height: 1.4;
      transition: opacity 0.16s ease, transform 0.16s ease;
      z-index: 2147483647;
    }
    .toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }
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
    if (popoverOpen && popoverView === "system") {
      renderPopover();
    }
  };
  window.__YT_SPA_NAVIGATE__ = function (url, tabId) {
    if (tabId) window.__YT_ACTIVE_TAB_ID__ = tabId;
    renderFloatingBar();
    try {
      const target = new URL(url, window.location.origin);
      if (target.origin === window.location.origin) {
        // Use YouTube's internal SPA router if an anchor exists or dispatch navigation smoothly
        const existing = document.querySelector(`a[href="${target.pathname}${target.search}"]`);
        if (existing) {
          existing.click();
          return;
        }
      }
    } catch (_) {}
    window.location.href = url;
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
    if (IS_MUSIC) return;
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

  // === LIVE CHAT BLOCKER + LAZY COMMENTS ON CLICK ===
  function currentWatchVideoId() {
    if (!window.location.pathname.startsWith("/watch")) return "";
    try {
      return new URLSearchParams(window.location.search).get("v") || "";
    } catch (_) {
      return "";
    }
  }

  function syncWatchInteractiveControls() {
    const html = document.documentElement;
    if (!html) return;
    const cfg = window.__YT_APP_CONFIG__;
    if (!cfg) return;

    const vid = currentWatchVideoId();
    if (!vid) {
      html.classList.remove("yt-chat-unlocked", "yt-chat-visible", "yt-comments-open");
      lastWatchVideoId = "";
      return;
    }

    // Reset per-video unlocked states when switching to a new video
    if (vid !== lastWatchVideoId) {
      lastWatchVideoId = vid;
      html.classList.remove("yt-chat-unlocked", "yt-comments-open");
      const oldBar = document.getElementById("yt-watch-inline-bar");
      if (oldBar) oldBar.remove();
    }

    const chatFrame = document.querySelector("ytd-live-chat-frame");
    const chatIframe = chatFrame ? chatFrame.querySelector("iframe#chatframe, iframe") : null;
    const commentsEl = document.querySelector("ytd-comments#comments");
    const hasLiveChat = !!chatFrame;
    const chatUnlocked = !cfg.block_live_chat || html.classList.contains("yt-chat-unlocked");

    html.classList.toggle("yt-chat-visible", hasLiveChat && chatUnlocked);

    // Prevent heavy live chat iframe from loading in RAM/CPU while blocked
    if (chatIframe) {
      const currentSrc = chatIframe.getAttribute("src") || "";
      if (cfg.block_live_chat && !html.classList.contains("yt-chat-unlocked")) {
        if (currentSrc && currentSrc !== "about:blank") {
          chatIframe.dataset.ytSavedSrc = currentSrc;
          chatIframe.setAttribute("src", "about:blank");
        }
      } else if (chatIframe.dataset.ytSavedSrc && (!currentSrc || currentSrc === "about:blank")) {
        chatIframe.setAttribute("src", chatIframe.dataset.ytSavedSrc);
      }
    }

    // Inject clean inline toggle bar right above ytd-comments#comments
    const anchorTarget = commentsEl || document.querySelector("ytd-watch-metadata");
    if (!anchorTarget || !anchorTarget.parentNode) return;

    const needCommentsBtn = !!(cfg.lazy_comments && commentsEl);
    const needChatBtn = !!(cfg.block_live_chat && hasLiveChat);

    let bar = document.getElementById("yt-watch-inline-bar");
    if (!needCommentsBtn && !needChatBtn) {
      if (bar) bar.remove();
      return;
    }

    if (!bar) {
      bar = el("div", { id: "yt-watch-inline-bar", className: "yt-inline-action-wrap" });
      if (commentsEl) {
        commentsEl.parentNode.insertBefore(bar, commentsEl);
      } else {
        anchorTarget.parentNode.insertBefore(bar, anchorTarget.nextSibling);
      }
    }

    const buttons = [];
    if (needCommentsBtn) {
      const isOpen = html.classList.contains("yt-comments-open");
      buttons.push(
        el("button", {
          className: "yt-inline-action-btn",
          text: isOpen ? "Ocultar comentários" : "Mostrar comentários",
          onClick: () => {
            html.classList.toggle("yt-comments-open");
            syncWatchInteractiveControls();
          },
        })
      );
    }

    if (needChatBtn) {
      const isUnlocked = html.classList.contains("yt-chat-unlocked");
      buttons.push(
        el("button", {
          className: "yt-inline-action-btn",
          text: isUnlocked ? "Fechar chat ao vivo" : "Abrir chat ao vivo",
          onClick: () => {
            html.classList.toggle("yt-chat-unlocked");
            syncWatchInteractiveControls();
          },
        })
      );
    }

    bar.replaceChildren(...buttons);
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
    if (popoverOpen && popoverView === "main") {
      renderPopover();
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

  function shouldAutoHideDock() {
    const cfg = window.__YT_APP_CONFIG__;
    return !!(
      cfg &&
      cfg.autohide_bar_on_watch !== false &&
      window.location.pathname.startsWith("/watch")
    );
  }

  function setDockRevealed(on) {
    dockRevealed = on;
    if (refs.shell) refs.shell.classList.toggle("reveal", on);
  }

  function syncDockAutoHide() {
    const auto = shouldAutoHideDock();
    if (document.documentElement) {
      document.documentElement.classList.toggle("yt-on-watch", auto);
    }
    if (refs.shell) refs.shell.classList.toggle("autohide", auto);
    if (!auto && dockRevealed) setDockRevealed(false);
  }

  function closePopover() {
    popoverOpen = false;
    popoverView = "main";
    if (refs.popover) refs.popover.classList.remove("open");
    if (refs.catcher) refs.catcher.classList.remove("open");
    if (shouldAutoHideDock()) setDockRevealed(false);
  }

  function navigateAndClose(url) {
    closePopover();
    window.location.href = url;
  }

  function setTheme(theme) {
    const cfg = window.__YT_APP_CONFIG__;
    if (!cfg) return;
    cfg.bar_theme = theme;
    saveConfig(cfg);
  }

  function makeToggle(name, desc, checked, onChange) {
    return el("div", { className: "toggle-row" }, [
      el("div", { className: "toggle-text" }, [
        el("span", { className: "toggle-name", text: name }),
        desc ? el("span", { className: "toggle-desc", text: desc }) : null,
      ]),
      el("label", { className: "switch" }, [
        el("input", { type: "checkbox", checked: !!checked, onChange }),
        el("span", { className: "slider" }),
      ]),
    ]);
  }

  function makeMenuItem(label, iconSvg, onClick, opts) {
    const o = opts || {};
    return el(
      "button",
      {
        className: "menu-item" + (o.className ? " " + o.className : ""),
        onClick,
      },
      [
        el("span", { className: "menu-item-left" }, [iconSvg, el("span", { text: label })]),
        o.chevron ? el("span", { className: "chev", text: "›" }) : null,
      ]
    );
  }

  function subHeader(title) {
    return el("div", { className: "pop-subhead" }, [
      el(
        "button",
        {
          className: "icon-btn",
          title: "Voltar",
          onClick: () => {
            popoverView = "main";
            renderPopover();
          },
        },
        svgEl("svg", { viewBox: "0 0 24 24" }, svgEl("polyline", { points: "15 18 9 12 15 6" }))
      ),
      el("span", { className: "pop-subhead-title", text: title }),
    ]);
  }

  function renderPopover() {
    if (!refs.popover) return;
    const cfg = window.__YT_APP_CONFIG__;
    if (!cfg) return;

    const nodes = [];

    if (popoverView === "main") {
      const info = detectAccountInfo();

      const avatarEl = el(
        "div",
        { className: "pop-avatar" },
        info.avatarSrc ? el("img", { src: info.avatarSrc, alt: "Avatar" }) : userIconSvg()
      );

      const head = el("div", { className: "pop-head" }, [
        el("div", { className: "pop-head-left" }, [
          avatarEl,
          el("div", { className: "pop-user-info" }, [
            el("span", { className: "pop-user-title" }, [
              info.loggedIn ? "Conta Google" : "Visitante",
              info.isPremium ? el("span", { className: "prem-dot", text: "Premium" }) : null,
            ]),
            el("span", {
              className: "pop-user-sub",
              text: info.loggedIn ? "YouTube conectado" : "Faça login para sincronizar",
            }),
          ]),
        ]),
        el(
          "button",
          {
            className: "icon-btn",
            title: "Recarregar todas as abas",
            onClick: () => {
              sendIpc({ type: "reload_all_tabs" });
              closePopover();
            },
          },
          svgEl("svg", { viewBox: "0 0 24 24" }, [
            svgEl("polyline", { points: "23 4 23 10 17 10" }),
            svgEl("path", { d: "M20.49 15a9 9 0 1 1-2.12-9.36L23 10" }),
          ])
        ),
      ]);
      nodes.push(head, el("div", { className: "h-sep" }));

      if (info.loggedIn) {
        nodes.push(
          makeMenuItem("Meu canal", userIconSvg(), () =>
            navigateAndClose("https://www.youtube.com/feed/you")
          ),
          makeMenuItem(
            "YouTube Studio",
            svgEl("svg", { viewBox: "0 0 24 24" }, [
              svgEl("rect", { x: 2, y: 4, width: 20, height: 16, rx: 2 }),
              svgEl("polygon", { points: "10 9 15 12 10 15 10 9" }),
            ]),
            () => navigateAndClose("https://studio.youtube.com/")
          ),
          makeMenuItem(
            "Configurações da conta",
            svgEl("svg", { viewBox: "0 0 24 24" }, [
              svgEl("circle", { cx: 12, cy: 12, r: 3 }),
              svgEl("path", {
                d: "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z",
              }),
            ]),
            () => navigateAndClose("https://www.youtube.com/account")
          ),
          makeMenuItem(
            "Assinatura Premium",
            svgEl("svg", { viewBox: "0 0 24 24" }, [
              svgEl("polygon", {
                points:
                  "12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2",
              }),
            ]),
            () => navigateAndClose("https://www.youtube.com/paid_memberships")
          ),
          makeMenuItem(
            "Trocar de conta",
            svgEl("svg", { viewBox: "0 0 24 24" }, [
              svgEl("path", { d: "M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" }),
              svgEl("circle", { cx: 8.5, cy: 7, r: 4 }),
              svgEl("polyline", { points: "17 11 19 13 23 9" }),
            ]),
            () =>
              navigateAndClose(
                "https://accounts.google.com/AccountChooser?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2Ffeed%2Fsubscriptions"
              )
          ),
          makeMenuItem(
            "Sair",
            svgEl("svg", { viewBox: "0 0 24 24" }, [
              svgEl("path", { d: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" }),
              svgEl("polyline", { points: "16 17 21 12 16 7" }),
              svgEl("line", { x1: 21, y1: 12, x2: 9, y2: 12 }),
            ]),
            () => navigateAndClose("https://www.youtube.com/logout"),
            { className: "danger" }
          )
        );
      } else {
        nodes.push(
          makeMenuItem(
            "Entrar com Conta Google",
            userIconSvg(),
            () =>
              navigateAndClose(
                "https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2Ffeed%2Fsubscriptions"
              ),
            { className: "primary" }
          )
        );
      }

      nodes.push(
        el("div", { className: "h-sep" }),
        el("div", { className: "pop-group-label", text: "Aplicativo" }),
        makeMenuItem(
          "Foco e Player",
          svgEl("svg", { viewBox: "0 0 24 24" }, [
            svgEl("rect", { x: 2, y: 4, width: 20, height: 14, rx: 2 }),
            svgEl("line", { x1: 8, y1: 21, x2: 16, y2: 21 }),
            svgEl("line", { x1: 12, y1: 18, x2: 12, y2: 21 }),
          ]),
          () => {
            popoverView = "focus";
            renderPopover();
          },
          { chevron: true }
        ),
        makeMenuItem(
          "Páginas da Barra",
          svgEl("svg", { viewBox: "0 0 24 24" }, [
            svgEl("line", { x1: 8, y1: 6, x2: 21, y2: 6 }),
            svgEl("line", { x1: 8, y1: 12, x2: 21, y2: 12 }),
            svgEl("line", { x1: 8, y1: 18, x2: 21, y2: 18 }),
            svgEl("circle", { cx: 3.5, cy: 6, r: 1 }),
            svgEl("circle", { cx: 3.5, cy: 12, r: 1 }),
            svgEl("circle", { cx: 3.5, cy: 18, r: 1 }),
          ]),
          () => {
            popoverView = "tabs";
            renderPopover();
          },
          { chevron: true }
        ),
        makeMenuItem(
          "Memória e Windows",
          svgEl("svg", { viewBox: "0 0 24 24" }, [
            svgEl("rect", { x: 4, y: 4, width: 16, height: 16, rx: 2 }),
            svgEl("rect", { x: 9, y: 9, width: 6, height: 6 }),
          ]),
          () => {
            popoverView = "system";
            renderPopover();
          },
          { chevron: true }
        )
      );
    } else if (popoverView === "focus") {
      nodes.push(
        subHeader("Foco e Player"),
        el("div", { className: "h-sep" }),
        makeToggle(
          "Ocultar sidebar lateral",
          "Esconde a barra esquerda padrão do YouTube",
          cfg.hide_sidebar,
          (e) => {
            cfg.hide_sidebar = e.target.checked;
            saveConfig(cfg);
          }
        ),
        makeToggle(
          "Remover indicações no vídeo",
          "Oculta vídeos recomendados laterais e telas finais",
          cfg.hide_watch_recommendations,
          (e) => {
            cfg.hide_watch_recommendations = e.target.checked;
            saveConfig(cfg);
          }
        ),
        makeToggle(
          "Ocultar feed da Home",
          "Remove a home algorítmica do YouTube",
          cfg.hide_home_feed,
          (e) => {
            cfg.hide_home_feed = e.target.checked;
            saveConfig(cfg);
          }
        ),
        makeToggle(
          "Modo cinema automático",
          "Abre todo vídeo em player amplo",
          cfg.auto_theater_mode,
          (e) => {
            cfg.auto_theater_mode = e.target.checked;
            saveConfig(cfg);
          }
        ),
        makeToggle(
          "Ocultar barra ao assistir",
          "No vídeo, a barra só aparece ao levar o mouse ao topo",
          cfg.autohide_bar_on_watch !== false,
          (e) => {
            cfg.autohide_bar_on_watch = e.target.checked;
            saveConfig(cfg);
          }
        ),
        makeToggle(
          "Pré-carregar todas as abas",
          "Troca instantânea entre abas",
          cfg.preload_all_tabs,
          (e) => {
            cfg.preload_all_tabs = e.target.checked;
            if (e.target.checked) {
              cfg.low_memory_mode = false;
              if (cfg.max_loaded_tabs === 1) cfg.max_loaded_tabs = 0;
            }
            saveConfig(cfg);
          }
        )
      );
    } else if (popoverView === "tabs") {
      nodes.push(subHeader("Páginas da Barra"), el("div", { className: "h-sep" }));
      const enabledCount = cfg.tabs.filter((t) => t.enabled).length;

      cfg.tabs.forEach((tab, idx) => {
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
        nodes.push(
          el("div", { className: "tab-cfg-row" }, [
            el("div", { className: "tab-cfg-left" }, [
              chk,
              el("span", { className: "tab-cfg-lbl", text: tab.label }),
            ]),
            el("div", { className: "tab-cfg-btns" }, btns),
          ])
        );
      });

      const inName = el("input", { type: "text", placeholder: "Nome da página (ex: Podcast)" });
      const inUrl = el("input", { type: "text", placeholder: "https://www.youtube.com/@canal" });
      [inName, inUrl].forEach((inp) => {
        inp.addEventListener("keydown", (e) => e.stopPropagation());
        inp.addEventListener("keyup", (e) => e.stopPropagation());
        inp.addEventListener("keypress", (e) => e.stopPropagation());
      });

      nodes.push(
        el("div", { className: "h-sep" }),
        el("div", { className: "add-col" }, [
          inName,
          inUrl,
          el("button", {
            className: "add-btn",
            text: "Adicionar página",
            onClick: () => {
              const label = inName.value.trim();
              let url = inUrl.value.trim();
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
              saveConfig(cfg);
            },
          }),
        ])
      );
    } else if (popoverView === "system") {
      const stats = window.__YT_MEM_STATS__ || {
        loaded: 1,
        total: cfg.tabs.filter((t) => t.enabled).length,
      };
      nodes.push(
        subHeader("Memória e Windows"),
        el("div", { className: "h-sep" }),
        el("div", { className: "mem-chip" }, [
          el("div", { className: "mem-chip-col" }, [
            el("span", { text: `Abas na RAM: ${stats.loaded} / ${stats.total}` }),
            el("span", {
              className: "mem-chip-sub",
              text: `Telemetria bloqueada nesta aba: ${blockedTelemetryCount}`,
            }),
          ]),
          el("button", {
            className: "mini-pill-btn",
            text: "Liberar RAM",
            onClick: () => sendIpc({ type: "free_memory_now" }),
          }),
        ]),
        el("div", { className: "pop-group-label", text: "Otimização do YouTube" }),
        makeToggle(
          "Bloquear chat ao vivo",
          "Evita travamentos em lives (botão para abrir na hora)",
          cfg.block_live_chat,
          (e) => {
            cfg.block_live_chat = e.target.checked;
            saveConfig(cfg);
          }
        ),
        makeToggle(
          "Comentários só ao clicar",
          "Só carrega comentários ao clicar em Mostrar comentários",
          cfg.lazy_comments,
          (e) => {
            cfg.lazy_comments = e.target.checked;
            saveConfig(cfg);
          }
        ),
        makeToggle(
          "Bloquear telemetria Google",
          "Corta logs/analytics mantendo seu histórico de vídeos",
          cfg.block_telemetry,
          (e) => {
            cfg.block_telemetry = e.target.checked;
            saveConfig(cfg);
          }
        ),
        makeToggle(
          "Bloquear prévias no hover",
          "Impede o player oculto ao passar o mouse na miniatura",
          cfg.block_hover_previews,
          (e) => {
            cfg.block_hover_previews = e.target.checked;
            saveConfig(cfg);
          }
        ),
        el("div", { className: "h-sep" }),
        el("div", { className: "pop-group-label", text: "Motor WebView2 & RAM" }),
        makeToggle(
          "Modo Economia de Memória",
          "1 aba SPA na RAM, WebView2 Low Memory e interface leve",
          cfg.low_memory_mode,
          (e) => {
            const on = e.target.checked;
            cfg.low_memory_mode = on;
            if (on) {
              cfg.preload_all_tabs = false;
              cfg.max_loaded_tabs = 1;
              cfg.suspend_inactive_tabs = true;
              cfg.lite_ui_mode = true;
              cfg.block_hover_previews = true;
            } else {
              cfg.max_loaded_tabs = 0;
              cfg.lite_ui_mode = false;
              cfg.preload_all_tabs = true;
            }
            saveConfig(cfg);
          }
        ),
        makeToggle(
          "Suspender abas ocultas",
          "Usa TrySuspend + Low Memory nativos do WebView2",
          cfg.suspend_inactive_tabs,
          (e) => {
            cfg.suspend_inactive_tabs = e.target.checked;
            saveConfig(cfg);
          }
        ),
        makeToggle(
          "Interface leve",
          "Desativa efeito vidro fosco (blur GPU)",
          cfg.lite_ui_mode,
          (e) => {
            cfg.lite_ui_mode = e.target.checked;
            saveConfig(cfg);
          }
        ),
        el("div", { className: "pop-group-label", text: "Limite de abas na RAM" }),
        el(
          "div",
          { className: "seg-bar" },
          [
            { val: 0, label: "Ilimitado" },
            { val: 2, label: "2 abas" },
            { val: 1, label: "1 aba (SPA)" },
          ].map((o) =>
            el("button", {
              className: "seg-opt" + ((cfg.max_loaded_tabs || 0) === o.val ? " active" : ""),
              text: o.label,
              onClick: () => {
                cfg.max_loaded_tabs = o.val;
                if (o.val === 1) cfg.preload_all_tabs = false;
                saveConfig(cfg);
              },
            })
          )
        ),
        el("div", { className: "pop-group-label", text: "Qualidade máxima" }),
        el(
          "div",
          { className: "seg-bar" },
          ["auto", "1080p", "720p", "480p"].map((q) =>
            el("button", {
              className: "seg-opt" + ((cfg.max_video_quality || "auto") === q ? " active" : ""),
              text: q === "auto" ? "Auto" : q,
              onClick: () => {
                cfg.max_video_quality = q;
                saveConfig(cfg);
                applyMaxVideoQuality();
              },
            })
          )
        ),
        el("div", { className: "h-sep" }),
        el("div", { className: "pop-group-label", text: "Atalhos no Windows" }),
        makeMenuItem(
          "Instalar no Menu Iniciar",
          svgEl("svg", { viewBox: "0 0 24 24" }, [
            svgEl("rect", { x: 3, y: 3, width: 8, height: 8, rx: 1 }),
            svgEl("rect", { x: 13, y: 3, width: 8, height: 8, rx: 1 }),
            svgEl("rect", { x: 3, y: 13, width: 8, height: 8, rx: 1 }),
            svgEl("rect", { x: 13, y: 13, width: 8, height: 8, rx: 1 }),
          ]),
          () => sendIpc({ type: "install_windows_shortcuts", desktop: false })
        ),
        makeMenuItem(
          "Menu Iniciar + Área de Trabalho",
          svgEl("svg", { viewBox: "0 0 24 24" }, [
            svgEl("rect", { x: 2, y: 4, width: 20, height: 14, rx: 2 }),
            svgEl("line", { x1: 8, y1: 21, x2: 16, y2: 21 }),
            svgEl("line", { x1: 12, y1: 18, x2: 12, y2: 21 }),
          ]),
          () => sendIpc({ type: "install_windows_shortcuts", desktop: true })
        )
      );
    }

    refs.popover.replaceChildren(...nodes);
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

    const tabsPill = el("div", { className: "pill tabs-pill", id: "tabs-pill" });
    refs.tabsPill = tabsPill;
    const centerGroup = el("div", { className: "center-group" }, tabsPill);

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
      placeholder: IS_MUSIC ? "Buscar no YouTube Music" : "Buscar no YouTube",
    });
    searchInput.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        const q = searchInput.value.trim();
        if (q) {
          window.location.href = IS_MUSIC
            ? "https://music.youtube.com/search?q=" + encodeURIComponent(q)
            : "https://www.youtube.com/results?search_query=" + encodeURIComponent(q);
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
        title: "Perfil e Configurações",
        onClick: () => {
          popoverOpen = !popoverOpen;
          if (popoverOpen) {
            popoverView = "main";
            renderPopover();
          }
          refs.popover.classList.toggle("open", popoverOpen);
          refs.catcher.classList.toggle("open", popoverOpen);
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

    const floatingBar = el("div", { className: "floating-bar" }, [centerGroup, rightGroup]);
    refs.floatingBar = floatingBar;

    const catcher = el("div", { className: "click-catcher", onClick: closePopover });
    refs.catcher = catcher;

    const popover = el("div", { className: "popover" });
    refs.popover = popover;

    const toast = el("div", { className: "toast" });
    refs.toast = toast;

    const shell = el("div", { className: "dock-shell" }, [floatingBar, catcher, popover, toast]);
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

      const isLight = !IS_MUSIC && cfg.bar_theme === "light";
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

      if (popoverOpen) renderPopover();
    } catch (err) {
      sendIpc({ type: "debug_log", msg: "renderFloatingBar error: " + String(err) });
    }
  }

  function applyConfig(cfg) {
    if (!cfg || !document.documentElement) return;
    const cl = document.documentElement.classList;
    cl.toggle("yt-is-music", IS_MUSIC);
    cl.toggle("yt-hide-sidebar", !IS_MUSIC && !!cfg.hide_sidebar);
    cl.toggle("yt-hide-recs", !!cfg.hide_watch_recommendations);
    cl.toggle("yt-hide-home", !!cfg.hide_home_feed);
    cl.toggle("yt-auto-theater", !!cfg.auto_theater_mode);
    cl.toggle("yt-hide-chips", !!cfg.hide_category_chips);
    cl.toggle("yt-hide-extras", !!cfg.hide_header_extras);
    cl.toggle("yt-block-live-chat", !!cfg.block_live_chat);
    cl.toggle("yt-block-chat", !!cfg.block_live_chat);
    cl.toggle("yt-block-previews", !!cfg.block_hover_previews);
    cl.toggle("yt-lazy-comments", !!cfg.lazy_comments);
    syncYouTubeTheme(cfg.bar_theme || "dark");
    if (cfg.auto_theater_mode) {
      ensureTheaterMode();
    }
    applyMaxVideoQuality();
    syncWatchInteractiveControls();
    renderFloatingBar();
    syncDockAutoHide();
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

  function cleanSubscriptionsHeaders() {
    if (!window.location.pathname.startsWith("/feed/subscriptions")) return;
    const subBrowse = document.querySelector('ytd-browse[page-subtype="subscriptions"]');
    if (!subBrowse) return;

    const headings = subBrowse.querySelectorAll(
      "#title-container, #rich-shelf-header, h2, yt-formatted-string#title, #button-container"
    );
    const blocked = new Set([
      "mais recentes",
      "mais relevantes",
      "todas as inscrições",
      "gerenciar",
      "mostrar mais",
      "latest",
      "most relevant",
      "all subscriptions",
      "manage",
      "show more",
    ]);

    for (const node of headings) {
      if (node.dataset.ytSubClean === "1") continue;
      const txt = (node.textContent || "").trim().toLowerCase();
      if (blocked.has(txt)) {
        node.style.setProperty("display", "none", "important");
        node.dataset.ytSubClean = "1";
      }
    }

    const btns = subBrowse.querySelectorAll("button, ytd-button-renderer");
    for (const btn of btns) {
      if (btn.dataset.ytSubClean === "1") continue;
      const txt = (btn.textContent || "").trim().toLowerCase();
      if (txt === "mostrar mais" || txt === "show more" || txt === "todas as inscrições") {
        btn.style.setProperty("display", "none", "important");
        const container = btn.closest(
          "#button-container, #more-button, #show-more-button, .ytd-rich-shelf-renderer"
        );
        if (container && container.tagName !== "YTD-RICH-SHELF-RENDERER") {
          container.style.setProperty("display", "none", "important");
        }
        btn.dataset.ytSubClean = "1";
      }
    }
  }

  function sweepDom() {
    injectPageStyle();
    if (!document.getElementById("yt-floating-dock-host")) {
      renderFloatingBar();
    }
    updateAvatarButton();
    cleanSubscriptionsHeaders();
    syncWatchInteractiveControls();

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
    syncWatchInteractiveControls();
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
      syncWatchInteractiveControls();
      setTimeout(() => {
        ensureTheaterMode();
        applyMaxVideoQuality();
        cleanSubscriptionsHeaders();
        syncWatchInteractiveControls();
      }, 450);
      setTimeout(() => {
        ensureTheaterMode();
        applyMaxVideoQuality();
        cleanSubscriptionsHeaders();
        syncWatchInteractiveControls();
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

  // Reveal the floating bar only when the mouse reaches the top edge on the watch page
  document.addEventListener(
    "mousemove",
    (e) => {
      if (!shouldAutoHideDock()) return;
      const active = shadowRoot ? shadowRoot.activeElement : null;
      const typing = !!(active && active.classList && active.classList.contains("search-input"));
      if (e.clientY <= 64) {
        if (dockHideTimer) {
          clearTimeout(dockHideTimer);
          dockHideTimer = null;
        }
        if (!dockRevealed) setDockRevealed(true);
      } else if (dockRevealed && !popoverOpen && !typing && e.clientY > 110) {
        if (!dockHideTimer) {
          dockHideTimer = setTimeout(() => {
            dockHideTimer = null;
            if (!popoverOpen) setDockRevealed(false);
          }, 350);
        }
      }
    },
    { passive: true }
  );

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && popoverOpen) {
      closePopover();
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
