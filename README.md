# YouTube Desktop para Windows (Sem Shorts)

Aplicativo desktop nativo e leve para Windows (~1 MB) escrito em **Rust + WebView2 (`tao` + `wry`)**, feito para assistir ao YouTube como um aplicativo comum do Windows, com foco total e suporte completo ao **YouTube Premium**.

## Recursos

- **Veto total aos Shorts**: oculta aba/botão Shorts, prateleiras e cards em todos os feeds, e bloqueia qualquer navegação para `/shorts/...` (redirecionando para Inscrições).
- **Barra superior flutuante (vidro fosco)**: substitui o cabeçalho e a sidebar originais do YouTube com navegação `< | >`, abas customizáveis, busca integrada, alternância de tema e painel de perfil/configurações.
- **Pré-carregamento de abas**: mantém suas abas ativas (**Inscrições**, **Assistir mais tarde**, **Histórico**, **Playlists**, **Canais** + páginas personalizadas) pré-carregadas para troca instantânea.
- **Modo Foco & Modo Cinema automático**: abre direto em **Inscrições**, oculta o feed algorítmico da Home, remove indicações laterais e telas finais, e abre vídeos automaticamente em modo cinema amplo.
- **Modo Claro e Escuro completos**: alterna simultaneamente o YouTube, a barra flutuante e a barra de título nativa do Windows.
- **Painel de Perfil & Conta (`👤`)**: foto real do perfil na barra flutuante e acesso rápido a Meu canal, Trocar de conta, Configurações do YouTube, YouTube Premium, YouTube Studio, Notificações e Conta Google.
- **Economia de Memória (RAM) para PCs mais fracos**:
  - **Modo Economia de Memória** em 1 clique (desativa pré-carregamento, limita a 1 aba na RAM, pausa vídeos em abas ocultas e desliga efeitos de blur/prévia animada).
  - **Limite configurável de abas simultâneas na RAM** (`Ilimitado`, `Máx. 2 abas`, `1 aba`) com descarte automático LRU e botão **Liberar RAM agora**.
  - **Limite de qualidade máxima de vídeo** (`Auto`, `1080p`, `720p`, `480p`).
- **Integração nativa com o Windows**:
  - `AppUserModelID` registrado (`SENPedroVitor.YouTubeDesktop`) para agrupamento e fixação na **Barra de Tarefas**.
  - Instalador em 1 clique (`instalar.bat` ou direto dentro do app em **Perfil → Memória & Windows**) que instala em `%LOCALAPPDATA%\Programs\YouTubeDesktop`, cria atalhos no **Menu Iniciar** e **Área de Trabalho** e registra em **Aplicativos Instalados** do Windows (sem precisar de administrador).

## Instalação rápida no Windows

1. Baixe a versão compilada em **Releases** (ou compile com `cargo build --release`).
2. Execute **`instalar.bat`** (duplo clique) — ou abra o `YouTube.exe` e clique em **👤 → Memória & Windows → Instalar no Menu Iniciar**.
3. Para abrir: aperte a tecla **Windows**, digite **YouTube** e pressione Enter.
4. **Fixar na Barra de Tarefas**: com o app aberto (ou no Menu Iniciar), clique com o botão direito no ícone do YouTube → **Fixar na barra de tarefas**.

Para remover os atalhos e a instalação do sistema, execute **`desinstalar.bat`** ou remova por *Configurações do Windows → Aplicativos*.

## Como compilar do código-fonte

Pré-requisitos no Windows:
- [Rust](https://rustup.rs/) (`cargo`)
- Microsoft Edge WebView2 Runtime (já incluído no Windows 10/11)

```powershell
cargo build --release
.\instalar.bat
```

O executável é gerado em `target/release/YouTube.exe`.
Configurações ficam em `%LOCALAPPDATA%\YouTubeNoShorts\config.json` e a sessão Google em `%LOCALAPPDATA%\YouTubeNoShorts\WebView2`.
