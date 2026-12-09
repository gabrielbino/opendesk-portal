"""Gera scripts/bootstrap/demo.sql — dados de demonstração do PORTAL (banco `opendesk`).

    python scripts/bootstrap/gerar-demo.py

Determinístico (semente fixa). As datas saem RELATIVAS ao momento em que o .sql é carregado
(`@agora`), então a demo parece sempre atual: chamados dos últimos 90 dias, projetos em andamento,
garantias a vencer. Roda depois de schema.sql e seed.sql, num banco recém-criado (IDs explícitos).
Tudo é fictício: pessoas, setores, equipamentos e textos.
"""
import json
import os
import random

R = random.Random(20261208)
MIN = 60_000
HORA = 60 * MIN
DIA = 24 * HORA
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "demo.sql")
SENHA_DEMO = "$2b$10$kCB1.wTe7dqvI3Hr8aHlNOYoSCQeXyBSJJy/GX4ILPEtac5VV4wAe"  # bcrypt("demo123")

L = []


def q(v):
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "1" if v else "0"
    if isinstance(v, (int, float)):
        return str(v)
    if isinstance(v, Rel):
        return v.sql
    if isinstance(v, (dict, list)):
        v = json.dumps(v, ensure_ascii=False)
    return "'" + str(v).replace("\\", "\\\\").replace("'", "''") + "'"


class Rel:
    """Instante relativo a @agora, em ms (negativo = passado)."""

    def __init__(self, delta_ms):
        self.ms = int(delta_ms)
        self.sql = f"(@agora + {self.ms})" if self.ms >= 0 else f"(@agora - {-self.ms})"


def ins(tabela, linhas):
    if not linhas:
        return
    cols = list(linhas[0].keys())
    L.append(f"INSERT IGNORE INTO `{tabela}` (" + ", ".join(f"`{c}`" for c in cols) + ") VALUES")
    L.append(",\n".join("  (" + ", ".join(q(l[c]) for c in cols) + ")" for l in linhas) + ";")
    L.append("")


def dep(nome):
    return Raw(f"(SELECT id FROM sys_departamentos WHERE name = {q(nome)} LIMIT 1)")


class Raw:
    def __init__(self, sql):
        self.sql = sql


_q = q


def q(v):  # noqa: F811 — aceita Raw também
    return v.sql if isinstance(v, Raw) else _q(v)


# ───────────────────────── permissões ─────────────────────────
MODULOS = ["suporte", "suporte_indicadores", "suporte_chat", "desenvolvimento", "almoxarifado",
           "gestao_negocios", "comercial", "comercial_associativismo", "comercial_pedidos_cortados",
           "superestocados", "contratos", "repasses", "pescador", "precificador", "mapa_compras",
           "fornecedores_classificacao", "envio_parcial", "rupturas", "monitor_tv", "compradores",
           "indicadores_pedidos_layout", "indicadores_cortes_bi", "indicadores_vendas_bi",
           "indicadores_iqvia_bi", "indicadores_fabricantes_bi", "indicadores_monitor_arquivos",
           "indicadores_layouts_integracao", "validades_curtas", "relatorios_vendas_fabricante",
           "relatorios_estoque_quarentena", "relatorios_quarentena_erp", "relatorios_cadastro_fiscal",
           "relatorios_produtos_erp"]


def perm(c=False, r=True, u=False, d=False):
    return {"create": c, "read": r, "update": u, "delete": d}


def perms(**mods):
    return {m: p for m, p in mods.items()}


TUDO_LEITURA = {m: perm() for m in MODULOS}
GRUPOS = [
    (1, "Atendimento", "Equipe de suporte: atende chamados e conversa no chat.",
     perms(suporte=perm(True, True, True), suporte_chat=perm(True, True, True), suporte_indicadores=perm(),
           almoxarifado=perm(True, True, True), desenvolvimento=perm())),
    (2, "Comercial", "Gestão de negócios: estoque, precificação, pedidos e associativismo.",
     perms(suporte=perm(True), gestao_negocios=perm(), comercial=perm(), comercial_associativismo=perm(True),
           comercial_pedidos_cortados=perm(), superestocados=perm(True, True, True), rupturas=perm(),
           validades_curtas=perm(), pescador=perm(True, True, True), precificador=perm(True, True, True),
           mapa_compras=perm(True), fornecedores_classificacao=perm(), compradores=perm(),
           relatorios_vendas_fabricante=perm(), relatorios_produtos_erp=perm())),
    (3, "Gestão", "Diretoria: indicadores e relatórios, só leitura.",
     perms(suporte=perm(True), suporte_indicadores=perm(), indicadores_pedidos_layout=perm(),
           indicadores_fabricantes_bi=perm(), indicadores_layouts_integracao=perm(),
           indicadores_monitor_arquivos=perm(), monitor_tv=perm(), relatorios_vendas_fabricante=perm(),
           relatorios_estoque_quarentena=perm(), relatorios_cadastro_fiscal=perm(), repasses=perm(),
           contratos=perm())),
    (4, "Visitante (somente leitura)", "Conta de demonstração: vê todos os módulos, sem alterar nada.",
     TUDO_LEITURA),
]
ins("sys_grupos_permissao", [
    {"id": i, "name": n, "description": d, "permissions": p, "isDefault": i == 4,
     "createdAt": Rel(-120 * DIA), "updatedAt": Rel(-30 * DIA)} for i, n, d, p in GRUPOS])

