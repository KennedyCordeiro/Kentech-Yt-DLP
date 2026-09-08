const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const { spawn, exec } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const https = require('https');
const ffmpegStatic = require('ffmpeg-static');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const PORT = process.env.PORT || 3000;

// Diretórios e Caminhos do Projeto
const projectDir = __dirname;
const binDir = path.join(projectDir, 'bin');

// Detecção de plataforma para preparar para rodar em nuvem (Render, Railway, Linux, macOS, Windows)
const isWindows = process.platform === 'win32';
const ytDlpFilename = isWindows ? 'yt-dlp.exe' : 'yt-dlp';
const ytDlpPath = path.join(binDir, ytDlpFilename);
const defaultDownloadsDir = path.join(os.homedir(), 'Downloads');

// Criar diretório bin se não existir
if (!fs.existsSync(binDir)) {
  fs.mkdirSync(binDir, { recursive: true });
}

// Carregar variáveis do arquivo .env manualmente
function loadEnv() {
  const envPath = path.join(projectDir, '.env');
  const env = {};
  if (fs.existsSync(envPath)) {
    try {
      const content = fs.readFileSync(envPath, 'utf8');
      content.split('\n').forEach(line => {
        const parts = line.trim().split('=');
        if (parts.length >= 2) {
          const key = parts[0].trim();
          const value = parts.slice(1).join('=').trim();
          env[key] = value;
        }
      });
    } catch(e) {
      console.error('Erro ao ler .env:', e);
    }
  }
  return env;
}
const envVars = loadEnv();
const shopeeLink = envVars.SHOPEE_AFF_LINK || '';
const pixCode = envVars.PIX_CODE || '';

// Pasta pública para o frontend
app.use(express.static(path.join(projectDir, 'public')));
app.use(express.json());

// Armazenamento em memória para downloads ativos
const activeDownloads = {};

// Endpoint para abrir a pasta do arquivo no Explorer/Finder/Nautilus
app.post('/api/open-folder', (req, res) => {
  const { filepath } = req.body;
  if (!filepath || !fs.existsSync(filepath)) {
    return res.status(404).json({ error: 'Arquivo não encontrado ou caminho inválido' });
  }

  console.log(`Abrindo pasta para o arquivo: ${filepath}`);
  const dir = path.dirname(filepath);

  if (process.platform === 'win32') {
    // Windows: Abre selecionando o arquivo em primeiro plano usando o PowerShell (Start-Process)
    const child = spawn('powershell.exe', [
      '-NoProfile',
      '-Command',
      `Start-Process explorer.exe -ArgumentList '/select,"${filepath}"'`
    ]);
    child.on('error', (err) => {
      console.error('Erro ao abrir pasta com spawn powershell:', err);
      spawn('explorer.exe', [`/select,"${filepath}"`], { windowsVerbatimArguments: true });
    });
  } else if (process.platform === 'darwin') {
    // macOS: Abre revelando o arquivo no Finder
    exec(`open -R "${filepath}"`);
  } else {
    // Linux: Abre a pasta no gerenciador de arquivos padrão (por exemplo, Nautilus)
    exec(`xdg-open "${dir}"`);
  }

  // Retorna sucesso de imediato para a UI
  return res.json({ success: true });
});

// Endpoint para obter a pasta de downloads padrão
app.get('/api/default-folder', (req, res) => {
  res.json({ folder: defaultDownloadsDir });
});

// Endpoint para obter configurações do projeto (.env)
app.get('/api/config', (req, res) => {
  res.json({
    shopeeLink,
    pixCode
  });
});

