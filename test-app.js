const WebSocket = require('ws');
const fs = require('fs');
const path = require('path');

const WS_URL = 'ws://localhost:3000';
console.log(`Conectando ao servidor WebSocket em ${WS_URL}...`);

const ws = new WebSocket(WS_URL);

let binaryDownloaded = false;
let videoDownloaded = false;

ws.on('open', () => {
  console.log('Conexão WebSocket estabelecida com sucesso!');
});

ws.on('message', (message) => {
  try {
    const data = JSON.parse(message);
    
    switch (data.type) {
      case 'status':
        console.log(`Status do yt-dlp: instalado = ${data.ytDlpExists}, versão = ${data.version}`);
        if (!data.ytDlpExists) {
          console.log('Instalando yt-dlp.exe...');
          ws.send(JSON.stringify({ type: 'download-binary' }));
        } else {
          binaryDownloaded = true;
          startTestDownload();
        }
        break;

      case 'binary-download-progress':
        console.log(`Download do yt-dlp.exe: ${data.percent}% (${data.downloaded}/${data.total} bytes)`);
        break;

      case 'binary-download-complete':
        console.log('yt-dlp.exe instalado com sucesso!');
        binaryDownloaded = true;
        startTestDownload();
        break;

      case 'binary-download-error':
        console.error('Erro ao baixar executável yt-dlp:', data.error);
        process.exit(1);
        break;

      case 'download-start':
        console.log(`Download do vídeo iniciado. ID: ${data.download.id}, Título: ${data.download.title}`);
        break;

      case 'download-progress':
        console.log(`Progresso: ${data.download.percent}% | Velocidade: ${data.download.speed} | Status: ${data.download.status}`);
        break;

      case 'download-complete':
        console.log(`Download finalizado. Status final: ${data.download.status}`);
        if (data.download.status === 'Concluído') {
          console.log(`Sucesso! Arquivo salvo em: ${data.download.filepath}`);
          videoDownloaded = true;
          
          // Verificar se o histórico foi gravado e se o arquivo existe
          setTimeout(() => {
            const historyPath = path.join(__dirname, 'history.json');
            if (fs.existsSync(historyPath)) {
              const history = JSON.parse(fs.readFileSync(historyPath, 'utf8'));
              const item = history.find(h => h.id === data.downloadId);
              if (item && fs.existsSync(item.filepath)) {
                console.log('--- TESTE CONCLUÍDO COM SUCESSO! ---');
                // Limpar arquivo de teste para não encher o disco
                try {
                  fs.unlinkSync(item.filepath);
                  console.log('Arquivo de teste removido para limpeza.');
                } catch(e) {}
                process.exit(0);
              } else {
                console.error('Erro: Arquivo não encontrado ou histórico não atualizado corretamente.');
                process.exit(1);
              }
            } else {
              console.error('Erro: history.json não foi criado.');
              process.exit(1);
            }
          }, 1000);
        } else {
          console.error(`Erro: Download falhou com erro: ${data.download.error}`);
          process.exit(1);
        }
        break;

      case 'error':
        console.error('Erro no servidor:', data.message);
        process.exit(1);
        break;
    }
  } catch (err) {
    console.error('Erro ao processar mensagem do WebSocket:', err);
    process.exit(1);
  }
});

ws.on('error', (err) => {
  console.error('Erro no cliente WebSocket:', err);
  process.exit(1);
});

function startTestDownload() {
  if (videoDownloaded) return;
  // Usar uma URL pública de vídeo muito curta e rápida de baixar para o teste
  const testUrl = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'; 
  console.log(`Iniciando download de teste do link: ${testUrl}`);
  
  ws.send(JSON.stringify({
    type: 'start-download',
    url: testUrl,
    quality: '480p', // Menor qualidade para baixar rápido
    format: 'mp4',
    outputFolder: path.join(__dirname, 'downloads_teste')
  }));
}
