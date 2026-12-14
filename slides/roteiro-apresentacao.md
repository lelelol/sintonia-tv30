# Roteiro de Apresentação — Seminário 3 (Sintonia · PoC)

**Tempo total alvo:** 12 a 13 minutos (limite máximo: 15 minutos)  
**Dupla:** Leandro Fortunato Moreira & Gabriella Margarida Ribeiro Soares  
**Setup de Hardware:**  
- **PC (Tela projetada / compartilhada):** Slides + Pseudo TV 3.0 (`http://localhost:3000/tv`) + servidor Node/Ollama. Operado por **Leandro**.  
- **Galaxy S24 (no Wi-Fi):** App Sintonia (`http://<LAN-IP>:3000/phone`) com visual de produção limpo (One UI / iOS) e modo **Edge WebGPU (`Qwen2.5 1.5B`)**. Operado por **Gabriella**.

---

## Checklist Pré-Apresentação (5 min antes)

1. **Ollama ativo no PC:** confirmar `qwen3.5:4b` e `nomic-embed-text` carregados (`ollama list`).
2. **Servidor iniciado:** rodar `npm start` na raiz do projeto e confirmar no log o IP da rede Wi-Fi e `[SSDP] Responder UDP Multicast ativo`.
3. **Pseudo TV aberta no PC:** `http://localhost:3000/tv` em tela limpa (exibindo QR Code e Player `id = 1`).
4. **Galaxy S24 no mesmo Wi-Fi:**
   - Chrome com a flag `chrome://flags/#unsafely-treat-insecure-origin-as-secure` habilitada para `http://<LAN-IP>:3000` (permite WebGPU em HTTP local).
   - Escanear o QR Code da TV para abrir `/phone` e pré-carregar o modelo **Edge WebGPU (`Qwen2.5 1.5B`)** antes de começar (evita esperar download na hora).
5. **Conferir volume:** som do PC audível (para o vídeo/VOD na TV) e som do S24 audível (para o TTS pt-BR).

---

## Parte 1 — Slides de Contextualização e Arquitetura (4 min 30s)

- **Slide 1 (Capa) — Gabriella (20s):**  
  *Fala sugerida:* "Boa noite! Eu sou a Gabriella e este é o Leandro. Hoje apresentamos a Prova de Conceito do **Sintonia**, nosso copiloto de segunda tela para TV 3.0 que une a norma **ABNT NBR 25608:2025**, **RAG da emissora** e **IA Edge via WebGPU**."

- **Slide 2 (Recorte da PoC) — Gabriella (45s):**  
  *Fala sugerida:* "A partir do feedback do Seminário 2, focamos a PoC nos dois casos de uso de maior impacto: **'O que eu perdi?'** — que resume dinamicamente as legendas TTML IMSC1 até o segundo atual e entrega ações na TV — e **'Pergunte à TV'**, com RAG restrito à base da emissora. Mantivemos a acessibilidade com legendas TTML na TV e leitura em voz alta (TTS pt-BR) no celular."

- **Slide 3 (Arquitetura em 3 Camadas) — Leandro (1m):**  
  *Fala sugerida:* "Nossa arquitetura tem **3 camadas** claras: na **Emissora**, fazemos a indexação única em cache das 5 fontes e servimos 8 VODs MP4 reais — evitando que milhões de aparelhos reindexem o país inteiro. No **Receptor TV 3.0 (`/tv`)**, rodamos descoberta SSDP UDP, pareamento seguro sem vazar token no WebSocket, parser TTML IMSC1 e o **Persistent Media Player `id = 1`**, que fica na TV, não no celular. E no **Edge (`/phone`)**, o Galaxy S24 roda uma interface limpa de produção com **WebGPU/WebLLM (`Qwen2.5 1.5B`)** ou fallback local no Ollama (`qwen3.5:4b`)."

- **Slide 4 (NBR 25608 & Privacidade) — Leandro (50s):**  
  *Fala sugerida:* "Na conformidade normativa, implementamos SSDP UDP Multicast com a URN SBTVD `GingaCCWebServices:1`, fluxo seguro `request → approve na TV → claim` com `Authorization: Bearer`, `POST /dtv/remote-device` retornando `201 Created` + `handle` + WebSocket dedicado, os **8 estados completos do RDWF** e controle via `PUT /dtv/mediaplayers/1`. No PRRD XML, separamos a finalidade nativa `audience_measurement` das extensões Sintonia, com recibos assinados **HMAC-SHA256**."

- **Slides 5 e 6 (Casos de Uso & Pipelines de IA) — Gabriella (50s):**  
  *Fala sugerida:* "No *Catch-up*, o servidor recorta o TTML IMSC1 até o timestamp exato da TV para evitar spoilers e devolve botões para `seekTo` e Deep Links `sintonia://`. No *Pergunte à TV*, o RAG híbrido (`BM25 + nomic-embed-text`) recupera os trechos autorizados e o Edge no S24 sintetiza a resposta com guardrail anti-alucinação."

