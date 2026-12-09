"""Gera os logos do OpenDesk em PNG e os SVGs-invólucro que o portal espera.

Uso: python -I scripts/gerar-logos.py . (fontes Segoe UI do Windows)
- client/public/logo-opendesk-dashboard.svg  (colorido, fundo claro)
- client/public/logo-opendesk.svg            (branco, fundo escuro)
- server/assets/logosEmail.ts                (os mesmos PNGs em base64, para e-mail)
"""
import base64, io, re, sys
from PIL import Image, ImageDraw, ImageFont

root = sys.argv[1]
H = 260                      # altura final (px)
BLUE = (29, 111, 216, 255)   # #1D6FD8 (favicon)
DARK = (15, 23, 42, 255)     # slate-900
WHITE = (255, 255, 255, 255)
F_SB = "C:/Windows/Fonts/seguisb.ttf"
F_BL = "C:/Windows/Fonts/seguibl.ttf"


def render(icon, open_c, desk_c):
    s = 4  # supersampling
    h = H * s
    f1 = ImageFont.truetype(F_SB, int(h * 0.56))
    f2 = ImageFont.truetype(F_BL, int(h * 0.56))
    tmp = ImageDraw.Draw(Image.new("RGBA", (10, 10)))
    w_open = tmp.textlength("Open", font=f1)
    w_desk = tmp.textlength("Desk", font=f2)
    icon_sz = int(h * 0.62)
    pad = int(h * 0.08)
    gap = int(h * 0.22)
    W = int(pad + icon_sz + gap + w_open + w_desk + pad)
    img = Image.new("RGBA", (W, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    y0 = (h - icon_sz) // 2
    d.rounded_rectangle([pad, y0, pad + icon_sz, y0 + icon_sz], radius=int(icon_sz * 0.28),
                        outline=icon, width=int(icon_sz * 0.13))
    c = (pad + icon_sz / 2, h / 2)
    r = icon_sz * 0.16
    d.ellipse([c[0] - r, c[1] - r, c[0] + r, c[1] + r], fill=icon)
    x = pad + icon_sz + gap
    asc, desc = f1.getmetrics()
    ty = (h - (asc + desc)) // 2 - int(h * 0.02)
    d.text((x, ty), "Open", font=f1, fill=open_c)
    d.text((x + w_open, ty), "Desk", font=f2, fill=desk_c)
    img = img.resize((W // s, H), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, "PNG", optimize=True)
    return buf.getvalue(), img.size


def svg(png, size, label="OpenDesk"):
    w, h = size
    b64 = base64.b64encode(png).decode()
    return (f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" '
            f'viewBox="0 0 {w} {h}" role="img" aria-label="{label}">\n'
            f'  <image width="{w}" height="{h}" xlink:href="data:image/png;base64,{b64}"/>\n</svg>\n')


cor, size_c = render(BLUE, DARK, BLUE)
bra, size_b = render(WHITE, WHITE, WHITE)
open(f"{root}/client/public/logo-opendesk-dashboard.svg", "w", newline="\n").write(svg(cor, size_c))
open(f"{root}/client/public/logo-opendesk.svg", "w", newline="\n").write(svg(bra, size_b))

p = f"{root}/server/assets/logosEmail.ts"
s = open(p, encoding="utf-8").read()


def put(s, name, png, size):
    s = re.sub(rf'(export const {name} =\n\s*)"[A-Za-z0-9+/=]+"', lambda m: m.group(1) + '"' + base64.b64encode(png).decode() + '"', s)
    return s


s = put(s, "LOGO_EMAIL_COLORIDO", cor, size_c)
s = put(s, "LOGO_EMAIL_BRANCO", bra, size_b)
s = re.sub(r"cabeçalho CLARO\. \d+x\d+, [\d.]+ KB", f"cabeçalho CLARO. {size_c[0]}x{size_c[1]}, {len(cor)/1024:.1f} KB", s)
s = re.sub(r"cabeçalho ESCURO\. \d+x\d+, [\d.]+ KB", f"cabeçalho ESCURO. {size_b[0]}x{size_b[1]}, {len(bra)/1024:.1f} KB", s)
s = re.sub(r"LOGO_EMAIL_PROPORCAO = [\d.]+", f"LOGO_EMAIL_PROPORCAO = {size_c[0]/size_c[1]:.4f}", s)
s = s.replace("Os três SVGs da marca são apenas um invólucro", "Os SVGs da marca são apenas um invólucro")
s = s.replace("extraia o base64 do `xlink:href` dos SVGs em", "rode `scripts/gerar-logos.py` ou extraia o base64 do `xlink:href` dos SVGs em")
open(p, "w", encoding="utf-8", newline="\n").write(s)
print("logos:", size_c, len(cor), size_b, len(bra))
