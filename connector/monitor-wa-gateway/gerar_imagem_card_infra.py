"""
gerar_imagem_card_infra.py — Imagem do ALERTA do Monitoramento de infraestrutura
(Administração → Monitoramento → Avisos por WhatsApp).

Desenha, a partir do payload JSON montado no portal (regra pura em shared/infraestruturaAviso.ts →
PayloadAlertaInfra), uma imagem no formato STORY (1080×1920, nov/2026): no topo, em vermelho, quantos
itens caíram (ou, só com retornos, em verde, quantos voltaram); embaixo um card por item — rosa com
borda vermelha para o que está FORA, verde para o que VOLTOU —, com o ícone do tipo (antena, link,
serviço), o selo do estado e "Fora desde … · há …". Enviada pelo gateway
(connector/monitor-wa-gateway/index.mjs) quando a categoria da mensagem é 'card_infra'.

Só DESENHA: todo texto (datas, durações, rótulos) já vem formatado do portal — nenhuma regra aqui.

USO:
  python3 gerar_imagem_card_infra.py <payload.json> <output.png>

Requer Pillow (pip install pillow / apt install python3-pil), como o resumo do Monitor.
"""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

# ── Cores (marca + Tailwind rose/emerald/slate, as mesmas da tela) ─────────────
FUNDO = (255, 255, 255)
TX_ESC = (27, 37, 80)         # #1B2550
TX_CINZA = (100, 116, 139)
BORDA = (226, 232, 240)
ESTILO = {
    # fundo do card, borda, faixa/ícone, texto do detalhe, fundo do selo, texto do selo
    "fora": ((255, 241, 242), (244, 63, 94), (225, 29, 72), (190, 18, 60), (244, 63, 94), (255, 255, 255)),
    "voltou": ((236, 253, 245), (110, 231, 183), (16, 185, 129), (4, 120, 87), (209, 250, 229), (4, 120, 87)),
}


def _font(wn, ln, sz):
    for p in [f"C:/Windows/Fonts/{wn}", f"/usr/share/fonts/truetype/liberation/{ln}"]:
        if os.path.exists(p):
            return ImageFont.truetype(p, sz)
    return ImageFont.load_default()


def _b(sz):
    return _font("arialbd.ttf", "LiberationSans-Bold.ttf", sz)


def _r(sz):
    return _font("arial.ttf", "LiberationSans-Regular.ttf", sz)


# Formato STORY (nov/2026, escolha do negócio): 1080×1920, 9:16 — como o aviso de recebimento.
# Antes: 820 de largura e altura crescendo com o número de itens.
W, H = 1080, 1920
MARGEM = 44
PAD = 56
TOPO = 640  # fim da faixa do destaque
VERMELHO = (225, 29, 72)
VERDE = (16, 185, 129)
SUB_TOM = {"fora": (254, 205, 211), "voltou": (209, 250, 229)}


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


def _icone(d, tipo, cx, cy, cor, apagado):
    """Ícones desenhados com linhas (independem de fonte): antena, link e servidor."""
    if tipo == "antena":
        for i, r in enumerate((12, 22, 32)):
            c = cor if not apagado else tuple(int(v * 0.35 + 255 * 0.65) for v in cor)
            d.arc([cx - r, cy - r + 12, cx + r, cy + r + 12], 225, 315, fill=c, width=5)
        d.ellipse([cx - 5, cy + 7, cx + 5, cy + 17], fill=cor)
    elif tipo == "link":
        x0, x1 = cx - 26, cx + 26
        if apagado:
            d.line([x0, cy, cx - 8, cy], fill=cor, width=5)
            d.line([cx + 8, cy, x1, cy], fill=cor, width=5)
        else:
            d.line([x0, cy, x1, cy], fill=cor, width=5)
        for x in (x0, x1):
            d.ellipse([x - 8, cy - 8, x + 8, cy + 8], fill=cor)
    else:
        for i in range(2):
            y = cy - 20 + i * 22
            d.rounded_rectangle([cx - 24, y, cx + 24, y + 17], radius=4, outline=cor, width=4)
            d.ellipse([cx + 10, y + 6, cx + 16, y + 12], fill=cor)


def _centro(d, y, txt, font, cor):
    d.text(((W - _largura(d, txt, font)) / 2, y), txt, font=font, fill=cor)


def _destaque(p, itens):
    """Topo vindo do portal; payload antigo (gateway novo, portal ainda não) é contado aqui."""
    dz = p.get("destaque")
    if dz:
        return dz
    fora = sum(1 for i in itens if i.get("estado") == "fora")
    voltou = len(itens) - fora
    if fora:
        return {"tom": "fora", "qtd": str(fora), "rotulo": "item fora do ar" if fora == 1 else "itens fora do ar",
                "sub": f"Aviso: {p.get('aviso', '')}"}
    return {"tom": "voltou", "qtd": str(voltou), "rotulo": "item voltou a funcionar" if voltou == 1 else "itens voltaram a funcionar",
            "sub": f"Aviso: {p.get('aviso', '')}"}


def _alerta(d, cx, cy, r, cor):
    """Ponto de exclamação num círculo branco (desenhado — não depende de fonte)."""
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 255, 255))
    d.rounded_rectangle([cx - r * 0.12, cy - r * 0.6, cx + r * 0.12, cy + r * 0.25], radius=int(r * 0.1), fill=cor)
    d.ellipse([cx - r * 0.14, cy + r * 0.38, cx + r * 0.14, cy + r * 0.66], fill=cor)


