"""Gera o sinal ao vivo da Rede Sintonia: jornal, intervalo com chamadas e início da novela.

Saída: data/media/jornal_sintonia.mp4 (H.264 + AAC), data/media/jornal_sintonia.ttml (IMSC1)
e data/broadcaster/scenes.json (cenas com programa, horário e conteúdo relacionado).
"""

import json
import os
import shutil
import subprocess
import wave
from pathlib import Path
from xml.sax.saxutils import escape
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
MEDIA_DIR = ROOT / "data" / "media"
BROADCASTER_DIR = ROOT / "data" / "broadcaster"
TMP_DIR = ROOT / "scripts" / "_tmp_media"
TTS_SCRIPT = ROOT / "scripts" / "tts_batch.ps1"

WIDTH = 1280
HEIGHT = 720
FPS = 25
GAP = 0.35

# Paleta fiel aos slides do Seminário 2
NAVY = (14, 22, 38)
NAVY_CARD = (24, 35, 56)
NAVY_BORDER = (38, 53, 82)
TEAL = (60, 224, 190)
ORANGE = (250, 130, 49)
OFF_WHITE = (245, 242, 235)
MUTED = (168, 182, 206)
# Novela: tons quentes de interior mineiro
WINE = (46, 20, 24)
WINE_CARD = (68, 32, 36)
GOLD = (226, 178, 96)

JORNAL = ("prog-jornal-sintonia", "Jornal Sintonia 3.0 — Edição da Noite")
INTERVALO = ("intervalo", "Intervalo · Chamadas da Rede Sintonia")
NOVELA = ("cat-horizonte-minas", "Horizonte de Minas — Capítulo 118")

# Voz de cada papel: (voz do Windows, velocidade, tom)
VOICES = {
    "Âncora": ("Maria", 1.05, 1.0),
    "Repórter": ("Daniel", 1.05, 1.0),
    "Locutor": ("Daniel", 1.0, 0.9),
    "Narrador": ("Daniel", 0.95, 0.85),
    "Clara": ("Maria", 1.0, 1.05),
    "Henrique": ("Daniel", 1.0, 1.05),
    "Dona Marta": ("Maria", 0.9, 0.8),
    "Marina Vasconcelos": ("Maria", 1.0, 1.05),
    "Seu Otávio": ("Daniel", 0.9, 0.75),
}


def cue(speaker, text, say=None):
    """Fala com legenda; `say` é a forma lida em voz alta quando difere da legenda."""
    return {"speaker": speaker, "text": text, "say": say or text}


