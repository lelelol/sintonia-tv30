import json
import os
import shutil
import subprocess
import wave
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
CATALOG_PATH = ROOT / "data" / "broadcaster" / "catalog.json"
VOD_DIR = ROOT / "data" / "media" / "vod"
TMP_DIR = ROOT / "scripts" / "_tmp_vods"
TTS_SCRIPT = ROOT / "scripts" / "tts_batch.ps1"

WIDTH = 1280
HEIGHT = 720
FPS = 25

NAVY = (14, 22, 38)
NAVY_CARD = (24, 35, 56)
NAVY_BORDER = (38, 53, 82)
TEAL = (60, 224, 190)
ORANGE = (250, 130, 49)
OFF_WHITE = (245, 242, 235)
MUTED = (168, 182, 206)

NARRATIONS = {
    "cat-horizonte-minas": "Você está assistindo ao resumo especial de Horizonte de Minas sob demanda. No capítulo desta noite, Clara encontra os documentos originais da ferrovia e enfrenta Henrique na fazenda.",
    "cat-raizes-serra": "Documentário Raízes da Serra, com narração de Marina Vasconcelos. Uma viagem pelas cidades históricas e comunidades tradicionais da Serra da Mantiqueira, na Rede Sintonia.",
    "cat-estrada-ferro": "Cine Nacional apresenta: Estrada de Ferro. Com Marina Vasconcelos e Caio Junqueira Filho, a história da ferrovia que conectou a Zona da Mata mineira ao litoral.",
    "cat-energia-solar": "Especial Energia Limpa na Rede Sintonia. Entenda como o Projeto de Lei quatrocentos e dezoito, do senador Carlos Mendes, facilita o financiamento de energia solar residencial.",
    "cat-especial-tv30": "Por dentro da TV três ponto zero. Veja como o padrão brasileiro ABNT NBR vinte e cinco mil seiscentos e oito conecta a televisão ao celular em tempo real com inteligência artificial.",
    "cat-classico-mineiro": "Melhores momentos do Clássico Mineiro no Mineirão. Vitória do Atlético Mineiro por dois a um sobre o Cruzeiro, com gols de Lucas Rocha, Mateus Silva e Rafael Costa.",
    "cat-debate-brasil": "Debate Brasil três ponto zero. Senador Carlos Mendes e ministra Helena Duarte discutem transição energética, microgeração solar e infraestrutura digital.",
    "cat-mesa-redonda": "Mesa Redonda Mineira, pós-jogo na Rede Sintonia. Análise tática da vitória no Mineirão e os próximos desafios para a semifinal da Copa do Brasil.",
}


def load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    candidates = (
        ["C:/Windows/Fonts/segoeuib.ttf", "C:/Windows/Fonts/arialbd.ttf"]
        if bold
        else ["C:/Windows/Fonts/segoeui.ttf", "C:/Windows/Fonts/arial.ttf"]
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


def draw_vod_frame(item: dict, out_png: Path) -> None:
    img = Image.new("RGB", (WIDTH, HEIGHT), NAVY)
    draw = ImageDraw.Draw(img)

    f_small_b = load_font(20, bold=True)
    f_med_b = load_font(28, bold=True)
    f_title = load_font(46, bold=True)
    f_body = load_font(26, bold=False)

    accent = ORANGE if item["type"] in ("FILME", "ESPORTE", "DEBATE") else TEAL

    for x in range(0, WIDTH, 80):
        draw.line([(x, 0), (x, HEIGHT)], fill=(20, 31, 52), width=1)
    for y in range(0, HEIGHT, 80):
        draw.line([(0, y), (WIDTH, y)], fill=(20, 31, 52), width=1)

    draw.rectangle([(0, 0), (WIDTH, 78)], fill=(10, 16, 29))
    draw.rounded_rectangle([(42, 18), (340, 58)], radius=8, fill=accent)
    draw.text((60, 25), f"VOD · DEEP LINK · {item['type']}", font=f_small_b, fill=NAVY)
    draw.text((370, 24), "REDE SINTONIA SOB DEMANDA", font=f_med_b, fill=OFF_WHITE)

    draw.rounded_rectangle([(60, 120), (1220, 565)], radius=22, fill=NAVY_CARD, outline=accent, width=2)

    title_lines = wrap_text(draw, item["title"], f_title, 1060)
    y = 165
    for line in title_lines[:2]:
        draw.text((100, y), line, font=f_title, fill=OFF_WHITE)
        y += 60

    y += 18
    syn_lines = wrap_text(draw, item["synopsis"], f_body, 1060)
    for line in syn_lines[:4]:
        draw.text((100, y), line, font=f_body, fill=MUTED)
        y += 38

    cast_str = "Elenco / Participação: " + ", ".join(item.get("cast", []))
    draw.text((100, 465), cast_str, font=f_small_b, fill=TEAL)
    draw.text((100, 505), f"Deep Link: {item['deepLink']}   ·   Duração completa: {item['duration']}", font=f_small_b, fill=ORANGE)

    draw.rectangle([(0, 620), (WIDTH, HEIGHT)], fill=(10, 16, 29))
    draw.text(
        (60, 654),
        "Reprodução real acionada pelo App Sintonia via Persistent Media Player · Clique em Voltar ao Ao Vivo para retornar ao Canal 10.1",
        font=f_small_b,
        fill=MUTED,
    )

    img.save(out_png)


def main() -> None:
    VOD_DIR.mkdir(parents=True, exist_ok=True)
    if TMP_DIR.exists():
        shutil.rmtree(TMP_DIR)
    TMP_DIR.mkdir(parents=True, exist_ok=True)

    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    items = catalog["items"]

    manifest = []
    for item in items:
        wav_path = TMP_DIR / f"{item['id']}.wav"
        text = NARRATIONS.get(item["id"], f"{item['title']}. {item['synopsis']}")
        manifest.append({"wav": str(wav_path), "text": text})

    manifest_path = TMP_DIR / "vod_tts.json"
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"[1/3] Gerando {len(manifest)} narrações VOD em pt-BR...")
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

    print("[2/3] Renderizando capas e codificando os 8 MP4s...")
    for item in items:
        vid_id = item["id"]
        wav_path = TMP_DIR / f"{vid_id}.wav"
        png_path = TMP_DIR / f"{vid_id}.png"
        out_mp4 = VOD_DIR / f"{vid_id}.mp4"

        draw_vod_frame(item, png_path)
        with wave.open(str(wav_path), "rb") as wf:
            dur = wf.getnframes() / float(wf.getframerate())

        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-loop",
                "1",
                "-i",
                str(png_path),
                "-i",
                str(wav_path),
                "-t",
                f"{dur + 0.4:.2f}",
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
        item["mediaUrl"] = f"/media/vod/{vid_id}.mp4"

    print("[3/3] Atualizando catalog.json com mediaUrl...")
    CATALOG_PATH.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    shutil.rmtree(TMP_DIR, ignore_errors=True)
    print(f"Concluído! {len(items)} vídeos VOD MP4 gerados em {VOD_DIR}")


if __name__ == "__main__":
    main()