def _visto(d, cx, cy, r, cor):
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 255, 255))
    d.line([(cx - r * 0.45, cy + r * 0.02), (cx - r * 0.12, cy + r * 0.35), (cx + r * 0.48, cy - r * 0.32)],
           fill=cor, width=int(r * 0.22), joint="curve")


def render(p, saida):
    itens = p.get("itens") or []
    restantes = int(p.get("restantes") or 0)
    img = Image.new("RGB", (W, H), (241, 245, 249))
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = MARGEM, MARGEM, W - MARGEM, H - MARGEM
    d.rounded_rectangle([x0, y0, x1, y1], radius=40, fill=FUNDO, outline=BORDA, width=3)

    # ── Topo: quantos caíram (vermelho) ou, só com retornos, quantos voltaram (verde) ──
    dz = _destaque(p, itens)
    cor = VERMELHO if dz.get("tom") == "fora" else VERDE
    d.rounded_rectangle([x0, y0, x1, TOPO], radius=40, fill=cor)
    d.rectangle([x0, TOPO - 40, x1, TOPO], fill=cor)
    (_alerta if dz.get("tom") == "fora" else _visto)(d, W // 2, y0 + 156, 80, cor)
    qtd = str(dz.get("qtd", ""))
    _centro(d, y0 + 250, qtd, _b(200), (255, 255, 255))
    _centro(d, y0 + 462, _truncar(d, str(dz.get("rotulo", "")), _b(52), W - 2 * (MARGEM + PAD)), _b(52), (255, 255, 255))
    _centro(d, y0 + 526, _truncar(d, str(dz.get("sub", "")), _r(36), W - 2 * (MARGEM + PAD)), _r(36),
            SUB_TOM.get(dz.get("tom"), (255, 255, 255)))

    # ── Cards: no tamanho cheio quando cabem; com muitos itens, o card fica COMPACTO (sem a linha do
    #    equipamento) em vez de encolher a letra — 8 cards encolhidos ficavam ilegíveis no celular. ──
    cx0, cx1 = x0 + PAD, x1 - PAD
    rodape = y1 - PAD - 30
    n = max(1, len(itens))
    y = TOPO + 56
    gap = 22 if n <= 5 else 14
    disponivel = rodape - 50 - y - (60 if restantes else 0) - gap * (n - 1)
    compacto = disponivel / n < 190
    h = 190 if not compacto else int(min(140, disponivel / n))

    for it in itens:
        fundo, borda, faixa, tx_det, selo_fundo, selo_tx = ESTILO.get(it.get("estado"), ESTILO["fora"])
        fora = it.get("estado") == "fora"
        d.rounded_rectangle([cx0, y, cx1, y + h], radius=22, fill=fundo, outline=borda, width=4 if fora else 3)
        _icone(d, it.get("tipo"), cx0 + 70, y + h // 2 - 6, faixa, fora)
        tx = cx0 + 140
        selo = str(it.get("selo", ""))
        fs = _b(24 if compacto else 26)
        sw = _largura(d, selo, fs) + 36
        sx1 = cx1 - 22
        sy = y + (h // 2 - 42 if compacto else 24)
        d.rounded_rectangle([sx1 - sw, sy, sx1, sy + 42], radius=21, fill=selo_fundo)
        d.text((sx1 - sw + 18, sy + 8), selo, font=fs, fill=selo_tx)
        fn = _b(36 if compacto else 42)
        detalhe = str(it.get("detalhe", "")) + ("  ·  ainda fora" if it.get("repeticao") else "")
        if compacto:
            topo = y + (h - 86) // 2
            d.text((tx, topo), _truncar(d, str(it.get("nome", "")), fn, sx1 - sw - tx - 16), font=fn, fill=TX_ESC)
            d.text((tx, topo + 50), _truncar(d, detalhe, _b(28), cx1 - tx - 24), font=_b(28), fill=tx_det)
        else:
            d.text((tx, y + 26), _truncar(d, str(it.get("nome", "")), fn, sx1 - sw - tx - 16), font=fn, fill=TX_ESC)
            d.text((tx, y + 82), _truncar(d, str(it.get("onde", "")), _r(28), cx1 - tx - 24), font=_r(28), fill=TX_CINZA)
            d.text((tx, y + 128), _truncar(d, detalhe, _b(30), cx1 - tx - 24), font=_b(30), fill=tx_det)
        y += h + gap

    if restantes:
        d.text((cx0, y + 4), f"e mais {restantes}", font=_b(34), fill=TX_CINZA)

    # Rodapé
    d.line([cx0, rodape - 24, cx1, rodape - 24], fill=BORDA, width=3)
    d.text((cx0, rodape), "OpenDesk · Administração → Monitoramento", font=_r(28), fill=TX_CINZA)
    gerado = f"gerado {p.get('geradoEm', '')}"
    d.text((cx1 - _largura(d, gerado, _r(28)), rodape), gerado, font=_r(28), fill=TX_CINZA)

    img.save(saida)


def main():
    if len(sys.argv) < 3:
        print("uso: python3 gerar_imagem_card_infra.py <payload.json> <output.png>", file=sys.stderr)
        sys.exit(2)
    with open(sys.argv[1], "r", encoding="utf-8") as f:
        payload = json.load(f)
    render(payload, sys.argv[2])


if __name__ == "__main__":
    main()