SCENES = [
    # ---------------- Jornal Sintonia ----------------
    {
        "id": "cena-01", "program": JORNAL, "kind": "jornal",
        "chapter": "Bloco 1 · Política & Energia",
        "title": "PL 418/2026 incentiva energia solar residencial em Minas Gerais",
        "location": "Brasília / Belo Horizonte", "accent": TEAL, "badge": "POLÍTICA",
        "visualDescription": "Estúdio do Jornal Sintonia 3.0 com gráfico de geração solar distribuída e destaque para o Projeto de Lei 418/2026.",
        "entities": ["Carlos Mendes", "Helena Duarte", "PL 418/2026", "Minas Gerais", "energia solar"],
        "relatedContentIds": ["cat-energia-solar", "cat-debate-brasil"],
        "cues": [
            cue("Âncora", "Boa noite! Começa agora o Jornal Sintonia 3.0, edição da noite, com transmissão híbrida DTV+.",
                "Boa noite! Começa agora o Jornal Sintonia três ponto zero, edição da noite, com transmissão híbrida DTV Mais."),
            cue("Âncora", "Em Brasília, o senador Carlos Mendes apresentou o Projeto de Lei 418/2026, que amplia o crédito para energia solar residencial em Minas Gerais.",
                "Em Brasília, o senador Carlos Mendes apresentou o Projeto de Lei quatrocentos e dezoito de dois mil e vinte e seis, que amplia o crédito para energia solar residencial em Minas Gerais."),
            cue("Repórter", "A ministra de Energia, Helena Duarte, afirmou que o ministério conclui na próxima semana o estudo técnico sobre o impacto da microgeração na rede elétrica estadual."),
        ],
    },
    {
        "id": "cena-02", "program": JORNAL, "kind": "jornal",
        "chapter": "Bloco 2 · Economia",
        "title": "Safra de café da Zona da Mata deve ser a maior em dez anos",
        "location": "Zona da Mata mineira", "accent": ORANGE, "badge": "ECONOMIA",
        "visualDescription": "Gráfico com a produção de café da Zona da Mata nos últimos dez anos e imagem de cafezal em plena colheita.",
        "entities": ["café", "Zona da Mata", "Cooperativa Mata Viva", "Juliana Prates", "exportação"],
        "relatedContentIds": ["cat-raizes-serra"],
        "cues": [
            cue("Âncora", "Na economia, a safra de café da Zona da Mata mineira deve ser a maior dos últimos dez anos, segundo a Cooperativa Mata Viva."),
            cue("Repórter", "A presidente da cooperativa, Juliana Prates, estima colheita 18% maior e preço médio de R$ 1.200 por saca.",
                "A presidente da cooperativa, Juliana Prates, estima colheita dezoito por cento maior e preço médio de mil e duzentos reais por saca."),
            cue("Repórter", "Com o tempo mais seco em novembro, os produtores anteciparam a colheita e já negociam a exportação para a Europa."),
        ],
    },
    {
        "id": "cena-03", "program": JORNAL, "kind": "jornal",
        "chapter": "Bloco 3 · Tecnologia & TV 3.0",
        "title": "Expansão da TV 3.0 (DTV+) chega a testes em Minas Gerais",
        "location": "Belo Horizonte / Juiz de Fora", "accent": TEAL, "badge": "TECNOLOGIA",
        "visualDescription": "Infográfico da TV 3.0 mostrando o televisor conectado ao celular, que funciona como segunda tela.",
        "entities": ["TV 3.0", "DTV+", "ABNT NBR 25608", "Minas Gerais", "segunda tela"],
        "relatedContentIds": ["cat-especial-tv30", "cat-debate-brasil"],
        "cues": [
            cue("Âncora", "Na tecnologia, após a estreia em Brasília, Rio e São Paulo, a TV 3.0, conhecida como DTV+, inicia testes de interatividade em Minas Gerais.",
                "Na tecnologia, após a estreia em Brasília, Rio e São Paulo, a TV três ponto zero, conhecida como DTV Mais, inicia testes de interatividade em Minas Gerais."),
            cue("Repórter", "O padrão brasileiro, definido na norma ABNT NBR 25608, permite que o celular atue como segunda tela sincronizada à televisão.",
                "O padrão brasileiro, definido na norma ABNT NBR vinte e cinco mil seiscentos e oito, permite que o celular atue como segunda tela sincronizada à televisão."),
            cue("Repórter", "Com isso, resumos sob demanda e consultas ao catálogo da emissora chegam diretamente ao smartphone de cada espectador."),
        ],
    },
    {
        "id": "cena-04", "program": JORNAL, "kind": "jornal",
        "chapter": "Bloco 4 · Cidades",
        "title": "Juiz de Fora inaugura ciclovia de 6 km na Avenida Rio Branco",
        "location": "Juiz de Fora · Centro", "accent": ORANGE, "badge": "CIDADES",
        "visualDescription": "Mapa do Centro de Juiz de Fora com o traçado da nova ciclovia da Avenida Rio Branco e os pontos de bicicletas compartilhadas.",
        "entities": ["Juiz de Fora", "Avenida Rio Branco", "André Paiva", "ciclovia", "mobilidade urbana"],
        "relatedContentIds": [],
        "cues": [
            cue("Âncora", "Em Juiz de Fora, a prefeitura entregou nesta sexta-feira a nova ciclovia da Avenida Rio Branco, com 6 km de extensão.",
                "Em Juiz de Fora, a prefeitura entregou nesta sexta-feira a nova ciclovia da Avenida Rio Branco, com seis quilômetros de extensão."),
            cue("Repórter", "O secretário de Mobilidade Urbana, André Paiva, informou que a ciclovia liga o Alto dos Passos à estação ferroviária, com 12 pontos de bicicletas compartilhadas.",
                "O secretário de Mobilidade Urbana, André Paiva, informou que a ciclovia liga o Alto dos Passos à estação ferroviária, com doze pontos de bicicletas compartilhadas."),
            cue("Repórter", "Nas duas primeiras semanas, agentes de trânsito vão orientar motoristas e ciclistas nos cruzamentos da avenida."),
        ],
    },
    {
        "id": "cena-05", "program": JORNAL, "kind": "jornal",
        "chapter": "Bloco 5 · Cultura & Dramaturgia",
        "title": "Marina Vasconcelos comenta reta final de Horizonte de Minas",
        "location": "Estúdios Rede Sintonia", "accent": TEAL, "badge": "CULTURA",
        "visualDescription": "Entrevista com a atriz Marina Vasconcelos no estúdio, com cartaz da novela Horizonte de Minas e do documentário Raízes da Serra.",
        "entities": ["Marina Vasconcelos", "Horizonte de Minas", "Raízes da Serra", "novela", "21h00"],
        "relatedContentIds": ["cat-horizonte-minas", "cat-raizes-serra", "cat-estrada-ferro"],
        "cues": [
            cue("Âncora", "Na cultura, a atriz Marina Vasconcelos conversou com nossa equipe sobre o capítulo decisivo de Horizonte de Minas, que vai ao ar logo depois do jornal."),
            cue("Marina Vasconcelos", "A Clara vai ter que escolher entre o amor e a verdade. É o capítulo que eu mais esperei para gravar."),
            cue("Repórter", "Marina interpreta a engenheira Clara na trama das nove e também narra o documentário Raízes da Serra, já disponível no catálogo sob demanda da Rede Sintonia."),
        ],
    },
    {
        "id": "cena-06", "program": JORNAL, "kind": "jornal",
        "chapter": "Bloco 6 · Saúde",
        "title": "Minas prorroga vacinação contra a gripe até 20 de dezembro",
        "location": "Belo Horizonte / todo o estado", "accent": ORANGE, "badge": "SAÚDE",
        "visualDescription": "Infográfico com os grupos prioritários da vacinação contra a gripe e a nova data final da campanha em Minas Gerais.",
        "entities": ["Renata Lacerda", "vacinação", "gripe", "Minas Gerais", "postos de saúde"],
        "relatedContentIds": [],
        "cues": [
            cue("Âncora", "Na saúde, o governo de Minas prorrogou até 20 de dezembro a campanha de vacinação contra a gripe.",
                "Na saúde, o governo de Minas prorrogou até vinte de dezembro a campanha de vacinação contra a gripe."),
            cue("Repórter", "A secretária estadual de Saúde, Renata Lacerda, disse que só 62% dos idosos se vacinaram, abaixo da meta de 90%.",
                "A secretária estadual de Saúde, Renata Lacerda, disse que só sessenta e dois por cento dos idosos se vacinaram, abaixo da meta de noventa por cento."),
            cue("Repórter", "A vacina está em todos os postos de saúde. Basta levar um documento com foto e o cartão de vacinação."),
        ],
    },
    {
        "id": "cena-07", "program": JORNAL, "kind": "jornal",
        "chapter": "Bloco 7 · Educação",
        "title": "Escolas estaduais de Juiz de Fora ganham laboratórios de robótica",
        "location": "Juiz de Fora · Zona Norte", "accent": TEAL, "badge": "EDUCAÇÃO",
        "visualDescription": "Alunos do ensino médio montando um braço robótico em laboratório recém-inaugurado de uma escola estadual.",
        "entities": ["robótica", "escolas estaduais", "Juiz de Fora", "Paula Siqueira", "olimpíada de robótica"],
        "relatedContentIds": ["cat-especial-tv30"],
        "cues": [
            cue("Âncora", "Na educação, 14 escolas estaduais de Juiz de Fora recebem a partir de fevereiro laboratórios de robótica e programação.",
                "Na educação, catorze escolas estaduais de Juiz de Fora recebem a partir de fevereiro laboratórios de robótica e programação."),
            cue("Repórter", "A diretora regional de ensino, Paula Siqueira, contou que os alunos vão montar os próprios robôs e disputar uma olimpíada estadual em junho."),
            cue("Repórter", "Na Zona Norte, a primeira turma já testou o laboratório e construiu um braço robótico que separa material reciclável."),
        ],
    },
    {
        "id": "cena-08", "program": JORNAL, "kind": "jornal",
        "chapter": "Bloco 8 · Esportes",
        "title": "Atlético-MG vence o Cruzeiro por 2 a 1 no Mineirão",
        "location": "Belo Horizonte · Mineirão", "accent": TEAL, "badge": "ESPORTES",
        "visualDescription": "Placar de estúdio do clássico mineiro no Mineirão: Atlético-MG 2 x 1 Cruzeiro, com os autores dos gols.",
        "entities": ["Atlético-MG", "Cruzeiro", "Mineirão", "Lucas Rocha", "Mateus Silva", "Rafael Costa", "Copa do Brasil"],
        "relatedContentIds": ["cat-classico-mineiro", "cat-mesa-redonda"],
        "cues": [
            cue("Âncora", "No esporte, clássico movimentado no Mineirão: o Atlético-MG venceu o Cruzeiro por 2 a 1 diante de 54 mil torcedores.",
                "No esporte, clássico movimentado no Mineirão: o Atlético Mineiro venceu o Cruzeiro por dois a um diante de cinquenta e quatro mil torcedores."),
            cue("Repórter", "Lucas Rocha abriu o placar aos 18 minutos e Mateus Silva ampliou no segundo tempo. Rafael Costa descontou para o Cruzeiro.",
                "Lucas Rocha abriu o placar aos dezoito minutos e Mateus Silva ampliou no segundo tempo. Rafael Costa descontou para o Cruzeiro."),
            cue("Repórter", "Os dois times voltam a campo na quarta-feira, pela semifinal da Copa do Brasil."),
        ],
    },
    {
        "id": "cena-09", "program": JORNAL, "kind": "jornal",
        "chapter": "Bloco 9 · Tempo & Encerramento",
        "title": "Frente fria no Sudeste e programação da noite",
        "location": "Juiz de Fora / Zona da Mata", "accent": ORANGE, "badge": "TEMPO",
        "visualDescription": "Mapa térmico da Zona da Mata com Juiz de Fora marcando 17°C a 25°C e a grade da noite: Horizonte de Minas e Cine Nacional.",
        "entities": ["Juiz de Fora", "Sudeste", "17°C", "25°C", "Horizonte de Minas", "Estrada de Ferro", "22h15"],
        "relatedContentIds": ["cat-horizonte-minas", "cat-estrada-ferro"],
        "cues": [
            cue("Âncora", "Na previsão do tempo, uma frente fria avança pelo Sudeste. Em Juiz de Fora, mínima de 17 e máxima de 25 graus, com pancadas de chuva à tarde.",
                "Na previsão do tempo, uma frente fria avança pelo Sudeste. Em Juiz de Fora, mínima de dezessete e máxima de vinte e cinco graus, com pancadas de chuva à tarde."),
            cue("Âncora", "Obrigado pela sua sintonia! Daqui a pouco, o capítulo decisivo de Horizonte de Minas e, às 22h15, o filme Estrada de Ferro no Cine Nacional.",
                "Obrigado pela sua sintonia! Daqui a pouco, o capítulo decisivo de Horizonte de Minas e, às vinte e duas e quinze, o filme Estrada de Ferro no Cine Nacional."),
        ],
    },
    # ---------------- Intervalo ----------------
    {
        "id": "cena-10", "program": INTERVALO, "kind": "promo",
        "chapter": "Intervalo · Chamada da novela",
        "title": "Hoje: o capítulo decisivo de Horizonte de Minas",
        "location": "Logo após o jornal", "accent": GOLD, "badge": "A SEGUIR",
        "visualDescription": "Chamada da novela com Clara segurando um dossiê na estação ferroviária ao anoitecer.",
        "entities": ["Horizonte de Minas", "Clara", "Marina Vasconcelos", "dossiê"],
        "relatedContentIds": ["cat-horizonte-minas"],
        "cues": [
            cue("Locutor", "Hoje, em Horizonte de Minas: Clara encontra o dossiê que pode mudar o destino da ferrovia. Entregar a verdade, ou proteger quem ela ama?"),
            cue("Locutor", "Capítulo decisivo, a seguir. Perdeu a semana? O resumo está no catálogo sob demanda da Rede Sintonia."),
        ],
    },
    {
        "id": "cena-11", "program": INTERVALO, "kind": "promo",
        "chapter": "Intervalo · Chamada do Cine Nacional",
        "title": "Cine Nacional: Estrada de Ferro",
        "location": "Hoje, 22h15", "accent": ORANGE, "badge": "HOJE 22H15",
        "visualDescription": "Chamada do filme com locomotiva a vapor cruzando a Zona da Mata no início do século XX.",
        "entities": ["Estrada de Ferro", "Cine Nacional", "Marina Vasconcelos", "Caio Junqueira Filho"],
        "relatedContentIds": ["cat-estrada-ferro"],
        "cues": [
            cue("Locutor", "No Cine Nacional, a construção da ferrovia que ligou a Zona da Mata ao litoral. Marina Vasconcelos e Caio Junqueira Filho em Estrada de Ferro."),
            cue("Locutor", "Hoje, às 22h15, depois da novela.", "Hoje, às vinte e duas e quinze, depois da novela."),
        ],
    },
    {
        "id": "cena-12", "program": INTERVALO, "kind": "promo",
        "chapter": "Intervalo · Chamada da madrugada",
        "title": "Debate Brasil 3.0 e Mesa Redonda Mineira",
        "location": "Depois do filme", "accent": TEAL, "badge": "MADRUGADA",
        "visualDescription": "Chamada com o estúdio do Debate Brasil 3.0 e a bancada da Mesa Redonda Mineira.",
        "entities": ["Debate Brasil 3.0", "Carlos Mendes", "Helena Duarte", "Mesa Redonda Mineira", "Lucas Rocha"],
        "relatedContentIds": ["cat-debate-brasil", "cat-mesa-redonda"],
        "cues": [
            cue("Locutor", "Depois do filme, o Debate Brasil 3.0 recebe o senador Carlos Mendes e a ministra Helena Duarte para falar de energia solar e conectividade.",
                "Depois do filme, o Debate Brasil três ponto zero recebe o senador Carlos Mendes e a ministra Helena Duarte para falar de energia solar e conectividade."),
            cue("Locutor", "E a Mesa Redonda Mineira analisa a vitória do Atlético com o artilheiro Lucas Rocha. Rede Sintonia: a sua TV, agora também no seu celular."),
        ],
    },
    # ---------------- Novela ----------------
    {
        "id": "cena-13", "program": NOVELA, "kind": "novela",
        "chapter": "Abertura · Anteriormente",
        "title": "Anteriormente em Horizonte de Minas",
        "location": "Fazenda Boa Vista · Zona da Mata", "accent": GOLD, "badge": "ABERTURA",
        "visualDescription": "Montagem com cenas da semana: Clara examinando contratos antigos e Henrique na sede da construtora da família.",
        "entities": ["Clara", "Henrique", "Dona Marta", "ferrovia", "construtora"],
        "relatedContentIds": ["cat-horizonte-minas"],
        "cues": [
            cue("Narrador", "Anteriormente, em Horizonte de Minas: a engenheira Clara descobriu que as terras da antiga ferrovia foram vendidas com documentos falsos."),
            cue("Narrador", "Henrique, seu noivo, jura que não sabia de nada. Mas o nome da construtora da família dele aparece em todos os contratos."),
        ],
    },
    {
        "id": "cena-14", "program": NOVELA, "kind": "novela",
        "chapter": "Cena 1 · A estação",
        "title": "Clara encontra o dossiê na estação abandonada",
        "location": "Estação ferroviária · anoitecer", "accent": GOLD, "badge": "CENA 1",
        "visualDescription": "Estação ferroviária abandonada ao anoitecer; Clara segura uma pasta amarelada com o carimbo do cartório.",
        "entities": ["Clara", "Henrique", "dossiê", "estação ferroviária", "cartório"],
        "relatedContentIds": ["cat-estrada-ferro"],
        "cues": [
            cue("Clara", "Está tudo aqui, Henrique. As assinaturas, as datas, o carimbo do cartório. Venderam a estação inteira com um papel falso."),
            cue("Henrique", "Clara, me escuta. Se você levar isso ao Ministério Público, a construtora do meu pai acaba amanhã."),
            cue("Clara", "E, se eu não levar, a cidade perde a ferrovia para sempre."),
        ],
    },
    {
        "id": "cena-15", "program": NOVELA, "kind": "novela",
        "chapter": "Cena 2 · A cozinha da fazenda",
        "title": "Dona Marta aconselha Clara",
        "location": "Fazenda Boa Vista · noite", "accent": GOLD, "badge": "CENA 2",
        "visualDescription": "Cozinha da fazenda com fogão a lenha; Dona Marta serve café enquanto Clara olha o dossiê sobre a mesa.",
        "entities": ["Dona Marta", "Clara", "fazenda", "Ministério Público"],
        "relatedContentIds": ["cat-horizonte-minas", "cat-raizes-serra"],
        "cues": [
            cue("Dona Marta", "Minha filha, seu avô trabalhou quarenta anos naquela estação. Ele dizia que trilho não tem dono, tem destino."),
            cue("Clara", "E se o destino for perder o Henrique, Dona Marta?"),
            cue("Dona Marta", "Quem ama de verdade não pede para a gente esconder a verdade."),
        ],
    },
    {
        "id": "cena-16", "program": NOVELA, "kind": "novela",
        "chapter": "Cena 3 · O escritório da construtora",
        "title": "Henrique confronta o pai",
        "location": "Construtora Monteiro · noite", "accent": GOLD, "badge": "CENA 3",
        "visualDescription": "Escritório escuro da construtora; Seu Otávio assina papéis enquanto Henrique joga uma cópia do dossiê sobre a mesa.",
        "entities": ["Henrique", "Seu Otávio", "construtora", "dossiê"],
        "relatedContentIds": ["cat-horizonte-minas"],
        "cues": [
            cue("Henrique", "O senhor sabia, pai. Cada assinatura falsa desse dossiê saiu desta sala."),
            cue("Seu Otávio", "Eu construí tudo isso para você, Henrique. Uma estação velha não vale o futuro da nossa família."),
            cue("Henrique", "Então o futuro da nossa família começa amanhã, no Ministério Público."),
        ],
    },
    {
        "id": "cena-17", "program": NOVELA, "kind": "novela",
        "chapter": "Cena 4 · A decisão",
        "title": "Clara decide entregar o dossiê",
        "location": "Juiz de Fora · manhã de chuva", "accent": GOLD, "badge": "CENA 4",
        "visualDescription": "Clara na porta do Ministério Público, sob chuva, com o dossiê nas mãos; Henrique se aproxima correndo.",
        "entities": ["Clara", "Henrique", "Ministério Público", "dossiê"],
        "relatedContentIds": ["cat-horizonte-minas", "cat-estrada-ferro"],
        "cues": [
            cue("Narrador", "Na manhã seguinte, sob chuva, Clara chega ao Ministério Público com o dossiê nas mãos."),
            cue("Henrique", "Clara! Espera. Eu vou com você."),
            cue("Narrador", "Horizonte de Minas continua amanhã, depois do Jornal Sintonia."),
        ],
    },
]


