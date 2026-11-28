# YouTube Desktop para Windows (Sem Shorts)

Aplicativo desktop nativo e leve para Windows (~1,1 MB de executável) escrito em **Rust + WebView2 (`tao` + `wry`)**, feito para usar o YouTube como um programa comum do Windows, com foco total no conteúdo que você escolhe assistir e suporte completo ao **YouTube Premium**.

## Recursos

- **Veto total aos Shorts**: oculta botão/aba Shorts, prateleiras e cards em todos os feeds, e redireciona automaticamente qualquer link `/shorts/...` para **Inscrições**.
- **Barra superior flutuante (vidro fosco)**: substitui a barra e a sidebar originais do YouTube com abas customizáveis (**Inscrições**, **Assistir mais tarde**, **Histórico**, **Playlists**, **Canais** + páginas personalizadas), botão de Modo Cinema, busca integrada, alternância de tema e menu de perfil.
- **Inscrições unificadas**: remove os blocos **"Mais recentes"**, **"Todas as inscrições"**, **"Mais relevantes"** e o botão **"Mostrar mais"**, exibindo todos os vídeos das suas inscrições numa grade contínua e limpa.
- **Modo Foco & Modo Cinema automático**: abre direto em **Inscrições**, oculta o feed algorítmico da Home, remove indicações laterais e telas finais na página do vídeo e abre vídeos automaticamente em modo cinema amplo.
- **Modo Claro e Escuro completos**: alterna simultaneamente o YouTube (com contraste total nos títulos e textos), a barra flutuante e a barra de título nativa do Windows.
- **Menu flutuante de Perfil & Conta (`👤`)**: foto real do perfil na barra superior e acesso rápido a Meu canal, YouTube Studio, Configurações da conta, Assinatura Premium, Trocar de conta e Sair, além dos submenus de preferências do app.
- **Integração nativa com o Windows**:
  - `AppUserModelID` registrado (`SENPedroVitor.YouTubeDesktop`) para agrupamento e fixação na **Barra de Tarefas**.
  - Instalador em 1 clique (`instalar.bat` ou dentro do app em **👤 → Memória e Windows**) que instala em `%LOCALAPPDATA%\Programs\YouTubeDesktop`, cria atalhos no **Menu Iniciar** e **Área de Trabalho** e registra em **Aplicativos Instalados** (sem precisar de administrador).

## Desempenho e Consumo de Memória (RAM)

Por padrão, o app vem configurado para **máxima fluidez**, mantendo todas as **5 abas da barra superior pré-carregadas simultaneamente** em instâncias do WebView2 para troca instantânea (0 ms) sem perder o vídeo ou a rolagem.

### Teste real de consumo

Medição realizada em um PC Windows com **24 GB de memória RAM**, com as 5 abas padrão pré-carregadas ao mesmo tempo (`Inscrições`, `Assistir mais tarde`, `Histórico`, `Playlists` e `Canais`):

| Componente | Consumo medido (RAM) | Observação |
|---|---|---|
| `YouTube.exe` (executável nativo em Rust) | **27,1 MB** | Wrapper nativo (`tao` + `wry`), consumo mínimo |
| `msedgewebview2.exe` (browser, GPU e utilitários) | **499,4 MB** | Motor compartilhado do Edge WebView2 |
| `msedgewebview2.exe` (6 processos *renderer*) | **1.856,0 MB** | 5 páginas completas do YouTube mantidas abertas simultaneamente |
| **Total real (5 abas pré-carregadas)** | **~2,38 GB** | Troca de abas instantânea, rodando com folga em 24 GB de RAM |

> **Por que o Gerenciador de Tarefas mostra só ~27 MB no `YouTube.exe`?**  
> Porque o binário em Rust quase não consome memória — quem renderiza as páginas do YouTube são os processos filhos `msedgewebview2.exe` (motor Chromium/Edge nativo do Windows).

### Usando em PCs com menos memória RAM (4 GB ou 8 GB)

Se o seu computador tiver menos memória RAM, você pode **desligar o pré-carregamento e limitar os recursos** diretamente no app em **👤 → Memória e Windows**:

- **Economia de Memória (1 clique)**: desativa o pré-carregamento de todas as abas, limita o app a **1 aba ativa na RAM** (reduzindo o consumo total de ~2,38 GB para a faixa de ~700–900 MB, equivalente a uma única aba do navegador), pausa vídeos ao trocar de aba e ativa a interface leve.
- **Limite de abas simultâneas na RAM**: escolha entre **Ilimitado**, **2 abas** ou **1 aba** (abas antigas são descarregadas automaticamente da memória) + botão **Liberar RAM** para descarregar abas ocultas na hora.
- **Pausar abas ocultas**: pausa vídeo/áudio automaticamente ao trocar de aba.
- **Interface leve**: desativa o efeito de desfoque (`backdrop-filter: blur`) na GPU e remove prévias animadas ao passar o mouse nas miniaturas.
- **Qualidade máxima de vídeo**: limite automático para **Auto**, **1080p**, **720p** ou **480p** para economizar RAM, CPU e banda.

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
