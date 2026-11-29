"""Иконка FGRuxion: чёрная коса на белом фоне, надпись и рога на F и n.

Версия 2: коса рисуется как сплошная плетёная лента (ромбы с наклоном налево-вправо),
а не три синусоиды — раньше жгуты сливались в брусок. Рога привязаны к верхушкам
букв по их реальным bbox. Рисуется в 4x и уменьшается Ланцошем.
"""
from __future__ import annotations

import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
OUT = HERE / "icon"
SUP = 4
S = 1024 * SUP
WHITE = (255, 255, 255, 255)
BLACK = (8, 8, 8, 255)
FONT_BLACK = r"C:\Windows\Fonts\ariblk.ttf"


def horn(draw: ImageDraw.ImageDraw, base_x: float, base_y: float, size: float, direction: int) -> None:
    """Демонический рог: две плавные дуги, широкая пятка, острый загнутый кончик."""
    steps = 64
    spine: list[tuple[float, float, float]] = []
    for i in range(steps + 1):
        t = i / steps
        # S-изгиб: сначала почти вертикально, к кончику уводит наружу
        bend = size * 0.34 * (t ** 2.4)
        x = base_x + direction * bend
        y = base_y - size * 1.05 * t + size * 0.09 * math.sin(t * math.pi)
        thick = size * 0.26 * (1 - t) ** 0.66 * (1 + 0.55 * math.exp(-((t - 0.45) ** 2) / 0.02))
        spine.append((x, y, thick))
    left: list[tuple[float, float]] = []
    right: list[tuple[float, float]] = []
    for idx, (x, y, thick) in enumerate(spine):
        nx, ny = (0.0, 0.0)
        if 0 < idx < len(spine) - 1:
            dx = spine[idx + 1][0] - spine[idx - 1][0]
            dy = spine[idx + 1][1] - spine[idx - 1][1]
            ln = math.hypot(dx, dy) or 1.0
            nx, ny = -dy / ln, dx / ln
        left.append((x + nx * thick, y + ny * thick))
        right.append((x - nx * thick, y - ny * thick))
    draw.polygon(left + right[::-1], fill=BLACK)


def scythe(draw: ImageDraw.ImageDraw, x0: float, x1: float, base: float, rise: float, band: float, spike: float) -> None:
    """Длинное полукруглое лезвие и шипы по спинке.

    x0..x1 — горизонтальный размах, base — горизонт лезвия, rise — насколько
    спинка выгибается вверх, band — толщина полосы лезвия, spike — длина игл.
    """
    inner = band * 0.34
    # тело лезвия: между двумя дугами (спинка и лезвие)
    back: list[tuple[float, float]] = []
    edge: list[tuple[float, float]] = []
    steps = 220
    for i in range(steps + 1):
        t = i / steps
        x = x0 + (x1 - x0) * t
        # полукруг: sin-дуга, чуть приплюснутая справа — кончик загибается вниз
        arc = math.sin(math.pi * (t ** 0.94))
        y_back = base - rise * arc
        y_edge = y_back + band * (0.35 + 0.65 * arc)
        # у краёв лезвие сходится в остриё
        taper = min(1.0, (t / 0.10), ((1 - t) / 0.10)) if t < 0.10 or t > 0.90 else 1.0
        y_edge = y_back + (y_edge - y_back) * (0.15 + 0.85 * taper)
        back.append((x, y_back))
        edge.append((x, y_edge + inner * 0.0))
    draw.polygon(back + edge[::-1], fill=BLACK)

    # шипы по спинке: торчат наружу, растут к середине дуги
    n = 9
    for i in range(n):
        t = (i + 0.5) / n
        x = x0 + (x1 - x0) * t
        arc = math.sin(math.pi * (t ** 0.94))
        y = base - rise * arc
        ln = spike * (0.45 + 0.55 * arc)
        lean = ln * 0.42
        base_w = band * 0.30
        pts = [
            (x - base_w, y + band * 0.10),
            (x + base_w, y + band * 0.10),
            (x - lean * 0.55, y - ln),
        ]
        draw.polygon(pts, fill=BLACK)


def main() -> None:
    OUT.mkdir(exist_ok=True)
    img = Image.new("RGBA", (S, S), WHITE)
    draw = ImageDraw.Draw(img)

    text = "FGRuxion"
    size = 260 * SUP
    font = ImageFont.truetype(FONT_BLACK, size)
    while draw.textlength(text, font=font) > S * 0.88 and size > 40:
        size -= 4 * SUP
        font = ImageFont.truetype(FONT_BLACK, size)
    bbox = draw.textbbox((0, 0), text, font=font)
    tw = bbox[2] - bbox[0]
    tx = (S - tw) / 2 - bbox[0]
    ty = S * 0.720 - bbox[1]

    # коса занимает верхнюю половину и чуть заходит за строку
    scythe(draw, S * 0.085, S * 0.915, S * 0.660, S * 0.430, S * 0.115, S * 0.150)
    draw.text((tx, ty), text, font=font, fill=BLACK)

    def span(ch: str, nth: int) -> tuple[float, float]:
        pre = text[:nth]
        return tx + draw.textlength(pre, font=font), tx + draw.textlength(pre + ch, font=font)

    f0, f1 = span("F", 0)
    n0, n1 = span("n", len(text) - 1)
    # верхушка буквы: у bbox[1] — верх глифа; садим рог чуть внутрь, чтобы пятка утонула в штрихе
    letters_top = ty + bbox[1] + size * 0.06
    horn(draw, (f0 + (f1 - f0) * 0.26), letters_top, size * 0.72, direction=-1)
    horn(draw, (n0 + (n1 - n0) * 0.72), letters_top, size * 0.72, direction=+1)

    big = img.resize((1024, 1024), Image.LANCZOS)
    big.save(OUT / "icon-1024.png")
    big.resize((512, 512), Image.LANCZOS).save(OUT / "icon-512.png")
    big.resize((256, 256), Image.LANCZOS).save(OUT / "icon-256.png")
    big.save(OUT / "icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    print("icon ok")


if __name__ == "__main__":
    main()
