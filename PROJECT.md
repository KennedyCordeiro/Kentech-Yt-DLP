# 📄 Documentação do Projeto: Kentech YT-DLP GUI

Interface gráfica (GUI) baseada em Web Local para download de vídeos e músicas utilizando o **yt-dlp** e **FFmpeg**, desenvolvida com foco em facilidade de uso, design moderno e execução multiplataforma.

---

## 📌 1. Visão Geral

O **Kentech YT-DLP GUI** elimina a necessidade de operar o yt-dlp através da linha de comando, oferecendo um painel web intuitivo com acompanhamento em tempo real (progresso, velocidade, ETA), suporte a múltiplos formatos e qualidades, download de playlists, autenticação via cookies de navegadores e sistema de apoio integrado (Shopee e Pix).

- **Porta padrão:** 3000 (ou variável de ambiente PORT)
- **Acesso local:** http://localhost:3000
- **Ambiente de execução:** Node.js (v18+)

---

## 🛠️ 2. Stack Tecnológica

| Componente | Tecnologia | Função |
| :--- | :--- | :--- |
| **Backend Runtime** | Node.js | Servidor HTTP e gerenciamento de subprocessos |
| **Servidor Web** | Express (^4.21.2) | Servir arquivos estáticos e endpoints REST |
| **Comunicação Tempo Real** | ws (^8.18.0) | Transmissão contínua de status, progresso e controle |
| **Processador de Mídia** | ffmpeg-static (^5.2.0) | Conversão e extração de áudio/vídeo sem exigir instalação manual de FFmpeg |
| **Motor de Download** | yt-dlp oficial | Download de mais de 1000+ sites (YouTube, Instagram, TikTok, etc.) |
| **Frontend** | HTML5, Vanilla CSS, Vanilla JS | Interface rápida, sem bundlers pesados, design glassmorphism dark |
| **Ícones & Tipografia** | Lucide Icons (CDN) & Inter (Google Fonts) | Identidade visual moderna e responsiva |

---

## 📂 3. Estrutura de Arquivos e Diretórios

`
Kentech-Yt-DLP/
├── .env                        # Variáveis de ambiente (links de afiliados, chave Pix)
├── package.json                # Metadados e dependências do Node.js
├── package-lock.json           # Travamento de versões das dependências
├── server.js                   # Servidor Express, WebSockets e orquestração do yt-dlp
├── test-app.js                 # Script de teste de integração automatizado
├── PROJECT.md                  # Este documento de referência e arquitetura
├── bin/                        # Binário do yt-dlp baixado dinamicamente
│   └── yt-dlp.exe (ou yt-dlp)  # Executável do motor de download
├── public/                     # Arquivos públicos servidos ao navegador
│   ├── index.html              # Estrutura visual da aplicação
│   ├── style.css               # Estilos CSS, variáveis, temas dark e animações
│   ├── app.js                  # Lógica do frontend, WebSockets e LocalStorage
│   ├── favicon.svg             # Favicon oficial do projeto
│   └── logo-kentech.png        # Logotipo da Kentech Store
└── src/
    └── images/                 # Imagens e vetores originais de desenvolvimento
`

---

## ⚙️ 4. Configuração e Variáveis de Ambiente (.env)

O projeto lê o arquivo .env localizado na raiz para alimentar os links de suporte dinamicamente:

| Variável | Exemplo | Descrição |
| :--- | :--- | :--- |
| SHOPEE_AFF_LINK | https://s.shopee.com.br/... | Link de afiliado para o botão da Loja Shopee |
| PIX_CODE | kentechgames@gmail.com | Chave Pix para doações (gera QR Code dinâmico) |
| INSTAGRAM_URL | https://www.instagram.com/_kentech | Perfil oficial para divulgação |
| PORT *(Opcional)* | 3000 | Porta HTTP utilizada pelo servidor |

---

## 🌐 5. Endpoints REST e Protocolo WebSocket

### 5.1 Endpoints HTTP (REST)

- GET /api/default-folder
  - Retorno: { folder: "C:\\Users\\<Usuario>\\Downloads" }
  - Retorna a pasta padrão de downloads do sistema operacional do usuário.

- GET /api/config
  - Retorno: { shopeeLink: string, pixCode: string }
  - Fornece as credenciais e links públicos configurados no .env.

- POST /api/open-folder
  - Corpo: { filepath: "C:\\...\\video.mp4" }
  - Abre a pasta do arquivo no gerenciador nativo do SO selecionando o arquivo em primeiro plano:
    - Windows: PowerShell Start-Process explorer.exe -ArgumentList '/select,"..."'
    - macOS: open -R "..."
    - Linux: xdg-open "<diretório>"

### 5.2 Mensagens WebSocket (Cliente ⇄ Servidor)

#### Enviadas pelo Cliente:
- { type: "download-binary" }: Solicita o download inicial do executável yt-dlp.
- { type: "update-binary" }: Executa yt-dlp -U para atualizar o binário.
- { type: "start-download", url, quality, format, outputFolder, cookies, isPlaylist }: Inicia um novo download.
- { type: "cancel-download", id }: Cancela e finaliza o subprocesso em andamento.

