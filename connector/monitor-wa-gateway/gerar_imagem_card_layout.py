"""
gerar_imagem_card_layout.py — Imagem do CARD de um layout de integração "recebido pelo cliente"
(Indicadores → Layouts Integração).

Desenha, a partir do payload JSON montado no portal (regra pura em shared/layoutsRecebimento.ts →
PayloadCardRecebido), uma imagem no formato STORY (1080×1920, nov/2026): no topo, em verde, o visto e
a HORA do recebimento bem grande, com o dia e o cliente; embaixo o card do layout — nome, prioridade,
selo da situação, quantos arquivos o cliente buscou e os horários. Enviada pelo gateway
(connector/monitor-wa-gateway/index.mjs) quando a categoria da mensagem é 'card_layout'.

Só DESENHA: todo texto (datas, intervalo, situação) já vem formatado do portal — nenhuma regra aqui.

USO:
  python3 gerar_imagem_card_layout.py <payload.json> <output.png>

Requer Pillow (pip install pillow / apt install python3-pil), como o resumo do Monitor.
"""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

# ── Cores (as do card na tela: Tailwind emerald/orange/red/slate) ─────────────
COR_SITUACAO = {
    "verde": ((16, 185, 129), (236, 253, 245), (4, 120, 87)),      # faixa, fundo do selo, texto
    "laranja": ((249, 115, 22), (255, 247, 237), (194, 65, 12)),
    "vermelho": ((239, 68, 68), (254, 242, 242), (185, 28, 28)),
    "cinza": ((148, 163, 184), (248, 250, 252), (71, 85, 105)),
}
FUNDO = (241, 245, 249)
CARD = (255, 255, 255)
CARD_CRITICA = (255, 247, 237)  # orange-50: card de prioridade crítica, como na tela
BORDA = (226, 232, 240)
TX_ESC = (15, 23, 42)
TX_CINZA = (100, 116, 139)
VERDE = (16, 185, 129)
CRITICA = (220, 38, 38)


def _font(wn, ln, sz):
    for p in [f"C:/Windows/Fonts/{wn}", f"/usr/share/fonts/truetype/liberation/{ln}"]:
        if os.path.exists(p):
            return ImageFont.truetype(p, sz)
    return ImageFont.load_default()


def _b(sz):
    return _font("arialbd.ttf", "LiberationSans-Bold.ttf", sz)


def _r(sz):
    return _font("arial.ttf", "LiberationSans-Regular.ttf", sz)


# Formato STORY (nov/2026, escolha do negócio): 1080×1920, 9:16 — o tamanho do story do Instagram e do
# status do WhatsApp. Antes era um card horizontal de 760×470.
W, H = 1080, 1920
MARGEM = 44
PAD = 66
TOPO = 900  # fim da faixa verde de cima
BRANCO = (255, 255, 255)
VERDE_CLARO = (209, 250, 229)


def _largura(draw, txt, font):
    try:
        return draw.textlength(txt, font=font)
    except Exception:
        return font.getbbox(txt)[2]


def _truncar(draw, txt, font, maximo):
    if _largura(draw, txt, font) <= maximo:
        return txt
    while txt and _largura(draw, txt + "…", font) > maximo:
        txt = txt[:-1]
    return txt + "…"


def _check(draw, cx, cy, r, cor, espessura=5):
    """Visto desenhado com linhas (o ✓ não existe em todas as fontes)."""
    draw.line([(cx - r * 0.55, cy + r * 0.02), (cx - r * 0.15, cy + r * 0.42), (cx + r * 0.6, cy - r * 0.4)], fill=cor, width=espessura, joint="curve")


def _centro(d, cy, txt, font, cor):
    d.text(((W - _largura(d, txt, font)) / 2, cy), txt, font=font, fill=cor)


def _hora_e_dia(p):
    """Payload antigo (portal ainda sem `recebidoHora`) cai no `recebidoEm` "dd/mm/aaaa hh:mm"."""
    hora, dia = str(p.get("recebidoHora") or ""), str(p.get("recebidoDia") or "")
    if not hora:
        partes = str(p.get("recebidoEm", "")).split(" ")
        dia, hora = (partes[0], partes[1]) if len(partes) == 2 else ("", partes[0] if partes else "")
    return hora, dia


