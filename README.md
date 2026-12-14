# Sintonia — Copiloto de IA em Segunda Tela para TV 3.0 (DTV+)

> **DCC101 · Seminário 3 (Prova de Conceito)**  
> **Autores:** Leandro Fortunato Moreira & Gabriella Margarida Ribeiro Soares  
> **Base Normativa:** ABNT NBR 25608:2025 (WebServices, RDWF, Persistent Media Player & PRRD) · ABNT NBR 25605 (W3C TTML IMSC1)

O **Sintonia** é uma Prova de Conceito (PoC) em **3 camadas** que conecta um smartphone (**Galaxy S24** em `/phone`) a um receptor de **TV 3.0 / DTV+** (`/tv`) com base autorizada da emissora:

1. **Camada Emissora (Rede Sintonia):** indexação única em cache das 5 fontes oficiais (legendas TTML, cenas, grade EPG, catálogo VOD e notícias), busca leve via **RAG híbrido** (`BM25 + nomic-embed-text`), entrega de **8 vídeos VOD MP4 reais** e assinatura do `bind_token` (JWT HS256).
2. **Camada Receptor TV 3.0 (`/tv`):** descoberta **SSDP UDP Multicast** (`239.255.255.250:1900`, URN SBTVD `GingaCCWebServices:1`), pareamento seguro `request → approve na TV → claim` sem vazamento de token no WebSocket, registro `POST /dtv/remote-device` (`201 Created` + `handle` + WebSocket dedicado), ciclo **RDWF completo (8 estados)**, **Persistent Media Player `id = 1`** (`PUT /dtv/mediaplayers/1` com `bounds`), parser **W3C TTML IMSC1** e **Privacy Manager** (XML PRRD + recibos **HMAC-SHA256**).
3. **Camada Edge no Galaxy S24 (`/phone`):** interface mobile de produção limpa (estilo One UI / iOS), inferência local no navegador via **WebGPU / WebLLM (`Qwen2.5 1.5B`)** com fallback automático para **Ollama local (`qwen3.5:4b`)**, acessibilidade por **TTS pt-BR** (Web Speech API) e controles de privacidade.

---

## Como rodar

### 1. Pré-requisitos
- **Node.js 20+** (testado em Node 24)
- **Ollama** rodando localmente com **`qwen3.5:4b`** (LLM fallback) e **`nomic-embed-text`** (embeddings do RAG)
- *(Opcional, apenas para regerar mídia/VODs)* **Python 3.10+** com `Pillow` e **FFmpeg** no PATH

### 2. Instalar dependências e configurar `.env`
```bash
npm install
cp .env.example .env
```

### 3. Iniciar o servidor (PC Pseudo TV + Galaxy S24 no Wi-Fi)
```bash
npm start
```
- **Pseudo TV 3.0 (no PC):** `http://localhost:3000/tv` — exibe transmissão ao vivo, legendas **TTML IMSC1**, **Persistent Media Player `id = 1`** (8 VODs MP4 reais via Deep Link `sintonia://`), diálogo nativo de pareamento e **QR Code** na LAN.
- **App Segunda Tela (no Galaxy S24 via QR Code):** `http://<SEU-IP-LOCAL>:3000/phone`
- **Outros acessos úteis:** Palco integrado (`http://localhost:3000`), Slides (`http://localhost:3000/slides/apresentacao-seminario3.html`), Guia Técnico (`http://localhost:3000/slides/guia-tecnico-sintonia.html`) e Roteiro (`http://localhost:3000/slides/roteiro-apresentacao.html`).

### Modo Edge WebGPU no Galaxy S24 (Chrome via LAN HTTP)
A API `navigator.gpu` (WebGPU) exige contexto seguro (`HTTPS` ou origem liberada). Para rodar **WebGPU / WebLLM (`Qwen2.5 1.5B`)** diretamente no Chrome do Galaxy S24 acessando o servidor na rede local HTTP:
1. Abra `chrome://flags/#unsafely-treat-insecure-origin-as-secure` no Chrome do Galaxy S24.
2. Adicione `http://<SEU-IP-LOCAL>:3000` na lista e marque **Enabled**.
3. Reinicie o Chrome, acesse `/phone` e ative o motor **Edge WebGPU (`Qwen2.5 1.5B`)**. *(Caso o navegador esteja sem WebGPU, o app usa automaticamente o fallback local `qwen3.5:4b` via Ollama.)*

### Validar descoberta SSDP UDP Multicast
```bash
node scripts/ssdp_probe.js
```

---

## Conformidade ABNT NBR 25608:2025 & TTML IMSC1

- **Descoberta SSDP:** multicast `239.255.255.250:1900` com URN SBTVD `GingaCCWebServices:1` e descritor XML + SCPD.
- **Autenticação & Registro:** fluxo `request → approve na TV → claim` sem exposição de JWTs no WebSocket; chamadas autenticadas com `Authorization: Bearer`; `POST /dtv/remote-device` (`deviceClass`, `supportedFormats`, `recognizableEvents`) retornando `201 Created`, `handle` e WebSocket dedicado.
- **RDWF (8 estados):** `IDLE → DISCOVERED → PAIRING_PENDING → PAIRED → REGISTERED → ACTIVE → DISCONNECTED → REVOKED`.
- **Persistent Media Player & TTML:** controle via `PUT /dtv/mediaplayers/1` (com `bounds`, `seekTo` e Deep Links `sintonia://live|vod/...`) e legendas **W3C TTML IMSC1** (ABNT NBR 25605).
- **PRRD & Privacidade:** manifesto XML PRRD distinguindo a finalidade nativa da norma (`audience_measurement`) das extensões Sintonia (TTML catch-up, recomendações VOD e RAG), bloqueio `HTTP 403` no servidor e recibos assinados `HMAC-SHA256`.