#### Enviadas pelo Servidor (Broadcast / Unicast):
- { type: "status", ytDlpExists: boolean, version: string }: Status do executável.
- { type: "download-list", active: [...] }: Lista de downloads ativos em memória.
- { type: "download-start", download: {...} }: Notificação de download iniciado.
- { type: "download-progress", download: {...} }: Atualização de progresso (%, velocidade, ETA, tamanho).
- { type: "download-complete", downloadId, download: {...} }: Notificação de término (sucesso ou falha).
- { type: "binary-download-progress", percent, downloaded, total }: Progresso do download do yt-dlp.
- { type: "binary-download-complete", message }: Instalação do yt-dlp concluída.

---

## 🚀 6. Regras e Flags do yt-dlp Implementadas

No server.js, a função handleStartDownload configura argumentos específicos para garantir máxima compatibilidade e evitar bloqueios conhecidos:

1. **Desafios Criptográficos e Assinatura JS do YouTube:**
   - --js-runtimes node:<caminho_node>: Permite ao yt-dlp executar os scripts de desafio n-sig e player usando o próprio runtime do Node.js.
   - --extractor-args youtube:player_client=default,web_music: Evita bloqueios e garante que faixas do YouTube Music sejam encontradas.
2. **Integração com FFmpeg:**
   - --ffmpeg-location <diretório_ffmpeg>: Aponta diretamente para o executável do pacote ffmpeg-static.
3. **Áudio de Alta Fidelidade (MP3 e M4A):**
   - -x --audio-format mp3 --audio-quality 0 -f ba/b: Extrai melhor áudio disponível com fallback seguro.
   - --postprocessor-args ffmpeg:-id3v2_version 3: Força tags ID3 compatíveis com o Windows Explorer, Groove e tocadores automotivos.
   - --embed-metadata --embed-thumbnail: Embute metadados (artista, título) e capa oficial diretamente no arquivo.
4. **Vídeo e Resoluções:**
   - Melhores combinações de vídeo + áudio com fallback: v*[height<=1080]+ba/b*[height<=1080]/bv*+ba/b.
   - --remux-video mp4 (ou mkv): Garante empacotamento no container correto sem reencodar desnecessariamente.
5. **Autenticação e Redes Sociais:**
   - --cookies-from-browser <navegador>: Suporte a Chrome, Edge, Firefox, Brave, Opera e Vivaldi para acessar links privados ou restritos (Instagram Reels, TikTok, Facebook).
6. **Playlists:**
   - --yes-playlist --ignore-errors --no-abort-on-error: Baixa todos os itens disponíveis salvando em subpasta com o nome da playlist.

---

## 💾 7. Persistência de Dados e Privacidade

1. **Histórico no LocalStorage (yt_dlp_history):**
   - O histórico de downloads concluídos é gravado diretamente no navegador do usuário.
   - Não há persistência de dados sensíveis ou URLs no disco do servidor, garantindo privacidade e permitindo que múltiplos usuários tenham históricos independentes.
2. **Consentimento de Cookies (cookies_accepted):**
   - Banner de transparência no rodapé informando a utilização de cache local e cookies para autenticação.

---

## ☁️ 8. Multiplataforma e Hospedagem em Nuvem

- **Windows:** Funciona nativamente, usa yt-dlp.exe e integra com o PowerShell para abrir pastas em primeiro plano.
- **Linux / macOS:** Detecção automática via process.platform. Faz o download do executável ELF ou Darwin e aplica chmodSync(ytDlpPath, '755').
- **Hospedagem Recomendada (Render, Railway, Fly.io, VPS):**
  - O projeto possui 
pm start configurado.
  - Suporta contêineres Docker e instâncias Node.js com processos de longa duração.
- **Sobre Vercel / AWS Lambda (Serverless):**
  - **Incompatível:** Ambientes serverless possuem limites estritos de tempo (10 a 60s), sistema de arquivos somente leitura (read-only) e não mantêm conexões WebSocket persistentes nem processos de download longos.

---

## 🧪 9. Como Executar e Testar

### Instalação e Execução
`ash
# Instalar dependências
npm install

# Iniciar servidor
npm start
# ou
node server.js
`

### Teste Automatizado de Integração
O projeto inclui o script 	est-app.js que simula um cliente WebSocket completo, inicia o download de um vídeo de teste público, valida o fluxo de eventos e verifica se o arquivo final foi gravado no disco com sucesso:
`ash
node test-app.js
`

---

## 🔧 10. Guia para Futuras Alterações

1. **Adicionar novos navegadores para Cookies:**
   - Adicione a opção no <select id="cookies-select"> em public/index.html.
   - O server.js repassa o valor diretamente para --cookies-from-browser. Consulte os navegadores suportados na documentação oficial do yt-dlp.
2. **Modificar layout ou componentes do cabeçalho:**
   - Cabeçalho de Apoio: classe .support-panel e .support-header-area em public/index.html e public/style.css.
   - Logo e Favicon: atualize os arquivos em public/ mantendo os nomes de referência.
3. **Adicionar novas qualidades de vídeo (ex: 4K / 1440p / 60fps):**
   - No public/index.html, adicione o <option value="1440p"> ou <option value="2160p">.
   - No server.js, adicione o correspondente na verificação de quality em handleStartDownload.
