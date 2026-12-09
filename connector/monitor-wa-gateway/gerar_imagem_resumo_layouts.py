"""
gerar_imagem_resumo_layouts.py — Imagem do RESUMO DO DIA de um aviso de recebimento
(Indicadores → Pedidos por Layout), em formato STORY (1080×1920) para ler no celular.

Modelo B (escolha do negócio, nov/2026): no topo o total do dia de todos os layouts do aviso (pedidos,
valor aceito e o anel do índice de corte); embaixo UMA LINHA POR LAYOUT, do maior para o menor, com os
selos de SC e RS, o valor e a barra aceito × corte; no fim o total do dia. Faixa vermelha no topo quando
o corte do dia passou do limite da tela ("Atenção").

Desenha a partir do payload JSON montado no portal (regra pura em shared/avisoRecebimento.ts →
PayloadResumoDia). Enviada pelo gateway (connector/monitor-wa-gateway/index.mjs) quando a categoria é
'resumo_layouts'. Só DESENHA: todo texto já vem formatado do portal — nenhuma regra aqui.

USO:
  python3 gerar_imagem_resumo_layouts.py <payload.json> <output.png>

Requer Pillow (pip install pillow / apt install python3-pil), como o resumo do Monitor.
"""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

# ── Cores (as mesmas da imagem do aviso de recebimento) ───────────────────────
FUNDO = (241, 245, 249)
CARD = (255, 255, 255)
BLOCO = (248, 250, 252)
BORDA = (226, 232, 240)
BORDA_FORTE = (148, 163, 184)
TX_ESC = (15, 23, 42)
TX_CINZA = (100, 116, 139)
TX_APAGADO = (148, 163, 184)
ACEITO = (91, 91, 214)
CORTE = (225, 29, 72)
CORTE_TX = (190, 18, 60)
ALERTA_FUNDO = (254, 226, 226)
ALERTA_TX = (153, 27, 27)
SELO = {
    "SC": ((219, 234, 254), (30, 64, 175)),
    "RS": ((237, 233, 254), (91, 33, 182)),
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


W, H = 1080, 1920
MARGEM = 44
PAD = 52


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


def _direita(draw, x1, y, txt, font, cor):
    draw.text((x1 - _largura(draw, txt, font), y), txt, font=font, fill=cor)


def _barra(d, x0, y, x1, altura, pct_aceito):
    d.rounded_rectangle([x0, y, x1, y + altura], radius=altura // 2, fill=CORTE)
    meio = x0 + (x1 - x0) * max(0, min(100, pct_aceito)) / 100
    if meio - x0 >= altura:
        d.rounded_rectangle([x0, y, meio, y + altura], radius=altura // 2, fill=ACEITO)
    elif meio > x0:
        d.rectangle([x0, y, meio, y + altura], fill=ACEITO)


def _anel(img, cx, cy, raio, espessura, pct, texto):
    """Anel do índice de corte, desenhado em 4× e reduzido (bordas sem serrilhado)."""
    k = 4
    lado = (raio * 2 + 8) * k
    camada = Image.new("RGBA", (lado, lado), (0, 0, 0, 0))
    d = ImageDraw.Draw(camada)
    caixa = [4 * k, 4 * k, lado - 4 * k, lado - 4 * k]
    d.ellipse(caixa, outline=ACEITO, width=espessura * k)
    if pct > 0:
        d.arc(caixa, start=-90, end=-90 + 360 * min(pct, 100) / 100, fill=CORTE, width=espessura * k)
    camada = camada.resize((raio * 2 + 8, raio * 2 + 8), Image.LANCZOS)
    img.paste(camada, (int(cx - raio - 4), int(cy - raio - 4)), camada)
    d = ImageDraw.Draw(img)
    f1, f2 = _b(44), _r(24)
    d.text((cx - _largura(d, texto, f1) / 2, cy - 34), texto, font=f1, fill=CORTE_TX)
    rot = "corte do dia"
    d.text((cx - _largura(d, rot, f2) / 2, cy + 12), rot, font=f2, fill=TX_CINZA)


# ── Tamanhos de letra FIXOS (nov/2026, mesmo conceito do aviso de recebimento) ──
# O story chega ao celular reduzido a ~1/3. Antes as linhas inteiras encolhiam para caber (fator ~0,6
# com 6 linhas + SC/RS + total) e a letra pequena chegava a ~16 px. Agora a LETRA não encolhe: o que
# se ajusta para caber é o espaçamento (`s`).
F_NOME = 34        # nome do layout
F_PEDIDOS = 30     # "665 pedidos"
F_SELO = 26        # selos "SC 561" / "RS 104"
F_VALOR = 34       # valor aceito da linha
F_CORTE = 28       # "35,1% corte"
BARRA = 16
H_NOME = F_NOME + 8
H_MEIO = F_SELO + 16           # selos (pílula) e valor
H_BARRA = F_CORTE + 4          # barra + % de corte, na mesma faixa


def _linha(d, x0, y, x1, altura, s, l):
    """Uma linha de layout. `s` escala só o ESPAÇAMENTO — a letra é fixa."""
    def z(v):
        return int(round(v * s))

    apagado = bool(l.get("semPedido"))
    d.rounded_rectangle([x0, y, x1, y + altura], radius=22, fill=BLOCO, outline=BORDA, width=2)
    ix, ix1 = x0 + 28, x1 - 28
    yy = y + 8 + z(12)

    # Nome + pedidos
    pedidos = str(l.get("pedidos", ""))
    fp = _b(F_PEDIDOS)
    pw = _largura(d, pedidos, fp)
    fn = _b(F_NOME)
    d.text((ix, yy), _truncar(d, str(l.get("layout", "")), fn, ix1 - ix - pw - 24), font=fn, fill=TX_APAGADO if apagado else TX_ESC)
    _direita(d, ix1, yy + (F_NOME - F_PEDIDOS) // 2, pedidos, fp, TX_APAGADO if apagado else TX_ESC)
    yy += H_NOME + z(6)
    if apagado:
        return

    # Selos de SC e RS com a contagem do dia + valor aceito (o destaque da linha)
    sx = ix
    fs = _b(F_SELO)
    for selo in l.get("selos") or []:
        fundo, tx = SELO.get(selo.get("uf"), ((241, 245, 249), TX_ESC))
        txt = str(selo.get("texto", ""))
        w = _largura(d, txt, fs) + 24
        d.rounded_rectangle([sx, yy, sx + w, yy + H_MEIO], radius=10, fill=fundo)
        d.text((sx + 12, yy + 6), txt, font=fs, fill=tx)
        sx += w + 12
    _direita(d, ix1, yy + (H_MEIO - F_VALOR) // 2 - 2, str(l.get("valor", "")), _b(F_VALOR), TX_ESC)
    yy += H_MEIO + z(8)

    # Barra aceito × corte, com o % de corte à direita
    fc = _b(F_CORTE)
    _barra(d, ix, yy + (H_BARRA - BARRA) // 2, ix1 - _largura(d, "100% corte", fc) - 24, BARRA, float(l.get("pctAceito", 100)))
    _direita(d, ix1, yy, str(l.get("corteTexto", "")), fc, CORTE_TX if l.get("corteAlto") else TX_CINZA)


def _altura_linha(l, s=1.0):
    if l.get("semPedido"):
        return int(round(H_NOME + 16 + (12 + 12) * s))
    return int(round(H_NOME + H_MEIO + H_BARRA + 16 + (12 + 6 + 8 + 12) * s))


ALTURA_ESTADO = 166


def _quadro_estado(d, x0, y, x1, e):
    """Total do dia de um estado: selo, pedidos, valor aceito, % de corte e a barra."""
    d.rounded_rectangle([x0, y, x1, y + ALTURA_ESTADO], radius=24, fill=CARD, outline=BORDA_FORTE, width=2)
    ix, ix1 = x0 + 22, x1 - 22
    uf = str(e.get("uf", ""))
    fundo, tx = SELO.get(uf, ((241, 245, 249), TX_ESC))
    fs = _b(30)
    w = _largura(d, uf, fs) + 28
    d.rounded_rectangle([ix, y + 16, ix + w, y + 62], radius=10, fill=fundo)
    d.text((ix + 14, y + 22), uf, font=fs, fill=tx)
    fp = _b(30)
    _direita(d, ix1, y + 22, _truncar(d, str(e.get("pedidos", "")), fp, ix1 - ix - w - 16), fp, TX_ESC)
    corte = str(e.get("corteTexto", ""))
    fc = _b(26)
    fv = _b(34)
    d.text((ix, y + 76), _truncar(d, str(e.get("valor", "")), fv, ix1 - ix - _largura(d, corte, fc) - 14), font=fv, fill=TX_ESC)
    _direita(d, ix1, y + 82, corte, fc, CORTE_TX if e.get("corteAlto") else TX_CINZA)
    _barra(d, ix, y + 130, ix1, 18, float(e.get("pctAceito", 100)))


def render(p, saida):
    img = Image.new("RGB", (W, H), FUNDO)
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = MARGEM, MARGEM, W - MARGEM, H - MARGEM
    d.rounded_rectangle([x0, y0, x1, y1], radius=40, fill=CARD, outline=BORDA, width=2)
    cx, cx1 = x0 + PAD, x1 - PAD
    y = y0 + 40

    alerta = p.get("alerta")
    if alerta:
        d.rounded_rectangle([cx, y, cx1, y + 80], radius=20, fill=ALERTA_FUNDO)
        d.ellipse([cx + 24, y + 22, cx + 60, y + 58], fill=CORTE)
        d.text((cx + 36, y + 20), "!", font=_b(32), fill=(255, 255, 255))
        d.text((cx + 80, y + 18), _truncar(d, str(alerta), _b(34), cx1 - cx - 110), font=_b(34), fill=ALERTA_TX)
        y += 96

    # Cabeçalho: título + data (em negrito e grande, como no aviso de recebimento)
    data = str(p.get("data", ""))
    fd = _b(44)
    dw = _largura(d, data, fd)
    d.text((cx, y), _truncar(d, str(p.get("titulo", "")), _b(54), cx1 - cx - dw - 30), font=_b(54), fill=TX_ESC)
    _direita(d, cx1, y + 8, data, fd, TX_ESC)
    y += 80

    # Topo: total do dia de todos os layouts + anel do corte
    raio = 108
    d.text((cx, y), str(p.get("rotulo", "")), font=_r(34), fill=TX_CINZA)
    # O número de pedidos continua sob o rótulo, menor; o valor aceito embaixo é o destaque, no maior
    # tamanho que cabe antes do anel (o valor varia de 6 a 10 caracteres conforme o dia).
    d.text((cx, y + 42), str(p.get("totalQtd", "")), font=_b(60), fill=TX_ESC)
    # "aceito" vai menor, ao lado, para não roubar a largura do número.
    valor = str(p.get("totalValor", ""))
    sufixo = ""
    if valor.endswith(" aceito"):
        valor, sufixo = valor[: -len(" aceito")], "aceito"
    fs = _r(32)
    limite = cx1 - 2 * raio - 30 - cx - (_largura(d, sufixo, fs) + 12 if sufixo else 0)
    tam = 78
    while tam > 40 and _largura(d, valor, _b(tam)) > limite:
        tam -= 2
    d.text((cx, y + 112), valor, font=_b(tam), fill=TX_ESC)
    if sufixo:
        d.text((cx + _largura(d, valor, _b(tam)) + 12, y + 112 + tam - 34), sufixo, font=fs, fill=TX_CINZA)
    _anel(img, cx1 - raio, y + 104, raio, 30, float(p.get("corte", 0)), str(p.get("corteTexto", "")))
    d = ImageDraw.Draw(img)
    y += 222

    # Linhas por layout: o ESPAÇAMENTO cresce para ocupar a altura (até 2×) ou aperta (até 0,3×).
    linhas = p.get("linhas") or []
    estados = p.get("estados") or []
    rodape = y1 - PAD - 36
    altura_total = 166
    gap = 10
    # Quadros de SC e RS lado a lado, acima do total (payload antigo, sem `estados`, não os tem).
    altura_estados = ALTURA_ESTADO + gap if estados else 0
    disponivel = rodape - 36 - y - altura_estados - altura_total - gap * len(linhas)
    fixo = sum(_altura_linha(l, 0) for l in linhas)
    variavel = (sum(_altura_linha(l, 1) for l in linhas) - fixo) or 1
    s = max(0.3, min(2.0, (disponivel - fixo) / variavel))
    for l in linhas:
        alt = _altura_linha(l, s)
        _linha(d, cx, y, cx1, alt, s, l)
        y += alt + gap

    # Um quadro por estado (SC | RS), lado a lado; o total abaixo é a soma dos dois.
    if estados:
        largura = (cx1 - cx - gap) / len(estados)
        for i, e in enumerate(estados):
            ex = cx + i * (largura + gap)
            _quadro_estado(d, ex, y, ex + largura, e)
        y += ALTURA_ESTADO + gap

    # Total do dia
    t = p.get("total") or {}
    d.rounded_rectangle([cx, y, cx1, y + altura_total], radius=24, fill=CARD, outline=BORDA_FORTE, width=3)
    ix, ix1 = cx + 28, cx1 - 28
    d.text((ix, y + 20), "Total do dia", font=_b(40), fill=TX_ESC)
    _direita(d, ix1, y + 24, str(t.get("pedidos", "")), _b(34), TX_ESC)
    d.text((ix, y + 72), str(t.get("valor", "")), font=_b(42), fill=TX_ESC)
    _direita(d, ix1, y + 80, str(t.get("cortadoValor", "")), _r(30), TX_CINZA)
    _barra(d, ix, y + 128, ix1, 22, float(t.get("pctAceito", 100)))

    # Rodapé
    d.line([cx, rodape - 16, cx1, rodape - 16], fill=BORDA, width=2)
    d.text((cx, rodape), "OpenDesk · Pedidos por Layout", font=_r(28), fill=TX_CINZA)
    _direita(d, cx1, rodape, f"gerado {p.get('geradoEm', '')}", _r(28), TX_CINZA)

    img.save(saida)


def main():
    if len(sys.argv) < 3:
        print("uso: python3 gerar_imagem_resumo_layouts.py <payload.json> <output.png>", file=sys.stderr)
        sys.exit(2)
    with open(sys.argv[1], "r", encoding="utf-8") as f:
        payload = json.load(f)
    render(payload, sys.argv[2])


if __name__ == "__main__":
    main()