- **Slides 7 e 8 (Stack e Tabela Real vs. Mockado) — Leandro (45s):**  
  *Fala sugerida:* "Sendo 100% transparentes: SSDP, pareamento `claim`, RDWF de 8 estados, Player `id = 1`, 8 VODs MP4, TTML IMSC1, PRRD + HMAC-SHA256, RAG híbrido e inferência WebGPU/Ollama são **100% reais**. Apenas o sintonizador RF físico, o middleware Ginga embarcado e a transmissão aberta comercial são simulados pela nossa Pseudo TV (`/tv`)."

---

## Parte 2 — Demonstração ao Vivo (7 min)

> **Divisão de operação:**  
> - **Leandro** opera o **PC (`/tv`)** (aprova pareamento, avança o jornal, mostra o Persistent Media Player `id = 1` tocando VOD).  
> - **Gabriella** opera o **Galaxy S24 (`/phone`)** (escaneia QR, dispara SSDP/pareamento, usa Catch-up, RAG em modo Edge WebGPU e Privacy Manager).

### Etapa 1 · Visual de Produção, QR Code & Pareamento Seguro (~1m30s)
- **Gabriella (S24 `/phone`):** mostra rapidamente o visual limpo de produção (estilo One UI / iOS, sem painéis de debug poluindo a tela), clica em **Descobrir TV na rede (SSDP)** (`239.255.255.250:1900`, `GingaCCWebServices:1`) e depois em **Solicitar Pareamento**.
- **Leandro (PC `/tv`):** aponta o diálogo nativo de pareamento na TV e clica em **Aprovar na TV**.
- **Gabriella (S24):** mostra que o celular concluiu o `claim` HTTP sem expor JWT no WebSocket, registrou em `POST /dtv/remote-device` (`201 Created`) e entrou em `RDWF: ACTIVE`.

### Etapa 2 · "O que eu perdi?" + Persistent Media Player `id = 1` (~2m)
- **Leandro (PC `/tv`):** clica em **"Simular chegada atrasada (01:28)"** — a TV salta para o bloco da novela com legenda TTML IMSC1 visível.
- **Gabriella (S24):** clica em **"Me atualize agora"**. Mostra o resumo gerado sobre os blocos anteriores (sem spoiler do bloco seguinte) e toca **Ouvir (TTS)** por 4–5 segundos.
- **Gabriella (S24):** clica em **"Abrir na TV (Deep Link)"** em um dos cards recomendados.
- **Leandro (PC `/tv`):** mostra o **Persistent Media Player `id = 1`** na TV pausando o Ao Vivo, reproduzindo o **VOD MP4 real** e depois retornando ao Ao Vivo no ponto salvo.

### Etapa 3 · "Pergunte à TV" + Edge WebGPU no Galaxy S24 (~2m15s)
- **Gabriella (S24):** abre a aba **Pergunte à TV**, confirma o indicador do modo **Edge WebGPU (`Qwen2.5 1.5B`)** ativo no S24.
- **Gabriella (S24):** toca no chip **"Marina Vasconcelos"** → mostra a resposta fundamentada cruzando novela, documentário e filme, e abre as fontes recuperadas pelo RAG híbrido.
- **Gabriella (S24):** toca no chip **"Teste fora da base"** (receita de bolo de cenoura) → comprova o guardrail recusando perguntas fora do domínio da emissora.

### Etapa 4 · Privacy Manager, PRRD & Recibo HMAC-SHA256 (~1m15s)
- **Gabriella (S24):** abre a aba **Privacidade**, destaca *"Microfone da sala: NUNCA UTILIZADO"* e desliga **"Ler legendas TTML"**. Volta em *"O que eu perdi?"*, tenta resumir e comprova o bloqueio **`HTTP 403`** no servidor.
- **Leandro (PC `/tv`):** mostra brevemente o recibo assinado **HMAC-SHA256** e o manifesto **`/tv/prrd.xml`**.
- **Gabriella (S24):** clica em **Revogar pareamento** → `RDWF → REVOKED`.

---

## Parte 3 — Encerramento (30s)

- **Leandro & Gabriella (Slide 10):** voltam para o Slide 10 (*"Uma tela. Cada um do seu jeito."*) e abrem para arguição da banca.

---

## Plano B (Contingência)

1. **Se o WebGPU no Chrome do S24 travar ou demorar no Wi-Fi da sala:** alternar o seletor de motor no `/phone` para **Ollama Local (`qwen3.5:4b`)** rodando na RTX 5060 Ti do PC (~0,9s por resposta).
2. **Se o Wi-Fi da sala bloquear multicast SSDP UDP:** o endpoint `/tv/ssdp-discover` e o modo direto via IP/QR Code mantêm o pareamento e o WebSocket funcionando normalmente; explicar que redes corporativas/universitárias frequentemente isolam multicast UDP.
3. **Se o QR Code não focar rápido:** abrir a URL `http://<LAN-IP>:3000/phone` já favoritada no Chrome do Galaxy S24.