// Função para baixar o yt-dlp.exe oficial
let isDownloadingBinary = false;
function downloadYtDlp(ws) {
  if (isDownloadingBinary) {
    ws.send(JSON.stringify({ type: 'error', message: 'Download do yt-dlp já está em andamento.' }));
    return;
  }

  isDownloadingBinary = true;
  const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${ytDlpFilename}`;
  const tempPath = ytDlpPath + '.tmp';

  const sendProgress = (downloaded, total) => {
    const percent = Math.round((downloaded / total) * 100);
    broadcast({
      type: 'binary-download-progress',
      downloaded,
      total,
      percent
    });
  };

  const file = fs.createWriteStream(tempPath);

  function get(requestUrl) {
    https.get(requestUrl, (response) => {
      // Tratar redirecionamento (301, 302, 307, 308)
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        return get(response.headers.location);
      }

      if (response.statusCode !== 200) {
        isDownloadingBinary = false;
        fs.unlink(tempPath, () => {});
        broadcast({ type: 'binary-download-error', error: `Status do servidor: ${response.statusCode}` });
        return;
      }

      const totalSize = parseInt(response.headers['content-length'], 10);
      let downloadedSize = 0;

      response.on('data', (chunk) => {
        downloadedSize += chunk.length;
        file.write(chunk);
        sendProgress(downloadedSize, totalSize);
      });

      response.on('end', () => {
        file.end();
        // Renomear arquivo temporário para o executável final
        try {
          if (fs.existsSync(ytDlpPath)) {
            fs.unlinkSync(ytDlpPath);
          }
          fs.renameSync(tempPath, ytDlpPath);
          if (!isWindows) {
            fs.chmodSync(ytDlpPath, '755'); // permissão de execução no Linux/macOS
          }
          isDownloadingBinary = false;
          broadcast({ type: 'binary-download-complete', message: 'yt-dlp instalado com sucesso!' });
          checkYtDlpStatus();
        } catch (err) {
          isDownloadingBinary = false;
          broadcast({ type: 'binary-download-error', error: `Erro ao salvar executável: ${err.message}` });
        }
      });

      response.on('error', (err) => {
        isDownloadingBinary = false;
        file.end();
        fs.unlink(tempPath, () => {});
        broadcast({ type: 'binary-download-error', error: err.message });
      });
    }).on('error', (err) => {
      isDownloadingBinary = false;
      fs.unlink(tempPath, () => {});
      broadcast({ type: 'binary-download-error', error: err.message });
    });
  }

  broadcast({ type: 'binary-download-start' });
  get(url);
}

// Verifica se o yt-dlp existe e obtém a versão
function checkYtDlpStatus(ws = null) {
  const exists = fs.existsSync(ytDlpPath);
  const target = ws || wss;

  const sendStatus = (ytDlpExists, version = null) => {
    const payload = JSON.stringify({
      type: 'status',
      ytDlpExists,
      version
    });
    if (ws) {
      ws.send(payload);
    } else {
      broadcast(JSON.parse(payload));
    }
  };

  if (!exists) {
    sendStatus(false);
  } else {
    // Executa yt-dlp --version para obter a versão atual
    exec(`"${ytDlpPath}" --version`, (err, stdout) => {
      if (err) {
        sendStatus(true, 'Instalado');
      } else {
        sendStatus(true, stdout.trim());
      }
    });
  }
}

// Função auxiliar para enviar mensagens para todos os clientes conectados
function broadcast(data) {
  const message = JSON.stringify(data);
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  });
}

// Configuração do WebSocket
wss.on('connection', (ws) => {
  console.log('Nova conexão WebSocket estabelecida.');

  // Envia o status do yt-dlp
  checkYtDlpStatus(ws);

  // Envia a lista de downloads ativos
  ws.send(JSON.stringify({
    type: 'download-list',
    active: Object.values(activeDownloads).map(d => ({ ...d, pid: undefined }))
  }));

  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);
      switch (data.type) {
        case 'download-binary':
          downloadYtDlp(ws);
          break;

        case 'update-binary':
          updateYtDlp(ws);
          break;

        case 'start-download':
          handleStartDownload(data);
          break;

        case 'cancel-download':
          handleCancelDownload(data.id);
          break;

        case 'clear-history':
          // Histórico é gerenciado localmente no LocalStorage, mantido por retrocompatibilidade
          break;
      }
    } catch (err) {
      console.error('Erro ao processar mensagem do WebSocket:', err);
    }
  });
});

// Atualiza o yt-dlp usando o comando interno -U
function updateYtDlp(ws) {
  if (!fs.existsSync(ytDlpPath)) {
    ws.send(JSON.stringify({ type: 'error', message: 'yt-dlp.exe não está instalado.' }));
    return;
  }

  ws.send(JSON.stringify({ type: 'update-start', message: 'Buscando atualizações para o yt-dlp...' }));

  exec(`"${ytDlpPath}" -U`, (err, stdout, stderr) => {
    if (err) {
      ws.send(JSON.stringify({ type: 'update-error', error: stderr || err.message }));
    } else {
      ws.send(JSON.stringify({ type: 'update-complete', message: stdout.trim() }));
      checkYtDlpStatus();
    }
  });
}

// Processa o início do download de um vídeo/áudio
function handleStartDownload({ url, quality, format, outputFolder, cookies, isPlaylist }) {
  if (!fs.existsSync(ytDlpPath)) {
    broadcast({ type: 'error', message: 'O executável yt-dlp.exe não está instalado. Baixe-o primeiro.' });
    return;
  }

  const downloadId = Date.now().toString();
  const folder = outputFolder || defaultDownloadsDir;

  // Criar pasta de download se não existir
  if (!fs.existsSync(folder)) {
    fs.mkdirSync(folder, { recursive: true });
  }

  // Construir argumentos do yt-dlp
  const args = [];

  // Passar caminho do FFmpeg (da dependência ffmpeg-static)
  if (ffmpegStatic) {
    const ffmpegDir = path.dirname(ffmpegStatic);
    args.push('--ffmpeg-location', ffmpegDir);
  }

  // Runtime JavaScript (Node.js) para solucionar desafios criptográficos (n-sig/player) do YouTube e YouTube Music
  args.push('--js-runtimes', `node:${process.execPath}`);

  // Habilita extração com clientes web padrão e web_music para garantir que formatos de áudio do YT Music estejam disponíveis
  args.push('--extractor-args', 'youtube:player_client=default,web_music');

  // Embutir metadados completos (título, artista, álbum, ano) e capa oficial (thumbnail)
  args.push('--embed-metadata', '--embed-thumbnail');

  // Configurar formato e qualidade
  if (format === 'mp3') {
    // Áudio apenas MP3 com fallback robusto ba/b (baixa melhor áudio ou melhor stream e converte via FFmpeg)
    args.push('-x', '--audio-format', 'mp3', '--audio-quality', '0', '-f', 'ba/b');
    // Forçar ID3v2.3 para que o Windows Explorer, Groove e reprodutores exibam capa e tags corretamente
    args.push('--postprocessor-args', 'ffmpeg:-id3v2_version 3');
  } else if (format === 'm4a') {
    // Áudio apenas m4a com fallback robusto ba/b
    args.push('-x', '--audio-format', 'm4a', '-f', 'ba/b');
  } else {
    // Vídeo com fallbacks seguros para evitar erro de formato indisponível
    if (quality === 'best') {
      args.push('-f', 'bv*+ba/b');
    } else if (quality === '1080p') {
      args.push('-f', 'bv*[height<=1080]+ba/b*[height<=1080]/bv*+ba/b');
    } else if (quality === '720p') {
      args.push('-f', 'bv*[height<=720]+ba/b*[height<=720]/bv*+ba/b');
    } else if (quality === '480p') {
      args.push('-f', 'bv*[height<=480]+ba/b*[height<=480]/bv*+ba/b');
    }
    
    // Remuxar para o container selecionado (mp4 ou mkv)
    if (format === 'mp4' || format === 'mkv') {
      args.push('--remux-video', format);
    }
  }

  // Tratamento de Playlist ou Vídeo Individual
  if (isPlaylist) {
    args.push('--yes-playlist');
    // Ignorar erros em faixas individuais inacessíveis na playlist para não abortar o restante
    args.push('--ignore-errors', '--no-abort-on-error');
    // Salvar em subpasta nomeada com o título da playlist
    args.push('-o', path.join(folder, '%(playlist_title,playlist)s', '%(playlist_index)s - %(title)s.%(ext)s'));
  } else {
    args.push('--no-playlist');
    args.push('-o', path.join(folder, '%(title)s.%(ext)s'));
  }

  args.push('--newline'); // Garante que o progresso seja printado linha a linha

  // Passar cookies do navegador se selecionado
  if (cookies) {
    args.push('--cookies-from-browser', cookies);
  }

  args.push(url);

  console.log('Executando yt-dlp com argumentos:', args.join(' '));

  // Inicializar estado do download
  activeDownloads[downloadId] = {
    id: downloadId,
    url,
    title: 'Obtendo informações do vídeo...',
    percent: 0,
    speed: 'N/A',
    eta: '--:--',
    size: 'N/A',
    status: 'Iniciando...',
    filepath: '',
    error: null
  };

  // Envia lista atualizada para os clientes
  broadcast({ type: 'download-start', download: { ...activeDownloads[downloadId], pid: undefined } });

  // Iniciar subprocesso
  const child = spawn(ytDlpPath, args);
  activeDownloads[downloadId].pid = child.pid;

  // Regex para progresso do yt-dlp
  // Exemplo: [download]  12.3% of  15.54MiB at  2.41MiB/s ETA 00:05
  const progressRegex = /\[download\]\s+([0-9.]+)%\s+of\s+([0-9.a-zA-Z\s]+)\s+at\s+([0-9.a-zA-Z/]+)\s+ETA\s+([0-9:]+)/;
  // Regex para destino do arquivo
  const destRegex = /\[download\]\s+Destination:\s+(.+)/;
  // Regex para arquivo já baixado
  const alreadyDownloadedRegex = /\[download\]\s+(.+)\s+has\s+already\s+been\s+downloaded/;
  // Regex para fusão de vídeo/áudio ou processamento do FFmpeg
  const ffmpegRegex = /\[(Merger|ExtractAudio|VideoConvertor)\]/;
  // Regex para nome e contagem de itens de playlist
  const playlistNameRegex = /\[download\]\s+Downloading\s+playlist:\s+(.+)/i;
  const playlistItemRegex = /\[download\]\s+Downloading\s+(?:item|video)\s+([0-9]+)\s+of\s+([0-9]+)/i;

  child.stdout.on('data', (data) => {
    const lines = data.toString().split('\n');
    let updated = false;

    lines.forEach((line) => {
      line = line.trim();
      if (!line) return;

      // Logar para debug
      console.log(`[yt-dlp stdout - ${downloadId}]: ${line}`);

      // Envia log cru para os clientes se necessário (para depuração avançada)
      broadcast({ type: 'download-log', downloadId, log: line });

      // Verificar se é início de playlist
      const plNameMatch = line.match(playlistNameRegex);
      if (plNameMatch) {
        activeDownloads[downloadId].title = `Playlist: ${plNameMatch[1].trim()}`;
        activeDownloads[downloadId].status = 'Baixando Playlist';
        updated = true;
      }

      // Verificar item de playlist
      const plItemMatch = line.match(playlistItemRegex);
      if (plItemMatch) {
        activeDownloads[downloadId].status = `Baixando faixa ${plItemMatch[1]} de ${plItemMatch[2]}`;
        updated = true;
      }

      // Verificar progresso de download
      const progMatch = line.match(progressRegex);
      if (progMatch) {
        activeDownloads[downloadId].percent = parseFloat(progMatch[1]);
        activeDownloads[downloadId].size = progMatch[2].trim();
        activeDownloads[downloadId].speed = progMatch[3].trim();
        activeDownloads[downloadId].eta = progMatch[4].trim();
        if (!activeDownloads[downloadId].status.startsWith('Baixando faixa')) {
          activeDownloads[downloadId].status = 'Baixando';
        }
        updated = true;
      }

      // Verificar se é fusão de áudio/vídeo
      const mergerMatch = line.match(/\[Merger\]\s+Merging\s+formats\s+into\s+"(.+)"/);
      if (mergerMatch) {
        const fullPath = mergerMatch[1].trim();
        activeDownloads[downloadId].filepath = fullPath;
        activeDownloads[downloadId].title = path.basename(fullPath, path.extname(fullPath));
        activeDownloads[downloadId].status = 'Processando com FFmpeg';
        activeDownloads[downloadId].percent = 99;
        updated = true;
      }

      // Verificar pós-processamento de áudio (extração de MP3/M4A)
      const extractMatch = line.match(/\[ExtractAudio\]\s+Destination:\s+(.+)/);
      if (extractMatch) {
        const fullPath = extractMatch[1].trim();
        activeDownloads[downloadId].filepath = fullPath;
        activeDownloads[downloadId].title = path.basename(fullPath, path.extname(fullPath));
        activeDownloads[downloadId].status = 'Extraindo Áudio';
        activeDownloads[downloadId].percent = 99;
        updated = true;
      }

      // Verificar remux do vídeo
      const remuxMatch = line.match(/\[VideoRemuxer\]\s+Remuxing\s+video\s+to\s+"(.+)"/);
      if (remuxMatch) {
        const fullPath = remuxMatch[1].trim();
        activeDownloads[downloadId].filepath = fullPath;
        activeDownloads[downloadId].title = path.basename(fullPath, path.extname(fullPath));
        activeDownloads[downloadId].status = 'Remuxando vídeo';
        activeDownloads[downloadId].percent = 99;
        updated = true;
      }

      // Caso remux não seja necessário
      const notRemuxMatch = line.match(/\[VideoRemuxer\]\s+Not\s+remuxing\s+media\s+file\s+"(.+)";\s+already\s+is/);
      if (notRemuxMatch) {
        const fullPath = notRemuxMatch[1].trim();
        activeDownloads[downloadId].filepath = fullPath;
        activeDownloads[downloadId].title = path.basename(fullPath, path.extname(fullPath));
        activeDownloads[downloadId].status = 'Finalizando';
        activeDownloads[downloadId].percent = 99;
        updated = true;
      }

      // Verificar inserção de metadados
      const metaMatch = line.match(/\[Metadata\]\s+Adding\s+metadata\s+to\s+"(.+)"/);
      if (metaMatch) {
        const fullPath = metaMatch[1].trim();
        activeDownloads[downloadId].filepath = fullPath;
        activeDownloads[downloadId].title = path.basename(fullPath, path.extname(fullPath));
        activeDownloads[downloadId].status = 'Inserindo Metadados';
        activeDownloads[downloadId].percent = 99;
        updated = true;
      }

      // Verificar inserção de thumbnail / capa do álbum
      const thumbMatch = line.match(/\[EmbedThumbnail\]\s+(?:ffmpeg|mutagen):\s+Adding\s+thumbnail\s+to\s+"(.+)"/);
      if (thumbMatch) {
        const fullPath = thumbMatch[1].trim();
        activeDownloads[downloadId].filepath = fullPath;
        activeDownloads[downloadId].title = path.basename(fullPath, path.extname(fullPath));
        activeDownloads[downloadId].status = 'Inserindo Capa do Álbum';
        activeDownloads[downloadId].percent = 99;
        updated = true;
      }

      // Verificar se é fusão ou conversão final do FFmpeg (fallback)
      if (!updated && ffmpegRegex.test(line)) {
        activeDownloads[downloadId].status = 'Processando com FFmpeg';
        activeDownloads[downloadId].percent = 99; // Próximo de finalizar
        updated = true;
      }

      // Capturar caminho do arquivo de destino
      const destMatch = line.match(destRegex);
      if (destMatch) {
        const fullPath = destMatch[1].trim();
        activeDownloads[downloadId].filepath = fullPath;
        activeDownloads[downloadId].title = path.basename(fullPath, path.extname(fullPath));
        updated = true;
      }

      // Capturar se o arquivo já existe/foi baixado
      const existMatch = line.match(alreadyDownloadedRegex);
      if (existMatch) {
        const fullPath = existMatch[1].trim();
        activeDownloads[downloadId].filepath = fullPath;
        activeDownloads[downloadId].title = path.basename(fullPath, path.extname(fullPath));
        activeDownloads[downloadId].percent = 100;
        activeDownloads[downloadId].status = 'Já baixado';
        updated = true;
      }
    });

    if (updated) {
      broadcast({ type: 'download-progress', download: { ...activeDownloads[downloadId], pid: undefined } });
    }
  });

  child.stderr.on('data', (data) => {
    const errorMsg = data.toString().trim();
    console.error(`[yt-dlp stderr - ${downloadId}]: ${errorMsg}`);
    // Ignorar avisos irrelevantes do yt-dlp na exibição de erro crítico
    if (errorMsg.toLowerCase().includes('error:')) {
      activeDownloads[downloadId].error = errorMsg;
    }
  });

  child.on('close', (code) => {
    console.log(`Processo yt-dlp finalizado com código ${code}`);
    
    const downloadInfo = activeDownloads[downloadId];
    if (!downloadInfo) return;

    if (code === 0) {
      downloadInfo.percent = 100;
      downloadInfo.status = 'Concluído';
      downloadInfo.error = null; // Limpa erros não-fatais/avisos ignorados se o processo foi concluído com êxito
      
      // Se não conseguimos capturar o título por algum motivo
      if (downloadInfo.title === 'Obtendo informações do vídeo...') {
        downloadInfo.title = 'Download Concluído';
      }

      // Histórico é gerenciado pelo cliente via LocalStorage
      downloadInfo.date = new Date().toLocaleString('pt-BR');
    } else {
      // Se foi cancelado intencionalmente
      if (downloadInfo.status === 'Cancelado') {
        // Não faz nada, já está tratado
      } else {
        downloadInfo.status = 'Falhou';
        downloadInfo.error = downloadInfo.error || `Processo encerrado com código de erro ${code}`;
      }
    }

    // Remover dos ativos
    delete activeDownloads[downloadId];

    // Transmitir lista atualizada
    broadcast({
      type: 'download-complete',
      downloadId,
      download: { ...downloadInfo, pid: undefined },
      active: Object.values(activeDownloads).map(d => ({ ...d, pid: undefined }))
    });
  });
}

// Cancela um download ativo matando o subprocesso
function handleCancelDownload(id) {
  const download = activeDownloads[id];
  if (download && download.pid) {
    console.log(`Cancelando download ${id} (PID ${download.pid})...`);
    download.status = 'Cancelado';
    download.percent = 0;
    
    try {
      // Matar processo no Windows de forma limpa (/T mata a árvore inteira de processos, /F força)
      exec(`taskkill /pid ${download.pid} /T /F`, (err) => {
        if (err) {
          console.error(`Erro ao matar processo ${download.pid}:`, err);
          // Fallback para process.kill se taskkill falhar
          try {
            process.kill(download.pid);
          } catch (e) {
            console.error('Fallback kill falhou:', e);
          }
        }
      });
    } catch (e) {
      console.error('Falha ao tentar executar taskkill:', e);
    }

    // Remover o arquivo temporário incompleto se possível
    if (download.filepath) {
      // yt-dlp cria arquivos com extensões temporárias como .part
      const partFile = download.filepath + '.part';
      setTimeout(() => {
        if (fs.existsSync(partFile)) {
          fs.unlink(partFile, () => console.log(`Arquivo temporário .part removido para o download cancelado: ${partFile}`));
        }
        if (fs.existsSync(download.filepath)) {
          fs.unlink(download.filepath, () => console.log(`Arquivo incompleto removido: ${download.filepath}`));
        }
      }, 1000);
    }
  }
}

// Inicia o Servidor
server.listen(PORT, () => {
  console.log(`Servidor rodando em http://localhost:${PORT}`);
  console.log(`Caminho padrão de downloads: ${defaultDownloadsDir}`);
  console.log(`Caminho do FFmpeg: ${ffmpegStatic ? ffmpegStatic : 'Não encontrado'}`);
});
