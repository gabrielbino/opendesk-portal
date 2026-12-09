# OpenDesk — Portal Corporativo

Portal corporativo **multi-módulo** full-stack: central de **chamados/helpdesk**, **gestão de
projetos**, **inventário de TI**, **painéis de gestão de negócios** (estoque, rupturas, indicadores)
e um **monitor de integrações** com alertas por WhatsApp. Construído como um produto **implantável**:
sobe inteiro com `docker compose up`, com dados de demonstração já populados.

> Projeto de portfólio. Toda a marca, empresas, CNPJs, servidores e credenciais são **fictícios**.

## ✨ Destaques técnicos

- **Monólito modular** com fronteira de permissões hierárquica (árvore única → UI de atribuição +
  visibilidade dos hubs derivadas da mesma fonte).
- **Camada de integração desacoplada**: os painéis consomem uma **API de queries nomeadas** genérica
  (`chave` + `parâmetros` → `dados`), sem acoplar SQL ao portal.
- **Arquitetura "cérebro + agentes de borda"**: o portal centraliza a regra; agentes "burros"
  (coletor de arquivos, gateway WhatsApp) rodam na borda e reportam por HTTP.
- **Tempo real "bate o olho"**: KPIs, rankings, sparklines, donuts, modo TV e alertas (em tela + som +
  aba + WhatsApp).
- **i18n pt-BR** ponta a ponta (datas, moeda BRL, fuso America/São_Paulo tratado na apresentação).

## 🧱 Stack

| Camada | Tecnologias |
|---|---|
| Front | React 19, Vite 7, Tailwind v4, shadcn/ui, Wouter, TanStack Query |
| API | tRPC v11, Express, Zod |
| Dados | MySQL 8, Drizzle ORM |
| Auth | Sessão via cookie (JWT `jose`) + permissões CRUD granulares |
| Integrações | Serviço próprio de queries nomeadas · gateway WhatsApp (wppconnect) · coletor de arquivos · SMTP · Grafana |
| Infra | Docker Compose · pnpm |

## 🏗️ Arquitetura

```
                       ┌─────────────────────────────┐
   navegador  ◀──────▶ │  portal (React + tRPC/Express)
                       └──────┬───────────────┬───────┘
                              │               │  queries nomeadas (HTTP)
                     MySQL ◀──┘               ▼
                 (opendesk)          ┌──────────────────┐
                                     │   query-api      │──▶ MySQL (demo_erp)
                                     │ (UI de autoria)  │
                                     └──────────────────┘
   agentes de borda (processos), apontando para o portal:
     • connector/monitor-arquivos     — coletor FTP/pasta (estado .ped→._RM, SLA)
     • connector/monitor-wa-gateway   — gateway WhatsApp (pareia por QR, drena a fila)
```

- **`portal`** — a aplicação (este repositório).
- **`query-api`** (`services/query-api`) — API genérica de queries nomeadas + UI web para
  cadastrar/testar queries. Substitui o acoplamento a um ERP específico.
- **`demo-erp`** (`services/demo-erp`) — banco "ERP de cliente" sintético que alimenta os painéis.
- **agentes** (`connector/*`) — coletor de arquivos e gateway WhatsApp.

## 🚀 Subir com Docker (recomendado)

```bash
docker compose up -d
```

Sobe `db` (MySQL, com **bootstrap automático**: schema + admin + dados de demo), `query-api` e
`portal`, e dispara os *syncs* uma vez para os painéis já subirem populados.

- Portal: **http://localhost:3000** — `admin@opendesk.local` / `admin123`
- Query-API (UI de autoria): **http://localhost:4000** — `admin` / `admin`

> Zerar tudo e re-bootstrapar: `docker compose down -v && docker compose up -d`.

### Agentes de borda (opcional)

Rodam como processos apontando para o portal (é assim que rodariam no cliente):

```bash
# Gateway WhatsApp — pareie o QR pelo portal (Indicadores → Monitor de Integrações → WhatsApp)
cd connector/monitor-wa-gateway && npm install && npm start

# Coletor de arquivos — configure o caminho no portal (Monitor de Integrações → Configurar)
cd connector/monitor-arquivos && npm install && npm start
```

> O agente do **Envio de Parcial** (que lê o banco do ERP direto e publica no WhatsApp) não faz parte
> deste repositório: a tela funciona e mostra o agente como desconectado.

## 💻 Desenvolvimento local (hot reload)

```bash
docker compose up -d db        # só o banco
pnpm install
pnpm dev                       # http://localhost:3000 (HMR)
cd services/query-api && npm run dev   # em outro terminal (porta 4000)
```

Detalhes em [docs/produto-opendesk.md](docs/produto-opendesk.md) (arquitetura, contrato da query-api,
credenciais e fases do projeto).

📘 **Guia para dominar o projeto:** abra [docs/manual-opendesk.html](docs/manual-opendesk.html) no navegador
(duplo-clique) — mapa arquivo-por-arquivo, ciclo de uma requisição, trilha de estudo e banco de dados +
Docker do zero.

## 🧩 Módulos

- **Suporte** — chamados (lista e kanban), avaliações, chat com fila de atendimento, imagens coladas
  no chamado e **Indicadores** do atendimento (1ª resposta, tempo de resolução, nota, filtros e
  drill-down).
- **Desenvolvimento** — projetos, fases, tarefas diárias, gantt.
- **Almoxarifado** — inventário de TI + **mapa interativo** (React Flow) com coleta e relatório.
- **Gestão de Negócios** — Comercial (Associativismo, **Pedidos Cortados**, Envio de Parcial),
  Controle de Estoque (Superestocados · Rupturas · Validades Curtas), **Formação de Preço** (wizard
  com recálculo de MC/markup, ICMS com redução de base, ST, curva ABC), **Mapa de Compras**,
  **Classificação de Fornecedores**, Contratos/Repasses (regras e apuração) e Pescador (triagem,
  pedidos e histórico de preço).
- **Indicadores** — Pedidos por rede, **Layouts de Integração**, Fabricantes, telas de **TV**,
  **Monitor de Integrações** (arquivos + WhatsApp).
- **Relatórios** — cadastro fiscal, estoque × quarentena, produtos do ERP, vendas por fabricante.
- **Portal do Cliente** — área externa para a farmácia cliente: títulos e boletos (PDF), notas
  (DANFE e XML), troca de loja, primeiro acesso por código de e-mail.
- **Administração** — usuários, grupos e permissões CRUD, departamentos, comunicados, modelos de
  e-mail, parâmetros, **monitoramento de infraestrutura** (Grafana) e backup remoto criptografado.

## ✅ Qualidade

```bash
pnpm check      # tsc --noEmit
DATABASE_URL=mysql://root:dev@127.0.0.1:3306/opendesk pnpm test   # vitest (testes de DB precisam do banco)
```

## 📄 Licença

MIT.