def load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    candidates = (
        ["C:/Windows/Fonts/segoeuib.ttf", "C:/Windows/Fonts/arialbd.ttf", "C:/Windows/Fonts/calibrib.ttf"]
        if bold
        else ["C:/Windows/Fonts/segoeui.ttf", "C:/Windows/Fonts/arial.ttf", "C:/Windows/Fonts/calibri.ttf"]
    )
    for path in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, size=size)
    return ImageFont.load_default()


def wrap_text(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.FreeTypeFont, max_width: int) -> list[str]:
    words = text.split()
    lines = []
    current = ""
    for word in words:
        test = f"{current} {word}".strip()
        bbox = draw.textbbox((0, 0), test, font=font)
        if bbox[2] - bbox[0] <= max_width:
            current = test
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines


def format_ttml_time(seconds: float) -> str:
    ms_total = int(round(seconds * 1000))
    hours = ms_total // 3_600_000
    ms_total %= 3_600_000
    minutes = ms_total // 60_000
    ms_total %= 60_000
    secs = ms_total // 1000
    ms = ms_total % 1000
    return f"{hours:02d}:{minutes:02d}:{secs:02d}.{ms:03d}"


def draw_channel_bar(draw, label: str, right_text: str, bg, fg_right, badge=(185, 38, 45)) -> None:
    f_small_b = load_font(20, bold=True)
    f_med_b = load_font(26, bold=True)
    draw.rectangle([(0, 0), (WIDTH, 76)], fill=bg)
    badge_end = 78 + draw.textbbox((0, 0), label, font=f_small_b)[2] + 16
    draw.rounded_rectangle([(40, 18), (badge_end, 58)], radius=8, fill=badge)
    draw.ellipse([(54, 31), (68, 45)], fill=(255, 255, 255))
    draw.text((78, 25), label, font=f_small_b, fill=(255, 255, 255))
    draw.text((badge_end + 24, 24), "REDE SINTONIA 3.0", font=f_med_b, fill=OFF_WHITE)
    w = draw.textbbox((0, 0), right_text, font=f_small_b)[2]
    draw.text((WIDTH - 40 - w, 27), right_text, font=f_small_b, fill=fg_right)


