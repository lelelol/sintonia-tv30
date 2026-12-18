# Roteiro de Apresentação — Seminário 3 (Sintonia)

**Tempo:** 13 min 30s de fala + 1 min 30s de folga = 15 minutos  
**Dupla:** Gabriella Margarida Ribeiro Soares (Parte 1: slides) & Leandro Fortunato Moreira (Parte 2: demo no PC e celular)

---

## Checklist (5 min antes)

1. **Ligar zerado:** dois cliques em `Iniciar-Sintonia-Zerado.bat` — apaga conexões e recibos anteriores, liga o servidor e abre a TV. Conferir na janela o IP da rede.
2. **IA no PC:** o Ollama precisa estar aberto (o `.bat` avisa se não estiver).
3. **TV no PC:** `http://localhost:3000/tv` aberta, mostrando o QR Code.
4. **Celular no mesmo Wi-Fi:** escanear o QR Code e deixar o app aberto. O motor de IA fica no padrão (*computador da TV*).
5. **Conexão limpa:** se a TV já mostrar *Conectado* de um teste, usar *•••* → *Desconectar celular*.
6. **Som:** volume do PC (vídeos na TV) e do celular (leitura em voz alta).

---

## Parte 1 — Slides (5 min)

- **Slide 1 · Capa — Gabriella (20s):**  
  *Fala:* "Boa noite! Eu sou a Gabriella e este é o Leandro. Este é o Sintonia: o celular como copiloto da TV 3.0. Ele conta o que você perdeu, responde perguntas sobre a programação e leva você de volta para a tela grande."

- **Slide 2 · Recorte — Gabriella (50s):**  
  *Fala:* "No Seminário 2 recebemos o retorno de focar em dois casos de uso: 'O que eu perdi?' e 'Pergunte à TV'. O Prof. Moreno também pediu que o resumo não parasse no resumo, e sim desse motivos para a pessoa continuar assistindo. Então, além de contar o que aconteceu, o Sintonia sugere trechos para rever, conteúdos da emissora ligados ao que a pessoa perdeu e o que vem a seguir no canal. E tudo pode ser ouvido em voz alta."

- **Slide 3 · Como o sistema se divide — Gabriella (1m):**  
  *Fala:* "São três partes. A emissora organiza o conteúdo dela uma vez só, para o país inteiro, em vez de cada aparelho fazer isso. A TV é onde o vídeo sempre toca, e o ao vivo anda como um canal de verdade: ninguém consegue adiantar. E o celular é a segunda tela, com resumos, respostas e o controle da TV. A IA roda dentro de casa, no computador, sem nuvem."

- **Slide 4 · Norma e privacidade — Gabriella (50s):**  
  *Fala:* "Seguimos a norma da TV 3.0: o celular encontra a TV sozinho na rede, pede acesso, e alguém aprova na tela da TV conferindo um código. As chaves de acesso vão só para o celular que pediu. Na privacidade, a emissora declara para que usa os dados; desligar uma permissão bloqueia de verdade o recurso e gera um comprovante assinado. O microfone nunca é usado."

- **Slides 5 e 6 · Os dois casos de uso — Gabriella (1m10s):**  
  *Fala:* "No 'O que eu perdi?', o resumo usa só as legendas do programa no ar até o minuto atual, então não tem spoiler. Junto vêm os momentos-chave, sugestões do tipo 'Porque você perdeu o bloco de Política' que abrem o vídeo direto na TV, e o 'A seguir no canal'. No 'Pergunte à TV', a busca procura no conteúdo da emissora e a IA responde citando as fontes. Se você pergunta de uma atriz, aparecem os trabalhos dela; de um político, as notícias. Se a pergunta não tem nada a ver com a emissora, ela não inventa: recusa."