# ───────────────────────── pessoas ─────────────────────────
PESSOAS = [  # id, nome, e-mail, setor, grupo
    (2, "Ana Ribeiro", "ana.ribeiro@opendesk.local", "Suporte", 1),
    (3, "Bruno Carvalho", "bruno.carvalho@opendesk.local", "Tecnologia", 1),
    (4, "Carla Mendes", "carla.mendes@opendesk.local", "Comercial", 2),
    (5, "Diego Fontes", "diego.fontes@opendesk.local", "Operações", 3),
    (6, "Elisa Prado", "elisa.prado@opendesk.local", "Financeiro", 3),
    (7, "Fábio Nunes", "fabio.nunes@opendesk.local", "Comercial", 2),
    (8, "Visitante Demo", "demo@opendesk.local", "Operações", 4),
]
GRUPO = {g[0]: g[3] for g in GRUPOS}
ins("sys_usuarios", [
    {"id": i, "name": n, "email": e, "passwordHash": SENHA_DEMO, "loginMethod": "internal", "role": "user",
     "departmentId": dep(s), "groupId": g, "permissions": GRUPO[g], "enabled": 1}
    for i, n, e, s, g in PESSOAS])
L.append("UPDATE `sys_usuarios` SET `departmentId` = (SELECT id FROM sys_departamentos WHERE name = 'Tecnologia' LIMIT 1) WHERE id = 1 AND departmentId IS NULL;\n")

NOME = {1: "Administrador Demo", **{p[0]: p[1] for p in PESSOAS}}
SETOR = {1: "Tecnologia", **{p[0]: p[3] for p in PESSOAS}}
ATENDENTES = [2, 3, 1]
SOLICITANTES = [4, 5, 6, 7, 2, 3]

# ───────────────────────── chamados ─────────────────────────
ASSUNTOS = [
    ("Técnico", "Impressora da expedição não imprime etiquetas", "A impressora térmica da expedição para no meio da fila. Já reiniciei."),
    ("Acesso", "Liberar acesso ao painel de Rupturas", "Preciso consultar as rupturas da minha carteira de fornecedores."),
    ("Funcionalidade", "Exportar a Triagem do Pescador com o filtro aplicado", "Hoje a planilha sai com tudo; queria só o recorte da tela."),
    ("Dúvida", "Como funciona a curva ABC na Formação de Preço?", "A coluna Curva aparece vazia para alguns produtos."),
    ("Técnico", "Notebook lento depois da atualização", "Desde a última atualização o notebook demora 10 min para ligar."),
    ("Acesso", "Senha do e-mail expirou", "Não consigo trocar a senha pelo webmail."),
    ("Técnico", "Leitor de código de barras não reconhece EAN", "O leitor da bancada 3 lê, mas não envia para o sistema."),
    ("Funcionalidade", "Alerta de pedidos cortados por WhatsApp", "Gostaria de receber os cortes da minha política no grupo da equipe."),
    ("Outro", "Troca de cadeira — ergonomia", "A cadeira da mesa 12 está com o pistão quebrado."),
    ("Técnico", "VPN cai a cada 20 minutos", "Trabalhando de casa, a conexão cai e perco o que estava fazendo."),
    ("Dúvida", "Diferença entre Superestocados e Validades Curtas", "Qual painel uso para decidir promoção?"),
    ("Funcionalidade", "Novo relatório de vendas por fabricante", "Precisamos do comparativo mês a mês por fabricante."),
    ("Técnico", "Monitor piscando na recepção", "O monitor da recepção pisca e desliga sozinho."),
    ("Acesso", "Novo colaborador no Comercial", "Criar usuário e liberar os painéis de estoque para o novo comprador."),
    ("Técnico", "Erro ao anexar PDF no contrato de repasse", "Aparece 'arquivo inválido' com PDFs escaneados."),
]
STATUS_PESOS = [("Concluído", 42), ("Resolvido / Aguardando Validação", 8), ("Em Andamento", 14),
                ("Novos", 12), ("Pendente Cliente", 6), ("Em Análise", 6), ("Pendente ERP", 4)]