def draw_jornal_frame(draw, scene, block_idx, block_total) -> None:
    f_small_b = load_font(20, bold=True)
    f_small = load_font(20)
    f_med_b = load_font(26, bold=True)
    f_title = load_font(44, bold=True)
    f_body = load_font(26)
    accent = scene["accent"]

    for x in range(0, WIDTH, 80):
        draw.line([(x, 0), (x, HEIGHT)], fill=(20, 31, 52), width=1)
    for y in range(0, HEIGHT, 80):
        draw.line([(0, y), (WIDTH, y)], fill=(20, 31, 52), width=1)
    draw_channel_bar(draw, "AO VIVO · DTV+", f"CANAL 10.1 · BLOCO {block_idx}/{block_total}", (10, 16, 29), TEAL)
    draw.line([(0, 76), (WIDTH, 76)], fill=NAVY_BORDER, width=2)

    draw.rounded_rectangle([(48, 108), (820, 540)], radius=20, fill=NAVY_CARD, outline=NAVY_BORDER, width=2)
    draw.rectangle([(48, 108), (820, 114)], fill=accent)
    draw.rounded_rectangle([(80, 140), (275, 178)], radius=8, fill=accent)
    draw.text((98, 147), scene["badge"], font=f_small_b, fill=NAVY)
    draw.text((295, 147), scene["location"].upper(), font=f_small_b, fill=MUTED)

    y = 205
    for line in wrap_text(draw, scene["title"], f_title, 690)[:3]:
        draw.text((80, y), line, font=f_title, fill=OFF_WHITE)
        y += 56
    y += 18
    for line in wrap_text(draw, scene["visualDescription"], f_body, 690)[:3]:
        draw.text((80, y), line, font=f_body, fill=MUTED)
        y += 36

    draw.rounded_rectangle([(848, 108), (1232, 540)], radius=20, fill=NAVY_CARD, outline=NAVY_BORDER, width=2)
    draw.text((878, 136), "NESTA REPORTAGEM", font=f_small_b, fill=TEAL)
    draw.line([(878, 172), (1200, 172)], fill=NAVY_BORDER, width=2)
    draw.text((878, 192), "Programa:", font=f_small, fill=MUTED)
    draw.text((878, 218), "Jornal Sintonia 3.0", font=f_med_b, fill=OFF_WHITE)
    draw.text((878, 266), "Quem e o quê:", font=f_small, fill=MUTED)
    tag_y = 298
    for ent in scene["entities"][:4]:
        draw.rounded_rectangle([(878, tag_y), (1198, tag_y + 38)], radius=8, fill=NAVY, outline=accent, width=1)
        draw.text((894, tag_y + 7), ent, font=f_small_b, fill=OFF_WHITE)
        tag_y += 48

    draw.rectangle([(0, 566), (WIDTH, 650)], fill=(18, 28, 48))
    draw.rectangle([(0, 566), (14, 650)], fill=accent)
    draw.text((38, 576), "JORNAL SINTONIA 3.0 · EDIÇÃO DA NOITE", font=f_small_b, fill=accent)
    draw.text((38, 606), scene["chapter"], font=f_med_b, fill=OFF_WHITE)
    draw_ticker(draw)