def render(p, saida):
    faixa, selo_fundo, selo_tx = COR_SITUACAO.get(p.get("cor"), COR_SITUACAO["cinza"])
    critica = bool(p.get("critica"))

    img = Image.new("RGB", (W, H), FUNDO)
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = MARGEM, MARGEM, W - MARGEM, H - MARGEM
    d.rounded_rectangle([x0, y0, x1, y1], radius=40, fill=CARD_CRITICA if critica else CARD, outline=BORDA, width=3)

    # ── Topo verde: o que importa primeiro — chegou, e a que horas ──
    d.rounded_rectangle([x0, y0, x1, TOPO], radius=40, fill=VERDE)
    d.rectangle([x0, TOPO - 40, x1, TOPO], fill=VERDE)
    cx0 = W // 2
    d.ellipse([cx0 - 90, y0 + 106, cx0 + 90, y0 + 286], fill=BRANCO)
    _check(d, cx0, y0 + 196, 66, VERDE, 20)
    _centro(d, y0 + 336, "RECEBIDO", _b(56), BRANCO)
    hora, dia = _hora_e_dia(p)
    # A hora no maior tamanho que cabe (vem "08:22", mas "—" ou texto maior não podem estourar).
    tam = 220
    while tam > 80 and _largura(d, hora, _b(tam)) > W - 2 * (MARGEM + PAD):
        tam -= 10
    _centro(d, y0 + 416 + (220 - tam) // 2, hora, _b(tam), BRANCO)
    sub = " · ".join(t for t in [dia, str(p.get("recebidoPor", ""))] if t)
    _centro(d, y0 + 690, _truncar(d, sub, _r(40), W - 2 * (MARGEM + PAD)), _r(40), VERDE_CLARO)

    # ── Corpo: o card do layout ──
    cx, cxe = x0 + PAD, x1 - PAD
    y = TOPO + 76
    d.text((cx, y), _truncar(d, str(p.get("nome", "")), _b(72), cxe - cx), font=_b(72), fill=TX_ESC)
    y += 104
    prio = str(p.get("prioridade", "")).upper()
    fp = _b(30)
    pw = _largura(d, prio, fp) + 32
    if critica:
        d.rounded_rectangle([cx, y, cx + pw, y + 50], radius=8, fill=CRITICA)
        d.text((cx + 16, y + 10), prio, font=fp, fill=BRANCO)
    else:
        d.rounded_rectangle([cx, y, cx + pw, y + 50], radius=8, fill=(248, 250, 252), outline=BORDA, width=2)
        d.text((cx + 16, y + 10), prio, font=fp, fill=TX_CINZA)
    # Selo da situação do layout (Normal / Em risco / Atrasada), na cor dela.
    rotulo = str(p.get("situacao", ""))
    fs = _b(32)
    sw = _largura(d, rotulo, fs) + 80
    d.rounded_rectangle([cxe - sw, y - 4, cxe, y + 58], radius=31, fill=selo_fundo, outline=faixa, width=3)
    d.ellipse([cxe - sw + 24, y + 18, cxe - sw + 42, y + 36], fill=faixa)
    d.text((cxe - sw + 54, y + 9), rotulo, font=fs, fill=selo_tx)

    y += 130
    n = int(p.get("arquivos") or 0)
    d.text((cx, y), f"{n} arquivo{'s' if n != 1 else ''} buscado{'s' if n != 1 else ''} pelo cliente", font=_r(40), fill=TX_CINZA)

    y += 110
    for rot, val, cor in [
        ("Última execução", str(p.get("ultima", "")), TX_ESC),
        ("Próxima", str(p.get("proxima", "")), selo_tx),
        ("Intervalo", str(p.get("intervalo", "")), TX_ESC),
    ]:
        d.text((cx, y), rot, font=_r(40), fill=TX_CINZA)
        d.text((cxe - _largura(d, val, _b(40)), y), val, font=_b(40), fill=cor)
        y += 88

    # Rodapé
    ry = y1 - PAD - 30
    d.line([cx, ry - 24, cxe, ry - 24], fill=BORDA, width=3)
    d.text((cx, ry), "OpenDesk · Layouts Integração", font=_r(28), fill=TX_CINZA)
    gerado = f"gerado {p.get('geradoEm', '')}"
    d.text((cxe - _largura(d, gerado, _r(28)), ry), gerado, font=_r(28), fill=TX_CINZA)

    img.save(saida)


def main():
    if len(sys.argv) < 3:
        print("uso: python3 gerar_imagem_card_layout.py <payload.json> <output.png>", file=sys.stderr)
        sys.exit(2)
    with open(sys.argv[1], "r", encoding="utf-8") as f:
        payload = json.load(f)
    render(payload, sys.argv[2])


if __name__ == "__main__":
    main()
