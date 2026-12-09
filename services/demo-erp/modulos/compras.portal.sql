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
