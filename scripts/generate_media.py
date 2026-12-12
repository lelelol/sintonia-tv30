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

# Paleta fiel aos slides do Seminário 2
NAVY = (14, 22, 38)
NAVY_CARD = (24, 35, 56)
NAVY_BORDER = (38, 53, 82)
TEAL = (60, 224, 190)
ORANGE = (250, 130, 49)
OFF_WHITE = (245, 242, 235)
MUTED = (168, 182, 206)

SCENES = [
    {
        "id": "cena-01",
        "chapter": "Bloco 1 · Política & Energia",
        "title": "PL 418/2026 incentiva energia solar residencial em Minas Gerais",
        "location": "Brasília / Belo Horizonte",
        "accent": TEAL,
        "badge": "POLÍTICA",
        "visualDescription": "Estúdio do Jornal Sintonia 3.0 com gráfico de geração solar distribuída e destaque para o Projeto de Lei 418/2026.",
        "entities": ["Carlos Mendes", "Helena Duarte", "PL 418/2026", "Minas Gerais", "energia solar"],
        "relatedContentIds": ["cat-energia-solar", "cat-debate-brasil"],
        "cues": [
            {
                "speaker": "Âncora",
                "text": "Boa noite! Começa agora o Jornal Sintonia três ponto zero, edição da noite, com transmissão híbrida DTV Mais.",
            },
            {
                "speaker": "Âncora",
                "text": "Em Brasília, o senador Carlos Mendes apresentou o Projeto de Lei quatrocentos e dezoito de dois mil e vinte e seis, que amplia o crédito para energia solar residencial em Minas Gerais.",
            },
            {
                "speaker": "Repórter",
                "text": "A ministra de Energia, Helena Duarte, afirmou que o ministério conclui na próxima semana o estudo técnico sobre o impacto da microgeração na rede elétrica estadual.",
            },
        ],
    },
    {
        "id": "cena-02",
        "chapter": "Bloco 2 · Tecnologia & TV 3.0",
        "title": "Expansão da TV 3.0 (DTV+) chega a testes em Minas Gerais",
        "location": "Belo Horizonte / Juiz de Fora",
        "accent": ORANGE,
        "badge": "TECNOLOGIA",
        "visualDescription": "Infográfico da arquitetura TV 3.0 mostrando receptor conectado ao celular via companion device e camada de acessibilidade.",
        "entities": ["TV 3.0", "DTV+", "ABNT NBR 25608", "Minas Gerais", "companion devices", "segunda tela"],
        "relatedContentIds": ["cat-especial-tv30", "cat-debate-brasil"],
        "cues": [
            {
                "speaker": "Âncora",
                "text": "Na tecnologia, após a estreia em Brasília, Rio e São Paulo, a TV três ponto zero, conhecida como DTV Mais, inicia testes de interatividade em Minas Gerais.",
            },
            {
                "speaker": "Repórter",
                "text": "O padrão brasileiro definido na norma ABNT NBR vinte e cinco mil seiscentos e oito permite que o celular atue como segunda tela sincronizada à televisão.",
            },
            {
                "speaker": "Repórter",
                "text": "Com isso, recursos de acessibilidade, resumos sob demanda e consultas ao catálogo da emissora chegam diretamente ao smartphone de cada espectador.",
            },
        ],
    },
    {
        "id": "cena-03",
        "chapter": "Bloco 3 · Cultura & Dramaturgia",
        "title": "Marina Vasconcelos comenta reta final de Horizonte de Minas",
        "location": "Estúdios Rede Sintonia",
        "accent": TEAL,
        "badge": "CULTURA",
        "visualDescription": "Entrevista com a atriz Marina Vasconcelos no estúdio, com cartaz da novela Horizonte de Minas às 21h e do documentário Raízes da Serra.",
        "entities": ["Marina Vasconcelos", "Horizonte de Minas", "Raízes da Serra", "novela", "21h00"],
        "relatedContentIds": ["cat-horizonte-minas", "cat-raizes-serra", "cat-estrada-ferro"],
        "cues": [
            {
                "speaker": "Âncora",
                "text": "Na cultura, a atriz Marina Vasconcelos conversou com nossa equipe sobre o capítulo decisivo da novela Horizonte de Minas, que vai ao ar logo depois do jornal, às vinte e uma horas.",
            },
            {
                "speaker": "Repórter",
                "text": "Marina interpreta a engenheira Clara na trama das nove e também assina a narração do documentário Raízes da Serra, já disponível no catálogo sob demanda da Rede Sintonia.",
            },
        ],
    },
    {
        "id": "cena-04",
        "chapter": "Bloco 4 · Esportes",
        "title": "Atlético-MG vence o Cruzeiro por 2 a 1 no Mineirão",
        "location": "Belo Horizonte · Mineirão",
        "accent": ORANGE,
        "badge": "ESPORTES",
        "visualDescription": "Placar de estúdio do Clássico Mineiro no Mineirão: Atlético-MG 2 x 1 Cruzeiro, com nomes dos autores dos gols.",
        "entities": ["Atlético-MG", "Cruzeiro", "Mineirão", "Lucas Rocha", "Mateus Silva", "Rafael Costa", "Copa do Brasil"],
        "relatedContentIds": ["cat-classico-mineiro", "cat-mesa-redonda"],
        "cues": [
            {
                "speaker": "Âncora",
                "text": "No esporte, clássico movimentado no Mineirão pelo Campeonato Brasileiro: o Atlético Mineiro venceu o Cruzeiro por dois a um diante de cinquenta e quatro mil torcedores.",
            },
            {
                "speaker": "Repórter",
                "text": "Lucas Rocha abriu o placar aos dezoito minutos e Mateus Silva ampliou no segundo tempo. Rafael Costa descontou para o Cruzeiro antes da semifinal da Copa do Brasil.",
            },
        ],
    },
    {
        "id": "cena-05",
        "chapter": "Bloco 5 · Previsão do Tempo & Grade",
        "title": "Frente fria no Sudeste e programação noturna da Rede Sintonia",
        "location": "Juiz de Fora / Zona da Mata",
        "accent": TEAL,
        "badge": "TEMPO & GRADE",
        "visualDescription": "Mapa térmico da Zona da Mata com Juiz de Fora marcando 17°C a 25°C e grade noturna: 21h00 Horizonte de Minas e 22h15 Cine Nacional.",
        "entities": ["Juiz de Fora", "Sudeste", "17°C", "25°C", "Horizonte de Minas", "Estrada de Ferro", "22h15"],
        "relatedContentIds": ["cat-horizonte-minas", "cat-estrada-ferro"],
        "cues": [
            {
                "speaker": "Âncora",
                "text": "Na previsão do tempo, uma frente fria avança pelo Sudeste. Em Juiz de Fora, a sexta-feira terá mínima de dezessete graus, máxima de vinte e cinco e pancadas de chuva à tarde.",
            },
            {
                "speaker": "Âncora",
                "text": "Agradecemos a sua sintonia! Fique agora com o capítulo inédito de Horizonte de Minas às vinte e uma horas e, às vinte e duas e quinze, o filme Estrada de Ferro no Cine Nacional.",
            },
        ],
    },
]


