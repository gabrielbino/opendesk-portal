-- Gerado por services/demo-erp/montar.mjs a partir de modulos/*.portal.sql — não edite à mão.
SET NAMES utf8mb4;
USE opendesk;

-- ===== compras.portal.sql =====
-- ============================================================================
-- OpenDesk — contratos de repasse de DEMONSTRAÇÃO no banco do portal (dados FICTÍCIOS).
-- Par do services/demo-erp/modulos/compras.sql: os CNPJs do escopo são os mesmos das notas de
-- venda e devoluções do demo_erp (consultas repasses_compras / repasses_devolucoes), então a
-- apuração (Contratos › Repasses › Apuração) tem o que mostrar.
--
--   DEMO-REP-001  Farmácia Bem Estar (SC, Farmácias)      mensal, 2 faixas, OL + fabricante + demais → devido
--   DEMO-REP-002  Associação Farmácias do Vale (RS)       3 lojas, mínimo mensal, desconta devolução,
--                                                         OL pago pela indústria, a vencer          → devido
--   DEMO-REP-003  Drogaria Vida Plena (SC, Farmácias)     trimestral, mínimo não atingido            → zero
--   DEMO-REP-004  Farmácia São Lucas (SC, Farmácias)      vencido, sem regras estruturadas
--
-- Idempotente: apaga só as linhas DEMO-REP-* (e o que depende delas) e insere de novo, com as
-- vigências relativas a CURDATE().
--   mysql.exe --default-character-set=utf8mb4 -h127.0.0.1 -P3307 -uroot -pdev < services/demo-erp/modulos/compras.portal.sql
-- ============================================================================
SET NAMES utf8mb4;
USE opendesk;

DELETE x FROM repasses_apuracao x JOIN repasses_contratos c ON c.id = x.contratoId WHERE c.codigo LIKE 'DEMO-REP-%';
DELETE x FROM repasses_log      x JOIN repasses_contratos c ON c.id = x.contratoId WHERE c.codigo LIKE 'DEMO-REP-%';
DELETE x FROM repasses_regras   x JOIN repasses_contratos c ON c.id = x.contratoId WHERE c.codigo LIKE 'DEMO-REP-%';
DELETE x FROM repasses_taxas    x JOIN repasses_contratos c ON c.id = x.contratoId WHERE c.codigo LIKE 'DEMO-REP-%';
DELETE x FROM repasses_filiais  x JOIN repasses_contratos c ON c.id = x.contratoId WHERE c.codigo LIKE 'DEMO-REP-%';
DELETE FROM repasses_contratos WHERE codigo LIKE 'DEMO-REP-%';

SET @agora = CAST(UNIX_TIMESTAMP(NOW(3)) * 1000 AS UNSIGNED);
SET @mes1 = DATE_FORMAT(CURDATE(), '%Y-%m-01');

INSERT INTO repasses_contratos
  (codigo, apelidoInterno, parceiro, cnpj, estado, grupo, gatilhoMensal, vigenciaInicio, vigenciaFim,
   observacoes, createdByName, updatedByName, createdAt, updatedAt)
VALUES
  ('DEMO-REP-001', 'Bem Estar', 'FARMÁCIA BEM ESTAR LTDA', '91.234.501/0001-98', 'SC', 'Farmácias', 20000.00,
   DATE_SUB(@mes1, INTERVAL 10 MONTH), DATE_SUB(DATE_ADD(@mes1, INTERVAL 14 MONTH), INTERVAL 1 DAY),
   'Contrato de demonstração. Repasse por crédito em boleto no mês seguinte.', 'Carga de demonstração', 'Carga de demonstração', @agora, @agora),
  ('DEMO-REP-002', 'Assoc. do Vale', 'ASSOCIAÇÃO FARMÁCIAS DO VALE', '93.456.703/0001-00', 'RS', 'Associativismo', 15000.00,
   DATE_SUB(@mes1, INTERVAL 8 MONTH), DATE_ADD(CURDATE(), INTERVAL 45 DAY),
   'Contrato de demonstração. Renovação em negociação.', 'Carga de demonstração', 'Carga de demonstração', @agora, @agora),
  ('DEMO-REP-003', 'Vida Plena', 'DROGARIA VIDA PLENA LTDA', '92.345.602/0001-07', 'SC', 'Farmácias', 20000.00,
   DATE_SUB(@mes1, INTERVAL 3 MONTH), DATE_SUB(DATE_ADD(@mes1, INTERVAL 9 MONTH), INTERVAL 1 DAY),
   'Contrato de demonstração. Apuração e pagamento trimestrais.', 'Carga de demonstração', 'Carga de demonstração', @agora, @agora),
  ('DEMO-REP-004', 'São Lucas', 'FARMÁCIA SÃO LUCAS LTDA', '97.890.107/0001-94', 'SC', 'Farmácias', 10000.00,
   DATE_SUB(@mes1, INTERVAL 14 MONTH), DATE_SUB(DATE_SUB(@mes1, INTERVAL 1 MONTH), INTERVAL 1 DAY),
   'Contrato de demonstração vencido (sem renovação).', 'Carga de demonstração', 'Carga de demonstração', @agora, @agora);

-- Taxas e filiais como o PDF as traz (texto livre do cadastro).
INSERT INTO repasses_taxas (contratoId, categoria, percentual, ordem)
SELECT c.id, t.categoria, t.percentual, t.ordem
FROM repasses_contratos c
JOIN (
            SELECT 'DEMO-REP-001' codigo, 'OL (qualquer indústria) — acima de R$ 20 mil' categoria, 1.00 percentual, 0 ordem
  UNION ALL SELECT 'DEMO-REP-001', 'Genéricos, Similares e VitaNatus — acima de R$ 20 mil', 3.00, 1
  UNION ALL SELECT 'DEMO-REP-001', 'Genéricos, Similares e VitaNatus — a partir de R$ 30 mil', 4.00, 2
  UNION ALL SELECT 'DEMO-REP-001', 'Demais produtos, exceto Higiene e Beleza', 1.00, 3
  UNION ALL SELECT 'DEMO-REP-002', 'OL Indústria Alfa (pago pela indústria)', 2.00, 0
  UNION ALL SELECT 'DEMO-REP-002', 'Demais OLs', 1.00, 1
  UNION ALL SELECT 'DEMO-REP-002', 'Medicamentos de referência', 0.50, 2
  UNION ALL SELECT 'DEMO-REP-002', 'Demais produtos', 1.50, 3
  UNION ALL SELECT 'DEMO-REP-003', 'Todas as categorias, fora de OL', 2.50, 0
  UNION ALL SELECT 'DEMO-REP-004', 'Genéricos', 3.00, 0
  UNION ALL SELECT 'DEMO-REP-004', 'Demais', 1.00, 1
) t ON t.codigo = c.codigo;

INSERT INTO repasses_filiais (contratoId, nome, ordem)
SELECT c.id, f.nome, f.ordem
FROM repasses_contratos c
JOIN (
            SELECT 'DEMO-REP-002' codigo, 'FARMÁCIA SAÚDE & CIA — 94.567.804/0001-10' nome, 0 ordem
  UNION ALL SELECT 'DEMO-REP-002', 'DROGARIA PONTE NOVA — 95.678.905/0001-21', 1
  UNION ALL SELECT 'DEMO-REP-002', 'FARMÁCIA CENTRAL DO VALE — 96.789.006/0001-69', 2
  UNION ALL SELECT 'DEMO-REP-003', 'Matriz — 92.345.602/0001-07', 0
  UNION ALL SELECT 'DEMO-REP-003', 'Filial — 92.345.602/0002-80', 1
) f ON f.codigo = c.codigo;

-- Regras estruturadas (formato de regrasDocumentoSchema, shared/repassesRegras.ts). Os campos
-- omitidos de `nota` e do seletor ganham o padrão do schema na leitura.
INSERT INTO repasses_regras (contratoId, documento, revisao, conferidaPorNome, conferidaEm, atualizadoPorNome, atualizadoEm)
SELECT c.id, CAST(r.documento AS JSON), r.revisao, r.conferidaPor, IF(r.conferidaPor IS NULL, NULL, @agora), 'Carga de demonstração', @agora
FROM repasses_contratos c
JOIN (
  SELECT 'DEMO-REP-001' AS codigo, 'conferida' AS revisao, 'Equipe de Trade (demo)' AS conferidaPor, '{
    "versao": 1,
    "fonte": {"arquivo": null, "leitura": "sem_pdf"},
    "escopo": {"cnpjs": [{"cnpj": "91234501000198", "nome": "FARMÁCIA BEM ESTAR LTDA"}],
               "nota": {"trecho": "Cláusula 1ª — compras da CONTRATANTE, CNPJ 91.234.501/0001-98."}},
    "vigencia": {"nota": {"trecho": "Cláusula 7ª — vigência de 24 meses a partir da assinatura."}},
    "meta": {"descontaDevolucao": false, "minimos": [],
             "nota": {"trecho": "Cláusula 2ª — compras faturadas no mês."},
             "notaDevolucao": {"trecho": null}},
    "faixas": [{"apartirDe": 20000, "inclusivo": false}, {"apartirDe": 30000, "inclusivo": true}],
    "faixasNota": {"trecho": "Compras acima de R$ 20.000,00 mensais; a partir de R$ 30.000,00, percentuais da 2ª coluna."},
    "linhas": [
      {"rotulo": "OL (qualquer indústria)", "seletor": {"negociacao": "ol"}, "percentuais": [1, 1.5],
       "nota": {"trecho": "Produtos negociados em OL: 1% / 1,5%."}},
      {"rotulo": "Genéricos, Similares e VitaNatus",
       "seletor": {"negociacao": "fora_ol", "incluiClasses": ["MED_GENERICO_SIMILAR"],
                   "incluiFabricantes": [{"nome": "VitaNatus", "codigos": [109]}]},
       "percentuais": [3, 4], "nota": {"trecho": "Genéricos, Similares e linha VitaNatus: 3% / 4%."}},
      {"rotulo": "Demais produtos, exceto Higiene e Beleza",
       "seletor": {"negociacao": "fora_ol", "excluiClasses": ["HIGIENE_BELEZA"]},
       "percentuais": [1, 2], "nota": {"trecho": "Demais produtos, exceto Higiene e Beleza: 1% / 2%."}}
    ],
    "condicoes": {"semDebitosPendentes": true, "nota": {"trecho": "Cláusula 4ª — sem débitos pendentes na data do pagamento."}},
    "pagamento": {"apuracao": "mensal", "periodicidade": "mensal", "nota": {"trecho": "Pagamento mensal, até o dia 20 do mês seguinte."}},
    "observacoes": [{"texto": "Crédito em boleto no mês seguinte ao da apuração.", "nota": {"trecho": null}}]
  }' AS documento
  UNION ALL
  SELECT 'DEMO-REP-002', 'a_revisar', NULL, '{
    "versao": 1,
    "fonte": {"arquivo": null, "leitura": "sem_pdf"},
    "escopo": {"cnpjs": [{"cnpj": "94567804000110", "nome": "FARMÁCIA SAÚDE & CIA"},
                         {"cnpj": "95678905000121", "nome": "DROGARIA PONTE NOVA"},
                         {"cnpj": "96789006000169", "nome": "FARMÁCIA CENTRAL DO VALE"}],
               "nota": {"trecho": "Anexo I — lojas associadas participantes."}},
    "vigencia": {"nota": {"trecho": "Cláusula 9ª — vigência até o fim do ciclo associativo."}},
    "meta": {"descontaDevolucao": true, "minimos": [{"valor": 15000, "periodo": "mensal"}],
             "nota": {"trecho": "Cláusula 3ª — compra mínima de R$ 15.000,00 mensais, somadas as lojas associadas."},
             "notaDevolucao": {"trecho": "Parágrafo único — as devoluções são deduzidas do volume do mês."}},
    "faixas": [{"apartirDe": 0, "inclusivo": true}],
    "faixasNota": {"trecho": "Repasse sobre o volume total de compras do mês."},
    "linhas": [
      {"rotulo": "OL Indústria Alfa", "seletor": {"negociacao": "ol", "olIndustrias": ["ALFA"]}, "percentuais": [2],
       "pagoPor": "industria",
       "nota": {"trecho": "OL INDÚSTRIA ALFA: 2%, através da indústria.",
                "ambiguos": [{"codigo": "D1", "pergunta": "O repasse do OL Alfa é pago pela indústria ou pela OpenDesk?",
                              "leitura": "Pela indústria (o texto diz: através da indústria)."}]}},
      {"rotulo": "Demais OLs", "seletor": {"negociacao": "ol"}, "percentuais": [1], "tetoBasePctMeta": 10,
       "nota": {"trecho": "Demais OLs: 1%, limitado a 10% do volume total."}},
      {"rotulo": "Medicamentos de referência", "seletor": {"negociacao": "fora_ol", "incluiClasses": ["MED_REFERENCIA"]},
       "percentuais": [0.5], "nota": {"trecho": "Medicamentos de referência: 0,5%."}},
      {"rotulo": "Demais produtos", "seletor": {"negociacao": "fora_ol"}, "percentuais": [1.5],
       "nota": {"trecho": "Demais produtos: 1,5%."}}
    ],
    "condicoes": {"semDebitosPendentes": false, "nota": {"trecho": null}},
    "pagamento": {"apuracao": "mensal", "periodicidade": "trimestral", "nota": {"trecho": "Apuração mensal, pagamento trimestral à associação."}},
    "observacoes": [{"texto": "O rateio entre as lojas é feito pela associação.", "nota": {"trecho": "Cláusula 5ª."}}]
  }'
  UNION ALL
  SELECT 'DEMO-REP-003', 'conferida', 'Equipe de Trade (demo)', '{
    "versao": 1,
    "fonte": {"arquivo": null, "leitura": "sem_pdf"},
    "escopo": {"cnpjs": [{"cnpj": "92345602000107", "nome": "DROGARIA VIDA PLENA LTDA — matriz"},
                         {"cnpj": "92345602000280", "nome": "DROGARIA VIDA PLENA LTDA — filial"}],
               "nota": {"trecho": "Cláusula 1ª — matriz e filial."}},
    "vigencia": {"nota": {"trecho": "Cláusula 6ª — 12 meses."}},
    "meta": {"descontaDevolucao": true, "minimos": [{"valor": 45000, "periodo": "trimestral"}],
             "nota": {"trecho": "Cláusula 2ª — compras mínimas de R$ 45.000,00 no trimestre."},
             "notaDevolucao": {"trecho": "Devoluções deduzidas."}},
    "faixas": [{"apartirDe": 0, "inclusivo": true}],
    "faixasNota": {"trecho": "Atingido o mínimo, o repasse vale sobre todo o volume."},
    "linhas": [
      {"rotulo": "Todas as categorias, fora de OL", "seletor": {"negociacao": "fora_ol"}, "percentuais": [2.5],
       "nota": {"trecho": "2,5% sobre as compras fora de OL."}}
    ],
    "condicoes": {"semDebitosPendentes": true, "nota": {"trecho": "Cláusula 4ª — sem débitos pendentes."}},
    "pagamento": {"apuracao": "trimestral", "periodicidade": "trimestral", "nota": {"trecho": "Apuração e pagamento trimestrais."}},
    "observacoes": []
  }'
) r ON r.codigo = c.codigo;

-- Categoria por fornecedor (Classificação de Fornecedores): 8 dos 11 fabricantes classificados; 106,
-- 110 e 111 ficam sem categoria para a fila de curadoria e o aviso "sem categoria" terem o que mostrar.
DELETE FROM gn_fornecedor_categoria WHERE codFabricante BETWEEN 101 AND 111;
INSERT INTO gn_fornecedor_categoria (codFabricante, categoria, fabricante, fornecedor, atualizadoPor) VALUES
  (101, 'MEDICAMENTO',         'GENERIX',     'LABORATORIO GENERIX FARMACEUTICA LTDA', 4),
  (102, 'MEDICAMENTO',         'MEDIVALE',    'MEDIVALE INDUSTRIA FARMACEUTICA S.A.', 4),
  (103, 'MEDICAMENTO',         'EUROSUL',     'EUROSUL LABORATORIOS LTDA', 4),
  (104, 'MEDICAMENTO',         'NEOVITA',     'NEOVITA QUIMICA FARMACEUTICA LTDA', 7),
  (105, 'MEDICAMENTO',         'ACQUAPHARMA', 'ACQUAPHARMA LABORATORIOS S.A.', 7),
  (107, 'HIGIENE_BELEZA',      'BELLAPELE',   'BELLAPELE COSMETICOS LTDA', 7),
  (108, 'ALIMENTO_SUPLEMENTO', 'NUTRIVITTA',  'NUTRIVITTA ALIMENTOS E SUPLEMENTOS LTDA', 4),
  (109, 'NAO_MEDICAMENTO',     'VITANATUS',   'DISTRIBUIDORA HORIZONTE SUL LTDA', 4);


-- ===== infraestrutura.portal.sql =====
SET NAMES utf8mb4;
-- ============================================================================
-- OpenDesk — histórico de DEMONSTRAÇÃO do Monitoramento (Administração → Monitoramento →
-- Estatísticas e o Modo TV de estatísticas), no banco do PORTAL.
--
-- O histórico real é gravado pelo job /api/scheduled/infraestrutura-aviso (2 em 2 min) a partir do
-- Grafana; na demo ele começaria vazio. Aqui entram 30 dias de falhas JÁ ENCERRADAS dos itens do
-- painel fictício de services/demo-grafana (as chaves são as que o portal monta:
-- `m:<host>|<item>|<nome>` e `a:<host>`). Nada termina depois da meia-noite de hoje (SP): as paradas
-- atuais são o job que abre, com o início lido do "Zabbix" da demo.
--
-- Instantes em ms calculados só com UNIX_TIMESTAMP() (independe do fuso do servidor MySQL).
-- Idempotente: apaga antes os incidentes ENCERRADOS destas chaves que terminaram antes de hoje.
--   mysql.exe --default-character-set=utf8mb4 -h127.0.0.1 -P3307 -uroot -p < historico.portal.sql
-- ============================================================================

USE opendesk;

SET @agora := UNIX_TIMESTAMP();
SET @hoje0 := FLOOR((@agora - 10800) / 86400) * 86400 + 10800;   -- 00:00 de hoje em SP (UTC-3), epoch s

DROP TEMPORARY TABLE IF EXISTS tmp_demo_infra_cat;
CREATE TEMPORARY TABLE tmp_demo_infra_cat (
  cod VARCHAR(12) PRIMARY KEY,
  chave VARCHAR(400), nome VARCHAR(200), onde VARCHAR(200), grupo VARCHAR(120),
  tipo VARCHAR(16), situacao VARCHAR(16), texto VARCHAR(80)
) DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

INSERT INTO tmp_demo_infra_cat VALUES
 ('link1',  'm:OPENDESK-FW-MATRIZ|Link Litoral Fibra - status|SC - LINK 1 - LITORAL FIBRA 500 MB', 'SC - LINK 1 - LITORAL FIBRA 500 MB', 'OPENDESK-FW-MATRIZ', 'Links de Internet', 'link', 'falha', 'DOWN'),
 ('link2',  'm:OPENDESK-FW-MATRIZ|Link Conecta Sul - status|SC - LINK 2 - CONECTA SUL 300 MB',     'SC - LINK 2 - CONECTA SUL 300 MB',   'OPENDESK-FW-MATRIZ', 'Links de Internet', 'link', 'falha', 'DOWN'),
 ('erp',    'm:OPENDESK-SRV-ERP-DEMO|ERP Aplicação (erpapp.exe)|ERP Aplicação',                   'ERP Aplicação',         'OPENDESK-SRV-ERP-DEMO', 'Servidor ERP — OPENDESK-SRV-ERP-DEMO', 'servico', 'falha', 'Parado'),
 ('banco',  'm:OPENDESK-SRV-ERP-DEMO|Banco de dados (dbserver.exe)|Banco de dados',               'Banco de dados',        'OPENDESK-SRV-ERP-DEMO', 'Servidor ERP — OPENDESK-SRV-ERP-DEMO', 'servico', 'falha', 'Parado'),
 ('ftp',    'm:OPENDESK-SRV-ERP-DEMO|Servidor FTP (ftpsvc)|Servidor FTP',                         'Servidor FTP',          'OPENDESK-SRV-ERP-DEMO', 'Servidor ERP — OPENDESK-SRV-ERP-DEMO', 'servico', 'falha', 'Parado'),
 ('backup', 'm:OPENDESK-SRV-ERP-DEMO|Agente de backup (BackupAgent.exe)|Agente de backup',        'Agente de backup',      'OPENDESK-SRV-ERP-DEMO', 'Servidor ERP — OPENDESK-SRV-ERP-DEMO', 'servico', 'falha', 'Parado'),
 ('relay',  'm:OPENDESK-SRV-ERP-DEMO|Relay de e-mail (SmtpRelay.exe)|Relay de e-mail',            'Relay de e-mail',       'OPENDESK-SRV-ERP-DEMO', 'Servidor ERP — OPENDESK-SRV-ERP-DEMO', 'servico', 'falha', 'OFFLINE'),
 ('coletor','m:OPENDESK-SRV-ERP-DEMO|/Coletor de arquivos.*status/|Coletor de arquivos',          'Coletor de arquivos',   'OPENDESK-SRV-ERP-DEMO', 'Servidor ERP — OPENDESK-SRV-ERP-DEMO', 'servico', 'sem_dados', 'Sem leitura'),
 ('apadm',  'a:OPENDESK-SC-WIFI-AP-ADM',       'Antena SC · ADM',      'OPENDESK-SC-WIFI-AP-ADM',       'Antenas Wi-Fi', 'antena', 'falha', 'Fora do ar'),
 ('apest',  'a:OPENDESK-SC-WIFI-AP-ESTOQUE',   'Antena SC · ESTOQUE',  'OPENDESK-SC-WIFI-AP-ESTOQUE',   'Antenas Wi-Fi', 'antena', 'falha', 'Fora do ar'),
 ('aprec',  'a:OPENDESK-AP-RECEBIMENTO',       'Antena RECEBIMENTO',   'OPENDESK-AP-RECEBIMENTO',       'Antenas Wi-Fi', 'antena', 'falha', 'Fora do ar'),
 ('apcomp', 'a:OPENDESK-AP-COMPRAS',           'Antena COMPRAS',       'OPENDESK-AP-COMPRAS',           'Antenas Wi-Fi', 'antena', 'falha', 'Fora do ar');

DELETE i FROM infraestrutura_incidente i
  JOIN tmp_demo_infra_cat c ON c.chave = i.chave
 WHERE i.fimEm IS NOT NULL AND i.fimEm < @hoje0 * 1000;

-- (cod, dias atrás, minuto do dia em SP, duração em minutos)
INSERT INTO infraestrutura_incidente (chave, nome, onde, grupo, tipo, situacao, texto, inicioEm, fimEm)
WITH RECURSIVE
  dias (d) AS (SELECT 1 UNION ALL SELECT d + 1 FROM dias WHERE d < 30),
  eventos (cod, d, m, dur) AS (
    -- link instável: 3 quedas curtas por dia
              SELECT 'link2', d, 540 + MOD(d * 37, 240), 5 FROM dias
    UNION ALL SELECT 'link2', d, 840 + MOD(d * 53, 180), 4 + MOD(d, 6) FROM dias
    UNION ALL SELECT 'link2', d, 1200 + MOD(d * 11, 90), 5 FROM dias
    -- antena do estoque: 2 quedas de 3 min por dia
    UNION ALL SELECT 'apest', d, 480 + MOD(d * 29, 300), 3 FROM dias
    UNION ALL SELECT 'apest', d, 900 + MOD(d * 41, 240), 3 FROM dias
    -- casos esparsos
    UNION ALL SELECT 'link1',    4,  610,  35 UNION ALL SELECT 'link1',   17,  845, 130
    UNION ALL SELECT 'backup',   2,  120, 185 UNION ALL SELECT 'backup',   9,   60, 300
    UNION ALL SELECT 'backup',  16, 1000,  75 UNION ALL SELECT 'backup',  23, 1200, 210
    UNION ALL SELECT 'banco',   12,  480,  12
    UNION ALL SELECT 'erp',      6,  700,   8 UNION ALL SELECT 'erp',     21,  900,   9
    UNION ALL SELECT 'ftp',     14, 1300,  18
    UNION ALL SELECT 'relay',   10,  500,  45
    UNION ALL SELECT 'coletor',  3,  300,  25 UNION ALL SELECT 'coletor', 11, 1380,  55
    UNION ALL SELECT 'coletor', 26,  200,  90
    UNION ALL SELECT 'apcomp',   5,  400,  95 UNION ALL SELECT 'apcomp',  13,  600, 240
    UNION ALL SELECT 'apcomp',  19,   30, 600 UNION ALL SELECT 'apcomp',  27,  700,  50
    UNION ALL SELECT 'apcomp',  29,  100, 380
    UNION ALL SELECT 'aprec',    8,  640,  20 UNION ALL SELECT 'aprec',   24,  780,  22
    UNION ALL SELECT 'apadm',   15, 1100, 125
  )
SELECT c.chave, c.nome, c.onde, c.grupo, c.tipo, c.situacao, c.texto,
       (@hoje0 - e.d * 86400 + e.m * 60) * 1000,
       (@hoje0 - e.d * 86400 + (e.m + e.dur) * 60) * 1000
FROM eventos e JOIN tmp_demo_infra_cat c ON c.cod = e.cod
WHERE e.m + e.dur < 1440;

-- Início do histórico = 30 dias atrás (base da disponibilidade); preserva um início mais antigo.
INSERT INTO infraestrutura_coleta (id, inicioEm, ultimaEm)
VALUES (1, (@hoje0 - 30 * 86400) * 1000, @agora * 1000)
ON DUPLICATE KEY UPDATE inicioEm = LEAST(inicioEm, VALUES(inicioEm)), ultimaEm = GREATEST(ultimaEm, VALUES(ultimaEm));

DROP TEMPORARY TABLE IF EXISTS tmp_demo_infra_cat;


-- ===== layouts.portal.sql =====
SET NAMES utf8mb4;
-- ============================================================================
-- OpenDesk — dados de demonstração NO BANCO DO PORTAL para Layouts Integração e Pedidos por Layout.
--
-- Parte da tela não vem do ERP: o recebimento pelo FTP chega pelo coletor da VM
-- (POST /api/monitor-arquivos/ftp/exclusoes → indicadores_ftp_exclusao), e avisos, memória do
-- "reenvio" e o histórico dos Pedidos por Layout são tabelas do portal. Aqui elas são semeadas
-- sem mudar código:
--   monarq_destino                    2 destinos WhatsApp fictícios (só para os avisos terem a quem mandar)
--   indicadores_layout_visto          memória do layout em "reenvio solicitado" (ASSOCIAÇÃO ALFA)
--   indicadores_layout_recebimento    confirmação de recebimento ligada em 6 cards
--   indicadores_ftp_exclusao          exclusões do FTP dos últimos 14 dias + hoje (até agora)
--   indicadores_layout_aviso          1 aviso de atraso (30 min, recorrente)
--   indicadores_pedido_aviso          1 aviso de chegada de pedidos (job indicadores-aviso-recebimento)
--   indicadores_pedido_layout_hist    fotos de 30 em 30 min dos 13 dias anteriores (comparativo/sparkline)
--
-- ⚠️ Colunas TIMESTAMP: o portal conecta com timezone=Z, então grava/lê o horário UTC "de parede".
--    Por isso tudo aqui usa UTC_TIMESTAMP() (e SP = UTC − 3h), nunca NOW().
-- ⚠️ As exclusões do FTP são fotos: "recebido" só vale no dia (regra do portal). Rode de novo
--    uma vez por dia (é idempotente) para os cards voltarem a ficar verdes no dia seguinte.
-- Depende de services/demo-erp/seed.sql (lê demo_erp.erp_pedidos_layout) e de layouts.sql.
--   mysql.exe --default-character-set=utf8mb4 -h127.0.0.1 -P3307 -uroot -p < layouts.portal.sql
-- ============================================================================

USE opendesk;

SET @utc   := UTC_TIMESTAMP();
SET @sp    := @utc - INTERVAL 3 HOUR;          -- São Paulo (sem horário de verão)
SET @hoje  := DATE(@sp);

-- ─────────────── Destinos WhatsApp fictícios ───────────────
INSERT INTO monarq_destino (waContaId, tipo, identificador, nome, ativo, universal) VALUES
  ('monitor', 'contato', '5548999990101', 'Plantão Integrações (demo)', 1, 0),
  ('monitor', 'grupo',   'Integrações OpenDesk (demo)', 'Grupo Integrações (demo)', 1, 0)
ON DUPLICATE KEY UPDATE nome = VALUES(nome), ativo = 1;

SET @d1 := (SELECT id FROM monarq_destino WHERE waContaId = 'monitor' AND tipo = 'contato' AND identificador = '5548999990101');
SET @d2 := (SELECT id FROM monarq_destino WHERE waContaId = 'monitor' AND tipo = 'grupo' AND identificador = 'Integrações OpenDesk (demo)');

-- ─────────────── Reenvio solicitado: o portal "já viu" a ASSOCIAÇÃO ALFA exportando de hora em hora ───────────────
DELETE FROM indicadores_layout_visto WHERE chave = 'ASSOCIAÇÃO ALFA|D:\\erp\\assocalfa\\RS';
INSERT INTO indicadores_layout_visto (chave, ultimaEm, intervaloMin)
VALUES ('ASSOCIAÇÃO ALFA|D:\\erp\\assocalfa\\RS', (UNIX_TIMESTAMP() - 4 * 3600) * 1000, 60);

-- ─────────────── Confirmação de recebimento pelo FTP (configuração por card) ───────────────
DELETE FROM indicadores_layout_recebimento WHERE layoutChave IN (
  'REDE ALFA|D:\\erp\\redealfa\\SC\\pre\\Bkp', 'REDE ALFA|D:\\erp\\redealfa\\RS\\pre\\Bkp',
  'DROGA SUL|D:\\erp\\drogasul\\Condicoes', 'BETA RS|D:\\erp\\beta\\RS',
  'TETA|D:\\erp\\teta\\pedidos', 'FARMA PONTE|D:\\erp\\farmaponte\\estoque');
INSERT INTO indicadores_layout_recebimento (layoutChave, origens, ativo, avisarWhatsApp, destinoIds, dias, criadoPorId) VALUES
  ('REDE ALFA|D:\\erp\\redealfa\\SC\\pre\\Bkp',
     JSON_ARRAY(JSON_OBJECT('usuario', 'OPENDESKDIST\\redealfa', 'pasta', '/redealfa/opendesk/pre')),
     1, 1, JSON_ARRAY(@d1), JSON_ARRAY(1,2,3,4,5), NULL),
  ('REDE ALFA|D:\\erp\\redealfa\\RS\\pre\\Bkp',
     JSON_ARRAY(JSON_OBJECT('usuario', 'OPENDESKDIST\\redealfa', 'pasta', '/redealfa/opendesk/rs')),
     1, 0, JSON_ARRAY(), NULL, NULL),
  ('DROGA SUL|D:\\erp\\drogasul\\Condicoes',
     JSON_ARRAY(JSON_OBJECT('usuario', 'OPENDESKDIST\\drogasul', 'pasta', '/drogasul/opendesksc')),
     1, 0, JSON_ARRAY(), NULL, NULL),
  ('BETA RS|D:\\erp\\beta\\RS',
     JSON_ARRAY(JSON_OBJECT('usuario', 'OPENDESKDIST\\betars', 'pasta', '/betars/listas'),
                JSON_OBJECT('usuario', 'OPENDESKDIST\\betars', 'pasta', '/betars/listas/bkp')),
     1, 0, JSON_ARRAY(), NULL, NULL),
  ('TETA|D:\\erp\\teta\\pedidos',
     JSON_ARRAY(JSON_OBJECT('usuario', 'OPENDESKDIST\\teta', 'pasta', '/teta/pedidos')),
     1, 0, JSON_ARRAY(), NULL, NULL),
  ('FARMA PONTE|D:\\erp\\farmaponte\\estoque',
     JSON_ARRAY(JSON_OBJECT('usuario', 'OPENDESKDIST\\farmaponte', 'pasta', '/farmaponte/estoque')),
     1, 0, JSON_ARRAY(), NULL, NULL);

-- ─────────────── Exclusões do FTP (o cliente baixa e apaga) ───────────────
-- Agenda em minutos do dia (SP). Hoje fica só o que já aconteceu; a DROGA SUL não buscou hoje
-- (card "aguardando") e o RS da REDE ALFA busca só às 23:50 (aguardando quase o dia todo).
DELETE FROM indicadores_ftp_exclusao WHERE usuario IN (
  'OPENDESKDIST\\redealfa', 'OPENDESKDIST\\drogasul', 'OPENDESKDIST\\betars',
  'OPENDESKDIST\\teta', 'OPENDESKDIST\\farmaponte', 'OPENDESKDIST\\coopdelta');

INSERT IGNORE INTO indicadores_ftp_exclusao (ocorridoEm, usuario, pasta, arquivo, recebidoEm)
WITH RECURSIVE
  dias (d) AS (SELECT 0 UNION ALL SELECT d + 1 FROM dias WHERE d < 14),
  horas (h) AS (SELECT 0 UNION ALL SELECT h + 1 FROM horas WHERE h < 23),
  agenda (usuario, pasta, minuto, prefixo, arquivos, pula_hoje) AS (
              SELECT 'OPENDESKDIST\\redealfa', '/redealfa/opendesk/pre', 502, 'ErpSC_', 3, 0     -- 08:22, 3 ZIPs
    UNION ALL SELECT 'OPENDESKDIST\\redealfa', '/redealfa/opendesk/rs', 1430, 'ErpRS_', 1, 0     -- 23:50
    UNION ALL SELECT 'OPENDESKDIST\\drogasul', '/drogasul/opendesksc', 570, 'Condicoes_', 1, 1   -- 09:30, hoje não
    UNION ALL SELECT 'OPENDESKDIST\\betars', '/betars/listas', 465, 'ListaRS_', 2, 0             -- 07:45
    UNION ALL SELECT 'OPENDESKDIST\\farmaponte', '/farmaponte/estoque', 400, 'Estoque_', 1, 0    -- 06:40
    UNION ALL SELECT 'OPENDESKDIST\\farmaponte', '/farmaponte/estoque', 1115, 'Estoque_', 1, 0   -- 18:35
    UNION ALL SELECT 'OPENDESKDIST\\coopdelta', '/coopdelta/lista', 615, 'Lista_', 1, 0          -- 10:15 (sem card ligado: só sugestão)
    UNION ALL SELECT 'OPENDESKDIST\\teta', '/teta/pedidos', h * 60 + 12, 'Pedidos_', 1, 0 FROM horas  -- de hora em hora, :12
  ),
  arq (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM arq WHERE n < 3),
  linhas AS (
    SELECT CAST(@hoje - INTERVAL dias.d DAY AS DATETIME) + INTERVAL agenda.minuto MINUTE + INTERVAL 0 + (arq.n - 1) * 7 SECOND AS sp,
           agenda.usuario, agenda.pasta, agenda.prefixo, arq.n, dias.d, agenda.pula_hoje
    FROM dias CROSS JOIN agenda JOIN arq ON arq.n <= agenda.arquivos
  )
SELECT sp + INTERVAL 3 HOUR, usuario, pasta,
       CONCAT(prefixo, DATE_FORMAT(sp, '%Y_%m_%d'), IF(n > 1, CONCAT('_', n), ''),
              IF(prefixo = 'Pedidos_', CONCAT('_', LPAD(HOUR(sp), 2, '0')), ''),
              IF(prefixo IN ('ErpSC_', 'ErpRS_'), '.zip', '.txt')),
       sp + INTERVAL 3 HOUR + INTERVAL 40 SECOND
FROM linhas
WHERE sp + INTERVAL 3 HOUR <= @utc
  AND NOT (d = 0 AND pula_hoje = 1)
  AND NOT (prefixo = 'Pedidos_' AND d > 0 AND HOUR(sp) NOT BETWEEN 7 AND 20);

-- ─────────────── Aviso de ATRASO por WhatsApp (job layouts-integracao-aviso) ───────────────
DELETE e FROM indicadores_layout_aviso_envio e
  JOIN indicadores_layout_aviso a ON a.id = e.avisoId
 WHERE a.nome IN ('Plantão integrações (demo)', 'Redes críticas fora do horário (demo)');
DELETE FROM indicadores_layout_aviso WHERE nome IN ('Plantão integrações (demo)', 'Redes críticas fora do horário (demo)');
INSERT INTO indicadores_layout_aviso (nome, ativo, layoutChaves, limiteMin, recorrente, repetirMin, destinoIds, dias, criadoPorId) VALUES
  ('Plantão integrações (demo)', 1,
     JSON_ARRAY('ASSOCIADOS RS|D:\\erp\\associados\\RS', 'ETA RS|D:\\erp\\eta\\RS',
                'REDE ALFA|D:\\erp\\redealfa\\SC\\pre\\Bkp', 'REDE ALFA|D:\\erp\\redealfa\\RS\\pre\\Bkp',
                'ASSOCIAÇÃO ALFA|D:\\erp\\assocalfa\\RS', 'DROGARIA VIDA PLENA|D:\\erp\\vidaplena\\precos'),
     30, 1, 60, JSON_ARRAY(@d1, @d2), NULL, NULL),
  ('Redes críticas fora do horário (demo)', 0,
     JSON_ARRAY('ASSOCIADOS RS|D:\\erp\\associados\\RS', 'REDE ALFA|D:\\erp\\redealfa\\SC\\pre\\Bkp'),
     120, 0, 60, JSON_ARRAY(@d1), JSON_ARRAY(0, 6), NULL);

-- ─────────────── Aviso de RECEBIMENTO de pedidos (job indicadores-aviso-recebimento) ───────────────
DELETE FROM indicadores_pedido_aviso WHERE nome = 'Chegada de pedidos — redes principais (demo)';
INSERT INTO indicadores_pedido_aviso (nome, ativo, silencioMin, layouts, destinoIds, dias)
VALUES ('Chegada de pedidos — redes principais (demo)', 1, 3,
        JSON_ARRAY('REDE ALFA', 'BETA RS', 'ETA RS'), JSON_ARRAY(@d2), JSON_ARRAY(1,2,3,4,5));

-- ─────────────── Histórico dos Pedidos por Layout: 13 dias anteriores, de 30 em 30 min ───────────────
-- Base = o total do dia de hoje em demo_erp.erp_pedidos_layout, com um fator por dia (0,75–1,25)
-- e uma curva acumulada (os pedidos chegam entre 07:30 e 17:30). Hoje NÃO é mexido: é o job
-- indicadores-pedidos-layout-snapshot que grava.
INSERT INTO indicadores_pedido_layout_hist
  (dia, hhmm, estado, layout, qtdPedidos, valorPedido, qtdCortados, valorCortados, qtdTotal, capturadoEm)
WITH RECURSIVE
  dias (d) AS (SELECT 1 UNION ALL SELECT d + 1 FROM dias WHERE d < 13),
  slots (m) AS (SELECT 480 UNION ALL SELECT m + 30 FROM slots WHERE m < 1320),
  base AS (
    SELECT estado, layout,
           SUM(IF(status = 'aceito', qt_ped, 0)) AS qa, SUM(IF(status = 'aceito', vl_pedido, 0)) AS va,
           SUM(IF(status = 'cortado', qt_ped, 0)) AS qc, SUM(IF(status = 'cortado', vl_pedido, 0)) AS vc
    FROM demo_erp.erp_pedidos_layout
    WHERE estado IN ('SC', 'RS')
    GROUP BY estado, layout
  ),
  calc AS (
    SELECT DATE_FORMAT(@hoje - INTERVAL dias.d DAY, '%Y-%m-%d') AS dia,
           CONCAT(LPAD(FLOOR(slots.m / 60), 2, '0'), CHAR(58), LPAD(MOD(slots.m, 60), 2, '0')) AS hhmm,
           CAST(@hoje - INTERVAL dias.d DAY AS DATETIME) + INTERVAL slots.m MINUTE + INTERVAL 3 HOUR AS capturado,
           base.estado, base.layout,
           (0.75 + MOD(dias.d * 7 + CHAR_LENGTH(base.layout), 6) / 10)
             * LEAST(1, GREATEST(0.05, (slots.m - 450) / 600)) AS f,
           base.qa, base.va, base.qc, base.vc
    FROM dias CROSS JOIN slots CROSS JOIN base
  )
SELECT dia, hhmm, estado, layout,
       ROUND(qa * f), IF(ROUND(qa * f) = 0, 0, ROUND(va * f, 2)), ROUND(qc * f), IF(ROUND(qc * f) = 0, 0, ROUND(vc * f, 2)),
       ROUND(qa * f) + ROUND(qc * f), capturado
FROM calc
ON DUPLICATE KEY UPDATE
  qtdPedidos = VALUES(qtdPedidos), valorPedido = VALUES(valorPedido),
  qtdCortados = VALUES(qtdCortados), valorCortados = VALUES(valorCortados),
  qtdTotal = VALUES(qtdTotal), capturadoEm = VALUES(capturadoEm);


-- ===== portal_cliente.portal.sql =====
SET NAMES utf8mb4;
-- ═══════════════════════════════════════════════════════════════════════════════════════════════
-- Conta de DEMONSTRAÇÃO do Portal do Cliente (banco opendesk) — para entrar em /cliente sem passar
-- pelo primeiro acesso (que exige código enviado por e-mail).
--
--   login: cliente@opendesk.local  ·  senha: cliente123   (hash bcrypt custo 10)
--
-- A conta é do CLIENTE PAGADOR "Farmácia Bem Estar" (Cod_Cliente 50101, CNPJ 92.345.678/0001-24 no
-- ERP sintético — services/demo-erp/modulos/portal_cliente.sql), e o e-mail que "provou" o acesso
-- (`emailCadastro`) é o mesmo do cadastro dele no ERP: é isso que mantém o vínculo ATIVO quando o
-- login revalida o pagador contra a consulta `portal_cliente_cadastro`.
--
-- As lojas abaixo são só o ponto de partida: a cada login o portal refaz o espelho a partir de
-- `portal_cliente_lojas_pagador` (verificadoEm = 0 força a revalidação também no 1º uso de loja).
-- Idempotente: pode rodar de novo, e restaura a senha/ativação da conta demo.
-- ═══════════════════════════════════════════════════════════════════════════════════════════════
USE opendesk;

INSERT INTO externo_conta (email, nome, passwordHash, ativo, versaoSessao, origem)
VALUES ('cliente@opendesk.local', 'Cliente Demo (Farmácia Bem Estar)',
        '$2b$10$SlnCSkL4r/fJFR65TVgIhuFnLLMaa7Qci4M.Rhv3CtMydUXr4IazK', 1, 0, NULL)
ON DUPLICATE KEY UPDATE
  nome = VALUES(nome),
  passwordHash = VALUES(passwordHash),
  ativo = 1,
  desabilitadoEm = NULL,
  desabilitadoPorId = NULL;

SET @conta := (SELECT id FROM externo_conta WHERE email = 'cliente@opendesk.local');

INSERT INTO externo_pagador (contaId, codPagador, cnpj, razaoSocial, fantasia, emailCadastro, situacao, motivoSuspensao, verificadoEm, suspensoEm)
VALUES (@conta, 50101, '92345678000124', 'Farmácia Bem Estar Ltda', 'Farmácia Bem Estar',
        'cliente@opendesk.local', 'ativo', NULL, 0, NULL)
ON DUPLICATE KEY UPDATE
  cnpj = VALUES(cnpj),
  razaoSocial = VALUES(razaoSocial),
  fantasia = VALUES(fantasia),
  emailCadastro = VALUES(emailCadastro),
  situacao = 'ativo',
  motivoSuspensao = NULL,
  suspensoEm = NULL,
  verificadoEm = 0;

SET @pagador := (SELECT id FROM externo_pagador WHERE contaId = @conta AND codPagador = 50101);

INSERT INTO externo_vinculo (contaId, pagadorId, cnpj, codCliente, razaoSocial, fantasia) VALUES
  (@conta, @pagador, '92345678000124', 50101, 'Farmácia Bem Estar Ltda', 'Farmácia Bem Estar'),
  (@conta, @pagador, '92345678000205', 50102, 'Farmácia Bem Estar Ltda', 'Farmácia Bem Estar - Centro'),
  (@conta, @pagador, '92345678000396', 50103, 'Farmácia Bem Estar Ltda', 'Farmácia Bem Estar - Trindade')
ON DUPLICATE KEY UPDATE
  pagadorId = VALUES(pagadorId),
  codCliente = VALUES(codCliente),
  razaoSocial = VALUES(razaoSocial),
  fantasia = VALUES(fantasia);

SELECT c.id, c.email, c.ativo, p.codPagador, p.situacao, COUNT(v.id) AS lojas
FROM externo_conta c
JOIN externo_pagador p ON p.contaId = c.id
LEFT JOIN externo_vinculo v ON v.pagadorId = p.id
WHERE c.email = 'cliente@opendesk.local'
GROUP BY c.id, c.email, c.ativo, p.codPagador, p.situacao;