PRIORIDADES = [("Baixa", 25), ("Média", 45), ("Alta", 22), ("Crítica", 8)]


def sorteia(pares):
    return R.choices([p for p, _ in pares], [w for _, w in pares])[0]


chamados, comentarios, atividades, avaliacoes = [], [], [], []
cid = 0
for n in range(72):
    cid += 1
    cat, titulo, desc = ASSUNTOS[n % len(ASSUNTOS)]
    criado = -int(R.uniform(0.2, 90) * DIA)
    status = sorteia(STATUS_PESOS)
    if criado > -2 * DIA and status in ("Concluído", "Resolvido / Aguardando Validação"):
        status = "Em Andamento"
    prio = sorteia(PRIORIDADES)
    solicitante = R.choice(SOLICITANTES)
    atendente = None if status == "Novos" else R.choice([a for a in ATENDENTES if a != solicitante] or ATENDENTES)
    resp = None if status == "Novos" else criado + int(R.uniform(8 * MIN, (6 if prio in ("Alta", "Crítica") else 30) * HORA))
    resolvido = None
    if status in ("Concluído", "Resolvido / Aguardando Validação"):
        horas = {"Crítica": (1, 10), "Alta": (2, 30), "Média": (4, 72), "Baixa": (8, 160)}[prio]
        resolvido = min(-HORA, (resp or criado) + int(R.uniform(*horas) * HORA))
    atualizado = max(x for x in (criado, resp, resolvido) if x is not None)
    aguardando = "Compras" if status == "Pendente Cliente" and n % 2 == 0 else None
    chamados.append({
        "id": cid, "ticketId": f"bilhete_{cid}", "title": titulo, "description": desc, "category": cat,
        "priority": prio, "status": status, "departmentId": dep(SETOR[solicitante]),
        "createdById": solicitante, "createdByName": NOME[solicitante],
        "assignedToId": atendente, "assignedToName": NOME.get(atendente),
        "waitingForDepartment": aguardando, "lastRespondentRole": "admin" if atendente else None,
        "lastRespondentId": atendente, "lastRespondentName": NOME.get(atendente), "order": cid,
        "createdAt": Rel(criado), "updatedAt": Rel(atualizado),
        "firstResponseAt": Rel(resp) if resp else None, "resolvedAt": Rel(resolvido) if resolvido else None,
    })
    atividades.append({"ticketId": cid, "type": "created", "authorId": solicitante, "authorName": NOME[solicitante],
                       "oldValue": None, "newValue": "Novos", "description": "Chamado aberto", "createdAt": Rel(criado)})
    if atendente:
        atividades.append({"ticketId": cid, "type": "assignment", "authorId": atendente, "authorName": NOME[atendente],
                           "oldValue": None, "newValue": NOME[atendente], "description": "Responsável definido",
                           "createdAt": Rel(resp)})
        comentarios.append({"ticketId": cid, "authorId": atendente, "authorName": NOME[atendente],
                            "content": R.choice(["Recebido, já estou verificando.", "Vou acessar remotamente em seguida.",
                                                 "Pode me confirmar se o problema continua?", "Encaminhei para o time responsável."]),
                            "createdAt": Rel(resp)})
    if status != "Novos" and atendente:
        atividades.append({"ticketId": cid, "type": "status_change", "authorId": atendente, "authorName": NOME[atendente],
                           "oldValue": "Novos", "newValue": status, "description": None, "createdAt": Rel(atualizado)})
    if resolvido:
        comentarios.append({"ticketId": cid, "authorId": atendente, "authorName": NOME[atendente],
                            "content": R.choice(["Resolvido: ajustei a configuração e testei com você.",
                                                 "Feito. Acesso liberado conforme solicitado.",
                                                 "Equipamento trocado e testado.", "Corrigido na versão publicada hoje."]),
                            "createdAt": Rel(resolvido)})
    if status == "Concluído" and atendente and R.random() < 0.8:
        nota = R.choices([5, 4, 3, 2], [55, 30, 10, 5])[0]
        avaliacoes.append({
            "ticketId": cid, "ticketDisplayId": f"bilhete_{cid}", "ticketTitle": titulo, "ticketCategory": cat,
            "assignedToId": atendente, "assignedToName": NOME[atendente], "rating": nota,
            "observation": R.choice([None, None, "Atendimento rápido, obrigado!", "Resolveu, mas demorou um pouco.",
                                     "Muito atencioso.", None]),
            "evaluatorSectorId": dep(SETOR[solicitante]), "evaluatorSectorName": SETOR[solicitante],
            "evaluatorUserId": solicitante, "evaluatedAt": Rel(min(-MIN, resolvido + 3 * HORA)),
            "resolutionTimeMinutes": (resolvido - criado) // MIN, "createdAt": Rel(min(-MIN, resolvido + 3 * HORA))})
ins("suporte_chamados", chamados)
ins("suporte_comentarios", comentarios)
ins("suporte_atividades", atividades)
ins("suporte_avaliacoes", avaliacoes)

# ───────────────────────── projetos ─────────────────────────
PROJETOS = [
    ("Integração de pedidos eletrônicos — Rede Alfa", "Integração Externa", "Em Andamento", "Alta", "Comercial", 3),
    ("Novo coletor de inventário de TI", "Integração Interna", "Em Andamento", "Média", "TI", 3),
    ("Painel de rupturas por comprador", "Integração Interna", "Concluído", "Média", "Comercial", 1),
    ("Portal do Cliente — 2ª fase (XML e DANFE)", "Integração Externa", "Em Andamento", "Crítica", "TI", 1),
    ("Migração do servidor de arquivos", "Integração Interna", "Planejamento", "Alta", "TI", 3),
    ("Automação do envio de parcial por WhatsApp", "Integração Interna", "Em Pausa", "Baixa", "Comercial", 1),
    ("Conciliação de repasses com contratos", "Integração Interna", "Em Andamento", "Média", "Financeiro", 3),
    ("Treinamento de onboarding do Suporte", "Integração Interna", "Concluído", "Baixa", "Suporte", 2),
]
FASES = ["Levantamento", "Desenho da solução", "Desenvolvimento", "Homologação", "Implantação"]
TAREFAS = ["Mapear campos com a área", "Escrever a consulta", "Validar com amostra real", "Ajustar layout mobile",
           "Testes automatizados", "Documentar no handoff", "Treinar usuários-chave", "Publicar e acompanhar"]
projetos, fases, tarefas = [], [], []
fid = tid = 0
for pid, (nome, tipo, status, prio, setor, dono) in enumerate(PROJETOS, 1):
    ini = -int(R.uniform(20, 140) * DIA)
    dur = int(R.uniform(40, 120) * DIA)
    nfeitas = {"Concluído": 5, "Planejamento": 0, "Em Pausa": 2}.get(status, R.choice([1, 2, 3]))
    projetos.append({
        "id": pid, "projectId": f"proj_{pid}", "name": nome,
        "description": f"Projeto de demonstração: {nome.lower()}.", "status": status, "priority": prio,
        "ownerId": dono, "ownerName": NOME[dono], "sector": setor, "projectType": tipo,
        "startDate": Rel(ini), "endDate": Rel(ini + dur), "progress": nfeitas * 20,
        "createdById": dono, "createdByName": NOME[dono], "updatedById": dono, "updatedByName": NOME[dono],
        "createdAt": Rel(ini - 5 * DIA), "updatedAt": Rel(-int(R.uniform(0.1, 10) * DIA)), "kanbanOrder": pid,
        "isBeingTreated": status == "Em Andamento", "treatedByName": NOME[dono] if status == "Em Andamento" else None,
        "treatedAt": Rel(-HORA * 3) if status == "Em Andamento" else None})
    passo = dur // len(FASES)
    for i, fn in enumerate(FASES):
        fid += 1
        fi, ff = ini + i * passo, ini + (i + 1) * passo
        st = "Concluída" if i < nfeitas else ("Em Andamento" if i == nfeitas and status == "Em Andamento" else
                                               ("Atrasada" if ff < 0 and status == "Em Andamento" else "Pendente"))
        fases.append({"id": fid, "projectId": pid, "name": fn, "description": None, "status": st, "order": i + 1,
                      "startDate": Rel(fi), "endDate": Rel(ff), "completedAt": Rel(min(ff, -HORA)) if st == "Concluída" else None,
                      "createdById": dono, "createdByName": NOME[dono], "updatedById": None, "updatedByName": None,
                      "createdAt": Rel(ini - 5 * DIA), "updatedAt": Rel(min(ff, -HORA))})
    for i, tt in enumerate(R.sample(TAREFAS, 5)):
        tid += 1
        quem = R.choice([1, 2, 3, dono])
        st = "Concluída" if status == "Concluído" or i < nfeitas else R.choice(["Pendente", "Em Andamento"])
        venc = R.randint(-10, 20) * DIA
        tarefas.append({"id": tid, "projectId": pid, "title": tt, "description": None, "status": st,
                        "priority": R.choice(["Baixa", "Média", "Alta"]), "assignedToId": quem, "assignedToName": NOME[quem],
                        "dueDate": Rel(venc), "completedAt": Rel(min(venc, -HORA)) if st == "Concluída" else None,
                        "createdById": dono, "createdByName": NOME[dono], "points": R.choice([5, 10, 20]),
                        "difficulty": R.choice(["Facil", "Normal", "Dificil"]), "assignedToIds": [quem], "tags": [],
                        "isRecurring": 0, "recurrencePattern": None, "templateId": None, "order": i,
                        "updatedById": None, "updatedByName": None,
                        "createdAt": Rel(ini), "updatedAt": Rel(-int(R.uniform(0.1, 15) * DIA))})
ins("projetos_base", projetos)
ins("projetos_fases", fases)
ins("tarefas_diarias", tarefas)

# ───────────────────────── almoxarifado (inventário de TI) ─────────────────────────
CATS = [(1, "Notebook"), (2, "Desktop"), (3, "Monitor"), (4, "Impressora"), (5, "Celular"), (6, "Rede")]
L.append("INSERT IGNORE INTO `ti_inventario_categorias` (`id`, `name`, `description`) VALUES " +
         ", ".join(f"({i}, {q(n)}, NULL)" for i, n in CATS) + ";\n")
MODELOS = {1: [("Lenovo", "ThinkPad E14"), ("Dell", "Latitude 3440")], 2: [("Dell", "OptiPlex 3000"), ("HP", "ProDesk 400")],
           3: [("LG", "24MK430H"), ("Samsung", "S24R350")], 4: [("Zebra", "ZD220 (térmica)"), ("Brother", "HL-L2350DW")],
           5: [("Motorola", "Moto G54"), ("Samsung", "Galaxy A15")], 6: [("TP-Link", "Archer C6"), ("Ubiquiti", "UniFi U6 Lite")]}
SETORES_INV = ["TI", "Comercial", "Financeiro", "Expedição", "Recepção", "Suporte"]
itens = []
for i in range(1, 37):
    cat = CATS[(i - 1) % len(CATS)]
    fab, mod = R.choice(MODELOS[cat[0]])
    st = R.choices(["Em Uso", "Disponível", "Manutenção", "Emprestado", "Descartado"], [60, 18, 10, 7, 5])[0]
    quem = R.choice([2, 3, 4, 5, 6, 7]) if st in ("Em Uso", "Emprestado") else None
    compra = -int(R.uniform(60, 1300) * DIA)
    itens.append({"id": i, "itemId": f"item_{i}", "tag": f"PAT-{1000 + i}", "name": f"{cat[1]} {fab} {mod}",
                  "description": None, "categoryId": cat[0], "categoryName": cat[1], "sector": R.choice(SETORES_INV),
                  "responsible": NOME.get(quem), "serialNumber": f"SN{R.randint(10**7, 10**8 - 1)}", "model": mod,
                  "manufacturer": fab, "purchaseDate": Rel(compra), "purchasePrice": round(R.uniform(300, 6500), 2),
                  "warrantyExpiration": Rel(compra + 3 * 365 * DIA), "status": st,
                  "location": R.choice(["Matriz — térreo", "Matriz — 1º andar", "Depósito"]),
                  "assignedToId": quem, "assignedToName": NOME.get(quem),
                  "assignedDate": Rel(compra + 10 * DIA) if quem else None,
                  "notes": "Aguardando peça" if st == "Manutenção" else None, "createdById": 1,
                  "createdByName": NOME[1], "createdAt": Rel(compra), "updatedAt": Rel(-int(R.uniform(1, 60) * DIA))})
ins("ti_inventario_itens", itens)

# ───────────────────────── mapa de inventário ─────────────────────────
areas = [("area-terreo", "Matriz — Térreo", "#dbeafe", 0, 0, 900, 520),
         ("area-andar1", "Matriz — 1º andar", "#dcfce7", 0, 560, 900, 420)]
ins("inventario_mapa_areas", [{"id": a, "nome": n, "cor": c, "posX": x, "posY": y, "width": w, "height": h,
                               "createdAt": Rel(-200 * DIA), "updatedAt": Rel(-20 * DIA)} for a, n, c, x, y, w, h in areas])
setores = [("set-recepcao", "Recepção", "#fef3c7", "area-terreo", 30, 40, 250, 200),
           ("set-expedicao", "Expedição", "#fee2e2", "area-terreo", 320, 40, 540, 440),
           ("set-ti", "TI", "#e0e7ff", "area-andar1", 30, 600, 260, 340),
           ("set-comercial", "Comercial", "#d1fae5", "area-andar1", 320, 600, 330, 340),
           ("set-financeiro", "Financeiro", "#fae8ff", "area-andar1", 680, 600, 190, 340)]
ins("inventario_mapa_setores", [{"id": s, "nome": n, "cor": c, "areaId": a, "posX": x, "posY": y, "width": w,
                                 "height": h, "createdAt": Rel(-200 * DIA), "updatedAt": Rel(-20 * DIA)}
                                for s, n, c, a, x, y, w, h in setores])
equip = []
for k, (sid, snome, _, _, x, y, w, h) in enumerate(setores):
    for j in range(R.randint(3, 5)):
        # O mapa só conhece o tipo "Computador" (shared/inventarioMapa.ts); a variedade fica no nome.
        papel = R.choice(["PC", "PC", "NB"]) if sid != "set-ti" else R.choice(["PC", "SRV", "NB"])
        tipo = "Computador"
        quem = R.choice([2, 3, 4, 5, 6, 7])
        equip.append({"id": f"eq-{k}-{j}", "tipo": tipo, "setorId": sid, "posX": x + 30 + (j % 3) * 70,
                      "posY": y + 40 + (j // 3) * 80, "nome": f"{snome[:3].upper()}-{papel}-{j + 1:02d}",
                      "patrimonio": f"PAT-{2000 + k * 10 + j}", "mac": ":".join(f"{R.randint(0, 255):02X}" for _ in range(6)),
                      "sistemaOperacional": "Ubuntu 24.04" if papel == "SRV" else R.choice(["Windows 11 Pro", "Windows 10 Pro"]),
                      "responsavel": NOME[quem], "departamento": snome,
                      "status": R.choices(["Online", "Offline", "Alerta", "Manutencao"], [70, 15, 10, 5])[0],
                      "perifericos": [], "createdAt": Rel(-200 * DIA), "updatedAt": Rel(-int(R.uniform(0.1, 9) * DIA)),
                      "fabricante": R.choice(["Dell", "Lenovo", "HP"]), "modelo": None, "serial": None,
                      "processador": "Intel Xeon E-2334" if papel == "SRV" else "Intel Core i5",
                      "memoriaGB": 32 if papel == "SRV" else 16, "disco": None,
                      "ipv4": f"10.0.{k + 1}.{20 + j}", "coletadoEm": Rel(-int(R.uniform(1, 72) * HORA))})
ins("inventario_mapa_equipamentos", equip)

# ───────────────────────── comunicados ─────────────────────────
ins("sys_comunicados", [
    {"title": "Bem-vindo à demonstração do OpenDesk", "content": "Todos os dados são fictícios e a base é restaurada periodicamente. Fique à vontade para navegar.",
     "type": "info", "isActive": 1, "createdById": 1, "createdAt": Rel(-2 * DIA), "expiresAt": None},
    {"title": "Manutenção programada do servidor de arquivos", "content": "Sábado, das 8h às 12h. Os arquivos ficam somente leitura.",
     "type": "warning", "isActive": 1, "createdById": 1, "createdAt": Rel(-1 * DIA), "expiresAt": Rel(6 * DIA)},
])

with open(OUT, "w", encoding="utf-8", newline="\n") as f:
    f.write("-- Gerado por scripts/bootstrap/gerar-demo.py — não edite à mão.\n")
    f.write("-- Dados de DEMONSTRAÇÃO (fictícios) do portal; datas relativas ao momento da carga.\n")
    f.write("SET NAMES utf8mb4;\n")
    f.write("SET @agora = CAST(UNIX_TIMESTAMP(NOW(3)) * 1000 AS SIGNED);\n\n")
    f.write("\n".join(L))
print(f"demo.sql: {len(chamados)} chamados, {len(projetos)} projetos, {len(itens)} itens, {len(equip)} equipamentos")
