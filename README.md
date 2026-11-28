# YouTube Desktop para Windows (Sem Shorts + YouTube Music)

Aplicativo desktop nativo e leve para Windows (~1,1 MB de executável) escrito em **Rust + WebView2 (`tao` + `wry`)**, feito como projeto pessoal para usar o YouTube (e o YouTube Music) como um programa comum do Windows — sem Shorts, sem distrações e com suporte completo ao **YouTube Premium**.

---

## Recursos

- **Veto total aos Shorts**: oculta botão/aba Shorts, prateleiras e cards em todos os feeds, e redireciona automaticamente qualquer link `/shorts/...` para **Inscrições**.
- **Barra superior flutuante (vidro fosco)**: substitui o cabeçalho e a sidebar originais do YouTube com abas customizáveis (**Inscrições**, **Assistir mais tarde**, **Histórico**, **Playlists**, **Canais**, **YouTube Music** + páginas personalizadas), botão de Modo Cinema, busca integrada, alternância de tema e menu de perfil — e se **oculta automaticamente ao assistir um vídeo**, reaparecendo ao levar o mouse ao topo da tela.
- **YouTube Music integrado**: aba dedicada logo após **Canais**, compartilhando a mesma sessão Google/YouTube Premium (já entra logado), com busca própria para músicas (`/search?q=...`), biblioteca lateral + player inferior preservados e tema escuro nativo mantido mesmo se o YouTube principal estiver no Modo Claro.
- **Inscrições unificadas**: remove os blocos **"Mais recentes"**, **"Todas as inscrições"**, **"Mais relevantes"** e o botão **"Mostrar mais"**, exibindo todos os vídeos das suas inscrições numa grade contínua e limpa.
- **Modo Foco & Modo Cinema automático**: abre direto em **Inscrições**, oculta o feed algorítmico da Home, remove indicações laterais e telas finais na página do vídeo, abre vídeos automaticamente em modo cinema amplo e mantém o *Ambient Mode* (iluminação dinâmica) intacto.
- **Modo Claro e Escuro completos**: alterna simultaneamente o YouTube (com contraste preto nítido nos títulos e textos), a barra flutuante e a barra de título nativa do Windows.
- **Menu flutuante de Perfil & Conta (`👤`)**: foto real do perfil na barra superior e acesso rápido a Meu canal, YouTube Studio, Configurações da conta, Assinatura Premium, Trocar de conta, Sair e submenus de preferências do app.
- **Integração nativa com o Windows**:
  - `AppUserModelID` registrado (`SENPedroVitor.YouTubeDesktop`) para agrupamento e fixação na **Barra de Tarefas**.
  - Instalador em 1 clique (`instalar.bat` ou dentro do app em **👤 → Memória e Windows**) que instala em `%LOCALAPPDATA%\Programs\YouTubeDesktop`, cria atalhos no **Menu Iniciar** e **Área de Trabalho** e registra em **Aplicativos Instalados** (sem precisar de administrador).

---

## Estudo Técnico: Por que Rust + WebView2 (e não Electron ou 100% Nativo)?

Durante o desenvolvimento, avaliamos as três arquiteturas possíveis para um cliente YouTube no Windows:

| Abordagem | Tamanho no disco | RAM real média | YouTube Premium, Login & Estabilidade |
|---|---|---|---|
| **Electron + React** (ex.: Discord, Slack) | ~150–300 MB (empacota Chromium + Node.js) | ~600 MB–2+ GB | Estável, porém muito pesado em disco e backend Node.js |
| **Rust + WebView2 (este app)** | **~1,1 MB** (usa o WebView2 nativo do Windows) | **27 MB (Rust)** + motor WebView2 (~600 MB em 1 aba / ~2,38 GB com 5 abas pré-carregadas) | **100% compatível** com YouTube Premium, 4K/AV1, DRM, BotGuard e YouTube Music; nunca quebra |
| **100% Nativo (Rust UI + `mpv` + InnerTube/`yt-dlp`)** | ~20–50 MB | ~80–180 MB | Quebra com frequência com mudanças do YouTube/BotGuard; login Premium, comentários e DRM são frágeis |

O **WebView2** (motor Chromium já embutido no Windows 10/11) foi escolhido por entregar estabilidade total com **YouTube Premium** e **YouTube Music**, enquanto o backend e o controle de janelas em **Rust** mantêm o executável com ~1,1 MB e consumo próprio de apenas ~27 MB.

---

## Desempenho, Telemetria e Benchmark de Memória (RAM)

### Comparativo Antes vs Depois (PC Windows com 24 GB de RAM)

Medições reais feitas antes e depois das otimizações (`bloqueio de telemetria`, `chat ao vivo bloqueado`, `comentários sob demanda`, `YouTube Music integrado` e `WebView2 SetMemoryUsageTargetLevel(LOW)` + `TrySuspend`):

| Cenário testado | Abas carregadas | Consumo total (RAM) | Média por aba | Observação |
|---|---|---|---|---|
| **Antes (`v0.6.0`)** — abas paradas, sem live e sem Music | 5 abas | **2.382 MB** (~2,33 GB) | **476 MB/aba** | Sem otimizações de telemetria, chat e Low Memory |
| **Depois (`v0.8.0`)** — **Live em 1080p** + **YouTube Music** | 6 abas | **2.484 MB** (~2,43 GB) | **414 MB/aba (-13%)** | Mais 1 aba (Music) + live 1080p ativa ocupando apenas **10,1%** de 24 GB |
| **Depois (`v0.8.0`)** — **Modo 1 Aba (SPA) / Liberar RAM** + **Live 1080p** | 1 aba | **~1.082 MB** (~1,06 GB) | **-56% no total** | Ideal para PCs com 4–8 GB de RAM mantendo a live em 1080p |