---

## O que é Real vs. o que é Simulado

| Componente | Status | Detalhes |
| :--- | :--- | :--- |
| **Descoberta SSDP, Pareamento & RDWF (8 estados)** | **Real** | SSDP UDP Multicast (`GingaCCWebServices:1`), `request → approve → claim`, `Authorization: Bearer`, `POST /dtv/remote-device` (`201 Created` + `handle` + WS dedicado). |
| **Persistent Media Player `id=1`, 8 VODs & TTML IMSC1** | **Real** | `PUT /dtv/mediaplayers/1` na TV (`/tv`), `jornal_sintonia.mp4` + `jornal_sintonia.ttml` e 8 VODs MP4 reais via Deep Link `sintonia://`. |
| **Privacy Manager, PRRD XML & Recibos HMAC-SHA256** | **Real** | Escopo `audience_measurement` vs. extensões Sintonia no PRRD, bloqueio `HTTP 403` no servidor e recibos assinados `HMAC-SHA256`. |
| **RAG Híbrido & IA Edge (WebGPU / Ollama)** | **Real** | Indexação única em cache (`BM25 + nomic-embed-text`) sobre 5 fontes + inferência WebGPU (`Qwen2.5 1.5B`) no Galaxy S24 ou fallback `qwen3.5:4b` local. |
| **Hardware RF, Middleware Ginga & Rede Aberta** | **Simulado (inevitável)** | Sintonizador RF DTV+, middleware Ginga embarcado em TV comercial e transmissão aberta são emulados pela Pseudo TV (`/tv`). |

---

## Entregáveis em PDF (`entregaveis/`)

Os documentos HTML em `slides/` são formatados para exportação direta em PDF para a pasta `entregaveis/`:
- `entregaveis/apresentacao-seminario3.pdf` — Slides 16:9 do Seminário 3 (`slides/apresentacao-seminario3.html`)
- `entregaveis/guia-tecnico-sintonia.pdf` — Guia Técnico A4 completo "por baixo dos panos" (`slides/guia-tecnico-sintonia.html`)
- `entregaveis/roteiro-apresentacao.pdf` — Roteiro A4 cronometrado de apresentação (`slides/roteiro-apresentacao.html`)

---

## Estrutura de Pastas

```text
├── colab/
│   └── sintonia_colab_llm.ipynb      # Notebook opcional para servir LLM no Google Colab
├── data/
│   ├── broadcaster/                  # Base real da emissora (scenes, epg, catalog, news, prrd.xml)
│   └── media/                        # MP4 ao vivo + TTML IMSC1 + vod/ (8 VODs MP4 reais)
├── entregaveis/                      # PDFs exportados (apresentacao, guia tecnico e roteiro)
├── public/
│   ├── index.html / app-stage.js     # Palco integrado (TV 3.0 + Celular + Inspetor NBR 25608)
│   ├── tv.html / tv-controller.js    # Receptor Pseudo TV 3.0 standalone (Persistent Player id=1)
│   ├── phone.html / phone-app.js     # App Sintonia (UI de produção + Edge WebGPU)
│   ├── webgpu-engine.js              # Motor WebGPU / WebLLM (Qwen2.5 1.5B)
│   └── styles.css                    # Design system Sintonia
├── scripts/
│   ├── generate_media.py             # Gera MP4 ao vivo + TTML + scenes.json sincronizados
│   ├── generate_vods.py              # Gera os 8 vídeos VOD MP4 reais
│   ├── ssdp_probe.js                 # Sonda SSDP UDP Multicast (239.255.255.250:1900)
│   └── tts_batch.ps1                 # Síntese de narração pt-BR via Windows SAPI
├── server/
│   ├── index.js                      # Servidor Express + WebSocket + rotas REST /dtv e /api
│   ├── ai-provider.js                # Integração Ollama / OpenAI-compatible / Gemini
│   ├── crypto-tokens.js              # JWT HS256 (access_token, bind_token) + HMAC-SHA256
│   ├── rag-engine.js                 # Motor RAG híbrido em cache (BM25 + Embeddings + guardrail)
│   ├── ssdp-service.js               # Responder e sonda SSDP UDP Multicast
│   ├── ttml-parser.js                # Parser XML W3C TTML IMSC1
│   └── tv30-protocol.js              # Máquina de estados NBR 25608 (RDWF 8 estados, PRRD, Player)
└── slides/
    ├── apresentacao-seminario3.html  # Slides 16:9 do Seminário 3 (@page 16in 9in)
    ├── guia-tecnico-sintonia.html    # Guia Técnico A4 completo (@page A4)
    ├── roteiro-apresentacao.html     # Roteiro A4 pronto para PDF (@page A4)
    └── roteiro-apresentacao.md       # Roteiro de apresentação em Markdown (12-13 min)
```