def load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    candidates = (
        [
            "C:/Windows/Fonts/segoeuib.ttf",
            "C:/Windows/Fonts/arialbd.ttf",
            "C:/Windows/Fonts/calibrib.ttf",
        ]
        if bold
        else [
            "C:/Windows/Fonts/segoeui.ttf",
            "C:/Windows/Fonts/arial.ttf",
            "C:/Windows/Fonts/calibri.ttf",
        ]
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


def draw_scene_frame(scene: dict, scene_idx: int, total_scenes: int, out_png: Path) -> None:
    img = Image.new("RGB", (WIDTH, HEIGHT), NAVY)
    draw = ImageDraw.Draw(img)

    f_small_b = load_font(20, bold=True)
    f_small = load_font(20, bold=False)
    f_med_b = load_font(26, bold=True)
    f_title = load_font(44, bold=True)
    f_body = load_font(26, bold=False)
    f_ticker = load_font(21, bold=True)

    accent = scene["accent"]

    # Grade decorativa sutil no fundo
    for x in range(0, WIDTH, 80):
        draw.line([(x, 0), (x, HEIGHT)], fill=(20, 31, 52), width=1)
    for y in range(0, HEIGHT, 80):
        draw.line([(0, y), (WIDTH, y)], fill=(20, 31, 52), width=1)

    # Barra superior da emissora
    draw.rectangle([(0, 0), (WIDTH, 76)], fill=(10, 16, 29))
    draw.line([(0, 76), (WIDTH, 76)], fill=NAVY_BORDER, width=2)

    # Selo AO VIVO
    draw.rounded_rectangle([(40, 18), (225, 58)], radius=8, fill=(185, 38, 45))
    draw.ellipse([(54, 31), (68, 45)], fill=(255, 255, 255))
    draw.text((78, 25), "AO VIVO · DTV+", font=f_small_b, fill=(255, 255, 255))

    # Marca da emissora
    draw.text((250, 24), "REDE SINTONIA 3.0", font=f_med_b, fill=OFF_WHITE)
    draw.text((925, 25), f"CANAL 10.1 · BLOCO {scene_idx + 1}/{total_scenes}", font=f_small_b, fill=TEAL)

    # Painel central esquerdo (conteúdo jornalístico)
    draw.rounded_rectangle([(48, 108), (820, 540)], radius=20, fill=NAVY_CARD, outline=NAVY_BORDER, width=2)
    draw.rectangle([(48, 108), (820, 114)], fill=accent)

    # Badge de categoria
    draw.rounded_rectangle([(80, 140), (275, 178)], radius=8, fill=accent)
    draw.text((98, 147), scene["badge"], font=f_small_b, fill=NAVY)
    draw.text((295, 147), scene["location"].upper(), font=f_small_b, fill=MUTED)

    # Título principal
    title_lines = wrap_text(draw, scene["title"], f_title, 690)
    y_cursor = 205
    for line in title_lines[:3]:
        draw.text((80, y_cursor), line, font=f_title, fill=OFF_WHITE)
        y_cursor += 56

    # Descrição visual / apoio
    desc_lines = wrap_text(draw, scene["visualDescription"], f_body, 690)
    y_cursor += 18
    for line in desc_lines[:3]:
        draw.text((80, y_cursor), line, font=f_body, fill=MUTED)
        y_cursor += 36

    # Painel lateral direito (estúdio + tags TV 3.0)
    draw.rounded_rectangle([(848, 108), (1232, 540)], radius=20, fill=NAVY_CARD, outline=NAVY_BORDER, width=2)
    draw.text((878, 136), "SINALIZAÇÃO DTV+", font=f_small_b, fill=TEAL)
    draw.line([(878, 172), (1200, 172)], fill=NAVY_BORDER, width=2)

    draw.text((878, 192), "Programa:", font=f_small, fill=MUTED)
    draw.text((878, 218), "Jornal Sintonia 3.0", font=f_med_b, fill=OFF_WHITE)

    draw.text((878, 266), "Entidades na cena:", font=f_small, fill=MUTED)
    tag_y = 298
    for ent in scene["entities"][:4]:
        draw.rounded_rectangle([(878, tag_y), (1198, tag_y + 38)], radius=8, fill=(14, 22, 38), outline=accent, width=1)
        draw.text((894, tag_y + 7), ent, font=f_small_b, fill=OFF_WHITE)
        tag_y += 48

    # Lower third (tarja inferior)
    draw.rectangle([(0, 566), (WIDTH, 650)], fill=(18, 28, 48))
    draw.rectangle([(0, 566), (14, 650)], fill=accent)
    draw.text((38, 576), "JORNAL SINTONIA 3.0 · EDIÇÃO DA NOITE", font=f_small_b, fill=accent)
    draw.text((38, 606), scene["chapter"] + " — Legendas TTML e metadados ativos na segunda tela", font=f_med_b, fill=OFF_WHITE)

    # Barra de rodapé (ticker)
    draw.rectangle([(0, 650), (WIDTH, HEIGHT)], fill=(10, 16, 29))
    draw.text(
        (38, 672),
        "REDE SINTONIA · 21h00 Horizonte de Minas · 22h15 Cine Nacional: Estrada de Ferro · App Sintonia pareado via NBR 25608",
        font=f_ticker,
        fill=MUTED,
    )

    img.save(out_png)


def main() -> None:
    MEDIA_DIR.mkdir(parents=True, exist_ok=True)
    BROADCASTER_DIR.mkdir(parents=True, exist_ok=True)
    if TMP_DIR.exists():
        shutil.rmtree(TMP_DIR)
    TMP_DIR.mkdir(parents=True, exist_ok=True)

    manifest = []
    cue_records = []
    cue_counter = 0

    for scene_idx, scene in enumerate(SCENES):
        for cue in scene["cues"]:
            cue_counter += 1
            wav_path = TMP_DIR / f"cue_{cue_counter:03d}.wav"
            manifest.append({"wav": str(wav_path), "text": cue["text"]})
            cue_records.append(
                {
                    "id": f"cue-{cue_counter:03d}",
                    "scene_idx": scene_idx,
                    "scene_id": scene["id"],
                    "speaker": cue["speaker"],
                    "text": cue["text"],
                    "wav": wav_path,
                }
            )

    manifest_path = TMP_DIR / "tts_manifest.json"
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"[1/4] Gerando {len(manifest)} faixas de narração em pt-BR...")
    subprocess.run(
        [
            "powershell",
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            str(TTS_SCRIPT),
            "-ManifestPath",
            str(manifest_path),
        ],
        check=True,
    )

    # Medir durações reais dos WAVs e montar timelines exatas
    print("[2/4] Calculando timestamps exatos e renderizando painéis...")
    cursor = 0.0
    gap = 0.35
    ttml_cues = []
    scene_timings = {s["id"]: {"start": None, "end": 0.0, "cues": []} for s in SCENES}
    concat_audio_lines = []
    concat_video_lines = []

    silence_wav = TMP_DIR / "silence.wav"
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "anullsrc=r=22050:cl=mono",
            "-t",
            str(gap),
            str(silence_wav),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    for rec in cue_records:
        with wave.open(str(rec["wav"]), "rb") as wf:
            frames = wf.getnframes()
            rate = wf.getframerate()
            dur = frames / float(rate)

        begin_t = cursor
        end_t = cursor + dur
        cursor = end_t + gap

        ttml_cues.append(
            {
                "id": rec["id"],
                "sceneId": rec["scene_id"],
                "speaker": rec["speaker"],
                "begin": begin_t,
                "end": end_t,
                "text": rec["text"],
            }
        )

        st = scene_timings[rec["scene_id"]]
        if st["start"] is None:
            st["start"] = begin_t
        st["end"] = end_t + gap
        st["cues"].append(rec["text"])

        concat_audio_lines.append(f"file '{rec['wav'].as_posix()}'")
        concat_audio_lines.append(f"file '{silence_wav.as_posix()}'")

    # Gerar um frame PNG por cena com duração exata da soma das falas + pausas
    for idx, scene in enumerate(SCENES):
        png_path = TMP_DIR / f"scene_{idx+1:02d}.png"
        draw_scene_frame(scene, idx, len(SCENES), png_path)
        st = scene_timings[scene["id"]]
        scene_dur = st["end"] - st["start"]
        concat_video_lines.append(f"file '{png_path.as_posix()}'")
        concat_video_lines.append(f"duration {scene_dur:.4f}")

    # Regra do concat demuxer do ffmpeg: repetir último arquivo sem duration
    last_png = TMP_DIR / f"scene_{len(SCENES):02d}.png"
    concat_video_lines.append(f"file '{last_png.as_posix()}'")

    audio_list_path = TMP_DIR / "audio_concat.txt"
    video_list_path = TMP_DIR / "video_concat.txt"
    audio_list_path.write_text("\n".join(concat_audio_lines), encoding="utf-8")
    video_list_path.write_text("\n".join(concat_video_lines), encoding="utf-8")

    out_mp4 = MEDIA_DIR / "jornal_sintonia.mp4"
    print("[3/4] Codificando MP4 H.264 + AAC com ffmpeg...")
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(video_list_path),
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(audio_list_path),
            "-vf",
            f"fps={FPS},format=yuv420p",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "23",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
            "-shortest",
            str(out_mp4),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    # Emitir TTML oficial W3C
    print("[4/4] Gravando TTML sincronizado e scenes.json...")
    agent_map = {"Âncora": "ancora", "Repórter": "reporter"}
    ttml_lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<tt xml:lang="pt-BR" xmlns="http://www.w3.org/ns/ttml" xmlns:ttp="http://www.w3.org/ns/ttml#parameter" xmlns:tts="http://www.w3.org/ns/ttml#styling" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" xmlns:sintonia="urn:rede-sintonia:ttml:ext:1" ttp:profile="http://www.w3.org/ns/ttml/profile/imsc1/text" ttp:timeBase="media">',
        "  <head>",
        "    <metadata>",
        "      <ttm:title>Jornal Sintonia 3.0 — Edição da Noite</ttm:title>",
        '      <ttm:agent xml:id="ancora" type="person"><ttm:name type="alias">Âncora</ttm:name></ttm:agent>',
        '      <ttm:agent xml:id="reporter" type="person"><ttm:name type="alias">Repórter</ttm:name></ttm:agent>',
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
        b = format_ttml_time(c["begin"])
        e = format_ttml_time(c["end"])
        agent_id = agent_map.get(c["speaker"], "ancora")
        ttml_lines.append(
            f'      <p xml:id="{c["id"]}" begin="{b}" end="{e}" ttm:agent="{agent_id}" ttm:role="dialog" sintonia:scene="{c["sceneId"]}">{escape(c["text"])}</p>'
        )
    ttml_lines.extend(["    </div>", "  </body>", "</tt>", ""])

    out_ttml = MEDIA_DIR / "jornal_sintonia.ttml"
    out_ttml.write_text("\n".join(ttml_lines), encoding="utf-8")

    scenes_payload = {
        "serviceId": "urn:dtvplus:rede-sintonia:10.1",
        "programId": "prog-jornal-sintonia",
        "programTitle": "Jornal Sintonia 3.0 — Edição da Noite",
        "channel": "Rede Sintonia DTV+ 10.1",
        "totalDurationSec": round(cursor, 2),
        "scenes": [],
    }
    for scene in SCENES:
        st = scene_timings[scene["id"]]
        scenes_payload["scenes"].append(
            {
                "id": scene["id"],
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
            }
        )

    out_scenes = BROADCASTER_DIR / "scenes.json"
    out_scenes.write_text(json.dumps(scenes_payload, ensure_ascii=False, indent=2), encoding="utf-8")

    shutil.rmtree(TMP_DIR, ignore_errors=True)
    print(f"Concluído! Duração total: {cursor:.2f}s | Cues TTML: {len(ttml_cues)}")


if __name__ == "__main__":
    main()