- **Slides 7, 8 e 9 · Construção e transparência — Gabriella (50s):**  
  *Fala:* "Sendo transparentes: a conexão, o controle da TV, as legendas, a privacidade, a busca e a IA funcionam de verdade. O que simulamos é o que depende de equipamento: não temos antena nem TV comercial, então o PC faz o papel da TV, e o ao vivo é uma programação de oito minutos que gravamos, com jornal, intervalo e novela, rodando no horário do canal. Agora o Leandro mostra tudo isso funcionando na demo."

---

## Parte 2 — Demonstração ao Vivo (8 min)

### Etapa 1 · Conectar — Leandro (1m15s)
- **Leandro (celular):** toca em *Conectar agora*: o celular encontra a TV na rede e mostra um código de 6 dígitos.
- **Leandro (PC):** mostra na TV o aviso *Conectar novo smartphone?*, confere o código e clica em **Permitir**.
- **Leandro (celular):** o celular e a TV mostram **Conectado**. Comenta: "A aprovação foi na TV, e a chave de acesso veio só para este celular."

### Etapa 2 · "O que eu perdi?" — Leandro (3m)
- **Leandro (PC):** no menu *•••*, escolhe **Chegar atrasado**. A TV entra no meio do jornal, no bloco de Esportes, sem barra para adiantar. Mostra a lista *Nesta transmissão*: o que já passou e o que ainda vai ao ar (intervalo e novela).
- **Leandro (celular):** toca em **Me atualize agora** e mostra o resumo do jornal até agora, os **Momentos-chave**, o **Continue assistindo** ("Porque você perdeu: Bloco…") e o **A seguir no canal** com a novela. Fala: "Esse é o pedido do Prof. Moreno: além de resumir, convidar quem chegou atrasado a ficar." Toca **Ouvir** por alguns segundos.
- **Leandro (celular):** toca num momento-chave: a TV volta para aquele trecho, e os dois aparelhos mostram quanto estão atrás do ao vivo. Depois toca **Assistir na TV** numa sugestão.
- **Leandro (PC):** mostra o vídeo tocando na TV (marcado em *Mais da Rede Sintonia*) e clica em **Voltar ao ao vivo**: a TV volta para onde o canal está agora, não para onde parou.

### Etapa 3 · "Pergunte à TV" — Leandro (2m30s)
- **Leandro (celular):** abre a aba **Perguntar** e toca no atalho **Marina Vasconcelos**: a resposta cita novela, documentário e filme, com botões **Assistir na TV**.
- **Leandro (celular):** toca no atalho **PL do Carlos Mendes**: além da resposta, aparecem as **notícias da emissora** sobre o senador.
- **Leandro (celular):** digita **Como fazer bolo de cenoura?**: a pergunta é recusada por estar fora do assunto da emissora.

### Etapa 4 · Privacidade — Leandro (1m15s)
- **Leandro (celular):** na aba **Privacidade**, mostra *Microfone nunca usado*, desliga **Resumo do programa** e tenta resumir: é bloqueado.
- **Leandro (PC):** abre no navegador `localhost:3000/tv/privacy/receipts` (o comprovante assinado) e `localhost:3000/tv/prrd.xml` (a declaração de uso dos dados).
- **Leandro (celular):** toca em **Desconectar da TV**: o acesso é cancelado na hora.

---

## Parte 3 — Encerramento (30s) e folga

- **Leandro & Gabriella:** Voltar ao Slide 10 (*"Uma tela. Cada um do seu jeito."*) e abrir para perguntas. A folga de 1 min 30s cobre a espera da IA (1 a 8 s por resposta) e imprevistos. Se o tempo apertar, cortar primeiro a pergunta do bolo e depois o comprovante da Etapa 4.

---

## Plano B

1. **IA demorando ou sem responder:** conferir se o Ollama está aberto no PC e se, em *Privacidade → Avançado*, o motor está em *computador da TV*.
2. **Wi-Fi da sala bloqueando a descoberta:** conectar pelo QR Code, que já leva o endereço da TV. Explicar que redes de universidade costumam bloquear esse tipo de anúncio.
3. **QR Code não foca:** abrir no Chrome do celular o endereço `http://<IP>:3000/phone` mostrado na janela do `.bat`.
