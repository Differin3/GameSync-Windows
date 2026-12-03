"""Генерация иконки приложения (PNG + ICO) без внешних ассетов."""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "apps" / "desktop" / "assets"
ASSETS.mkdir(parents=True, exist_ok=True)

SIZE = 512
image = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
draw = ImageDraw.Draw(image)

# Фон: тёмный скруглённый квадрат с синей рамкой
draw.rounded_rectangle((12, 12, SIZE - 12, SIZE - 12), radius=110, fill=(13, 17, 23, 255))
draw.rounded_rectangle(
    (12, 12, SIZE - 12, SIZE - 12), radius=110, outline=(26, 159, 255, 255), width=14
)

# Диск
draw.ellipse((96, 96, SIZE - 96, SIZE - 96), fill=(18, 44, 66, 255))

font = None
for candidate in (
    r"C:\Windows\Fonts\segoeuib.ttf",
    r"C:\Windows\Fonts\arialbd.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
):
    try:
        font = ImageFont.truetype(candidate, 210)
        break
    except OSError:
        continue
if font is None:
    font = ImageFont.load_default()

text = "GS"
bbox = draw.textbbox((0, 0), text, font=font)
width = bbox[2] - bbox[0]
height = bbox[3] - bbox[1]
draw.text(
    ((SIZE - width) / 2 - bbox[0], (SIZE - height) / 2 - bbox[1]),
    text,
    font=font,
    fill=(102, 192, 244, 255),
)

png = ASSETS / "icon.png"
image.save(png)
image.save(
    ASSETS / "icon.ico",
    sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
)
print(png)
print(ASSETS / "icon.ico")
