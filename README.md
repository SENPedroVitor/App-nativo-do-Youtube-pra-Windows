# YouTube Desktop para Windows (Sem Shorts)

Aplicativo desktop nativo e leve para Windows (~1 MB) escrito em **Rust + WebView2 (`tao` + `wry`)**, feito para assistir ao YouTube com foco total e suporte completo ao **YouTube Premium**.

## Recursos

- **Veto total aos Shorts**: oculta aba/botão Shorts, prateleiras e cards em todos os feeds, e bloqueia qualquer navegação para `/shorts/...` (redirecionando para Inscrições).
- **Barra superior flutuante (vidro fosco)**: substitui o cabeçalho e a sidebar originais do YouTube com navegação `< | >`, abas customizáveis, busca integrada, alternância de tema e painel de perfil/configurações.
- **Pré-carregamento de todas as abas**: mantém suas abas ativas (**Inscrições**, **Assistir mais tarde**, **Histórico**, **Playlists**, **Canais** + páginas personalizadas) pré-carregadas em instâncias reais do WebView2 compartilhando a mesma sessão Google.
- **Modo Foco**: abre direto em **Inscrições**, oculta o feed algorítmico da Home e remove indicações laterais e telas finais na página do vídeo.
- **Modo Cinema automático**: abre vídeos em modo cinema amplo, como um player de vídeo nativo, com sincronização real de tela cheia (`F`).
- **Modo Claro e Escuro completos**: alterna simultaneamente o YouTube, a barra flutuante e a barra de título do Windows.
- **Painel de Perfil & Conta**: foto real do perfil na barra superior e acesso rápido a Meu canal, Trocar de conta, Configurações do YouTube, Assinatura Premium, YouTube Studio, Notificações e Conta Google.

## Como compilar

Pré-requisitos no Windows:
- [Rust](https://rustup.rs/) (`cargo`)
- Microsoft Edge WebView2 Runtime (já incluído no Windows 10/11)

```powershell
cargo build --release
```

O executável será gerado em `target/release/YouTube.exe`.
As configurações ficam salvas em `%LOCALAPPDATA%\YouTubeNoShorts\config.json` e a sessão Google em `%LOCALAPPDATA%\YouTubeNoShorts\WebView2`.