```mermaid
xychart-beta
    title "Consumo Real de RAM (MB) — Antes vs Depois"
    x-axis ["v0.6.0 (5 abas)", "v0.8.0 (6 abas + Live 1080p)", "v0.8.0 (1 aba SPA + Live)"]
    y-axis "Memória RAM (MB)" 0 --> 2700
    bar [2382, 2484, 1082]
```

### Raio-X detalhado durante Live em 1080p (`v0.8.0` — 2.484 MB)

| Componente | Consumo medido (RAM) | Fatia | Observação |
|---|---|---|---|
| `YouTube.exe` (executável nativo em Rust) | **30,4 MB** | 1,2% | Wrapper nativo (`tao` + `wry`), consumo mínimo |
| `msedgewebview2.exe` (browser, GPU 1080p e utilitários) | **546,3 MB** | 22,0% | Motor compartilhado do Edge WebView2 decodificando 1080p |
| Aba ativa da **Live 1080p** (chat bloqueado) | **504,9 MB** | 20,3% | Sem o `iframe` do chat ao vivo estourando para 800–900 MB |
| **5 abas pré-carregadas** em segundo plano (incl. YouTube Music) | **1.402,4 MB** | 56,5% | Liberáveis instantaneamente no botão **Liberar RAM** |
| **Total real (6 abas + Live 1080p)** | **2.484 MB (~2,43 GB)** | **100%** | **10,1%** dos 24 GB de RAM do PC testado |

### Otimizações integradas (PCs de 4–8 GB e privacidade)

Em **👤 → Memória e Windows**, você controla cada otimização individualmente:

- **Bloqueio de telemetria Google/YouTube (ativo por padrão)**: intercepta `fetch`, `sendBeacon` e `XHR` de logs e analytics (`/youtubei/v1/log_event`, `/api/stats/qoe`, `/api/stats/atr`, `/ptracking`, `play.google.com/log`, `doubleclick.net`, `google-analytics.com`) **sem tocar** no `/api/stats/watchtime` — assim seu histórico e o ponto onde você parou continuam salvando normalmente (com contador de requisições bloqueadas no painel).
- **Chat ao vivo bloqueado por padrão**: impede o `iframe` pesado do chat de travar ou consumir RAM em lives, exibindo um botão **"Abrir chat ao vivo"** abaixo do vídeo quando você quiser abrir (ou libere globalmente no toggle).
- **Comentários sob demanda por padrão**: os comentários só são exibidos/renderizados ao clicar em **"Mostrar comentários"** abaixo do vídeo.
- **API nativa de baixa memória do WebView2**: usa `ICoreWebView2_19::SetMemoryUsageTargetLevel(LOW)` e `ICoreWebView2_3::TrySuspend()` / `Resume()` para suspender e enxugar automaticamente a memória de abas ocultas em segundo plano, além de flags leves no Chromium embutido.
- **Prévias no hover (desbloqueadas por padrão)**: toggle opcional para impedir o player oculto ao passar o mouse nas miniaturas.
- **Modo Economia de Memória (1 clique)**: desliga o pré-carregamento, muda para **1 aba única com navegação SPA** (reduzindo o consumo total para a faixa de ~600–850 MB), ativa a interface leve (sem blur na GPU) e bloqueia prévias no hover.
- **Limite de abas na RAM** (`Ilimitado`, `2 abas`, `1 aba SPA`), botão **Liberar RAM** e **Qualidade máxima de vídeo** (`Auto`, `1080p`, `720p`, `480p`).

---

## Instalação rápida no Windows

1. Baixe a versão compilada na aba **Releases** (ou compile do código-fonte abaixo).
2. Execute **`instalar.bat`** (duplo clique) — ou abra o `YouTube.exe` e vá em **👤 → Memória e Windows → Instalar no Menu Iniciar**.
3. Para abrir: aperte a tecla **Windows**, digite **YouTube** e pressione Enter.
4. **Fixar na Barra de Tarefas**: com o app aberto (ou no Menu Iniciar), clique com o botão direito no ícone do YouTube → **Fixar na barra de tarefas**.

Para remover os atalhos e o registro do sistema, execute **`desinstalar.bat`** ou desinstale por *Configurações do Windows → Aplicativos*.

## Como compilar do código-fonte

Pré-requisitos no Windows:
- [Rust](https://rustup.rs/) (`cargo`)
- Microsoft Edge WebView2 Runtime (já incluído no Windows 10/11)

```powershell
cargo build --release
.\instalar.bat
```

O executável é gerado em `target/release/YouTube.exe`.  
As configurações ficam salvas em `%LOCALAPPDATA%\YouTubeNoShorts\config.json` e a sessão Google em `%LOCALAPPDATA%\YouTubeNoShorts\WebView2`.

---

## Sobre o Projeto, Contribuições e Licença

Este é um **projeto pessoal sem fins lucrativos**, criado para uso no dia a dia.

- O código-fonte é totalmente aberto sob a **[Licença MIT](LICENSE)**: qualquer pessoa pode baixar, usar à vontade, estudar, modificar e até comercializar livremente.
- **Quer melhorar, corrigir ou adicionar alguma ideia?** Faça um **Fork** do repositório e abra um **Pull Request** — todas as contribuições da comunidade são bem-vindas!