def draw_promo_frame(draw, scene) -> None:
    f_small_b = load_font(22, bold=True)
    f_kicker = load_font(30, bold=True)
    f_title = load_font(62, bold=True)
    f_body = load_font(28)
    accent = scene["accent"]
    draw_channel_bar(draw, "INTERVALO", "CANAL 10.1", (10, 16, 29), MUTED, badge=NAVY_BORDER)
    # Faixa diagonal de chamada
    draw.polygon([(0, 140), (WIDTH, 100), (WIDTH, 540), (0, 580)], fill=NAVY_CARD)
    draw.polygon([(0, 140), (WIDTH, 100), (WIDTH, 112), (0, 152)], fill=accent)
    kicker_w = draw.textbbox((0, 0), scene["badge"], font=f_kicker)[2]
    draw.rounded_rectangle([(80, 190), (80 + kicker_w + 48, 244)], radius=10, fill=accent)
    draw.text((104, 198), scene["badge"], font=f_kicker, fill=NAVY)
    y = 280
    for line in wrap_text(draw, scene["title"], f_title, 1100)[:2]:
        draw.text((80, y), line, font=f_title, fill=OFF_WHITE)
        y += 76
    y += 12
    for line in wrap_text(draw, scene["cues"][0]["text"], f_body, 1100)[:3]:
        draw.text((80, y), line, font=f_body, fill=MUTED)
        y += 40
    draw.text((80, 600), scene["location"].upper(), font=f_small_b, fill=accent)
    draw_ticker(draw)


