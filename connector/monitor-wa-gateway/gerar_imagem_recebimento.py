"""
gerar_imagem_recebimento.py — Imagem do AVISO DE RECEBIMENTO de pedidos de um layout
(Indicadores → Pedidos por Layout), em formato STORY (1080×1920) para ler no celular.

Desenha, a partir do payload JSON montado no portal (regra pura em shared/avisoRecebimento.ts →
PayloadImagemRecebimento):
  - faixa vermelha no topo quando o corte do dia passou do limite da tela ("Atenção");
  - no topo, o que chegou NESTE ENVIO (o lote) e o anel do índice de corte do dia;
  - o quadro "Este envio" (nov/2026): quantidade e VALORES do lote, com a divisão SC × RS;
  - sob o título "Acumulado do dia", um bloco por estado (SC, RS) e o bloco do total.
Payload sem `envioBloco` (portal antigo, ou base de valor desconhecida) sai no desenho anterior: sem o
quadro e com o "+N neste envio" dentro dos blocos dos estados.
Enviada pelo gateway (connector/monitor-wa-gateway/index.mjs) quando a categoria é 'recebimento'.

Só DESENHA: todo texto (moeda, %, horários) já vem formatado do portal — nenhuma regra aqui.

USO:
  python3 gerar_imagem_recebimento.py <payload.json> <output.png>

Requer Pillow (pip install pillow / apt install python3-pil), como o resumo do Monitor.
"""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

# ── Cores (as da tela: aceito em índigo, corte em vermelho; selos SC azul e RS violeta) ──
FUNDO = (241, 245, 249)
CARD = (255, 255, 255)
BLOCO = (248, 250, 252)
BORDA = (226, 232, 240)
BORDA_FORTE = (148, 163, 184)
TX_ESC = (15, 23, 42)
TX_CINZA = (100, 116, 139)
ACEITO = (91, 91, 214)
CORTE = (225, 29, 72)
CORTE_TX = (190, 18, 60)
ALERTA_FUNDO = (254, 226, 226)
ALERTA_TX = (153, 27, 27)
TRILHO = (226, 232, 240)
# Quadro "Este envio": índigo claro, a cor do aceito — separa o envio do acumulado do dia.
ENVIO_FUNDO = (238, 242, 255)
ENVIO_BORDA = (199, 210, 254)
ENVIO_TX = (55, 48, 163)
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


def _anel(img, cx, cy, raio, espessura, pct, texto):
    """Anel do índice de corte: trilho índigo (aceito) com o arco vermelho do corte, desenhado em 4× e
    reduzido para as bordas não saírem serrilhadas."""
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
    # Rótulo limitado pelo vão do anel (~170 px por dentro): 26 px é o maior que não encosta nele.
    f1, f2 = _b(48), _r(26)
    d.text((cx - _largura(d, texto, f1) / 2, cy - 44), texto, font=f1, fill=CORTE_TX)
    rot = "corte do dia"
    d.text((cx - _largura(d, rot, f2) / 2, cy + 12), rot, font=f2, fill=TX_CINZA)