def draw_novela_frame(draw, scene) -> None:
    f_small_b = load_font(20, bold=True)
    f_logo = load_font(54, bold=True)
    f_title = load_font(40, bold=True)
    f_body = load_font(26)
    draw.rectangle([(0, 0), (WIDTH, HEIGHT)], fill=WINE)
    for r in range(520, 0, -40):  # vinheta suave
        shade = tuple(min(255, c + (520 - r) // 26) for c in WINE)
        draw.ellipse([(WIDTH // 2 - r * 2, HEIGHT // 2 - r), (WIDTH // 2 + r * 2, HEIGHT // 2 + r)], fill=shade)
    draw_channel_bar(draw, "AO VIVO · DTV+", "CAPÍTULO 118", (30, 12, 15), GOLD)
    logo = "HORIZONTE DE MINAS"
    w = draw.textbbox((0, 0), logo, font=f_logo)[2]
    draw.text(((WIDTH - w) // 2, 120), logo, font=f_logo, fill=GOLD)
    draw.line([((WIDTH - w) // 2, 190), ((WIDTH + w) // 2, 190)], fill=GOLD, width=2)
    draw.rounded_rectangle([(160, 230), (1120, 520)], radius=18, fill=WINE_CARD)
    draw.text((200, 256), f"{scene['badge']} · {scene['location'].upper()}", font=f_small_b, fill=GOLD)
    y = 296
    for line in wrap_text(draw, scene["title"], f_title, 880)[:2]:
        draw.text((200, y), line, font=f_title, fill=OFF_WHITE)
        y += 52
    y += 10
    for line in wrap_text(draw, scene["visualDescription"], f_body, 880)[:3]:
        draw.text((200, y), line, font=f_body, fill=(222, 200, 190))
        y += 36
    names = " · ".join(e for e in scene["entities"] if e in ("Clara", "Henrique", "Dona Marta", "Seu Otávio"))
    if names:
        draw.text((200, 474), f"Em cena: {names}", font=f_small_b, fill=GOLD)


def draw_ticker(draw) -> None:
    f_ticker = load_font(21, bold=True)
    draw.rectangle([(0, 650), (WIDTH, HEIGHT)], fill=(10, 16, 29))
    draw.text(
        (38, 672),
        "REDE SINTONIA · A seguir: Horizonte de Minas · 22h15 Cine Nacional: Estrada de Ferro · Converse com a TV pelo celular",
        font=f_ticker,
        fill=MUTED,
    )


def draw_scene_frame(scene: dict, block_idx: int, block_total: int, out_png: Path) -> None:
    img = Image.new("RGB", (WIDTH, HEIGHT), NAVY)
    draw = ImageDraw.Draw(img)
    if scene["kind"] == "promo":
        draw_promo_frame(draw, scene)
    elif scene["kind"] == "novela":
        draw_novela_frame(draw, scene)
    else:
        draw_jornal_frame(draw, scene, block_idx, block_total)
    img.save(out_png)


def run_quiet(cmd: list[str]) -> None:
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def main() -> None:
    MEDIA_DIR.mkdir(parents=True, exist_ok=True)
    BROADCASTER_DIR.mkdir(parents=True, exist_ok=True)
    if TMP_DIR.exists():
        shutil.rmtree(TMP_DIR)
    TMP_DIR.mkdir(parents=True, exist_ok=True)

    manifest = []
    cue_records = []
    for scene in SCENES:
        for c in scene["cues"]:
            n = len(cue_records) + 1
            wav_path = TMP_DIR / f"cue_{n:03d}.wav"
            voice, rate, pitch = VOICES[c["speaker"]]
            manifest.append({"wav": str(wav_path), "text": c["say"], "voice": voice, "rate": rate, "pitch": pitch})
            cue_records.append({"id": f"cue-{n:03d}", "scene": scene, "speaker": c["speaker"], "text": c["text"], "wav": wav_path})

    manifest_path = TMP_DIR / "tts_manifest.json"
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"[1/4] Gerando {len(manifest)} falas em pt-BR...")
    subprocess.run(
        ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(TTS_SCRIPT), "-ManifestPath", str(manifest_path)],
        check=True,
    )

    print("[2/4] Calculando horários e desenhando as telas...")
    rate0 = None
    cursor = 0.0
    ttml_cues = []
    timings = {s["id"]: {"start": None, "end": 0.0, "cues": []} for s in SCENES}
    audio_lines = []
    for rec in cue_records:
        with wave.open(str(rec["wav"]), "rb") as wf:
            fmt = (wf.getframerate(), wf.getnchannels(), wf.getsampwidth())
            dur = wf.getnframes() / float(wf.getframerate())
        rate0 = rate0 or fmt
        assert fmt == rate0, f"Formato de áudio diferente em {rec['wav']}: {fmt} != {rate0}"
        begin, end = cursor, cursor + dur
        cursor = end + GAP
        sid = rec["scene"]["id"]
        ttml_cues.append({"id": rec["id"], "sceneId": sid, "speaker": rec["speaker"], "begin": begin, "end": end, "text": rec["text"]})
        st = timings[sid]
        if st["start"] is None:
            st["start"] = begin
        st["end"] = end + GAP
        st["cues"].append(rec["text"])
        audio_lines.append(f"file '{rec['wav'].as_posix()}'")
        audio_lines.append(f"file '{(TMP_DIR / 'silence.wav').as_posix()}'")

    run_quiet(["ffmpeg", "-y", "-f", "lavfi", "-i", f"anullsrc=r={rate0[0]}:cl=mono", "-t", str(GAP), "-c:a", "pcm_s16le", str(TMP_DIR / "silence.wav")])

    video_lines = []
    for idx, scene in enumerate(SCENES):
        siblings = [s for s in SCENES if s["program"] == scene["program"]]
        png = TMP_DIR / f"scene_{idx + 1:02d}.png"
        draw_scene_frame(scene, siblings.index(scene) + 1, len(siblings), png)
        st = timings[scene["id"]]
        video_lines.append(f"file '{png.as_posix()}'")
        video_lines.append(f"duration {st['end'] - st['start']:.4f}")
    # Regra do concat demuxer do ffmpeg: repetir o último arquivo sem duration
    video_lines.append(f"file '{(TMP_DIR / f'scene_{len(SCENES):02d}.png').as_posix()}'")

    (TMP_DIR / "audio_concat.txt").write_text("\n".join(audio_lines), encoding="utf-8")
    (TMP_DIR / "video_concat.txt").write_text("\n".join(video_lines), encoding="utf-8")

    print("[3/4] Codificando MP4 H.264 + AAC...")
    run_quiet([
        "ffmpeg", "-y",
        "-f", "concat", "-safe", "0", "-i", str(TMP_DIR / "video_concat.txt"),
        "-f", "concat", "-safe", "0", "-i", str(TMP_DIR / "audio_concat.txt"),
        "-vf", f"fps={FPS},format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
        "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-movflags", "+faststart", "-shortest",
        str(MEDIA_DIR / "jornal_sintonia.mp4"),
    ])

    print("[4/4] Gravando legendas TTML e scenes.json...")
    speakers = list(dict.fromkeys(c["speaker"] for c in ttml_cues))
    agent_id = {name: f"agent{i + 1}" for i, name in enumerate(speakers)}
    ttml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<tt xml:lang="pt-BR" xmlns="http://www.w3.org/ns/ttml" xmlns:ttp="http://www.w3.org/ns/ttml#parameter" xmlns:tts="http://www.w3.org/ns/ttml#styling" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" xmlns:sintonia="urn:rede-sintonia:ttml:ext:1" ttp:profile="http://www.w3.org/ns/ttml/profile/imsc1/text" ttp:timeBase="media">',
        "  <head>",
        "    <metadata>",
        "      <ttm:title>Rede Sintonia 3.0 — Sinal ao vivo</ttm:title>",
        *[f'      <ttm:agent xml:id="{agent_id[n]}" type="person"><ttm:name type="alias">{escape(n)}</ttm:name></ttm:agent>' for n in speakers],
        "    </metadata>",
        "    <styling>",
        '      <style xml:id="sDefault" tts:fontFamily="proportionalSansSerif" tts:fontSize="100%" tts:textAlign="center" tts:color="#FFFFFF" tts:backgroundColor="#000000CC"/>',
        "    </styling>",
        "    <layout>",
        '      <region xml:id="rBottom" tts:origin="10% 78%" tts:extent="80% 18%" tts:displayAlign="after"/>',
        "    </layout>",
        "  </head>",
        '  <body region="rBottom" style="sDefault">',
        "    <div>",
    ]
    for c in ttml_cues:
        ttml.append(
            f'      <p xml:id="{c["id"]}" begin="{format_ttml_time(c["begin"])}" end="{format_ttml_time(c["end"])}" '
            f'ttm:agent="{agent_id[c["speaker"]]}" ttm:role="dialog" sintonia:scene="{c["sceneId"]}">{escape(c["text"])}</p>'
        )
    ttml.extend(["    </div>", "  </body>", "</tt>", ""])
    (MEDIA_DIR / "jornal_sintonia.ttml").write_text("\n".join(ttml), encoding="utf-8")

    payload = {
        "serviceId": "urn:dtvplus:rede-sintonia:10.1",
        "programId": JORNAL[0],
        "programTitle": JORNAL[1],
        "channel": "Rede Sintonia DTV+ 10.1",
        "totalDurationSec": round(cursor, 2),
        "scenes": [],
    }
    for scene in SCENES:
        st = timings[scene["id"]]
        payload["scenes"].append({
            "id": scene["id"],
            "programId": scene["program"][0],
            "programTitle": scene["program"][1],
            "chapter": scene["chapter"],
            "badge": scene["badge"],
            "title": scene["title"],
            "location": scene["location"],
            "startSec": round(st["start"], 2),
            "endSec": round(st["end"], 2),
            "visualDescription": scene["visualDescription"],
            "transcriptSummary": " ".join(st["cues"]),
            "entities": scene["entities"],
            "relatedContentIds": scene["relatedContentIds"],
        })
    (BROADCASTER_DIR / "scenes.json").write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    shutil.rmtree(TMP_DIR, ignore_errors=True)
    print(f"Concluído! Duração total: {cursor:.2f}s | Falas: {len(ttml_cues)}")
    for s in payload["scenes"]:
        print(f"  {s['startSec']:7.2f}s  {s['programId']:22s} {s['chapter']}")


if __name__ == "__main__":
    main()