def _barra(d, x0, y, x1, altura, pct_aceito):
    d.rounded_rectangle([x0, y, x1, y + altura], radius=altura // 2, fill=CORTE)
    meio = x0 + (x1 - x0) * max(0, min(100, pct_aceito)) / 100
    if meio - x0 >= altura:
        d.rounded_rectangle([x0, y, meio, y + altura], radius=altura // 2, fill=ACEITO)
    elif meio > x0:
        d.rectangle([x0, y, meio, y + altura], fill=ACEITO)


# ── Tamanhos de letra FIXOS (nov/2026) ──
# O story chega ao celular reduzido a ~1/3 (1080 px viram ~390 na tela), então letra de 28 px vira um
# texto de ~9 px. Antes os blocos inteiros encolhiam para caber (fator ~0,75 com envio + SC + RS +
# Total) e a letra pequena chegava a ~20 px. Agora a LETRA não encolhe: o que se ajusta para caber é o
# espaçamento (`s`), e as letras pequenas ficaram ~60% maiores do que chegavam antes (o dobro ficou grande demais).
F_ROTULO = 40      # "SC" / "Total do dia" / "Este envio"
F_PEDIDOS = 36     # "626 pedidos"
F_VALOR = 46       # valor aceito
F_TICKET = 32      # "ticket R$ 96,33"
F_LINHA = 32       # "56,6% aceito" · "43,4% corte · R$ 28.422,83"
F_ESTADO = 32      # cartões SC/RS do quadro do envio
BARRA = 22
H_CAB = F_ROTULO + 14       # linha do cabeçalho do bloco
H_VALOR = F_VALOR + 8       # linha do valor aceito
H_LINHA = F_LINHA + 6       # linhas de texto (aceito/corte, +N neste envio)
H_CARD = 2 * F_ESTADO + 44  # cartão SC/RS do quadro do envio


def _linha_corte(b):
    """Corte e valor cortado numa linha só ("43,4% corte · R$ 28.422,83"): a palavra "cortados" do
    texto do portal sai, porque a linha já diz "corte"."""
    corte = str(b.get("corteTexto", ""))
    valor = str(b.get("cortadoValor", "")).replace(" cortados", "").strip()
    return f"{corte} · {valor}" if valor else corte


def _bloco(d, x0, y0, x1, b, altura, s=1.0, envio=False):
    """Um bloco (estado, total ou o quadro "Este envio"). `s` escala só o ESPAÇAMENTO — a letra é fixa."""
    def z(v):
        return int(round(v * s))

    total = b.get("uf") is None
    if envio:
        d.rounded_rectangle([x0, y0, x1, y0 + altura], radius=24, fill=ENVIO_FUNDO, outline=ENVIO_BORDA, width=3)
    else:
        d.rounded_rectangle([x0, y0, x1, y0 + altura], radius=24, fill=CARD if total else BLOCO,
                            outline=BORDA_FORTE if total else BORDA, width=3 if total else 2)
    cx, cx1 = x0 + 32, x1 - 32
    y = y0 + z(24)

    # Cabeçalho: selo do estado (ou "Total do dia" / "Este envio") + pedidos
    if envio or total:
        d.text((cx, y), str(b.get("rotulo", "")), font=_b(F_ROTULO), fill=ENVIO_TX if envio else TX_ESC)
    else:
        fundo, tx = SELO.get(b.get("uf"), ((241, 245, 249), TX_ESC))
        rot = str(b.get("rotulo", ""))
        f = _b(F_ROTULO - 4)
        sw = _largura(d, rot, f) + 36
        d.rounded_rectangle([cx, y - 4, cx + sw, y + F_ROTULO + 10], radius=14, fill=fundo)
        d.text((cx + 18, y + 4), rot, font=f, fill=tx)
    _direita(d, cx1, y + 4, str(b.get("pedidosDia", "")), _b(F_PEDIDOS), ENVIO_TX if envio else TX_ESC)
    y += H_CAB + z(14)

    # "+N neste envio" (desenho anterior, payload sem envioBloco).
    mais_neste_envio = b.get("envio")
    if mais_neste_envio:
        d.text((cx, y), mais_neste_envio, font=_b(F_LINHA), fill=ACEITO)
        y += H_LINHA + z(8)

    # Valor aceito · ticket
    d.text((cx, y), str(b.get("valorAceito", "")), font=_b(F_VALOR), fill=TX_ESC)
    _direita(d, cx1, y + (F_VALOR - F_TICKET) // 2 + 2, str(b.get("ticket", "")), _r(F_TICKET), TX_CINZA)
    y += H_VALOR + z(14)

    # Barra aceito × corte (por valor)
    _barra(d, cx, y, cx1, BARRA, float(b.get("pctAceito", 0)))
    y += BARRA + z(16)

    d.text((cx, y), str(b.get("aceitoTexto", "")), font=_r(F_LINHA), fill=ACEITO)
    cor = CORTE_TX if b.get("corteAlto") else TX_CINZA
    fc = _b(F_LINHA)
    _direita(d, cx1, y, _truncar(d, _linha_corte(b), fc, (cx1 - cx) * 0.68), fc, cor)
    y += H_LINHA

    # Quadro do envio: um cartão por estado — selo + pedidos na 1ª linha, valor aceito na 2ª.
    estados = (b.get("estados") or []) if envio else []
    if estados:
        y += z(18)
        gap = 16
        n = len(estados)
        larg = (cx1 - cx - gap * (n - 1)) / n
        for i, e in enumerate(estados):
            ex0 = cx + i * (larg + gap)
            d.rounded_rectangle([ex0, y, ex0 + larg, y + H_CARD], radius=16, fill=CARD)
            fundo, tx = SELO.get(e.get("uf"), ((241, 245, 249), TX_ESC))
            f = _b(F_ESTADO - 4)
            uf = str(e.get("uf", ""))
            sw = _largura(d, uf, f) + 28
            d.rounded_rectangle([ex0 + 18, y + 14, ex0 + 18 + sw, y + F_ESTADO + 24], radius=12, fill=fundo)
            d.text((ex0 + 32, y + 20), uf, font=f, fill=tx)
            fq = _b(F_ESTADO)
            qtd = str(e.get("qtd", ""))
            qtd_txt = f"{qtd} pedido" if qtd == "1" else f"{qtd} pedidos"
            d.text((ex0 + 32 + sw, y + 17), _truncar(d, qtd_txt, fq, larg - sw - 50), font=fq, fill=TX_ESC)
            fv = _r(F_ESTADO)
            d.text((ex0 + 18, y + F_ESTADO + 34), _truncar(d, str(e.get("valor", "")), fv, larg - 36), font=fv, fill=TX_ESC)


def _altura_bloco(b, s=1.0, envio=False):
    fixo = H_CAB + H_VALOR + BARRA + H_LINHA
    espaco = 24 + 14 + 14 + 16 + 26
    if b.get("envio"):
        fixo += H_LINHA
        espaco += 8
    if envio and b.get("estados"):
        fixo += H_CARD
        espaco += 18
    return int(round(fixo + espaco * s))


TITULO_DIA = 58  # altura do título "Acumulado do dia" entre o quadro do envio e os blocos


def render(p, saida):
    img = Image.new("RGB", (W, H), FUNDO)
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = MARGEM, MARGEM, W - MARGEM, H - MARGEM
    d.rounded_rectangle([x0, y0, x1, y1], radius=40, fill=CARD, outline=BORDA, width=2)
    cx, cx1 = x0 + PAD, x1 - PAD
    y = y0 + 40

    # Faixa de alerta (corte do dia acima do limite da tela)
    alerta = p.get("alerta")
    if alerta:
        d.rounded_rectangle([cx, y, cx1, y + 80], radius=20, fill=ALERTA_FUNDO)
        d.ellipse([cx + 24, y + 22, cx + 60, y + 58], fill=CORTE)
        d.text((cx + 36, y + 20), "!", font=_b(32), fill=(255, 255, 255))
        d.text((cx + 80, y + 18), _truncar(d, str(alerta), _b(34), cx1 - cx - 110), font=_b(34), fill=ALERTA_TX)
        y += 104

    # Cabeçalho: layout + data. A data vai em negrito e grande: numa imagem encaminhada no WhatsApp,
    # é ela que diz de que dia são os números (pedido do negócio, nov/2026).
    data = str(p.get("data", ""))
    fd = _b(44)
    dw = _largura(d, data, fd)
    d.text((cx, y), _truncar(d, str(p.get("layout", "")), _b(56), cx1 - cx - dw - 30), font=_b(56), fill=TX_ESC)
    _direita(d, cx1, y + 10, data, fd, TX_ESC)
    y += 92

    # Topo: este envio (lote) + anel do corte do dia
    raio = 118
    d.text((cx, y), str(p.get("envioRotulo", "")), font=_r(34), fill=TX_CINZA)
    d.text((cx, y + 46), str(p.get("envioQtd", "")), font=_b(120), fill=TX_ESC)
    d.text((cx, y + 190), str(p.get("intervalo", "")), font=_r(34), fill=TX_CINZA)
    _anel(img, cx1 - raio, y + 128, raio, 32, float(p.get("corte", 0)), str(p.get("corteTexto", "")))
    d = ImageDraw.Draw(img)
    y += 262

    # Blocos por estado + total. Com um estado só, o total repetiria o bloco dele — sai.
    blocos = p.get("blocos") or []
    if sum(1 for b in blocos if b.get("uf")) == 1:
        blocos = [b for b in blocos if b.get("uf")]
    envio = p.get("envioBloco")
    # A sequência vertical: [quadro do envio, título "Acumulado do dia",] blocos do dia.
    itens = ([("envio", envio)] if envio else []) + [("dia", b) for b in blocos]
    rodape = y1 - PAD - 36
    gap = 18
    titulo = TITULO_DIA if envio else 0

    def alt(item, esc=1.0):
        return _altura_bloco(item[1], esc, envio=item[0] == "envio")

    # Escala do ESPAÇAMENTO: o respiro cresce para ocupar a altura do story (até 2×) ou aperta se não
    # couber (até 0,3×); a letra não muda.
    disponivel = rodape - 36 - y - gap * max(0, len(itens) - 1) - titulo
    fixo = sum(alt(i, 0) for i in itens)
    variavel = (sum(alt(i, 1) for i in itens) - fixo) or 1
    s = max(0.3, min(2.0, (disponivel - fixo) / variavel))
    # Sobrou espaço mesmo no respiro máximo (um estado só): os blocos ficam no meio, não colados em cima.
    sobra = disponivel - sum(alt(i, s) for i in itens)
    if sobra > 0:
        y += sobra // 2
    for tipo, b in itens:
        a = alt((tipo, b), s)
        _bloco(d, cx, y, cx1, b, a, s, envio=tipo == "envio")
        y += a + gap
        if tipo == "envio":
            # Título que separa o envio do acumulado do dia: texto + filete até a margem.
            f = _b(32)
            rot = "Acumulado do dia"
            ty = y + (titulo - gap - 40) // 2
            d.text((cx, ty), rot, font=f, fill=TX_CINZA)
            lx = cx + _largura(d, rot, f) + 20
            d.line([lx, ty + 22, cx1, ty + 22], fill=BORDA, width=2)
            y += titulo

    # Rodapé
    d.line([cx, rodape - 16, cx1, rodape - 16], fill=BORDA, width=2)
    d.text((cx, rodape), "OpenDesk · Pedidos por Layout", font=_r(28), fill=TX_CINZA)
    _direita(d, cx1, rodape, f"gerado {p.get('geradoEm', '')}", _r(28), TX_CINZA)

    img.save(saida)


def main():
    if len(sys.argv) < 3:
        print("uso: python3 gerar_imagem_recebimento.py <payload.json> <output.png>", file=sys.stderr)
        sys.exit(2)
    with open(sys.argv[1], "r", encoding="utf-8") as f:
        payload = json.load(f)
    render(payload, sys.argv[2])


if __name__ == "__main__":
    main()
