-- Gerado por services/demo-erp/montar.mjs a partir de modulos/*.sql — não edite à mão.
SET NAMES utf8mb4;
USE demo_erp;

-- ===== compras.sql =====
-- ============================================================================
-- OpenDesk — demo-erp, módulo COMPRAS (dados FICTÍCIOS).
-- Alimenta as consultas de services/demo-erp/modulos/compras.queries.json:
--   mapa_compras_produtos / mapa_compras_entradas  → Gestão de Negócios › Mapa de Compras
--   fornecedores_classificacao                      → Classificação de Fornecedores (+ alerta)
--   repasses_compras / repasses_devolucoes          → Contratos › Repasses (apuração)
--
-- Reaproveita os códigos 1001–1080 de erp_produtos (descrição, estoque, lote e vendas do
-- estabelecimento "de origem" do produto) e acrescenta 29 itens não-medicamento (5101–5129).
-- Fabricantes e fornecedores são fictícios (o agrupamento segue o do seed: MOD(n, 6)).
-- Datas relativas a CURDATE(): a demo parece sempre atual.
--
-- Aplicar (idempotente):
--   mysql.exe --default-character-set=utf8mb4 -h127.0.0.1 -P3307 -uroot -pdev < services/demo-erp/modulos/compras.sql
-- Contratos de demonstração no portal: services/demo-erp/modulos/compras.portal.sql
-- ============================================================================
SET NAMES utf8mb4;
USE demo_erp;

DROP TABLE IF EXISTS erp_compras_devolucoes;
DROP TABLE IF EXISTS erp_compras_notas_venda;
DROP TABLE IF EXISTS erp_compras_entradas;
DROP TABLE IF EXISTS erp_compras_estoque;
DROP TABLE IF EXISTS erp_compras_produtos;
DROP TABLE IF EXISTS erp_compras_fabricantes;

-- ─────────────────────────── Fabricantes × fornecedores ───────────────────────────
-- Um fornecedor pode ter mais de um fabricante (a Distribuidora Horizonte Sul tem dois): exercita
-- o filtro de fabricante do Mapa e o "fornecedor misto" da Classificação.
CREATE TABLE erp_compras_fabricantes (
  cod_fabricante INT PRIMARY KEY,
  fabricante VARCHAR(60) NOT NULL,            -- fantasia
  cod_fornecedor INT NOT NULL,
  fornecedor VARCHAR(120) NOT NULL            -- razão social do fornecedor
) ENGINE=InnoDB;

INSERT INTO erp_compras_fabricantes VALUES
 (101, 'GENERIX',     5001, 'LABORATORIO GENERIX FARMACEUTICA LTDA'),
 (102, 'MEDIVALE',    5002, 'MEDIVALE INDUSTRIA FARMACEUTICA S.A.'),
 (103, 'EUROSUL',     5003, 'EUROSUL LABORATORIOS LTDA'),
 (104, 'NEOVITA',     5004, 'NEOVITA QUIMICA FARMACEUTICA LTDA'),
 (105, 'ACQUAPHARMA', 5005, 'ACQUAPHARMA LABORATORIOS S.A.'),
 (106, 'SANTAFARMA',  5006, 'SANTAFARMA MEDICAMENTOS LTDA'),
 (107, 'BELLAPELE',   5007, 'BELLAPELE COSMETICOS LTDA'),
 (108, 'NUTRIVITTA',  5008, 'NUTRIVITTA ALIMENTOS E SUPLEMENTOS LTDA'),
 (109, 'VITANATUS',   5009, 'DISTRIBUIDORA HORIZONTE SUL LTDA'),
 (110, 'CUIDAMAIS',   5009, 'DISTRIBUIDORA HORIZONTE SUL LTDA'),
 (111, 'ORTOVIDA',    5011, 'ORTOVIDA PRODUTOS ORTOPEDICOS LTDA');

-- ─────────────────────────── Cadastro de produto ───────────────────────────
CREATE TABLE erp_compras_produtos (
  codigo INT PRIMARY KEY,
  descricao VARCHAR(160) NOT NULL,
  ean VARCHAR(14) NOT NULL DEFAULT '',
  ref_fabricante VARCHAR(30) NOT NULL,
  cod_fabricante INT NOT NULL,
  qtd_caixa INT NOT NULL,                     -- 0 = caixa sem cadastro (o mapa usa 1)
  preco_fabrica DECIMAL(12,4) NOT NULL,
  pmc DECIMAL(12,4) NOT NULL,
  ncm VARCHAR(10) NOT NULL DEFAULT '',
  cla_tri VARCHAR(60) NOT NULL DEFAULT '',    -- classe tributária ("MED GEN …", "PER …", "ALI …", "DOM …")
  categoria_erp VARCHAR(30) NOT NULL,         -- 'Medicamentos' | 'Não Medicamentos'
  venda_base INT NOT NULL DEFAULT 0,          -- só para gerar o estoque dos itens 51xx
  bloqueado_compra TINYINT NOT NULL DEFAULT 0,
  ativo TINYINT NOT NULL DEFAULT 1,
  KEY (cod_fabricante)
) ENGINE=InnoDB;

-- 1001–1080: os medicamentos do seed. Casos: classe "MED LIB OUT" (curadoria Genéricos e
-- Similares), um produto sem NCM nem classe (sem sugestão), caixas sem cadastro.
INSERT INTO erp_compras_produtos
  (codigo, descricao, ean, ref_fabricante, cod_fabricante, qtd_caixa, preco_fabrica, pmc, ncm, cla_tri, categoria_erp)
SELECT
  p.codigo,
  p.nome,
  CONCAT('789', LPAD(MOD(p.codigo * 104729, 1000000000), 9, '0'), MOD(p.codigo, 10)),
  CONCAT('RF', 101 + MOD(p.codigo - 1000, 6), '-', LPAD(p.codigo - 1000, 4, '0')),
  101 + MOD(p.codigo - 1000, 6),
  IF(MOD(p.codigo - 1000, 17) = 0, 0, ELT(1 + MOD(p.codigo - 1000, 4), 12, 24, 30, 48)),
  ROUND(p.custo_medio_liquido * 1.18, 4),
  ROUND(p.custo_medio_liquido * 1.18 * 1.385, 4),
  IF(p.codigo = 1037, '', '30049099'),
  CASE WHEN p.codigo = 1037 THEN ''
       WHEN MOD(p.codigo - 1000, 11) = 4 THEN 'MED LIB OUT'
       WHEN MOD(p.codigo - 1000, 3) = 0 THEN 'MED GEN LISTA POSITIVA'
       WHEN MOD(p.codigo - 1000, 3) = 1 THEN 'MED LIB SIM LISTA NEGATIVA'
       ELSE 'MED REF LISTA POSITIVA' END,
  IF(p.categoria = 'Medicamentos', 'Medicamentos', 'Não Medicamentos')
FROM erp_produtos p;

-- 5101–5129: higiene e beleza, alimentos, fitoterápicos e correlatos. Casos: vitamina com classe
-- MED num fornecedor de alimentos (diverge), NCM sem regra, produto sem NCM, sem EAN, bloqueado.
INSERT INTO erp_compras_produtos
  (codigo, descricao, ean, ref_fabricante, cod_fabricante, qtd_caixa, preco_fabrica, pmc, ncm, cla_tri, categoria_erp, venda_base, bloqueado_compra)
SELECT codigo, descricao,
       IF(codigo = 5129, '', CONCAT('789', LPAD(MOD(codigo * 104729, 1000000000), 9, '0'), MOD(codigo, 10))),
       CONCAT('RF', cod_fabricante, '-', codigo), cod_fabricante, caixa, pf, ROUND(pf * 1.42, 4), ncm, cla, cat, vb, bloq
FROM (
            SELECT 5101 codigo, 'SHAMPOO ANTICASPA 200ML' descricao, 107 cod_fabricante, 12 caixa, 14.90 pf, '33051000' ncm, 'PER SHAMPOO' cla, 'Não Medicamentos' cat, 60 vb, 0 bloq
  UNION ALL SELECT 5102, 'CONDICIONADOR HIDRATANTE 200ML', 107, 12, 15.40, '33059000', 'PER CAPILAR', 'Não Medicamentos', 35, 0
  UNION ALL SELECT 5103, 'SABONETE GLICERINADO 90G', 107, 48, 2.35, '34011190', 'PER SABONETE', 'Não Medicamentos', 180, 0
  UNION ALL SELECT 5104, 'PROTETOR SOLAR FPS50 120ML', 107, 6, 42.80, '33049910', 'PER DERMO', 'Não Medicamentos', 25, 0
  UNION ALL SELECT 5105, 'DESODORANTE ROLL-ON 50ML', 107, 24, 8.70, '33072010', 'PER DESODORANTE', 'Não Medicamentos', 70, 0
  UNION ALL SELECT 5106, 'CREME DENTAL MENTA 90G', 107, 72, 3.95, '33061000', 'PER HIGIENE ORAL', 'Não Medicamentos', 150, 0
  UNION ALL SELECT 5107, 'ESCOVA DENTAL MACIA', 107, 12, 4.60, '96032100', 'PER HIGIENE ORAL', 'Não Medicamentos', 90, 0
  UNION ALL SELECT 5108, 'HIDRATANTE CORPORAL 400ML', 107, 12, 19.90, '33049990', 'PER DERMO', 'Não Medicamentos', 20, 0
  UNION ALL SELECT 5109, 'SUPLEMENTO VITAMINICO A-Z 60CPR', 108, 12, 24.50, '21069030', 'ALI SUPLEMENTO', 'Não Medicamentos', 40, 0
  UNION ALL SELECT 5110, 'WHEY PROTEIN BAUNILHA 900G', 108, 6, 89.00, '21061000', 'ALI SUPLEMENTO', 'Não Medicamentos', 12, 0
  UNION ALL SELECT 5111, 'COMPOSTO LACTEO INFANTIL 800G', 108, 12, 38.20, '19019020', 'ALI INFANTIL', 'Não Medicamentos', 30, 0
  UNION ALL SELECT 5112, 'BARRA DE PROTEINA 45G', 108, 24, 5.10, '19041000', 'ALI', 'Não Medicamentos', 85, 0
  UNION ALL SELECT 5113, 'OMEGA 3 1000MG 120CAPS', 108, 12, 31.70, '15041000', 'ALI SUPLEMENTO', 'Não Medicamentos', 22, 0
  UNION ALL SELECT 5114, 'VITAMINA D3 2000UI 30CAPS', 108, 24, 18.40, '30045000', 'MED LIB OUT VITAMINA', 'Medicamentos', 55, 0
  UNION ALL SELECT 5115, 'CHA DE CAMOMILA 10 SACHES', 109, 24, 4.20, '09024000', 'ALI', 'Não Medicamentos', 45, 0
  UNION ALL SELECT 5116, 'FITOTERAPICO PASSIFLORA 30CPR', 109, 12, 21.30, '30049069', 'MED LIB OUT FITOTERAPICO', 'Medicamentos', 28, 0
  UNION ALL SELECT 5117, 'GUARANA EM PO 100G', 109, 12, 9.80, '21069090', 'ALI', 'Não Medicamentos', 18, 0
  UNION ALL SELECT 5118, 'XAROPE DE GUACO 120ML', 109, 24, 11.60, '30049069', 'MED LIB SIM FITOTERAPICO', 'Medicamentos', 50, 0
  UNION ALL SELECT 5119, 'PROPOLIS SPRAY 30ML', 109, 24, 13.90, '30049099', '', 'Medicamentos', 33, 0
  UNION ALL SELECT 5120, 'SERINGA DESCARTAVEL 5ML C/100', 110, 10, 46.00, '90183119', 'DOM CORRELATO', 'Não Medicamentos', 15, 0
  UNION ALL SELECT 5121, 'CURATIVO ADESIVO C/40', 110, 24, 6.30, '30051090', 'DOM CORRELATO', 'Não Medicamentos', 75, 0
  UNION ALL SELECT 5122, 'TERMOMETRO DIGITAL', 110, 10, 17.50, '90251190', 'DOM', 'Não Medicamentos', 14, 0
  UNION ALL SELECT 5123, 'LUVA PROCEDIMENTO M C/100', 110, 10, 29.90, '40151900', 'DOM', 'Não Medicamentos', 26, 0
  UNION ALL SELECT 5124, 'FRALDA GERIATRICA G C/8', 110, 8, 22.40, '96190000', 'PER FRALDA', 'Não Medicamentos', 40, 0
  UNION ALL SELECT 5125, 'ALGODAO HIDROFILO 50G', 110, 50, 3.10, '56012190', 'DOM', 'Não Medicamentos', 65, 0
  UNION ALL SELECT 5126, 'BOLSA TERMICA GEL', 110, 12, 12.80, '38249999', '', 'Não Medicamentos', 9, 0
  UNION ALL SELECT 5127, 'MUNHEQUEIRA ELASTICA M', 111, 6, 27.00, '63079090', 'ORTOPEDICO', 'Não Medicamentos', 0, 0
  UNION ALL SELECT 5128, 'MEIA DE COMPRESSAO 3/4 M', 111, 6, 63.00, '61159500', 'ORTOPEDICO', 'Não Medicamentos', 0, 0
  UNION ALL SELECT 5129, 'COLAR CERVICAL ESPUMA', 111, 6, 34.00, '', '', 'Não Medicamentos', 0, 1
) x;

-- ─────────────────────────── Estoque e venda por estabelecimento ───────────────────────────
-- Uma linha por (estabelecimento, produto). Para 1001–1080, o estabelecimento de origem do seed
-- repete o estoque, o lote e as vendas de erp_produtos (coerente com Rupturas/Validades); o outro
-- estabelecimento tem números próprios.
CREATE TABLE erp_compras_estoque (
  cod_estabe INT NOT NULL,                    -- 1 = SC, 2 = RS
  cod_produto INT NOT NULL,
  estoque INT NOT NULL,
  qtd_pedido_compra INT NOT NULL,             -- pedido em aberto (inclui o já faturado)
  qtd_em_transito INT NOT NULL,               -- nota emitida pelo fornecedor, não recebida
  venda_m6 INT NOT NULL, venda_m5 INT NOT NULL, venda_m4 INT NOT NULL,
  venda_m3 INT NOT NULL, venda_m2 INT NOT NULL, venda_m1 INT NOT NULL,
  venda_mes_atual INT NOT NULL,
  lote VARCHAR(30) NULL,
  validade_lote DATE NULL,
  estoque_lote INT NULL,
  preco_ult_entrada DECIMAL(12,4) NOT NULL DEFAULT 0,
  data_ult_entrada DATE NULL,
  PRIMARY KEY (cod_estabe, cod_produto)
) ENGINE=InnoDB;

INSERT INTO erp_compras_estoque
  (cod_estabe, cod_produto, estoque, qtd_pedido_compra, qtd_em_transito,
   venda_m6, venda_m5, venda_m4, venda_m3, venda_m2, venda_m1, venda_mes_atual, lote, validade_lote, estoque_lote)
SELECT b.cod_estabe, b.codigo, b.estoque,
       IF(MOD(b.codigo + b.cod_estabe, 5) = 0, b.cx * 4, 0),
       IF(MOD(b.codigo + b.cod_estabe, 10) = 0, b.cx * 2, 0),
       IF(b.zerado, 0, GREATEST(0, b.m1 + MOD(b.codigo * 3, 13) - 6)),
       IF(b.zerado, 0, GREATEST(0, b.m2 + MOD(b.codigo * 11, 9) - 3)),
       IF(b.zerado, 0, GREATEST(0, b.m1 + MOD(b.codigo * 5, 11) - 5)),
       IF(b.zerado, 0, GREATEST(0, b.m2 + MOD(b.codigo * 7, 9) - 4)),
       IF(b.zerado, 0, b.m2), IF(b.zerado, 0, b.m1), IF(b.zerado, 0, b.atual),
       b.lote, b.validade, b.estoque_lote
FROM (
  SELECT e.cod_estabe, p.codigo,
         IF(c.qtd_caixa > 0, c.qtd_caixa, 1) AS cx,
         MOD(p.codigo - 1000, 19) = 0 AS zerado,
         IF(p.cod_estabe = e.cod_estabe, p.qtd_estoque, MOD(p.codigo * 13, 90)) AS estoque,
         IF(p.cod_estabe = e.cod_estabe, p.qtd_venda_mes_anterior, FLOOR(p.qtd_venda_mes_anterior * 0.5)) AS m1,
         IF(p.cod_estabe = e.cod_estabe, p.qtd_venda_2m_anterior, FLOOR(p.qtd_venda_2m_anterior * 0.5)) AS m2,
         IF(p.cod_estabe = e.cod_estabe, p.qtd_venda_mes_atual, FLOOR(p.qtd_venda_mes_atual * 0.5)) AS atual,
         IF(p.cod_estabe = e.cod_estabe, p.lote,
            IF(MOD(p.codigo * 13, 90) > 0, CONCAT('L', p.codigo, 'B'), NULL)) AS lote,
         IF(p.cod_estabe = e.cod_estabe, p.validade_lote,
            IF(MOD(p.codigo * 13, 90) > 0, DATE_ADD(CURDATE(), INTERVAL 120 + MOD(p.codigo * 29, 400) DAY), NULL)) AS validade,
         IF(p.cod_estabe = e.cod_estabe, p.estoque_lote,
            IF(MOD(p.codigo * 13, 90) > 0, GREATEST(1, MOD(p.codigo * 13, 90) - MOD(p.codigo, 10)), NULL)) AS estoque_lote
  FROM (SELECT 1 AS cod_estabe UNION ALL SELECT 2) e
  CROSS JOIN erp_produtos p
  JOIN erp_compras_produtos c ON c.codigo = p.codigo
) b;

INSERT INTO erp_compras_estoque
  (cod_estabe, cod_produto, estoque, qtd_pedido_compra, qtd_em_transito,
   venda_m6, venda_m5, venda_m4, venda_m3, venda_m2, venda_m1, venda_mes_atual, lote, validade_lote, estoque_lote)
SELECT b.cod_estabe, b.codigo, b.estoque,
       IF(MOD(b.codigo + b.cod_estabe, 4) = 0, b.qtd_caixa * 3, 0),
       IF(MOD(b.codigo + b.cod_estabe, 8) = 0, b.qtd_caixa, 0),
       ROUND(b.vb * (0.7 + MOD(b.codigo + 6, 5) / 10)),
       ROUND(b.vb * (0.8 + MOD(b.codigo + 5, 5) / 10)),
       ROUND(b.vb * (0.7 + MOD(b.codigo + 4, 6) / 10)),
       ROUND(b.vb * (0.8 + MOD(b.codigo + 3, 5) / 10)),
       ROUND(b.vb * (0.9 + MOD(b.codigo + 2, 4) / 10)),
       ROUND(b.vb * (0.8 + MOD(b.codigo + 1, 5) / 10)),
       ROUND(b.vb * (0.2 + MOD(b.codigo, 3) / 10)),
       IF(b.estoque > 0, CONCAT('L', b.codigo, IF(b.cod_estabe = 1, 'S', 'R')), NULL),
       IF(b.estoque > 0, DATE_ADD(CURDATE(), INTERVAL 90 + MOD(b.codigo * 37 + b.cod_estabe * 50, 600) DAY), NULL),
       IF(b.estoque > 0, GREATEST(1, b.estoque - MOD(b.codigo, 12)), NULL)
FROM (
  SELECT e.cod_estabe, c.codigo, c.qtd_caixa,
         IF(e.cod_estabe = 1, c.venda_base, ROUND(c.venda_base * 0.7)) AS vb,
         IF(MOD(c.codigo + e.cod_estabe, 7) = 0, 0, 15 + MOD(c.codigo * (e.cod_estabe + 5), 140)) AS estoque
  FROM (SELECT 1 AS cod_estabe UNION ALL SELECT 2) e
  JOIN erp_compras_produtos c ON c.codigo >= 5101
) b;

-- Lotes já vencidos (a coluna de validade fica vermelha no mapa) e um lote curto.
UPDATE erp_compras_estoque SET validade_lote = DATE_SUB(CURDATE(), INTERVAL 12 DAY) WHERE cod_estabe = 1 AND cod_produto = 1015;
UPDATE erp_compras_estoque SET validade_lote = DATE_SUB(CURDATE(), INTERVAL 3 DAY)  WHERE cod_estabe = 2 AND cod_produto = 5104;
UPDATE erp_compras_estoque SET validade_lote = DATE_ADD(CURDATE(), INTERVAL 20 DAY) WHERE cod_estabe = 2 AND cod_produto = 1058;

-- ─────────────────────────── Notas de compra (entradas, últimos 12 meses) ───────────────────────────
-- 2 a 5 entradas por produto e estabelecimento. No estabelecimento de origem, a mais recente cai na
-- "Data Última Compra" do seed e traz o lote dele. A Ortovida não tem compra no período.
CREATE TABLE erp_compras_entradas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  cod_estabe INT NOT NULL,
  cod_produto INT NOT NULL,
  nota VARCHAR(20) NOT NULL,
  dat_emissao DATE NOT NULL,
  dat_entrada DATE NOT NULL,
  lote VARCHAR(30) NOT NULL,
  quantidade INT NOT NULL,
  preco_unitario DECIMAL(12,4) NOT NULL,
  desconto_perc DECIMAL(6,2) NOT NULL,
  preco_fabrica DECIMAL(12,4) NOT NULL,
  KEY (cod_estabe, cod_produto, dat_entrada)
) ENGINE=InnoDB;

INSERT INTO erp_compras_entradas
  (cod_estabe, cod_produto, nota, dat_emissao, dat_entrada, lote, quantidade, preco_unitario, desconto_perc, preco_fabrica)
WITH RECURSIVE k(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM k WHERE n < 4),
base AS (
  SELECT s.cod_estabe, c.codigo, c.qtd_caixa, c.preco_fabrica, p.lote AS lote_seed,
         (p.cod_estabe = s.cod_estabe) AS origem,
         IF(p.cod_estabe = s.cod_estabe, DATEDIFF(CURDATE(), p.data_ultima_compra), 3 + MOD(c.codigo * 7, 40)) AS d0
  FROM erp_compras_estoque s
  JOIN erp_compras_produtos c ON c.codigo = s.cod_produto
  LEFT JOIN erp_produtos p ON p.codigo = c.codigo
  WHERE c.cod_fabricante <> 111
),
geradas AS (
  SELECT b.*, k.n,
         b.d0 + k.n * 65 + IF(k.n = 0, 0, MOD(b.codigo * (k.n + 1), 20)) AS dias,
         ELT(1 + MOD(b.codigo + k.n, 4), 0, 5, 10, 12.5) AS desc_perc,
         ROUND(b.preco_fabrica * (1 - k.n * 0.015), 4) AS pf_hist
  FROM base b JOIN k ON k.n <= 1 + MOD(b.codigo, 4)
)
SELECT g.cod_estabe, g.codigo,
       CONCAT(LPAD(MOD(g.codigo * 37 + g.n * 911 + g.cod_estabe * 5003, 90000) + 10000, 6, '0')),
       DATE_SUB(CURDATE(), INTERVAL g.dias + 2 + MOD(g.codigo + g.n, 4) DAY),
       DATE_SUB(CURDATE(), INTERVAL g.dias DAY),
       IF(g.n = 0 AND g.origem AND g.lote_seed IS NOT NULL, g.lote_seed, CONCAT('L', g.codigo, '-', LPAD(12 - g.n, 2, '0'))),
       IF(g.qtd_caixa > 0, g.qtd_caixa, 1) * (2 + MOD(g.codigo + g.n * 3, 6)),
       ROUND(g.pf_hist * (1 - g.desc_perc / 100), 4),
       g.desc_perc,
       g.pf_hist
FROM geradas g
WHERE g.dias <= 360;

UPDATE erp_compras_estoque s
JOIN (
  SELECT e.cod_estabe, e.cod_produto, e.preco_unitario, e.dat_entrada,
         ROW_NUMBER() OVER (PARTITION BY e.cod_estabe, e.cod_produto ORDER BY e.dat_entrada DESC, e.id DESC) AS rn
  FROM erp_compras_entradas e
) u ON u.cod_estabe = s.cod_estabe AND u.cod_produto = s.cod_produto AND u.rn = 1
SET s.preco_ult_entrada = u.preco_unitario, s.data_ult_entrada = u.dat_entrada;

-- ─────────────────────────── Repasses: notas de venda a clientes ───────────────────────────
-- Itens de nota de venda faturada dos clientes com contrato de repasse (CNPJs fictícios com DV
-- válido; os mesmos de compras.portal.sql). ~170 dias para trás, sem domingos.
--   91234501000198  Farmácia Bem Estar (SC)            — compra bem: passa da 1ª faixa
--   92345602000107  Drogaria Vida Plena matriz (SC)    — compra pouco: não atinge o mínimo
--   92345602000280  Drogaria Vida Plena filial (SC)
--   94567804000110  Farmácia Saúde & Cia (RS)          ┐
--   95678905000121  Drogaria Ponte Nova (RS)           ├ lojas da Associação Farmácias do Vale
--   96789006000169  Farmácia Central do Vale (RS)      ┘
--   97890107000194  Farmácia São Lucas (SC)            — contrato vencido
-- Política: ~1 item em 6 sai em política OL (OL_INDUSTRIA_ALFA, OL_PDV_NEOVITA, OL_REDE_SAUDE).
CREATE TABLE erp_compras_notas_venda (
  cnpj VARCHAR(14) NOT NULL,
  serie VARCHAR(3) NOT NULL,
  nota INT NOT NULL,
  dat_emissao DATE NOT NULL,
  cod_produto INT NOT NULL,
  politica VARCHAR(60) NULL,
  quantidade INT NOT NULL,
  valor DECIMAL(14,2) NOT NULL,
  PRIMARY KEY (cnpj, serie, nota, cod_produto),
  KEY (cnpj, dat_emissao)
) ENGINE=InnoDB;

INSERT INTO erp_compras_notas_venda (cnpj, serie, nota, dat_emissao, cod_produto, politica, quantidade, valor)
WITH RECURSIVE dias(k) AS (SELECT 1 UNION ALL SELECT k + 1 FROM dias WHERE k < 170),
itens(j) AS (SELECT 0 UNION ALL SELECT j + 1 FROM itens WHERE j < 5),
cli AS (
            SELECT '91234501000198' cnpj, 1 estabe, 4 freq, 5 qtd_itens, 1.30 fator, 1 semente
  UNION ALL SELECT '92345602000107', 1, 9, 4, 0.60, 2
  UNION ALL SELECT '92345602000280', 1, 12, 3, 0.50, 5
  UNION ALL SELECT '94567804000110', 2, 6, 5, 0.80, 3
  UNION ALL SELECT '95678905000121', 2, 6, 5, 0.70, 4
  UNION ALL SELECT '96789006000169', 2, 7, 4, 0.80, 6
  UNION ALL SELECT '97890107000194', 1, 10, 4, 0.70, 7
),
notas AS (
  SELECT c.*, DATE_SUB(CURDATE(), INTERVAL d.k DAY) AS dat
  FROM cli c JOIN dias d ON MOD(d.k + c.semente, c.freq) = 0
  WHERE DAYOFWEEK(DATE_SUB(CURDATE(), INTERVAL d.k DAY)) <> 1
),
numeradas AS (SELECT n.*, ROW_NUMBER() OVER (ORDER BY n.dat, n.cnpj) AS seq FROM notas n),
prods AS (
  SELECT codigo, preco_fabrica, cod_fabricante,
         ROW_NUMBER() OVER (ORDER BY codigo) AS rn, COUNT(*) OVER () AS tot
  FROM erp_compras_produtos WHERE ativo = 1 AND bloqueado_compra = 0 AND cod_fabricante <> 111
)
SELECT n.cnpj, '1', 300000 + n.seq, n.dat, p.codigo,
       CASE WHEN MOD(n.seq + i.j, 6) = 0 THEN ELT(1 + MOD(p.cod_fabricante, 3), 'OL_INDUSTRIA_ALFA', 'OL_PDV_NEOVITA', 'OL_REDE_SAUDE')
            WHEN MOD(n.seq, 4) = 0 THEN 'CAMPANHA SAZONAL'
            ELSE CONCAT('TABELA BASE ', IF(n.estabe = 1, 'SC', 'RS')) END,
       GREATEST(1, ROUND((3 + MOD(n.seq * 3 + i.j * 11, 25)) * n.fator)),
       ROUND(GREATEST(1, ROUND((3 + MOD(n.seq * 3 + i.j * 11, 25)) * n.fator)) * p.preco_fabrica * 0.88, 2)
FROM numeradas n
JOIN itens i ON i.j < n.qtd_itens
JOIN prods p ON p.rn = 1 + MOD(n.seq * 7 + i.j * 17 + n.semente, p.tot);

-- ─────────────────────────── Repasses: devoluções de cliente ───────────────────────────
-- ~1 item em 17 volta 1 a 6 dias depois (devolução total, metade ou 30%). Um terço sem a nota de
-- origem (a apuração acha pela última compra) e uma devolução de produto que a loja nunca comprou
-- (venda de origem não encontrada).
CREATE TABLE erp_compras_devolucoes (
  protocolo INT PRIMARY KEY,
  nota INT NULL,                              -- nota de devolução emitida pelo cliente
  cnpj VARCHAR(14) NOT NULL,
  dat_entrada DATE NOT NULL,
  cod_motivo VARCHAR(40) NULL,
  cod_produto INT NOT NULL,
  valor DECIMAL(14,2) NOT NULL,
  serie_origem VARCHAR(3) NULL,
  nota_origem INT NULL,
  KEY (cnpj, dat_entrada)
) ENGINE=InnoDB;

INSERT INTO erp_compras_devolucoes (protocolo, nota, cnpj, dat_entrada, cod_motivo, cod_produto, valor, serie_origem, nota_origem)
SELECT 80000 + ROW_NUMBER() OVER (ORDER BY v.dat_emissao, v.cnpj, v.nota, v.cod_produto),
       700000 + ROW_NUMBER() OVER (ORDER BY v.dat_emissao, v.cnpj, v.nota, v.cod_produto),
       v.cnpj,
       DATE_ADD(v.dat_emissao, INTERVAL 1 + MOD(v.nota, 6) DAY),
       ELT(1 + MOD(v.nota + v.cod_produto, 4), 'AVARIA', 'VALIDADE CURTA', 'PEDIDO EM DUPLICIDADE', 'ERRO DE SEPARACAO'),
       v.cod_produto,
       ROUND(v.valor * ELT(1 + MOD(v.nota, 3), 1, 0.5, 0.3), 2),
       IF(MOD(v.nota, 3) = 2, NULL, v.serie),
       IF(MOD(v.nota, 3) = 2, NULL, v.nota)
FROM erp_compras_notas_venda v
WHERE MOD(v.nota * 3 + v.cod_produto, 17) = 0
  AND DATE_ADD(v.dat_emissao, INTERVAL 1 + MOD(v.nota, 6) DAY) <= CURDATE();

INSERT INTO erp_compras_devolucoes (protocolo, nota, cnpj, dat_entrada, cod_motivo, cod_produto, valor, serie_origem, nota_origem)
VALUES (89999, 799999, '91234501000198',
        DATE_ADD(DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 1 MONTH), '%Y-%m-01'), INTERVAL 9 DAY),
        'MERCADORIA NAO PEDIDA', 5128, 189.00, NULL, NULL);


-- ===== layouts.sql =====
SET NAMES utf8mb4;
-- ============================================================================
-- OpenDesk — demo-erp, módulo LAYOUTS DE INTEGRAÇÃO (Indicadores → Layouts Integração + TV).
--
-- Fonte da tela: consulta nomeada "Layouts_integracao" (codigoQuery 1051 no ERP real), que o
-- portal lê em server/erpQueries.ts → fetchLayoutsIntegracao e interpreta em
-- shared/layoutsIntegracao.ts (colunas Des_Grupo, Qtd_MinIntervMov, Dat_UltExpCad,
-- Dat_ProxAcionamento, Des_DirCad, Tip_Priori, Des_ExtPadPed).
--
-- A tabela guarda só o CADASTRO de cada layout e o "modo" da demonstração; os horários são
-- calculados pela consulta a cada leitura (layouts.queries.json), relativos ao relógio de
-- São Paulo (UTC-3, sem horário de verão), então a tela parece sempre atual:
--   ciclo           → última = acionamento mais recente da grade (âncora + k × intervalo);
--                     a barra anda sozinha e o card passa por "em risco" perto do próximo.
--   atrasado        → última = agora − (intervalo + atraso_min): atrasada há atraso_min, sempre.
--   sem_agendamento → intervalo 0 (cinza).
--   reenvio         → intervalo VAZIO (o "zerar" do ERP); a tela só mostra se o portal já viu o
--                     layout exportando (linha em opendesk.indicadores_layout_visto —
--                     ver layouts.portal.sql). Atraso contado de lá.
--   zerado          → data zero do SQL Server (1900-01-01): nunca visto → fica FORA da tela.
--   abandonado      → próximo acionamento há 40 dias: fica FORA (regra dos 7 dias do portal).
--
-- Nomes, pastas e redes são FICTÍCIOS (as redes repetem as de erp_pedidos_layout, de seed.sql).
-- Idempotente. Rodar:
--   mysql.exe --default-character-set=utf8mb4 -h127.0.0.1 -P3307 -uroot -p < layouts.sql
-- ============================================================================

USE demo_erp;

DROP TABLE IF EXISTS erp_layouts_integracao;
CREATE TABLE erp_layouts_integracao (
  id INT AUTO_INCREMENT PRIMARY KEY,
  des_grupo VARCHAR(80) NOT NULL,
  des_dir_cad VARCHAR(200) NOT NULL,
  des_ext_pad_ped VARCHAR(8) NULL,
  tip_priori VARCHAR(20) NOT NULL,
  qtd_min_interv_mov INT NULL,            -- NULL = "zerado" para reenvio da lista
  modo VARCHAR(16) NOT NULL,              -- ciclo | atrasado | sem_agendamento | reenvio | zerado | abandonado
  ancora_min INT NOT NULL DEFAULT 0,      -- minuto do dia (SP) em que a grade do ciclo começa
  atraso_min INT NOT NULL DEFAULT 0       -- atrasado/reenvio: minutos além do próximo acionamento
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO erp_layouts_integracao
  (des_grupo, des_dir_cad, des_ext_pad_ped, tip_priori, qtd_min_interv_mov, modo, ancora_min, atraso_min) VALUES
 -- Diários de madrugada (com confirmação de recebimento pelo FTP em layouts.portal.sql)
 ('REDE ALFA',            'D:\\erp\\redealfa\\SC\\pre\\Bkp',      'TXT', '5-CRITICA', 1440, 'ciclo',            229,   0),  -- 03:49
 ('REDE ALFA',            'D:\\erp\\redealfa\\RS\\pre\\Bkp',      'TXT', '5-CRITICA', 1440, 'ciclo',            241,   0),  -- 04:01 (nome repetido, pasta diferente)
 ('DROGA SUL',            'D:\\erp\\drogasul\\Condicoes',         'PED', '3-ALTA',    1440, 'ciclo',            243,   0),  -- 04:03
 ('BETA RS',              'D:\\erp\\beta\\RS',                    'TXT', '3-ALTA',    1440, 'ciclo',            310,   0),  -- 05:10
 -- Grades ao longo do dia
 ('FARMA PONTE',          'D:\\erp\\farmaponte\\estoque',         'TXT', '2-NORMAL',   720, 'ciclo',            360,   0),
 ('BETA SC',              'D:\\erp\\beta\\SC',                    'TXT', '2-NORMAL',    60, 'ciclo',              5,   0),
 ('TETA',                 'D:\\erp\\teta\\pedidos',               'TXT', '3-ALTA',      60, 'ciclo',              5,   0),
 ('ETA SC',               'D:\\erp\\eta\\SC',                     'PED', '2-NORMAL',    30, 'ciclo',             12,   0),
 ('FARMÁCIA BEM ESTAR',   'D:\\erp\\bemestar\\precos',            NULL,  '2-NORMAL',   120, 'ciclo',             47,   0),
 ('DROGARIA VIDA PLENA',  'D:\\erp\\vidaplena\\estoque',          'TXT', '1-BAIXA',    240, 'ciclo',             90,   0),
 ('COOP DELTA',           'D:\\erp\\coopdelta\\lista',            'PED', '3-ALTA',     180, 'ciclo',             20,   0),
 ('GRUPO GAMA SAÚDE',     'D:\\erp\\gama\\condicoes',             NULL,  '2-NORMAL',   360, 'ciclo',            125,   0),
 ('REDE FARMA LITORAL',   'D:\\erp\\farmalitoral',                'TXT', '2-NORMAL',    45, 'ciclo',              3,   0),
 -- Atrasados (vermelho; o aviso de 30 min em layouts.portal.sql pega ETA RS e ASSOCIADOS RS)
 ('ASSOCIADOS RS',        'D:\\erp\\associados\\RS',              'TXT', '5-CRITICA', 1440, 'atrasado',           0, 135),
 ('ETA RS',               'D:\\erp\\eta\\RS',                     'PED', '2-NORMAL',    30, 'atrasado',           0,  41),
 ('DROGARIA VIDA PLENA',  'D:\\erp\\vidaplena\\precos',           'TXT', '2-NORMAL',    15, 'atrasado',           0,   7),
 -- Reenvio solicitado (intervalo apagado no ERP; o portal lembra 60 min — layouts.portal.sql)
 ('ASSOCIAÇÃO ALFA',      'D:\\erp\\assocalfa\\RS',               'TXT', '4-URGENTE',  NULL, 'reenvio',            0,  90),
 -- Sem agendamento (cinza), fora do compartilhamento D:\erp (o card copia o caminho como veio)
 ('LISTA PROMOCIONAL',    'C:\\ExportaWeb\\promo',                NULL,  '1-BAIXA',      0, 'sem_agendamento',    0,   0),
 -- Ficam FORA da tela (regras do portal): zerado nunca visto e cadastro abandonado
 ('REDE ÔMEGA',           'D:\\erp\\omega',                       'TXT', '2-NORMAL',    60, 'zerado',             0,   0),
 ('LABORATÓRIO KAPPA',    'D:\\erp\\kappa',                       'TXT', '2-NORMAL',  1440, 'abandonado',       180,   0);


-- ===== pescador_cortados.sql =====
SET NAMES utf8mb4;
-- ============================================================================
-- OpenDesk — demo-erp, módulo pescador_cortados (gerado; dados FICTÍCIOS).
-- Alimenta: pescador_triagem, pescador_pedidos, pescador_historico (Pescador, rede ALFA)
--           pedidos_cortados, pedidos_cortados_politica, politicas_comerciais (Comercial).
--
-- Datas: pedidos e notas guardam `du` = quantos DIAS ÚTEIS antes de hoje (0 = hoje, ou a
-- sexta-feira no fim de semana). A view erp_pescador_cortados_calendario converte `du` em data com CURDATE()
-- NA HORA DA CONSULTA, então a demo fica sempre atual sem recarregar o seed.
-- Os preços partem do erp_produtos (seed.sql): carregue o seed antes deste arquivo.
--
--   mysql.exe --default-character-set=utf8mb4 -h127.0.0.1 -P3307 -uroot -pdev < services/demo-erp/modulos/pescador_cortados.sql
-- ============================================================================
USE demo_erp;

DROP VIEW IF EXISTS erp_pescador_cortados_calendario;
DROP TABLE IF EXISTS erp_pescador_cortados_nota_itens;
DROP TABLE IF EXISTS erp_pescador_cortados_pedido_itens;
DROP TABLE IF EXISTS erp_pescador_cortados_pedidos;
DROP TABLE IF EXISTS erp_pescador_cortados_clientes;
DROP TABLE IF EXISTS erp_pescador_cortados_politica_precos;
DROP TABLE IF EXISTS erp_pescador_cortados_politicas;
DROP TABLE IF EXISTS erp_pescador_cortados_dias;

-- ─────────── Calendário de dias úteis relativo a hoje ───────────
CREATE TABLE erp_pescador_cortados_dias (du INT PRIMARY KEY) ENGINE=InnoDB;
INSERT INTO erp_pescador_cortados_dias (du)
WITH RECURSIVE s(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM s WHERE n < 29) SELECT n FROM s;

-- du dias úteis antes da referência (hoje; no sábado/domingo, a sexta anterior).
CREATE VIEW erp_pescador_cortados_calendario AS
SELECT d.du,
       DATE_SUB(r.ref, INTERVAL d.du + 2 * FLOOR((d.du + 4 - WEEKDAY(r.ref)) / 5) DAY) AS dia
FROM erp_pescador_cortados_dias d
CROSS JOIN (SELECT DATE_SUB(CURDATE(), INTERVAL GREATEST(WEEKDAY(CURDATE()) - 4, 0) DAY) AS ref) r;

-- ─────────── Políticas comerciais (POCOM) ───────────
CREATE TABLE erp_pescador_cortados_politicas (
  id_polcom INT PRIMARY KEY,
  cod_polcom VARCHAR(60) NOT NULL,
  descricao VARCHAR(160) NULL,
  cod_estabe INT NOT NULL,              -- 1 = SC, 2 = RS
  desconto_perc DECIMAL(6,2) NOT NULL
) ENGINE=InnoDB;
INSERT INTO erp_pescador_cortados_politicas (id_polcom, cod_polcom, descricao, cod_estabe, desconto_perc) VALUES
  (88372, 'KA SC ALFA MED 63D', 'Key account Rede Alfa - medicamentos, prazo 63 dias', 1, 12),
  (88371, 'KA SC ALFA PERF 35D', 'Key account Rede Alfa - perfumaria e higiene, prazo 35 dias', 1, 8),
  (88110, 'SC FARMA PONTE 42D', 'Associação Farma Ponte (SC), prazo 42 dias', 1, 10),
  (88120, 'SC DROGA SUL 35D', 'Rede Droga Sul (SC), prazo 35 dias', 1, 9),
  (88130, 'SC BALCAO CFV 28D', 'Venda balcão / representante SC, prazo 28 dias', 1, 5),
  (88410, 'RS BETA 42D', 'Rede Beta (RS), prazo 42 dias', 2, 10),
  (88420, 'RS ETA 35D', 'Rede Eta (RS), prazo 35 dias', 2, 7),
  (88430, 'RS BALCAO CFV 28D', 'Venda balcão / representante RS, prazo 28 dias', 2, 5),
  (88999, 'SC CAMPANHA VERAO 21D', 'Campanha de verão SC (sem pedidos no período)', 1, 15);

-- Preço de HOJE de cada produto em cada política (bruto; líquido = bruto × (1 − desconto)).
CREATE TABLE erp_pescador_cortados_politica_precos (
  id_polcom INT NOT NULL,
  cod_produto INT NOT NULL,
  preco_bruto DECIMAL(12,2) NOT NULL,
  desconto_perc DECIMAL(6,2) NOT NULL,
  PRIMARY KEY (id_polcom, cod_produto)
) ENGINE=InnoDB;
INSERT INTO erp_pescador_cortados_politica_precos (id_polcom, cod_produto, preco_bruto, desconto_perc) VALUES
  (88372, 1001, 14.73, 12),
  (88372, 1002, 32.26, 12),
  (88372, 1003, 35.16, 12),
  (88372, 1004, 57.94, 12),
  (88372, 1005, 53.98, 12),
  (88372, 1006, 82, 12),
  (88372, 1007, 115.67, 12),
  (88372, 1008, 104.45, 12),
  (88372, 1009, 143.36, 12),
  (88372, 1010, 123.58, 12),
  (88372, 1011, 167.34, 12),
  (88372, 1012, 142.86, 12),
  (88372, 1013, 7.77, 12),
  (88372, 1014, 17.34, 12),
  (88372, 1015, 35.8, 12),
  (88372, 1016, 38.51, 12),
  (88372, 1017, 62.2, 12),
  (88372, 1018, 58.06, 12),
  (88372, 1019, 87, 12),
  (88372, 1020, 74.57, 12),
  (88372, 1021, 108.36, 12),
  (88372, 1022, 147.8, 12),
  (88372, 1023, 129.99, 12),
  (88372, 1024, 174.67, 12),
  (88372, 1025, 150, 12),
  (88372, 1026, 10.72, 12),
  (88372, 1027, 20.1, 12),
  (88372, 1028, 39.48, 12),
  (88372, 1029, 42, 12),
  (88372, 1030, 64.63, 12),
  (88372, 1031, 60.75, 12),
  (88372, 1032, 90.22, 12),
  (88372, 1033, 79.48, 12),
  (88372, 1034, 114.19, 12),
  (88372, 1035, 96.59, 12),
  (88372, 1036, 136.55, 12),
  (88372, 1037, 182.15, 12),
  (88372, 1038, 157.29, 12),
  (88372, 1039, 13.82, 12),
  (88372, 1040, 21.31, 12),
  (88372, 1041, 41.2, 12),
  (88372, 1042, 43.99, 12),
  (88372, 1043, 69.14, 12),
  (88372, 1044, 65.07, 12),
  (88372, 1045, 95.45, 12),
  (88372, 1046, 84.53, 12),
  (88372, 1047, 120.16, 12),
  (88372, 1048, 102.38, 12),
  (88372, 1049, 143.25, 12),
  (88372, 1050, 117.19, 12),
  (88371, 1001, 14.61, 8),
  (88371, 1002, 31.77, 8),
  (88371, 1003, 34.92, 8),
  (88371, 1004, 57.1, 8),
  (88371, 1005, 53.7, 8),
  (88371, 1006, 80.89, 8),
  (88371, 1007, 113.48, 8),
  (88371, 1008, 103.13, 8),
  (88371, 1009, 140.74, 8),
  (88371, 1010, 122.15, 8),
  (88371, 1011, 164.39, 8),
  (88371, 1012, 141.36, 8),
  (88371, 1013, 7.64, 8),
  (88371, 1014, 17.18, 8),
  (88371, 1015, 35.22, 8),
  (88371, 1016, 38.2, 8),
  (88371, 1017, 61.25, 8),
  (88371, 1018, 57.67, 8),
  (88371, 1019, 85.74, 8),
  (88371, 1020, 74.18, 8),
  (88371, 1021, 106.89, 8),
  (88371, 1022, 145, 8),
  (88371, 1023, 128.35, 8),
  (88371, 1024, 171.47, 8),
  (88371, 1025, 148.26, 8),
  (88371, 1026, 10.53, 8),
  (88371, 1027, 19.89, 8),
  (88371, 1028, 38.81, 8),
  (88371, 1029, 41.61, 8),
  (88371, 1030, 63.59, 8),
  (88371, 1031, 60.26, 8),
  (88371, 1032, 88.83, 8),
  (88371, 1033, 78.95, 8),
  (88371, 1034, 112.53, 8),
  (88371, 1035, 96.09, 8),
  (88371, 1036, 134.69, 8),
  (88371, 1037, 178.7, 8),
  (88371, 1038, 155.3, 8),
  (88371, 1039, 13.57, 8),
  (88371, 1040, 21.06, 8),
  (88371, 1041, 40.48, 8),
  (88371, 1042, 43.53, 8),
  (88371, 1043, 67.97, 8),
  (88371, 1044, 64.46, 8),
  (88371, 1045, 93.91, 8),
  (88371, 1046, 83.85, 8),
  (88371, 1047, 118.32, 8),
  (88371, 1048, 101.69, 8),
  (88371, 1049, 141.17, 8),
  (88371, 1050, 116.58, 8),
  (88110, 1001, 14.61, 10),
  (88110, 1002, 31.92, 10),
  (88110, 1003, 34.91, 10),
  (88110, 1004, 57.34, 10),
  (88110, 1005, 53.62, 10),
  (88110, 1006, 81.18, 10),
  (88110, 1007, 114.26, 10),
  (88110, 1008, 103.45, 10),
  (88110, 1009, 141.65, 10),
  (88110, 1010, 122.44, 10),
  (88110, 1011, 165.39, 10),
  (88110, 1012, 141.61, 10),
  (88110, 1013, 7.68, 10),
  (88110, 1014, 17.2, 10),
  (88110, 1015, 35.4, 10),
  (88110, 1016, 38.21, 10),
  (88110, 1017, 61.54, 10),
  (88110, 1018, 57.64, 10),
  (88110, 1019, 86.1, 10),
  (88110, 1020, 74.08, 10),
  (88110, 1021, 107.28, 10),
  (88110, 1022, 146, 10),
  (88110, 1023, 128.74, 10),
  (88110, 1024, 172.59, 10),
  (88110, 1025, 148.62, 10),
  (88110, 1026, 10.6, 10),
  (88110, 1027, 19.93, 10),
  (88110, 1028, 39.03, 10),
  (88110, 1029, 41.65, 10),
  (88110, 1030, 63.92, 10),
  (88110, 1031, 60.28, 10),
  (88110, 1032, 89.25, 10),
  (88110, 1033, 78.91, 10),
  (88110, 1034, 113, 10),
  (88110, 1035, 95.96, 10),
  (88110, 1036, 135.18, 10),
  (88110, 1037, 179.93, 10),
  (88110, 1038, 155.78, 10),
  (88110, 1039, 13.65, 10),
  (88110, 1040, 21.11, 10),
  (88110, 1041, 40.72, 10),
  (88110, 1042, 43.61, 10),
  (88110, 1043, 68.35, 10),
  (88110, 1044, 64.53, 10),
  (88110, 1045, 94.4, 10),
  (88110, 1046, 83.87, 10),
  (88110, 1047, 118.87, 10),
  (88110, 1048, 101.64, 10),
  (88110, 1049, 141.76, 10),
  (88110, 1050, 116.42, 10),
  (88120, 1001, 14.56, 9),
  (88120, 1002, 31.75, 9),
  (88120, 1003, 34.78, 9),
  (88120, 1004, 57.05, 9),
  (88120, 1005, 53.45, 9),
  (88120, 1006, 80.78, 9),
  (88120, 1007, 113.58, 9),
  (88120, 1008, 102.96, 9),
  (88120, 1009, 140.83, 9),
  (88120, 1010, 121.9, 9),
  (88120, 1011, 164.45, 9),
  (88120, 1012, 141.01, 9),
  (88120, 1013, 7.64, 9),
  (88120, 1014, 17.13, 9),
  (88120, 1015, 35.21, 9),
  (88120, 1016, 38.06, 9),
  (88120, 1017, 61.22, 9),
  (88120, 1018, 57.44, 9),
  (88120, 1019, 85.66, 9),
  (88120, 1020, 73.85, 9),
  (88120, 1021, 106.76, 9),
  (88120, 1022, 145.13, 9),
  (88120, 1023, 128.14, 9),
  (88120, 1024, 171.58, 9),
  (88120, 1025, 147.96, 9),
  (88120, 1026, 10.54, 9),
  (88120, 1027, 19.84, 9),
  (88120, 1028, 38.81, 9),
  (88120, 1029, 41.49, 9),
  (88120, 1030, 63.57, 9),
  (88120, 1031, 60.05, 9),
  (88120, 1032, 88.78, 9),
  (88120, 1033, 78.63, 9),
  (88120, 1034, 112.43, 9),
  (88120, 1035, 95.65, 9),
  (88120, 1036, 134.52, 9),
  (88120, 1037, 178.85, 9),
  (88120, 1038, 155.05, 9),
  (88120, 1039, 13.57, 9),
  (88120, 1040, 21.02, 9),
  (88120, 1041, 40.49, 9),
  (88120, 1042, 43.42, 9),
  (88120, 1043, 67.97, 9),
  (88120, 1044, 64.27, 9),
  (88120, 1045, 93.89, 9),
  (88120, 1046, 83.56, 9),
  (88120, 1047, 118.25, 9),
  (88120, 1048, 101.28, 9),
  (88120, 1049, 141.05, 9),
  (88120, 1050, 116.04, 9),
  (88130, 1001, 14.45, 5),
  (88130, 1002, 31.29, 5),
  (88130, 1003, 34.57, 5),
  (88130, 1004, 56.27, 5),
  (88130, 1005, 53.2, 5),
  (88130, 1006, 79.76, 5),
  (88130, 1007, 111.54, 5),
  (88130, 1008, 101.75, 5),
  (88130, 1009, 138.39, 5),
  (88130, 1010, 120.58, 5),
  (88130, 1011, 161.71, 5),
  (88130, 1012, 139.63, 5),
  (88130, 1013, 7.52, 5),
  (88130, 1014, 16.98, 5),
  (88130, 1015, 34.67, 5),
  (88130, 1016, 37.78, 5),
  (88130, 1017, 60.33, 5),
  (88130, 1018, 57.09, 5),
  (88130, 1019, 84.5, 5),
  (88130, 1020, 73.5, 5),
  (88130, 1021, 105.4, 5),
  (88130, 1022, 142.53, 5),
  (88130, 1023, 126.63, 5),
  (88130, 1024, 168.61, 5),
  (88130, 1025, 146.36, 5),
  (88130, 1026, 10.36, 5),
  (88130, 1027, 19.65, 5),
  (88130, 1028, 38.19, 5),
  (88130, 1029, 41.13, 5),
  (88130, 1030, 62.61, 5),
  (88130, 1031, 59.61, 5),
  (88130, 1032, 87.5, 5),
  (88130, 1033, 78.15, 5),
  (88130, 1034, 110.9, 5),
  (88130, 1035, 95.2, 5),
  (88130, 1036, 132.81, 5),
  (88130, 1037, 175.65, 5),
  (88130, 1038, 153.22, 5),
  (88130, 1039, 13.34, 5),
  (88130, 1040, 20.79, 5),
  (88130, 1041, 39.82, 5),
  (88130, 1042, 43, 5),
  (88130, 1043, 66.89, 5),
  (88130, 1044, 63.72, 5),
  (88130, 1045, 92.46, 5),
  (88130, 1046, 82.94, 5),
  (88130, 1047, 116.54, 5),
  (88130, 1048, 100.67, 5),
  (88130, 1049, 139.13, 5),
  (88130, 1050, 115.5, 5),
  (88410, 1051, 161.28, 10),
  (88410, 1052, 14.67, 10),
  (88410, 1053, 24.07, 10),
  (88410, 1054, 44.59, 10),
  (88410, 1055, 47.29, 10),
  (88410, 1056, 72.93, 10),
  (88410, 1057, 68.93, 10),
  (88410, 1058, 99.7, 10),
  (88410, 1059, 88.99, 10),
  (88410, 1060, 122.92, 10),
  (88410, 1061, 105.95, 10),
  (88410, 1062, 146.58, 10),
  (88410, 1063, 122.91, 10),
  (88410, 1064, 168.67, 10),
  (88410, 1065, 11.29, 10),
  (88410, 1066, 27.18, 10),
  (88410, 1067, 48.59, 10),
  (88410, 1068, 51.11, 10),
  (88410, 1069, 77.65, 10),
  (88410, 1070, 71.78, 10),
  (88410, 1071, 103.06, 10),
  (88410, 1072, 92.61, 10),
  (88410, 1073, 129.02, 10),
  (88410, 1074, 111.86, 10),
  (88410, 1075, 153.4, 10),
  (88410, 1076, 129.54, 10),
  (88410, 1077, 176.2, 10),
  (88410, 1078, 13.64, 10),
  (88410, 1079, 30.43, 10),
  (88410, 1080, 31.75, 10),
  (88410, 1001, 14.61, 10),
  (88410, 1002, 31.92, 10),
  (88410, 1003, 34.91, 10),
  (88410, 1004, 57.34, 10),
  (88410, 1005, 53.62, 10),
  (88410, 1006, 81.18, 10),
  (88410, 1007, 114.26, 10),
  (88410, 1008, 103.45, 10),
  (88410, 1009, 141.65, 10),
  (88410, 1010, 122.44, 10),
  (88420, 1051, 158, 7),
  (88420, 1052, 14.34, 7),
  (88420, 1053, 23.59, 7),
  (88420, 1054, 43.6, 7),
  (88420, 1055, 46.37, 7),
  (88420, 1056, 71.33, 7),
  (88420, 1057, 67.61, 7),
  (88420, 1058, 97.54, 7),
  (88420, 1059, 87.33, 7),
  (88420, 1060, 120.3, 7),
  (88420, 1061, 104.03, 7),
  (88420, 1062, 143.5, 7),
  (88420, 1063, 120.74, 7),
  (88420, 1064, 165.18, 7),
  (88420, 1065, 11.1, 7),
  (88420, 1066, 26.63, 7),
  (88420, 1067, 47.5, 7),
  (88420, 1068, 50.09, 7),
  (88420, 1069, 75.93, 7),
  (88420, 1070, 70.38, 7),
  (88420, 1071, 100.8, 7),
  (88420, 1072, 90.84, 7),
  (88420, 1073, 126.23, 7),
  (88420, 1074, 109.78, 7),
  (88420, 1075, 150.13, 7),
  (88420, 1076, 127.19, 7),
  (88420, 1077, 172.5, 7),
  (88420, 1078, 13.4, 7),
  (88420, 1079, 29.8, 7),
  (88420, 1080, 31.21, 7),
  (88420, 1001, 14.35, 7),
  (88420, 1002, 31.25, 7),
  (88420, 1003, 34.29, 7),
  (88420, 1004, 56.15, 7),
  (88420, 1005, 52.71, 7),
  (88420, 1006, 79.53, 7),
  (88420, 1007, 111.7, 7),
  (88420, 1008, 101.38, 7),
  (88420, 1009, 138.51, 7),
  (88420, 1010, 120.05, 7),
  (88430, 1051, 158.45, 5),
  (88430, 1052, 14.32, 5),
  (88430, 1053, 23.68, 5),
  (88430, 1054, 43.56, 5),
  (88430, 1055, 46.57, 5),
  (88430, 1056, 71.31, 5),
  (88430, 1057, 67.96, 5),
  (88430, 1058, 97.56, 5),
  (88430, 1059, 87.87, 5),
  (88430, 1060, 120.39, 5),
  (88430, 1061, 104.77, 5),
  (88430, 1062, 143.71, 5),
  (88430, 1063, 121.73, 5),
  (88430, 1064, 165.53, 5),
  (88430, 1065, 11.2, 5),
  (88430, 1066, 26.7, 5),
  (88430, 1067, 47.44, 5),
  (88430, 1068, 50.27, 5),
  (88430, 1069, 75.87, 5),
  (88430, 1070, 70.68, 5),
  (88430, 1071, 100.77, 5),
  (88430, 1072, 91.32, 5),
  (88430, 1073, 126.26, 5),
  (88430, 1074, 110.45, 5),
  (88430, 1075, 150.25, 5),
  (88430, 1076, 128.1, 5),
  (88430, 1077, 172.75, 5),
  (88430, 1078, 13.51, 5),
  (88430, 1079, 29.87, 5),
  (88430, 1080, 31.5, 5),
  (88430, 1001, 14.45, 5),
  (88430, 1002, 31.29, 5),
  (88430, 1003, 34.57, 5),
  (88430, 1004, 56.27, 5),
  (88430, 1005, 53.2, 5),
  (88430, 1006, 79.76, 5),
  (88430, 1007, 111.54, 5),
  (88430, 1008, 101.75, 5),
  (88430, 1009, 138.39, 5),
  (88430, 1010, 120.58, 5),
  (88999, 1001, 15.25, 15),
  (88999, 1002, 33.4, 15),
  (88999, 1003, 36.4, 15),
  (88999, 1004, 59.98, 15),
  (88999, 1005, 55.88, 15),
  (88999, 1006, 84.89, 15),
  (88999, 1007, 119.75, 15),
  (88999, 1008, 108.14, 15),
  (88999, 1009, 148.42, 15),
  (88999, 1010, 127.94, 15),
  (88999, 1011, 173.25, 15),
  (88999, 1012, 147.9, 15),
  (88999, 1013, 8.05, 15),
  (88999, 1014, 17.95, 15),
  (88999, 1015, 37.06, 15),
  (88999, 1016, 39.86, 15),
  (88999, 1017, 64.4, 15),
  (88999, 1018, 60.11, 15),
  (88999, 1019, 90.07, 15),
  (88999, 1020, 77.21, 15),
  (88999, 1021, 112.19, 15),
  (88999, 1022, 153.02, 15),
  (88999, 1023, 134.58, 15),
  (88999, 1024, 180.84, 15),
  (88999, 1025, 155.29, 15),
  (88999, 1026, 11.1, 15),
  (88999, 1027, 20.81, 15),
  (88999, 1028, 40.87, 15),
  (88999, 1029, 43.48, 15),
  (88999, 1030, 66.91, 15),
  (88999, 1031, 62.89, 15),
  (88999, 1032, 93.4, 15),
  (88999, 1033, 82.28, 15),
  (88999, 1034, 118.22, 15),
  (88999, 1035, 100, 15),
  (88999, 1036, 141.36, 15),
  (88999, 1037, 188.58, 15),
  (88999, 1038, 162.84, 15),
  (88999, 1039, 14.31, 15),
  (88999, 1040, 22.06, 15),
  (88999, 1041, 42.66, 15),
  (88999, 1042, 45.55, 15),
  (88999, 1043, 71.58, 15),
  (88999, 1044, 67.36, 15),
  (88999, 1045, 98.82, 15),
  (88999, 1046, 87.51, 15),
  (88999, 1047, 124.4, 15),
  (88999, 1048, 105.99, 15),
  (88999, 1049, 148.31, 15),
  (88999, 1050, 121.32, 15);

-- ─────────── Clientes (CNPJs fictícios, raiz 9, DV válido) ───────────
CREATE TABLE erp_pescador_cortados_clientes (
  cnpj VARCHAR(14) PRIMARY KEY,
  razao_social VARCHAR(120) NOT NULL,
  uf CHAR(2) NOT NULL,
  grupo_cliente VARCHAR(80) NOT NULL,
  rede VARCHAR(40) NULL                 -- 'ALFA' = a rede do Pescador
) ENGINE=InnoDB;
INSERT INTO erp_pescador_cortados_clientes (cnpj, razao_social, uf, grupo_cliente, rede) VALUES
  ('92345678000124', 'ALFA DROGARIAS LTDA - LOJA 01 FLORIANOPOLIS', 'SC', 'REDE ALFA', 'ALFA'),
  ('92345678000205', 'ALFA DROGARIAS LTDA - LOJA 02 SAO JOSE', 'SC', 'REDE ALFA', 'ALFA'),
  ('92345678000396', 'ALFA DROGARIAS LTDA - LOJA 03 PALHOCA', 'SC', 'REDE ALFA', 'ALFA'),
  ('92345678000477', 'ALFA DROGARIAS LTDA - LOJA 04 BIGUACU', 'SC', 'REDE ALFA', 'ALFA'),
  ('92345678000558', 'ALFA DROGARIAS LTDA - LOJA 05 TIJUCAS', 'SC', 'REDE ALFA', 'ALFA'),
  ('92345678000639', 'ALFA DROGARIAS LTDA - LOJA 06 ITAJAI', 'SC', 'REDE ALFA', 'ALFA'),
  ('93456781000104', 'FARMACIA BEM ESTAR LTDA', 'SC', 'ASSOCIACAO FARMA PONTE', 'FARMA PONTE'),
  ('94567812000167', 'DROGARIA VIDA PLENA LTDA', 'SC', 'REDE DROGA SUL', 'DROGA SUL'),
  ('95678123000192', 'FARMACIA SANTA LUZIA DO VALE LTDA', 'SC', 'INDEPENDENTE', NULL),
  ('96781234000192', 'DROGARIA BOM JESUS LTDA', 'SC', 'INDEPENDENTE', NULL),
  ('97812345000181', 'DROGARIA PONTO VERDE LTDA', 'RS', 'REDE BETA RS', 'BETA RS'),
  ('98123456000143', 'FARMACIA NOVA ESPERANCA LTDA', 'RS', 'INDEPENDENTE', NULL),
  ('99234567000190', 'DROGARIA SOL NASCENTE LTDA', 'RS', 'REDE ETA RS', 'ETA RS');

-- ─────────── Pedidos (um cabeçalho por desdobramento) ───────────
CREATE TABLE erp_pescador_cortados_pedidos (
  id INT PRIMARY KEY,
  origem VARCHAR(12) NOT NULL,          -- 'ELETRONICO' | 'CFV'
  layout_cod INT NOT NULL,              -- 22 = ALFA
  layout VARCHAR(40) NOT NULL,
  cnpj VARCHAR(14) NOT NULL,
  codigo_pedido_cliente VARCHAR(20) NOT NULL,
  numero_desdobramento INT NOT NULL,
  numero_pedido_venda VARCHAR(12) NOT NULL,   -- '0' = não virou venda
  du INT NOT NULL,                      -- dias úteis antes de hoje (leitura no eletrônico, data no CFV)
  id_polcom INT NOT NULL,               -- política do cabeçalho
  numero_nota VARCHAR(12) NULL,         -- NULL = ainda não faturado / recusado
  motivo_rejeicao_pedido VARCHAR(120) NULL,
  KEY (cnpj, du), KEY (layout_cod, du)
) ENGINE=InnoDB;
INSERT INTO erp_pescador_cortados_pedidos (id, origem, layout_cod, layout, cnpj, codigo_pedido_cliente, numero_desdobramento, numero_pedido_venda, du, id_polcom, numero_nota, motivo_rejeicao_pedido) VALUES
  (1, 'ELETRONICO', 22, 'ALFA', '92345678000477', '7104101', 1, '418201', 14, 88372, '352101', NULL),
  (2, 'ELETRONICO', 22, 'ALFA', '92345678000124', '7104102', 1, '418202', 14, 88371, '352102', NULL),
  (3, 'ELETRONICO', 22, 'ALFA', '92345678000477', '7104103', 1, '418203', 14, 88371, '352103', NULL),
  (4, 'ELETRONICO', 22, 'ALFA', '92345678000124', '7104104', 1, '418204', 13, 88372, '352104', NULL),
  (5, 'ELETRONICO', 22, 'ALFA', '92345678000639', '7104105', 1, '418205', 13, 88372, '352105', NULL),
  (6, 'ELETRONICO', 22, 'ALFA', '92345678000639', '7104106', 1, '418206', 13, 88371, '352106', 'ERRO DE DIGITACAO NO ARQUIVO'),
  (7, 'ELETRONICO', 22, 'ALFA', '92345678000124', '7104107', 1, '418207', 13, 88371, '352107', NULL),
  (8, 'ELETRONICO', 22, 'ALFA', '92345678000639', '7104108', 1, '418208', 12, 88372, '352108', NULL),
  (9, 'ELETRONICO', 22, 'ALFA', '92345678000558', '7104109', 1, '418209', 12, 88372, '352109', NULL),
  (10, 'ELETRONICO', 22, 'ALFA', '92345678000639', '7104110', 1, '418210', 12, 88371, '352110', NULL),
  (11, 'ELETRONICO', 22, 'ALFA', '92345678000124', '7104111', 1, '418211', 11, 88372, '352111', NULL),
  (12, 'ELETRONICO', 22, 'ALFA', '92345678000558', '7104112', 1, '418212', 11, 88371, '352112', NULL),
  (13, 'ELETRONICO', 22, 'ALFA', '92345678000205', '7104113', 1, '418213', 11, 88371, '352113', 'ERRO DE DIGITACAO NO ARQUIVO'),
  (14, 'ELETRONICO', 22, 'ALFA', '92345678000396', '7104114', 1, '418214', 10, 88372, '352114', NULL),
  (15, 'ELETRONICO', 22, 'ALFA', '92345678000124', '7104115', 1, '418215', 10, 88372, '352115', NULL),
  (16, 'ELETRONICO', 22, 'ALFA', '92345678000639', '7104116', 1, '418216', 10, 88371, '352116', NULL),
  (17, 'ELETRONICO', 22, 'ALFA', '92345678000396', '7104117', 1, '418217', 10, 88371, '352117', NULL),
  (18, 'ELETRONICO', 22, 'ALFA', '92345678000477', '7104118', 1, '418218', 9, 88372, '352118', NULL),
  (19, 'ELETRONICO', 22, 'ALFA', '92345678000205', '7104119', 1, '418219', 9, 88372, '352119', NULL),
  (20, 'ELETRONICO', 22, 'ALFA', '92345678000124', '7104120', 1, '418220', 9, 88371, '352120', NULL),
  (21, 'ELETRONICO', 22, 'ALFA', '92345678000396', '7104121', 1, '418221', 8, 88372, '352121', NULL),
  (22, 'ELETRONICO', 22, 'ALFA', '92345678000205', '7104122', 1, '418222', 8, 88371, '352122', NULL),
  (23, 'ELETRONICO', 22, 'ALFA', '92345678000396', '7104123', 1, '418223', 8, 88371, '352123', NULL),
  (24, 'ELETRONICO', 22, 'ALFA', '92345678000558', '7104124', 1, '418224', 7, 88372, '352124', NULL),
  (25, 'ELETRONICO', 22, 'ALFA', '92345678000124', '7104125', 1, '418225', 7, 88372, '352125', NULL),
  (26, 'ELETRONICO', 22, 'ALFA', '92345678000558', '7104126', 1, '418226', 7, 88371, '352126', NULL),
  (27, 'ELETRONICO', 22, 'ALFA', '92345678000558', '7104126', 2, '418227', 7, 88371, '352127', NULL),
  (28, 'ELETRONICO', 22, 'ALFA', '92345678000205', '7104127', 1, '418228', 7, 88371, '352128', 'ERRO DE DIGITACAO NO ARQUIVO'),
  (29, 'ELETRONICO', 22, 'ALFA', '92345678000558', '7104128', 1, '418229', 6, 88372, '352129', NULL),
  (30, 'ELETRONICO', 22, 'ALFA', '92345678000396', '7104129', 2, '418230', 6, 88372, '352130', NULL),
  (31, 'ELETRONICO', 22, 'ALFA', '92345678000639', '7104130', 1, '418231', 6, 88371, '352131', NULL),
  (32, 'ELETRONICO', 22, 'ALFA', '92345678000205', '7104131', 1, '418232', 5, 88372, '352132', NULL),
  (33, 'ELETRONICO', 22, 'ALFA', '92345678000396', '7104132', 1, '418233', 5, 88371, '352133', NULL),
  (34, 'ELETRONICO', 22, 'ALFA', '92345678000558', '7104133', 1, '418234', 5, 88371, '352134', NULL),
  (35, 'ELETRONICO', 22, 'ALFA', '92345678000639', '7104134', 1, '418235', 4, 88372, '352135', NULL),
  (36, 'ELETRONICO', 22, 'ALFA', '92345678000396', '7104135', 1, '418236', 4, 88372, '352136', NULL),
  (37, 'ELETRONICO', 22, 'ALFA', '92345678000396', '7104136', 1, '418237', 4, 88371, '352137', NULL),
  (38, 'ELETRONICO', 22, 'ALFA', '92345678000396', '7104136', 2, '418238', 4, 88371, '352138', NULL),
  (39, 'ELETRONICO', 22, 'ALFA', '92345678000558', '7104137', 1, '418239', 4, 88371, '352139', NULL),
  (40, 'ELETRONICO', 22, 'ALFA', '92345678000396', '7104138', 1, '418240', 3, 88372, '352140', NULL),
  (41, 'ELETRONICO', 22, 'ALFA', '92345678000639', '7104139', 1, '418241', 3, 88372, '352141', NULL),
  (42, 'ELETRONICO', 22, 'ALFA', '92345678000639', '7104140', 1, '418242', 3, 88371, '352142', NULL),
  (43, 'ELETRONICO', 22, 'ALFA', '92345678000396', '7104141', 1, '418243', 2, 88372, '352143', NULL),
  (44, 'ELETRONICO', 22, 'ALFA', '92345678000396', '7104142', 1, '418244', 2, 88371, '352144', NULL),
  (45, 'ELETRONICO', 22, 'ALFA', '92345678000396', '7104143', 1, '418245', 2, 88371, '352145', NULL),
  (46, 'ELETRONICO', 22, 'ALFA', '92345678000558', '7104144', 1, '418246', 1, 88372, '352146', NULL),
  (47, 'ELETRONICO', 22, 'ALFA', '92345678000558', '7104144', 2, '418247', 1, 88372, '352147', NULL),
  (48, 'ELETRONICO', 22, 'ALFA', '92345678000396', '7104145', 1, '418248', 1, 88372, '352148', NULL),
  (49, 'ELETRONICO', 22, 'ALFA', '92345678000639', '7104146', 1, '418249', 1, 88371, '352149', NULL),
  (50, 'ELETRONICO', 22, 'ALFA', '92345678000396', '7104147', 1, '418250', 1, 88371, '352150', NULL),
  (51, 'ELETRONICO', 22, 'ALFA', '92345678000396', '7104148', 1, '418251', 0, 88372, '352151', NULL),
  (52, 'ELETRONICO', 22, 'ALFA', '92345678000205', '7104149', 1, '418252', 0, 88371, '352152', NULL),
  (53, 'ELETRONICO', 31, 'FARMA PONTE', '93456781000104', '5201301', 1, '0', 0, 88110, NULL, 'NAO ATINGIU VALOR MINIMO'),
  (54, 'ELETRONICO', 31, 'FARMA PONTE', '93456781000104', '5201302', 1, '0', 4, 88110, NULL, 'NAO ATINGIU VALOR MINIMO'),
  (55, 'ELETRONICO', 31, 'FARMA PONTE', '93456781000104', '5201303', 1, '418253', 2, 88110, '352158', NULL),
  (56, 'ELETRONICO', 31, 'FARMA PONTE', '93456781000104', '5201304', 1, '418254', 5, 88110, '352159', NULL),
  (57, 'ELETRONICO', 31, 'FARMA PONTE', '93456781000104', '5201305', 1, '418255', 4, 88110, '352160', NULL),
  (58, 'ELETRONICO', 31, 'FARMA PONTE', '93456781000104', '5201306', 1, '418256', 8, 88110, '352161', NULL),
  (59, 'ELETRONICO', 35, 'DROGA SUL', '94567812000167', '5201307', 1, '418257', 0, 88120, NULL, NULL),
  (60, 'ELETRONICO', 35, 'DROGA SUL', '94567812000167', '5201308', 1, '418258', 5, 88120, '352162', NULL),
  (61, 'ELETRONICO', 35, 'DROGA SUL', '94567812000167', '5201309', 1, '0', 4, 88120, NULL, 'NAO ATINGIU VALOR MINIMO'),
  (62, 'ELETRONICO', 35, 'DROGA SUL', '94567812000167', '5201310', 1, '0', 4, 88120, NULL, 'NAO ATINGIU VALOR MINIMO'),
  (63, 'ELETRONICO', 35, 'DROGA SUL', '94567812000167', '5201311', 1, '418259', 1, 88120, '352163', NULL),
  (64, 'ELETRONICO', 35, 'DROGA SUL', '94567812000167', '5201312', 1, '418260', 7, 88120, '352164', NULL),
  (65, 'CFV', 90, 'ARTNEW', '95678123000192', '55313', 1, '418261', 0, 88130, NULL, NULL),
  (66, 'CFV', 90, 'ARTNEW', '95678123000192', '55314', 1, '418262', 2, 88130, '352165', NULL),
  (67, 'CFV', 90, 'ARTNEW', '95678123000192', '55315', 1, '418263', 4, 88130, '352166', NULL),
  (68, 'CFV', 90, 'ARTNEW', '95678123000192', '55316', 1, '418264', 8, 88130, '352167', NULL),
  (69, 'CFV', 90, 'ARTNEW', '96781234000192', '55317', 1, '418265', 0, 88130, NULL, NULL),
  (70, 'CFV', 90, 'ARTNEW', '96781234000192', '55318', 1, '418266', 3, 88130, '352168', NULL),
  (71, 'CFV', 90, 'ARTNEW', '96781234000192', '55319', 1, '418267', 8, 88130, '352169', NULL),
  (72, 'ELETRONICO', 41, 'BETA RS', '97812345000181', '5201320', 1, '418268', 0, 88410, NULL, NULL),
  (73, 'ELETRONICO', 41, 'BETA RS', '97812345000181', '5201321', 1, '418269', 2, 88410, '352170', NULL),
  (74, 'ELETRONICO', 41, 'BETA RS', '97812345000181', '5201321', 2, '418270', 2, 88410, '352171', NULL),
  (75, 'ELETRONICO', 41, 'BETA RS', '97812345000181', '5201322', 1, '418271', 2, 88410, '352172', NULL),
  (76, 'ELETRONICO', 41, 'BETA RS', '97812345000181', '5201323', 1, '0', 3, 88410, NULL, 'NAO ATINGIU VALOR MINIMO'),
  (77, 'ELETRONICO', 41, 'BETA RS', '97812345000181', '5201324', 1, '418272', 3, 88410, '352173', NULL),
  (78, 'ELETRONICO', 41, 'BETA RS', '97812345000181', '5201325', 1, '418273', 7, 88410, '352174', NULL),
  (79, 'CFV', 90, 'ARTNEW', '98123456000143', '55326', 1, '418274', 0, 88430, NULL, NULL),
  (80, 'CFV', 90, 'ARTNEW', '98123456000143', '55327', 1, '418275', 3, 88430, '352175', NULL),
  (81, 'CFV', 90, 'ARTNEW', '98123456000143', '55328', 1, '418276', 3, 88430, '352176', NULL),
  (82, 'CFV', 90, 'ARTNEW', '98123456000143', '55329', 1, '418277', 3, 88430, '352177', NULL),
  (83, 'CFV', 90, 'ARTNEW', '98123456000143', '55330', 1, '418278', 6, 88430, '352178', NULL),
  (84, 'ELETRONICO', 44, 'ETA RS', '99234567000190', '5201331', 1, '418279', 0, 88420, NULL, NULL),
  (85, 'ELETRONICO', 44, 'ETA RS', '99234567000190', '5201332', 1, '418280', 1, 88420, '352179', NULL),
  (86, 'ELETRONICO', 44, 'ETA RS', '99234567000190', '5201333', 1, '418281', 3, 88420, '352180', NULL),
  (87, 'ELETRONICO', 44, 'ETA RS', '99234567000190', '5201334', 1, '418282', 8, 88420, '352181', NULL);

CREATE TABLE erp_pescador_cortados_pedido_itens (
  pedido_id INT NOT NULL,
  seq INT NOT NULL,
  cod_produto INT NOT NULL,
  id_polcom INT NOT NULL,               -- 0 = item chegou sem política
  qtd_solicitada INT NOT NULL,
  qtd_atendida INT NOT NULL,
  status_atendimento VARCHAR(20) NOT NULL,    -- APROVADO | PARCIAL | REJEITADO TOTAL
  motivo_rejeicao_item VARCHAR(120) NULL,
  preco_bruto DECIMAL(12,2) NOT NULL,   -- da política no dia do pedido
  desconto_perc DECIMAL(6,2) NOT NULL,
  qtd_faturada INT NOT NULL,
  PRIMARY KEY (pedido_id, seq)
) ENGINE=InnoDB;
INSERT INTO erp_pescador_cortados_pedido_itens (pedido_id, seq, cod_produto, id_polcom, qtd_solicitada, qtd_atendida, status_atendimento, motivo_rejeicao_item, preco_bruto, desconto_perc, qtd_faturada) VALUES
  (1, 1, 1035, 88372, 7, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 91.99, 12, 0),
  (1, 2, 1022, 88372, 6, 6, 'APROVADO', NULL, 147.8, 12, 6),
  (1, 3, 1006, 88372, 7, 7, 'APROVADO', NULL, 82, 12, 7),
  (1, 4, 1038, 88372, 9, 9, 'APROVADO', NULL, 157.29, 12, 9),
  (1, 5, 1040, 88372, 3, 3, 'APROVADO', NULL, 21.31, 12, 3),
  (1, 6, 1046, 88372, 4, 4, 'APROVADO', NULL, 84.53, 12, 4),
  (2, 1, 1032, 88371, 7, 0, 'REJEITADO TOTAL', 'PRODUTO BLOQUEADO PARA VENDA', 88.83, 8, 0),
  (2, 2, 1023, 88371, 3, 2, 'PARCIAL', NULL, 128.35, 8, 2),
  (2, 3, 1006, 88371, 5, 5, 'APROVADO', NULL, 80.89, 8, 5),
  (2, 4, 1016, 88371, 9, 9, 'APROVADO', NULL, 38.2, 8, 9),
  (3, 1, 1030, 88371, 6, 6, 'APROVADO', NULL, 63.59, 8, 6),
  (3, 2, 1043, 88371, 6, 6, 'APROVADO', NULL, 67.97, 8, 6),
  (3, 3, 1017, 0, 8, 0, 'REJEITADO TOTAL', 'ITEM SEM POLITICA COMERCIAL', 42.525, 0, 0),
  (3, 4, 1048, 88371, 6, 6, 'APROVADO', NULL, 101.69, 8, 6),
  (3, 5, 1042, 88371, 5, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 43.53, 8, 0),
  (4, 1, 1026, 0, 5, 0, 'REJEITADO TOTAL', 'ITEM SEM POLITICA COMERCIAL', 6.075, 0, 0),
  (4, 2, 1030, 88372, 6, 6, 'APROVADO', NULL, 64.63, 12, 6),
  (4, 3, 1036, 88372, 10, 10, 'APROVADO', NULL, 136.55, 12, 10),
  (4, 4, 1007, 88372, 7, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 115.67, 12, 0),
  (4, 5, 1044, 88372, 8, 8, 'APROVADO', NULL, 61.97, 12, 8),
  (4, 6, 1010, 88372, 5, 5, 'APROVADO', NULL, 123.58, 12, 5),
  (5, 1, 1025, 88372, 5, 5, 'APROVADO', NULL, 150, 12, 5),
  (5, 2, 1006, 88372, 5, 3, 'PARCIAL', 'QUANTIDADE ACIMA DO LIMITE POR PEDIDO', 82, 12, 3),
  (5, 3, 1014, 88372, 18, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 17.34, 12, 0),
  (5, 4, 1050, 88372, 7, 7, 'APROVADO', NULL, 117.19, 12, 7),
  (6, 1, 1050, 88371, 6, 6, 'APROVADO', NULL, 116.58, 8, 6),
  (6, 2, 1008, 88371, 4, 4, 'APROVADO', NULL, 98.22, 8, 4),
  (6, 3, 1010, 88371, 9, 9, 'APROVADO', NULL, 122.15, 8, 9),
  (6, 4, 1023, 88371, 5, 5, 'APROVADO', NULL, 128.35, 8, 5),
  (6, 5, 1013, 88371, 8, 8, 'APROVADO', NULL, 7.64, 8, 8),
  (6, 6, 1003, 88371, 6, 6, 'APROVADO', NULL, 34.92, 8, 6),
  (7, 1, 1036, 88371, 7, 7, 'APROVADO', NULL, 134.69, 8, 7),
  (7, 2, 1024, 88371, 10, 10, 'APROVADO', NULL, 171.47, 8, 10),
  (7, 3, 1027, 88371, 6, 6, 'APROVADO', NULL, 19.89, 8, 6),
  (7, 4, 1010, 88371, 7, 4, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 122.15, 8, 4),
  (7, 5, 1006, 88371, 5, 3, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 80.89, 8, 3),
  (7, 6, 1044, 88371, 10, 0, 'REJEITADO TOTAL', 'PRODUTO BLOQUEADO PARA VENDA', 61.39, 8, 0),
  (8, 1, 1035, 88372, 8, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 91.99, 12, 0),
  (8, 2, 1007, 88372, 6, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 115.67, 12, 0),
  (8, 3, 1036, 88372, 11, 11, 'APROVADO', NULL, 136.55, 12, 11),
  (8, 4, 1034, 88372, 14, 14, 'APROVADO', NULL, 114.19, 12, 14),
  (8, 5, 1038, 88372, 9, 9, 'APROVADO', NULL, 157.29, 12, 9),
  (9, 1, 1025, 88372, 7, 7, 'APROVADO', NULL, 150, 12, 7),
  (9, 2, 1018, 88372, 8, 8, 'APROVADO', NULL, 58.06, 12, 8),
  (9, 3, 1004, 88372, 14, 14, 'APROVADO', NULL, 57.94, 12, 14),
  (9, 4, 1006, 88372, 7, 7, 'APROVADO', NULL, 82, 12, 7),
  (10, 1, 1024, 88371, 14, 14, 'APROVADO', NULL, 171.47, 8, 14),
  (10, 2, 1017, 88371, 9, 5, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 58.33, 8, 5),
  (10, 3, 1014, 88371, 12, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 17.18, 8, 0),
  (10, 4, 1047, 88371, 8, 5, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 118.32, 8, 5),
  (10, 5, 1016, 88371, 10, 10, 'APROVADO', NULL, 38.2, 8, 10),
  (10, 6, 1026, 88371, 8, 0, 'REJEITADO TOTAL', 'PRODUTO BLOQUEADO PARA VENDA', 10.03, 8, 0),
  (11, 1, 1008, 88372, 6, 3, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 99.48, 12, 3),
  (11, 2, 1037, 88372, 10, 10, 'APROVADO', NULL, 182.15, 12, 10),
  (11, 3, 1047, 88372, 8, 8, 'APROVADO', NULL, 120.16, 12, 8),
  (11, 4, 1003, 88372, 6, 6, 'APROVADO', NULL, 35.16, 12, 6),
  (11, 5, 1050, 88372, 7, 7, 'APROVADO', NULL, 117.19, 12, 7),
  (12, 1, 1010, 88371, 5, 5, 'APROVADO', NULL, 122.15, 8, 5),
  (12, 2, 1005, 88371, 5, 5, 'APROVADO', NULL, 53.7, 8, 5),
  (12, 3, 1035, 88371, 11, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 91.51, 8, 0),
  (12, 4, 1038, 88371, 9, 9, 'APROVADO', NULL, 155.3, 8, 9),
  (12, 5, 1022, 88371, 5, 5, 'APROVADO', NULL, 145, 8, 5),
  (12, 6, 1015, 88371, 10, 10, 'APROVADO', NULL, 35.22, 8, 10),
  (13, 1, 1038, 88371, 7, 7, 'APROVADO', NULL, 155.3, 8, 7),
  (13, 2, 1035, 88371, 11, 0, 'REJEITADO TOTAL', NULL, 91.51, 8, 0),
  (13, 3, 1003, 88371, 5, 5, 'APROVADO', NULL, 34.92, 8, 5),
  (13, 4, 1032, 88371, 7, 7, 'APROVADO', NULL, 88.83, 8, 7),
  (13, 5, 1016, 88371, 9, 9, 'APROVADO', NULL, 38.2, 8, 9),
  (13, 6, 1002, 88371, 5, 5, 'APROVADO', NULL, 31.77, 8, 5),
  (14, 1, 1033, 88372, 6, 6, 'APROVADO', NULL, 79.48, 12, 6),
  (14, 2, 1010, 88372, 8, 8, 'APROVADO', NULL, 123.58, 12, 8),
  (14, 3, 1012, 88372, 10, 10, 'APROVADO', NULL, 142.86, 12, 10),
  (14, 4, 1003, 88372, 6, 6, 'APROVADO', NULL, 35.16, 12, 6),
  (14, 5, 1008, 88372, 6, 6, 'APROVADO', NULL, 99.48, 12, 6),
  (14, 6, 1017, 88372, 11, 6, 'PARCIAL', 'QUANTIDADE ACIMA DO LIMITE POR PEDIDO', 59.24, 12, 6),
  (15, 1, 1008, 88372, 5, 5, 'APROVADO', NULL, 99.48, 12, 5),
  (15, 2, 1040, 88372, 4, 1, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 21.31, 12, 1),
  (15, 3, 1034, 0, 16, 0, 'REJEITADO TOTAL', 'ITEM SEM POLITICA COMERCIAL', 81.675, 0, 0),
  (15, 4, 1015, 88372, 7, 7, 'APROVADO', NULL, 35.8, 12, 7),
  (16, 1, 1048, 88371, 6, 3, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 101.69, 8, 3),
  (16, 2, 1044, 88371, 8, 8, 'APROVADO', NULL, 61.39, 8, 8),
  (16, 3, 1025, 88371, 8, 5, 'PARCIAL', 'QUANTIDADE ACIMA DO LIMITE POR PEDIDO', 148.26, 8, 5),
  (16, 4, 1014, 88371, 20, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 17.18, 8, 0),
  (16, 5, 1017, 88371, 10, 10, 'APROVADO', NULL, 58.33, 8, 10),
  (16, 6, 1013, 88371, 7, 7, 'APROVADO', NULL, 7.64, 8, 7),
  (17, 1, 1030, 88371, 5, 5, 'APROVADO', NULL, 63.59, 8, 5),
  (17, 2, 1003, 88371, 4, 1, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 34.92, 8, 1),
  (17, 3, 1007, 88371, 7, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 113.48, 8, 0),
  (17, 4, 1002, 88371, 6, 6, 'APROVADO', NULL, 31.77, 8, 6),
  (17, 5, 1043, 88371, 4, 4, 'APROVADO', NULL, 67.97, 8, 4),
  (18, 1, 1038, 88372, 7, 7, 'APROVADO', NULL, 157.29, 12, 7),
  (18, 2, 1016, 88372, 8, 8, 'APROVADO', NULL, 38.51, 12, 8),
  (18, 3, 1006, 88372, 4, 1, 'PARCIAL', NULL, 82, 12, 1),
  (18, 4, 1044, 88372, 10, 10, 'APROVADO', NULL, 61.97, 12, 10),
  (18, 5, 1007, 88372, 5, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 115.67, 12, 0),
  (19, 1, 1016, 88372, 9, 9, 'APROVADO', NULL, 38.51, 12, 9),
  (19, 2, 1032, 88372, 9, 9, 'APROVADO', NULL, 90.22, 12, 9),
  (19, 3, 1036, 88372, 8, 8, 'APROVADO', NULL, 136.55, 12, 8),
  (19, 4, 1022, 88372, 7, 7, 'APROVADO', NULL, 147.8, 12, 7),
  (19, 5, 1013, 88372, 10, 3, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 7.77, 12, 3),
  (19, 6, 1047, 88372, 4, 4, 'APROVADO', NULL, 120.16, 12, 4),
  (20, 1, 1022, 88371, 3, 3, 'APROVADO', NULL, 145, 8, 3),
  (20, 2, 1025, 88371, 8, 8, 'APROVADO', NULL, 148.26, 8, 8),
  (20, 3, 1035, 88371, 10, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 91.51, 8, 0),
  (20, 4, 1003, 88371, 6, 6, 'APROVADO', NULL, 34.92, 8, 6),
  (20, 5, 1020, 88371, 4, 4, 'APROVADO', NULL, 74.18, 8, 4),
  (20, 6, 1030, 88371, 6, 2, 'PARCIAL', NULL, 63.59, 8, 2),
  (21, 1, 1026, 88372, 4, 4, 'APROVADO', NULL, 10.21, 12, 4),
  (21, 2, 1017, 88372, 9, 6, 'PARCIAL', NULL, 59.24, 12, 6),
  (21, 3, 1027, 88372, 4, 4, 'APROVADO', NULL, 20.1, 12, 4),
  (21, 4, 1022, 88372, 4, 4, 'APROVADO', NULL, 147.8, 12, 4),
  (21, 5, 1050, 88372, 7, 7, 'APROVADO', NULL, 117.19, 12, 7),
  (21, 6, 1002, 88372, 7, 7, 'APROVADO', NULL, 32.26, 12, 7),
  (22, 1, 1050, 88371, 7, 2, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 116.58, 8, 2),
  (22, 2, 1016, 88371, 9, 9, 'APROVADO', NULL, 38.2, 8, 9),
  (22, 3, 1005, 88371, 6, 6, 'APROVADO', NULL, 53.7, 8, 6),
  (22, 4, 1027, 88371, 8, 8, 'APROVADO', NULL, 19.89, 8, 8),
  (22, 5, 1006, 88371, 5, 5, 'APROVADO', NULL, 80.89, 8, 5),
  (22, 6, 1048, 88371, 4, 4, 'APROVADO', NULL, 101.69, 8, 4),
  (23, 1, 1006, 88371, 5, 2, 'PARCIAL', 'QUANTIDADE ACIMA DO LIMITE POR PEDIDO', 80.89, 8, 2),
  (23, 2, 1027, 88371, 4, 4, 'APROVADO', NULL, 19.89, 8, 4),
  (23, 3, 1047, 88371, 5, 5, 'APROVADO', NULL, 118.32, 8, 5),
  (23, 4, 1038, 88371, 9, 9, 'APROVADO', NULL, 155.3, 8, 9),
  (24, 1, 1013, 88372, 20, 20, 'APROVADO', NULL, 7.77, 12, 20),
  (24, 2, 1010, 88372, 6, 6, 'APROVADO', NULL, 123.58, 12, 6),
  (24, 3, 1008, 88372, 5, 5, 'APROVADO', NULL, 99.48, 12, 5),
  (24, 4, 1007, 88372, 4, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 115.67, 12, 0),
  (24, 5, 1017, 88372, 7, 7, 'APROVADO', NULL, 59.24, 12, 7),
  (25, 1, 1008, 88372, 7, 7, 'APROVADO', NULL, 99.48, 12, 7),
  (25, 2, 1024, 0, 3, 0, 'REJEITADO TOTAL', 'ITEM SEM POLITICA COMERCIAL', 108.675, 0, 0),
  (25, 3, 1050, 88372, 9, 9, 'APROVADO', NULL, 117.19, 12, 9),
  (25, 4, 1048, 88372, 7, 4, 'PARCIAL', 'QUANTIDADE ACIMA DO LIMITE POR PEDIDO', 102.38, 12, 4),
  (25, 5, 1036, 88372, 7, 7, 'APROVADO', NULL, 136.55, 12, 7),
  (25, 6, 1018, 88372, 7, 7, 'APROVADO', NULL, 58.06, 12, 7),
  (26, 1, 1037, 88371, 7, 7, 'APROVADO', NULL, 178.7, 8, 7),
  (26, 2, 1047, 88371, 6, 2, 'PARCIAL', NULL, 118.32, 8, 2),
  (26, 3, 1035, 88371, 9, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 91.51, 8, 0),
  (27, 1, 1044, 88371, 7, 7, 'APROVADO', NULL, 61.39, 8, 7),
  (28, 1, 1015, 88371, 9, 9, 'APROVADO', NULL, 35.22, 8, 9),
  (28, 2, 1044, 88371, 6, 6, 'APROVADO', NULL, 61.39, 8, 6),
  (28, 3, 1018, 88371, 9, 9, 'APROVADO', NULL, 57.67, 8, 9),
  (28, 4, 1021, 88371, 2, 0, 'REJEITADO TOTAL', NULL, 106.89, 8, 0),
  (28, 5, 1011, 88371, 6, 3, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 164.39, 8, 3),
  (29, 1, 1047, 88372, 5, 5, 'APROVADO', NULL, 120.16, 12, 5),
  (29, 2, 1023, 88372, 8, 8, 'APROVADO', NULL, 129.99, 12, 8),
  (29, 3, 1028, 88372, 6, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 39.48, 12, 0),
  (29, 4, 1013, 88372, 20, 20, 'APROVADO', NULL, 7.77, 12, 20),
  (29, 5, 1036, 88372, 7, 7, 'APROVADO', NULL, 136.55, 12, 7),
  (30, 1, 1028, 88372, 5, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 39.48, 12, 0),
  (30, 2, 1044, 88372, 4, 4, 'APROVADO', NULL, 61.97, 12, 4),
  (30, 3, 1004, 88372, 7, 7, 'APROVADO', NULL, 57.94, 12, 7),
  (30, 4, 1030, 88372, 7, 7, 'APROVADO', NULL, 64.63, 12, 7),
  (30, 5, 1006, 88372, 4, 4, 'APROVADO', NULL, 82, 12, 4),
  (31, 1, 1044, 88371, 6, 6, 'APROVADO', NULL, 61.39, 8, 6),
  (31, 2, 1014, 88371, 10, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 17.18, 8, 0),
  (31, 3, 1040, 88371, 3, 3, 'APROVADO', NULL, 21.06, 8, 3),
  (31, 4, 1036, 88371, 8, 8, 'APROVADO', NULL, 134.69, 8, 8),
  (31, 5, 1001, 88371, 5, 5, 'APROVADO', NULL, 14.61, 8, 5),
  (32, 1, 1037, 88372, 9, 9, 'APROVADO', NULL, 182.15, 12, 9),
  (32, 2, 1047, 88372, 6, 6, 'APROVADO', NULL, 120.16, 12, 6),
  (32, 3, 1050, 88372, 7, 7, 'APROVADO', NULL, 117.19, 12, 7),
  (32, 4, 1026, 88372, 4, 4, 'APROVADO', NULL, 10.21, 12, 4),
  (32, 5, 1030, 88372, 7, 0, 'REJEITADO TOTAL', 'PRODUTO BLOQUEADO PARA VENDA', 64.63, 12, 0),
  (32, 6, 1006, 88372, 8, 3, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 82, 12, 3),
  (33, 1, 1035, 88371, 9, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 91.51, 8, 0),
  (33, 2, 1024, 88371, 5, 5, 'APROVADO', NULL, 171.47, 8, 5),
  (33, 3, 1048, 88371, 5, 5, 'APROVADO', NULL, 101.69, 8, 5),
  (33, 4, 1040, 88371, 3, 1, 'PARCIAL', NULL, 21.06, 8, 1),
  (33, 5, 1018, 88371, 7, 4, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 57.67, 8, 4),
  (34, 1, 1046, 88371, 8, 8, 'APROVADO', NULL, 83.85, 8, 8),
  (34, 2, 1016, 88371, 10, 10, 'APROVADO', NULL, 38.2, 8, 10),
  (34, 3, 1038, 88371, 10, 10, 'APROVADO', NULL, 155.3, 8, 10),
  (34, 4, 1031, 88371, 6, 6, 'APROVADO', NULL, 60.26, 8, 6),
  (34, 5, 1036, 88371, 11, 11, 'APROVADO', NULL, 134.69, 8, 11),
  (35, 1, 1044, 88372, 6, 6, 'APROVADO', NULL, 65.07, 12, 6),
  (35, 2, 1031, 88372, 7, 7, 'APROVADO', NULL, 60.75, 12, 7),
  (35, 3, 1045, 88372, 8, 4, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 95.45, 12, 4),
  (35, 4, 1004, 88372, 4, 4, 'APROVADO', NULL, 57.94, 12, 4),
  (35, 5, 1011, 88372, 7, 7, 'APROVADO', NULL, 167.34, 12, 7),
  (36, 1, 1028, 88372, 4, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 39.48, 12, 0),
  (36, 2, 1015, 88372, 7, 7, 'APROVADO', NULL, 35.8, 12, 7),
  (36, 3, 1041, 88372, 5, 5, 'APROVADO', NULL, 41.2, 12, 5),
  (36, 4, 1031, 88372, 9, 9, 'APROVADO', NULL, 60.75, 12, 9),
  (36, 5, 1004, 88372, 6, 2, 'PARCIAL', NULL, 57.94, 12, 2),
  (36, 6, 1017, 88372, 11, 5, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 62.2, 12, 5),
  (37, 1, 1043, 88371, 6, 6, 'APROVADO', NULL, 67.97, 8, 6),
  (38, 1, 1016, 88371, 11, 11, 'APROVADO', NULL, 38.2, 8, 11),
  (38, 2, 1036, 88371, 8, 8, 'APROVADO', NULL, 134.69, 8, 8),
  (38, 3, 1034, 88371, 10, 10, 'APROVADO', NULL, 112.53, 8, 10),
  (38, 4, 1038, 88371, 9, 9, 'APROVADO', NULL, 155.3, 8, 9),
  (39, 1, 1040, 88371, 6, 6, 'APROVADO', NULL, 21.06, 8, 6),
  (39, 2, 1048, 88371, 4, 4, 'APROVADO', NULL, 101.69, 8, 4),
  (39, 3, 1003, 88371, 10, 4, 'PARCIAL', NULL, 34.92, 8, 4),
  (39, 4, 1021, 88371, 5, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 106.89, 8, 0),
  (39, 5, 1011, 88371, 5, 5, 'APROVADO', NULL, 164.39, 8, 5),
  (39, 6, 1036, 88371, 11, 4, 'PARCIAL', NULL, 134.69, 8, 4),
  (40, 1, 1005, 88372, 6, 6, 'APROVADO', NULL, 53.98, 12, 6),
  (40, 2, 1013, 88372, 16, 16, 'APROVADO', NULL, 7.77, 12, 16),
  (40, 3, 1001, 88372, 4, 4, 'APROVADO', NULL, 14.73, 12, 4),
  (40, 4, 1004, 88372, 6, 4, 'PARCIAL', NULL, 57.94, 12, 4),
  (40, 5, 1033, 88372, 14, 14, 'APROVADO', NULL, 79.48, 12, 14),
  (41, 1, 1041, 88372, 6, 6, 'APROVADO', NULL, 41.2, 12, 6),
  (41, 2, 1037, 88372, 10, 10, 'APROVADO', NULL, 182.15, 12, 10),
  (41, 3, 1031, 88372, 5, 5, 'APROVADO', NULL, 60.75, 12, 5),
  (41, 4, 1005, 88372, 7, 7, 'APROVADO', NULL, 53.98, 12, 7),
  (41, 5, 1038, 88372, 9, 9, 'APROVADO', NULL, 157.29, 12, 9),
  (41, 6, 1013, 88372, 14, 14, 'APROVADO', NULL, 7.77, 12, 14),
  (42, 1, 1016, 88371, 9, 9, 'APROVADO', NULL, 38.2, 8, 9),
  (42, 2, 1015, 88371, 9, 9, 'APROVADO', NULL, 35.22, 8, 9),
  (42, 3, 1040, 88371, 6, 6, 'APROVADO', NULL, 21.06, 8, 6),
  (42, 4, 1013, 0, 14, 0, 'REJEITADO TOTAL', 'ITEM SEM POLITICA COMERCIAL', 4.725, 0, 0),
  (42, 5, 1018, 88371, 11, 11, 'APROVADO', NULL, 57.67, 8, 11),
  (43, 1, 1036, 88372, 11, 11, 'APROVADO', NULL, 136.55, 12, 11),
  (43, 2, 1013, 88372, 18, 18, 'APROVADO', NULL, 7.77, 12, 18),
  (43, 3, 1014, 88372, 9, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 17.34, 12, 0),
  (43, 4, 1030, 88372, 7, 7, 'APROVADO', NULL, 64.63, 12, 7),
  (43, 5, 1017, 88372, 9, 9, 'APROVADO', NULL, 62.2, 12, 9),
  (44, 1, 1003, 88371, 10, 4, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 34.92, 8, 4),
  (44, 2, 1050, 88371, 9, 5, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 116.58, 8, 5),
  (44, 3, 1010, 88371, 8, 8, 'APROVADO', NULL, 122.15, 8, 8),
  (44, 4, 1034, 88371, 7, 7, 'APROVADO', NULL, 112.53, 8, 7),
  (44, 5, 1031, 88371, 8, 8, 'APROVADO', NULL, 60.26, 8, 8),
  (44, 6, 1027, 88371, 8, 8, 'APROVADO', NULL, 19.89, 8, 8),
  (45, 1, 1026, 88371, 5, 2, 'PARCIAL', NULL, 10.53, 8, 2),
  (45, 2, 1021, 88371, 4, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 106.89, 8, 0),
  (45, 3, 1033, 88371, 20, 20, 'APROVADO', NULL, 78.95, 8, 20),
  (45, 4, 1007, 88371, 4, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 113.48, 8, 0),
  (46, 1, 1027, 0, 4, 0, 'REJEITADO TOTAL', 'ITEM SEM POLITICA COMERCIAL', 15.525, 0, 0),
  (46, 2, 1033, 88372, 18, 18, 'APROVADO', NULL, 79.48, 12, 18),
  (46, 3, 1043, 88372, 6, 6, 'APROVADO', NULL, 69.14, 12, 6),
  (47, 1, 1036, 88372, 10, 10, 'APROVADO', NULL, 136.55, 12, 10),
  (48, 1, 1044, 88372, 4, 4, 'APROVADO', NULL, 65.07, 12, 4),
  (48, 2, 1028, 88372, 5, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 39.48, 12, 0),
  (48, 3, 1034, 88372, 9, 9, 'APROVADO', NULL, 114.19, 12, 9),
  (48, 4, 1006, 88372, 5, 3, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 82, 12, 3),
  (48, 5, 1014, 88372, 9, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 17.34, 12, 0),
  (49, 1, 1050, 88371, 7, 7, 'APROVADO', NULL, 116.58, 8, 7),
  (49, 2, 1017, 88371, 10, 6, 'PARCIAL', NULL, 61.25, 8, 6),
  (49, 3, 1038, 88371, 7, 7, 'APROVADO', NULL, 155.3, 8, 7),
  (49, 4, 1046, 88371, 5, 3, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 83.85, 8, 3),
  (50, 1, 1011, 88371, 7, 7, 'APROVADO', NULL, 164.39, 8, 7),
  (50, 2, 1047, 88371, 8, 8, 'APROVADO', NULL, 118.32, 8, 8),
  (50, 3, 1023, 88371, 10, 4, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 128.35, 8, 4),
  (50, 4, 1007, 88371, 7, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 113.48, 8, 0),
  (51, 1, 1003, 88372, 10, 10, 'APROVADO', NULL, 35.16, 12, 10),
  (51, 2, 1034, 88372, 7, 7, 'APROVADO', NULL, 114.19, 12, 7),
  (51, 3, 1050, 88372, 8, 8, 'APROVADO', NULL, 117.19, 12, 8),
  (51, 4, 1046, 88372, 7, 7, 'APROVADO', NULL, 84.53, 12, 7),
  (51, 5, 1041, 88372, 4, 4, 'APROVADO', NULL, 41.2, 12, 4),
  (51, 6, 1028, 88372, 5, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 39.48, 12, 0),
  (52, 1, 1046, 88371, 8, 8, 'APROVADO', NULL, 83.85, 8, 8),
  (52, 2, 1008, 88371, 8, 8, 'APROVADO', NULL, 103.13, 8, 8),
  (52, 3, 1015, 88371, 10, 10, 'APROVADO', NULL, 35.22, 8, 10),
  (52, 4, 1041, 88371, 3, 3, 'APROVADO', NULL, 40.48, 8, 3),
  (52, 5, 1021, 88371, 2, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 106.89, 8, 0),
  (52, 6, 1004, 88371, 7, 7, 'APROVADO', NULL, 57.1, 8, 7),
  (53, 1, 1005, 88110, 12, 0, 'REJEITADO TOTAL', NULL, 53.62, 10, 0),
  (53, 2, 1011, 88110, 12, 0, 'REJEITADO TOTAL', NULL, 165.39, 10, 0),
  (53, 3, 1030, 88110, 2, 0, 'REJEITADO TOTAL', NULL, 63.92, 10, 0),
  (54, 1, 1012, 88110, 11, 0, 'REJEITADO TOTAL', NULL, 141.61, 10, 0),
  (54, 2, 1022, 88110, 11, 0, 'REJEITADO TOTAL', NULL, 146, 10, 0),
  (54, 3, 1046, 88110, 6, 0, 'REJEITADO TOTAL', NULL, 83.87, 10, 0),
  (54, 4, 1005, 88110, 4, 0, 'REJEITADO TOTAL', NULL, 53.62, 10, 0),
  (54, 5, 1038, 88110, 12, 0, 'REJEITADO TOTAL', NULL, 155.78, 10, 0),
  (55, 1, 1041, 88110, 2, 2, 'APROVADO', NULL, 40.72, 10, 2),
  (55, 2, 1019, 88110, 3, 3, 'APROVADO', NULL, 86.1, 10, 3),
  (55, 3, 1002, 88110, 11, 11, 'APROVADO', NULL, 31.92, 10, 11),
  (56, 1, 1029, 88110, 8, 0, 'REJEITADO TOTAL', 'PRODUTO BLOQUEADO PARA VENDA', 41.65, 10, 0),
  (56, 2, 1027, 88110, 9, 3, 'PARCIAL', 'QUANTIDADE ACIMA DO LIMITE POR PEDIDO', 19.93, 10, 3),
  (56, 3, 1045, 88110, 4, 2, 'PARCIAL', NULL, 94.4, 10, 2),
  (56, 4, 1017, 0, 3, 0, 'REJEITADO TOTAL', 'ITEM SEM POLITICA COMERCIAL', 42.525, 0, 0),
  (56, 5, 1036, 88110, 2, 2, 'APROVADO', NULL, 135.18, 10, 2),
  (57, 1, 1042, 88110, 11, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 43.61, 10, 0),
  (57, 2, 1037, 88110, 8, 4, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 179.93, 10, 4),
  (57, 3, 1029, 88110, 9, 9, 'APROVADO', NULL, 41.65, 10, 9),
  (57, 4, 1022, 88110, 8, 8, 'APROVADO', NULL, 146, 10, 8),
  (57, 5, 1007, 88110, 4, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 114.26, 10, 0),
  (58, 1, 1024, 88110, 12, 12, 'APROVADO', NULL, 172.59, 10, 12),
  (58, 2, 1038, 88110, 7, 7, 'APROVADO', NULL, 155.78, 10, 7),
  (58, 3, 1012, 88110, 5, 1, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 141.61, 10, 1),
  (59, 1, 1037, 88120, 8, 8, 'APROVADO', NULL, 178.85, 9, 0),
  (59, 2, 1001, 88120, 9, 9, 'APROVADO', NULL, 14.56, 9, 0),
  (59, 3, 1015, 88120, 7, 7, 'APROVADO', NULL, 35.21, 9, 0),
  (59, 4, 1036, 88120, 11, 11, 'APROVADO', NULL, 134.52, 9, 0),
  (60, 1, 1008, 88120, 6, 6, 'APROVADO', NULL, 98.06, 9, 6),
  (60, 2, 1025, 88120, 5, 0, 'REJEITADO TOTAL', 'PRODUTO BLOQUEADO PARA VENDA', 147.96, 9, 0),
  (60, 3, 1002, 0, 8, 0, 'REJEITADO TOTAL', 'ITEM SEM POLITICA COMERCIAL', 22.275, 0, 0),
  (60, 4, 1005, 88120, 12, 7, 'PARCIAL', NULL, 53.45, 9, 7),
  (61, 1, 1032, 88120, 11, 0, 'REJEITADO TOTAL', NULL, 88.78, 9, 0),
  (61, 2, 1007, 88120, 2, 0, 'REJEITADO TOTAL', NULL, 113.58, 9, 0),
  (61, 3, 1046, 88120, 2, 0, 'REJEITADO TOTAL', NULL, 83.56, 9, 0),
  (61, 4, 1042, 88120, 8, 0, 'REJEITADO TOTAL', NULL, 43.42, 9, 0),
  (61, 5, 1004, 88120, 6, 0, 'REJEITADO TOTAL', NULL, 57.05, 9, 0),
  (62, 1, 1008, 88120, 4, 0, 'REJEITADO TOTAL', NULL, 102.96, 9, 0),
  (62, 2, 1020, 88120, 2, 0, 'REJEITADO TOTAL', NULL, 73.85, 9, 0),
  (62, 3, 1050, 88120, 12, 0, 'REJEITADO TOTAL', NULL, 116.04, 9, 0),
  (62, 4, 1012, 88120, 8, 0, 'REJEITADO TOTAL', NULL, 141.01, 9, 0),
  (62, 5, 1038, 88120, 6, 0, 'REJEITADO TOTAL', NULL, 155.05, 9, 0),
  (63, 1, 1048, 88120, 5, 5, 'APROVADO', NULL, 101.28, 9, 5),
  (63, 2, 1006, 88120, 6, 6, 'APROVADO', NULL, 80.78, 9, 6),
  (63, 3, 1025, 88120, 4, 4, 'APROVADO', NULL, 147.96, 9, 4),
  (63, 4, 1029, 88120, 2, 2, 'APROVADO', NULL, 41.49, 9, 2),
  (63, 5, 1002, 88120, 6, 6, 'APROVADO', NULL, 31.75, 9, 6),
  (64, 1, 1030, 88120, 2, 2, 'APROVADO', NULL, 63.57, 9, 2),
  (64, 2, 1032, 88120, 8, 8, 'APROVADO', NULL, 88.78, 9, 8),
  (64, 3, 1001, 88120, 10, 10, 'APROVADO', NULL, 14.56, 9, 10),
  (64, 4, 1025, 88120, 10, 10, 'APROVADO', NULL, 147.96, 9, 10),
  (65, 1, 1033, 88130, 4, 4, 'APROVADO', NULL, 78.15, 5, 0),
  (65, 2, 1042, 88130, 7, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 43, 5, 0),
  (65, 3, 1010, 88130, 10, 5, 'PARCIAL', 'QUANTIDADE ACIMA DO LIMITE POR PEDIDO', 120.58, 5, 0),
  (65, 4, 1016, 88130, 10, 10, 'APROVADO', NULL, 37.78, 5, 0),
  (66, 1, 1005, 88130, 8, 8, 'APROVADO', NULL, 53.2, 5, 8),
  (66, 2, 1044, 88130, 2, 2, 'APROVADO', NULL, 63.72, 5, 2),
  (66, 3, 1010, 88130, 3, 3, 'APROVADO', NULL, 120.58, 5, 3),
  (66, 4, 1046, 88130, 11, 7, 'PARCIAL', 'QUANTIDADE ACIMA DO LIMITE POR PEDIDO', 82.94, 5, 7),
  (67, 1, 1036, 88130, 10, 10, 'APROVADO', NULL, 132.81, 5, 10),
  (67, 2, 1004, 88130, 11, 11, 'APROVADO', NULL, 56.27, 5, 11),
  (67, 3, 1001, 88130, 10, 10, 'APROVADO', NULL, 14.45, 5, 10),
  (68, 1, 1029, 88130, 8, 8, 'APROVADO', NULL, 41.13, 5, 8),
  (68, 2, 1022, 88130, 8, 8, 'APROVADO', NULL, 142.53, 5, 8),
  (68, 3, 1025, 88130, 3, 3, 'APROVADO', NULL, 146.36, 5, 3),
  (69, 1, 1023, 88130, 5, 5, 'APROVADO', NULL, 126.63, 5, 0),
  (69, 2, 1020, 88130, 8, 8, 'APROVADO', NULL, 73.5, 5, 0),
  (69, 3, 1009, 88130, 7, 7, 'APROVADO', NULL, 138.39, 5, 0),
  (69, 4, 1001, 88130, 2, 2, 'APROVADO', NULL, 14.45, 5, 0),
  (69, 5, 1039, 88130, 4, 4, 'APROVADO', NULL, 13.34, 5, 0),
  (70, 1, 1024, 88130, 8, 8, 'APROVADO', NULL, 168.61, 5, 8),
  (70, 2, 1016, 88130, 3, 3, 'APROVADO', NULL, 37.78, 5, 3),
  (70, 3, 1023, 88130, 8, 8, 'APROVADO', NULL, 126.63, 5, 8),
  (70, 4, 1027, 88130, 9, 9, 'APROVADO', NULL, 19.65, 5, 9),
  (71, 1, 1006, 88130, 5, 5, 'APROVADO', NULL, 79.76, 5, 5),
  (71, 2, 1001, 88130, 7, 7, 'APROVADO', NULL, 14.45, 5, 7),
  (71, 3, 1037, 88130, 9, 9, 'APROVADO', NULL, 175.65, 5, 9),
  (71, 4, 1048, 88130, 4, 4, 'APROVADO', NULL, 100.67, 5, 4),
  (71, 5, 1023, 88130, 12, 12, 'APROVADO', NULL, 126.63, 5, 12),
  (72, 1, 1072, 88410, 5, 5, 'APROVADO', NULL, 92.61, 10, 0),
  (72, 2, 1051, 88410, 5, 5, 'APROVADO', NULL, 161.28, 10, 0),
  (72, 3, 1052, 88410, 7, 7, 'APROVADO', NULL, 14.67, 10, 0),
  (73, 1, 1053, 88410, 5, 5, 'APROVADO', NULL, 24.07, 10, 5),
  (73, 2, 1061, 88410, 6, 6, 'APROVADO', NULL, 105.95, 10, 6),
  (73, 3, 1065, 88410, 8, 8, 'APROVADO', NULL, 11.29, 10, 8),
  (74, 1, 1003, 0, 3, 0, 'REJEITADO TOTAL', 'ITEM SEM POLITICA COMERCIAL', 31.725, 0, 0),
  (74, 2, 1007, 88410, 5, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 114.26, 10, 0),
  (75, 1, 1055, 88410, 4, 1, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 47.29, 10, 1),
  (75, 2, 1067, 88410, 3, 3, 'APROVADO', NULL, 48.59, 10, 3),
  (75, 3, 1058, 88410, 4, 4, 'APROVADO', NULL, 99.7, 10, 4),
  (76, 1, 1074, 88410, 2, 0, 'REJEITADO TOTAL', NULL, 111.86, 10, 0),
  (76, 2, 1073, 88410, 9, 0, 'REJEITADO TOTAL', NULL, 129.02, 10, 0),
  (76, 3, 1078, 88410, 9, 0, 'REJEITADO TOTAL', NULL, 13.64, 10, 0),
  (77, 1, 1073, 88410, 2, 2, 'APROVADO', NULL, 129.02, 10, 2),
  (77, 2, 1065, 88410, 8, 8, 'APROVADO', NULL, 11.29, 10, 8),
  (77, 3, 1051, 88410, 7, 7, 'APROVADO', NULL, 161.28, 10, 7),
  (77, 4, 1061, 88410, 11, 11, 'APROVADO', NULL, 105.95, 10, 11),
  (77, 5, 1080, 88410, 10, 10, 'APROVADO', NULL, 31.75, 10, 10),
  (78, 1, 1063, 88410, 11, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 122.91, 10, 0),
  (78, 2, 1077, 88410, 10, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 176.2, 10, 0),
  (78, 3, 1080, 88410, 2, 1, 'PARCIAL', 'QUANTIDADE ACIMA DO LIMITE POR PEDIDO', 30.24, 10, 1),
  (79, 1, 1063, 88430, 9, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 121.73, 5, 0),
  (79, 2, 1071, 88430, 9, 9, 'APROVADO', NULL, 100.77, 5, 0),
  (79, 3, 1074, 88430, 4, 4, 'APROVADO', NULL, 110.45, 5, 0),
  (79, 4, 1075, 88430, 5, 5, 'APROVADO', NULL, 150.25, 5, 0),
  (79, 5, 1058, 88430, 6, 6, 'APROVADO', NULL, 97.56, 5, 0),
  (80, 1, 1078, 88430, 6, 6, 'APROVADO', NULL, 13.51, 5, 6),
  (80, 2, 1075, 88430, 8, 8, 'APROVADO', NULL, 150.25, 5, 8),
  (80, 3, 1052, 88430, 6, 6, 'APROVADO', NULL, 14.32, 5, 6),
  (80, 4, 1063, 88430, 4, 0, 'REJEITADO TOTAL', 'PRODUTO SEM ESTOQUE', 121.73, 5, 0),
  (80, 5, 1058, 88430, 5, 5, 'APROVADO', NULL, 97.56, 5, 5),
  (81, 1, 1065, 88430, 2, 2, 'APROVADO', NULL, 11.2, 5, 2),
  (81, 2, 1079, 88430, 9, 9, 'APROVADO', NULL, 29.87, 5, 9),
  (81, 3, 1071, 88430, 10, 10, 'APROVADO', NULL, 100.77, 5, 10),
  (82, 1, 1054, 88430, 10, 10, 'APROVADO', NULL, 43.56, 5, 10),
  (82, 2, 1051, 88430, 12, 12, 'APROVADO', NULL, 158.45, 5, 12),
  (82, 3, 1079, 88430, 11, 11, 'APROVADO', NULL, 29.87, 5, 11),
  (83, 1, 1059, 88430, 8, 4, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 87.87, 5, 4),
  (83, 2, 1073, 88430, 8, 8, 'APROVADO', NULL, 126.26, 5, 8),
  (83, 3, 1062, 88430, 4, 2, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 136.87, 5, 2),
  (84, 1, 1074, 88420, 10, 10, 'APROVADO', NULL, 109.78, 7, 0),
  (84, 2, 1055, 88420, 11, 11, 'APROVADO', NULL, 46.37, 7, 0),
  (84, 3, 1067, 88420, 11, 11, 'APROVADO', NULL, 47.5, 7, 0),
  (84, 4, 1052, 88420, 5, 5, 'APROVADO', NULL, 14.34, 7, 0),
  (85, 1, 1067, 88420, 5, 5, 'APROVADO', NULL, 47.5, 7, 5),
  (85, 2, 1064, 88420, 12, 12, 'APROVADO', NULL, 165.18, 7, 12),
  (85, 3, 1051, 88420, 4, 4, 'APROVADO', NULL, 158, 7, 4),
  (86, 1, 1058, 88420, 7, 7, 'APROVADO', NULL, 97.54, 7, 7),
  (86, 2, 1062, 88420, 3, 3, 'APROVADO', NULL, 143.5, 7, 3),
  (86, 3, 1057, 88420, 5, 5, 'APROVADO', NULL, 67.61, 7, 5),
  (86, 4, 1064, 88420, 10, 10, 'APROVADO', NULL, 165.18, 7, 10),
  (87, 1, 1059, 88420, 6, 3, 'PARCIAL', 'ESTOQUE INSUFICIENTE', 87.33, 7, 3),
  (87, 2, 1078, 0, 3, 0, 'REJEITADO TOTAL', 'ITEM SEM POLITICA COMERCIAL', 11.475, 0, 0),
  (87, 3, 1053, 88420, 12, 7, 'PARCIAL', NULL, 22.47, 7, 7);

-- ─────────── Itens das notas de venda da rede ALFA (Histórico do Pescador) ───────────
CREATE TABLE erp_pescador_cortados_nota_itens (
  estabelecimento INT NOT NULL,
  numero_nota VARCHAR(12) NOT NULL,
  serie_nota VARCHAR(4) NOT NULL,
  seq_item INT NOT NULL,
  du INT NOT NULL,                      -- emissão, em dias úteis antes de hoje
  pedido_venda VARCHAR(12) NOT NULL,    -- '0' = nota sem pedido
  cnpj VARCHAR(14) NOT NULL,
  codigo_pedido_cliente VARCHAR(20) NULL,
  cod_produto INT NOT NULL,
  id_polcom INT NOT NULL,
  embalagem VARCHAR(20) NOT NULL,
  qtd_faturada INT NOT NULL,
  preco_bruto DECIMAL(12,2) NOT NULL,
  desconto_perc DECIMAL(6,2) NOT NULL,
  preco_liquido DECIMAL(12,2) NOT NULL, -- bruto × (1 − desconto)
  valor_st_unitario DECIMAL(12,2) NOT NULL,
  prc_polcom DECIMAL(12,2) NULL,        -- preço da política gravado na nota (NULL = sem preço no dia)
  dsc_polcom DECIMAL(6,2) NULL,
  PRIMARY KEY (estabelecimento, numero_nota, serie_nota, seq_item),
  KEY (du, id_polcom)
) ENGINE=InnoDB;
INSERT INTO erp_pescador_cortados_nota_itens (estabelecimento, numero_nota, serie_nota, seq_item, du, pedido_venda, cnpj, codigo_pedido_cliente, cod_produto, id_polcom, embalagem, qtd_faturada, preco_bruto, desconto_perc, preco_liquido, valor_st_unitario, prc_polcom, dsc_polcom) VALUES
  (1, '352101', '1', 1, 14, '418201', '92345678000477', '7104101', 1022, 88372, 'CX C/1', 6, 147.8, 12, 130.06, 0, 147.8, 12),
  (1, '352101', '1', 2, 14, '418201', '92345678000477', '7104101', 1006, 88372, 'CX C/12', 7, 82, 12, 72.16, 5.77, NULL, NULL),
  (1, '352101', '1', 3, 14, '418201', '92345678000477', '7104101', 1038, 88372, 'CX C/1', 9, 157.29, 12, 138.42, 0, 157.29, 12),
  (1, '352101', '1', 4, 14, '418201', '92345678000477', '7104101', 1040, 88372, 'CX C/1', 3, 21.31, 12, 18.75, 0, 21.31, 12),
  (1, '352101', '1', 5, 14, '418201', '92345678000477', '7104101', 1046, 88372, 'CX C/1', 4, 87.91, 12, 77.36, 0, 84.53, 12),
  (1, '352102', '1', 1, 14, '418202', '92345678000124', '7104102', 1023, 88371, 'CX C/1', 2, 133.48, 8, 122.8, 0, 128.35, 8),
  (1, '352102', '1', 2, 14, '418202', '92345678000124', '7104102', 1006, 88371, 'CX C/12', 5, 80.89, 8, 74.42, 5.95, 80.89, 8),
  (1, '352102', '1', 3, 14, '418202', '92345678000124', '7104102', 1016, 88371, 'CX C/1', 9, 38.2, 8, 35.14, 0, NULL, NULL),
  (1, '352103', '1', 1, 14, '418203', '92345678000477', '7104103', 1030, 88371, 'CX C/12', 6, 63.59, 8, 58.5, 4.68, 63.59, 8),
  (1, '352103', '1', 2, 14, '418203', '92345678000477', '7104103', 1043, 88371, 'CX C/1', 6, 67.97, 8, 62.53, 0, NULL, NULL),
  (1, '352103', '1', 3, 14, '418203', '92345678000477', '7104103', 1048, 88371, 'CX C/12', 6, 101.69, 8, 93.55, 7.48, 101.69, 8),
  (1, '352104', '1', 1, 13, '418204', '92345678000124', '7104104', 1030, 88372, 'CX C/12', 6, 64.63, 12, 56.87, 4.55, 64.63, 12),
  (1, '352104', '1', 2, 13, '418204', '92345678000124', '7104104', 1036, 88372, 'CX C/12', 10, 136.55, 12, 120.16, 9.61, 136.55, 12),
  (1, '352104', '1', 3, 13, '418204', '92345678000124', '7104104', 1044, 88372, 'CX C/1', 8, 61.97, 12, 54.53, 0, 61.97, 12),
  (1, '352104', '1', 4, 13, '418204', '92345678000124', '7104104', 1010, 88372, 'CX C/1', 5, 123.58, 12, 108.75, 0, 123.58, 12),
  (1, '352105', '1', 1, 13, '418205', '92345678000639', '7104105', 1025, 88372, 'CX C/1', 5, 156, 12, 137.28, 0, 150, 12),
  (1, '352105', '1', 2, 13, '418205', '92345678000639', '7104105', 1006, 88372, 'CX C/12', 3, 82, 12, 72.16, 5.77, 82, 12),
  (1, '352105', '1', 3, 13, '418205', '92345678000639', '7104105', 1050, 88372, 'CX C/1', 7, 117.19, 12, 103.13, 0, 117.19, 12),
  (1, '352106', '1', 1, 13, '418206', '92345678000639', '7104106', 1050, 88371, 'CX C/1', 6, 116.58, 12, 102.59, 0, 116.58, 8),
  (1, '352106', '1', 2, 13, '418206', '92345678000639', '7104106', 1008, 88371, 'CX C/1', 4, 98.22, 8, 90.36, 0, 98.22, 8),
  (1, '352106', '1', 3, 13, '418206', '92345678000639', '7104106', 1010, 88371, 'CX C/1', 9, 122.15, 8, 112.38, 0, 122.15, 8),
  (1, '352106', '1', 4, 13, '418206', '92345678000639', '7104106', 1023, 88371, 'CX C/1', 5, 133.48, 8, 122.8, 0, 128.35, 8),
  (1, '352106', '1', 5, 13, '418206', '92345678000639', '7104106', 1013, 88371, 'CX C/1', 8, 7.64, 8, 7.03, 0, 7.64, 8),
  (1, '352106', '1', 6, 13, '418206', '92345678000639', '7104106', 1003, 88371, 'CX C/1', 6, 36.32, 8, 33.41, 0, 34.92, 8),
  (1, '352107', '1', 1, 13, '418207', '92345678000124', '7104107', 1036, 88371, 'CX C/12', 7, 134.69, 8, 123.91, 9.91, 134.69, 8),
  (1, '352107', '1', 2, 13, '418207', '92345678000124', '7104107', 1024, 88371, 'CX C/12', 10, 171.47, 8, 157.75, 12.62, 171.47, 8),
  (1, '352107', '1', 3, 13, '418207', '92345678000124', '7104107', 1027, 88371, 'CX C/1', 6, 19.89, 8, 18.3, 0, 19.89, 8),
  (1, '352107', '1', 4, 13, '418207', '92345678000124', '7104107', 1010, 88371, 'CX C/1', 4, 122.15, 8, 112.38, 0, 122.15, 8),
  (1, '352107', '1', 5, 13, '418207', '92345678000124', '7104107', 1006, 88371, 'CX C/12', 3, 80.89, 8, 74.42, 5.95, 80.89, 8),
  (1, '352108', '1', 1, 12, '418208', '92345678000639', '7104108', 1036, 88372, 'CX C/12', 11, 136.55, 12, 120.16, 9.61, 136.55, 12),
  (1, '352108', '1', 2, 12, '418208', '92345678000639', '7104108', 1034, 88372, 'CX C/1', 14, 114.19, 16, 95.92, 0, 114.19, 12),
  (1, '352108', '1', 3, 12, '418208', '92345678000639', '7104108', 1038, 88372, 'CX C/1', 9, 157.29, 12, 138.42, 0, 157.29, 12),
  (1, '352109', '1', 1, 12, '418209', '92345678000558', '7104109', 1025, 88372, 'CX C/1', 7, 150, 12, 132, 0, 150, 12),
  (1, '352109', '1', 2, 12, '418209', '92345678000558', '7104109', 1018, 88372, 'CX C/12', 8, 58.06, 12, 51.09, 4.09, 58.06, 12),
  (1, '352109', '1', 3, 12, '418209', '92345678000558', '7104109', 1004, 88372, 'CX C/1', 14, 57.94, 12, 50.99, 0, 57.94, 12),
  (1, '352109', '1', 4, 12, '418209', '92345678000558', '7104109', 1006, 88372, 'CX C/12', 7, 82, 12, 72.16, 5.77, 82, 12),
  (1, '352110', '1', 1, 12, '418210', '92345678000639', '7104110', 1024, 88371, 'CX C/12', 14, 171.47, 8, 157.75, 12.62, 171.47, 8),
  (1, '352110', '1', 2, 12, '418210', '92345678000639', '7104110', 1017, 88371, 'CX C/1', 5, 58.33, 8, 53.66, 0, 58.33, 8),
  (1, '352110', '1', 3, 12, '418210', '92345678000639', '7104110', 1047, 88371, 'CX C/1', 5, 118.32, 8, 108.85, 0, 118.32, 8),
  (1, '352110', '1', 4, 12, '418210', '92345678000639', '7104110', 1016, 88371, 'CX C/1', 10, 38.2, 8, 35.14, 0, 38.2, 8),
  (1, '352111', '1', 1, 11, '418211', '92345678000124', '7104111', 1008, 88372, 'CX C/1', 3, 99.48, 12, 87.54, 0, 99.48, 12),
  (1, '352111', '1', 2, 11, '418211', '92345678000124', '7104111', 1037, 88372, 'CX C/1', 10, 189.44, 12, 166.71, 0, 182.15, 12),
  (1, '352111', '1', 3, 11, '418211', '92345678000124', '7104111', 1047, 88372, 'CX C/1', 8, 120.16, 12, 105.74, 0, 120.16, 12),
  (1, '352111', '1', 4, 11, '418211', '92345678000124', '7104111', 1003, 88372, 'CX C/1', 6, 35.16, 12, 30.94, 0, 35.16, 12),
  (1, '352111', '1', 5, 11, '418211', '92345678000124', '7104111', 1050, 88372, 'CX C/1', 7, 117.19, 12, 103.13, 0, 117.19, 12),
  (1, '352112', '1', 1, 11, '418212', '92345678000558', '7104112', 1010, 88371, 'CX C/1', 5, 122.15, 8, 112.38, 0, 122.15, 8),
  (1, '352112', '1', 2, 11, '418212', '92345678000558', '7104112', 1005, 88371, 'CX C/1', 5, 53.7, 8, 49.4, 0, 53.7, 8),
  (1, '352112', '1', 3, 11, '418212', '92345678000558', '7104112', 1038, 88371, 'CX C/1', 9, 155.3, 8, 142.88, 0, 155.3, 8),
  (1, '352112', '1', 4, 11, '418212', '92345678000558', '7104112', 1022, 88371, 'CX C/1', 5, 145, 8, 133.4, 0, 145, 8),
  (1, '352112', '1', 5, 11, '418212', '92345678000558', '7104112', 1015, 88371, 'CX C/1', 10, 35.22, 8, 32.4, 0, 35.22, 8),
  (1, '352113', '1', 1, 11, '418213', '92345678000205', '7104113', 1038, 88371, 'CX C/1', 7, 155.3, 8, 142.88, 0, 155.3, 8),
  (1, '352113', '1', 2, 11, '418213', '92345678000205', '7104113', 1003, 88371, 'CX C/1', 5, 36.32, 8, 33.41, 0, 34.92, 8),
  (1, '352113', '1', 3, 11, '418213', '92345678000205', '7104113', 1032, 88371, 'CX C/1', 7, 88.83, 8, 81.72, 0, 88.83, 8),
  (1, '352113', '1', 4, 11, '418213', '92345678000205', '7104113', 1016, 88371, 'CX C/1', 9, 38.2, 8, 35.14, 0, 38.2, 8),
  (1, '352113', '1', 5, 11, '418213', '92345678000205', '7104113', 1002, 88371, 'CX C/1', 5, 31.77, 8, 29.23, 0, 31.77, 8),
  (1, '352114', '1', 1, 10, '418214', '92345678000396', '7104114', 1033, 88372, 'CX C/1', 6, 79.48, 12, 69.94, 0, 79.48, 12),
  (1, '352114', '1', 2, 10, '418214', '92345678000396', '7104114', 1010, 88372, 'CX C/1', 8, 123.58, 12, 108.75, 0, 123.58, 12),
  (1, '352114', '1', 3, 10, '418214', '92345678000396', '7104114', 1012, 88372, 'CX C/12', 10, 142.86, 12, 125.72, 10.06, 142.86, 12),
  (1, '352114', '1', 4, 10, '418214', '92345678000396', '7104114', 1003, 88372, 'CX C/1', 6, 36.57, 12, 32.18, 0, 35.16, 12),
  (1, '352114', '1', 5, 10, '418214', '92345678000396', '7104114', 1008, 88372, 'CX C/1', 6, 99.48, 12, 87.54, 0, 99.48, 12),
  (1, '352114', '1', 6, 10, '418214', '92345678000396', '7104114', 1017, 88372, 'CX C/1', 6, 59.24, 12, 52.13, 0, NULL, NULL),
  (1, '352115', '1', 1, 10, '418215', '92345678000124', '7104115', 1008, 88372, 'CX C/1', 5, 99.48, 12, 87.54, 0, 99.48, 12),
  (1, '352115', '1', 2, 10, '418215', '92345678000124', '7104115', 1040, 88372, 'CX C/1', 1, 21.31, 12, 18.75, 0, 21.31, 12),
  (1, '352115', '1', 3, 10, '418215', '92345678000124', '7104115', 1015, 88372, 'CX C/1', 7, 37.23, 12, 32.76, 0, 35.8, 12),
  (1, '352116', '1', 1, 10, '418216', '92345678000639', '7104116', 1048, 88371, 'CX C/12', 3, 105.76, 8, 97.3, 7.78, 101.69, 8),
  (1, '352116', '1', 2, 10, '418216', '92345678000639', '7104116', 1044, 88371, 'CX C/1', 8, 61.39, 8, 56.48, 0, NULL, NULL),
  (1, '352116', '1', 3, 10, '418216', '92345678000639', '7104116', 1025, 88371, 'CX C/1', 5, 148.26, 8, 136.4, 0, 148.26, 8),
  (1, '352116', '1', 4, 10, '418216', '92345678000639', '7104116', 1017, 88371, 'CX C/1', 10, 58.33, 8, 53.66, 0, 58.33, 8),
  (1, '352116', '1', 5, 10, '418216', '92345678000639', '7104116', 1013, 88371, 'CX C/1', 7, 7.64, 8, 7.03, 0, 7.64, 8),
  (1, '352117', '1', 1, 10, '418217', '92345678000396', '7104117', 1030, 88371, 'CX C/12', 5, 63.59, 8, 58.5, 4.68, 63.59, 8),
  (1, '352117', '1', 2, 10, '418217', '92345678000396', '7104117', 1003, 88371, 'CX C/1', 1, 34.92, 8, 32.13, 0, 34.92, 8),
  (1, '352117', '1', 3, 10, '418217', '92345678000396', '7104117', 1002, 88371, 'CX C/1', 6, 31.77, 8, 29.23, 0, 31.77, 8),
  (1, '352117', '1', 4, 10, '418217', '92345678000396', '7104117', 1043, 88371, 'CX C/1', 4, 67.97, 12, 59.81, 0, 67.97, 8),
  (1, '352118', '1', 1, 9, '418218', '92345678000477', '7104118', 1038, 88372, 'CX C/1', 7, 157.29, 12, 138.42, 0, 157.29, 12),
  (1, '352118', '1', 2, 9, '418218', '92345678000477', '7104118', 1016, 88372, 'CX C/1', 8, 38.51, 12, 33.89, 0, 38.51, 12),
  (1, '352118', '1', 3, 9, '418218', '92345678000477', '7104118', 1006, 88372, 'CX C/12', 1, 82, 12, 72.16, 5.77, 82, 12),
  (1, '352118', '1', 4, 9, '418218', '92345678000477', '7104118', 1044, 88372, 'CX C/1', 10, 61.97, 12, 54.53, 0, 61.97, 12),
  (1, '352119', '1', 1, 9, '418219', '92345678000205', '7104119', 1016, 88372, 'CX C/1', 9, 38.51, 12, 33.89, 0, 38.51, 12),
  (1, '352119', '1', 2, 9, '418219', '92345678000205', '7104119', 1032, 88372, 'CX C/1', 9, 90.22, 12, 79.39, 0, 90.22, 12),
  (1, '352119', '1', 3, 9, '418219', '92345678000205', '7104119', 1036, 88372, 'CX C/12', 8, 136.55, 12, 120.16, 9.61, 136.55, 12),
  (1, '352119', '1', 4, 9, '418219', '92345678000205', '7104119', 1022, 88372, 'CX C/1', 7, 147.8, 12, 130.06, 0, 147.8, 12),
  (1, '352119', '1', 5, 9, '418219', '92345678000205', '7104119', 1013, 88372, 'CX C/1', 3, 7.77, 16, 6.53, 0, 7.77, 12),
  (1, '352119', '1', 6, 9, '418219', '92345678000205', '7104119', 1047, 88372, 'CX C/1', 4, 124.97, 12, 109.97, 0, 120.16, 12),
  (1, '352120', '1', 1, 9, '418220', '92345678000124', '7104120', 1022, 88371, 'CX C/1', 3, 145, 8, 133.4, 0, 145, 8),
  (1, '352120', '1', 2, 9, '418220', '92345678000124', '7104120', 1025, 88371, 'CX C/1', 8, 148.26, 8, 136.4, 0, NULL, NULL),
  (1, '352120', '1', 3, 9, '418220', '92345678000124', '7104120', 1003, 88371, 'CX C/1', 6, 34.92, 8, 32.13, 0, 34.92, 8),
  (1, '352120', '1', 4, 9, '418220', '92345678000124', '7104120', 1020, 88371, 'CX C/1', 4, 74.18, 8, 68.25, 0, 74.18, 8),
  (1, '352120', '1', 5, 9, '418220', '92345678000124', '7104120', 1030, 88371, 'CX C/12', 2, 63.59, 8, 58.5, 4.68, 63.59, 8),
  (1, '352121', '1', 1, 8, '418221', '92345678000396', '7104121', 1026, 88372, 'CX C/1', 4, 10.62, 12, 9.35, 0, 10.21, 12),
  (1, '352121', '1', 2, 8, '418221', '92345678000396', '7104121', 1017, 88372, 'CX C/1', 6, 59.24, 12, 52.13, 0, 59.24, 12),
  (1, '352121', '1', 3, 8, '418221', '92345678000396', '7104121', 1027, 88372, 'CX C/1', 4, 20.1, 12, 17.69, 0, 20.1, 12),
  (1, '352121', '1', 4, 8, '418221', '92345678000396', '7104121', 1022, 88372, 'CX C/1', 4, 147.8, 12, 130.06, 0, 147.8, 12),
  (1, '352121', '1', 5, 8, '418221', '92345678000396', '7104121', 1050, 88372, 'CX C/1', 7, 117.19, 12, 103.13, 0, 117.19, 12),
  (1, '352121', '1', 6, 8, '418221', '92345678000396', '7104121', 1002, 88372, 'CX C/1', 7, 32.26, 16, 27.1, 0, 32.26, 12),
  (1, '352122', '1', 1, 8, '418222', '92345678000205', '7104122', 1050, 88371, 'CX C/1', 2, 116.58, 8, 107.25, 0, 116.58, 8),
  (1, '352122', '1', 2, 8, '418222', '92345678000205', '7104122', 1016, 88371, 'CX C/1', 9, 38.2, 8, 35.14, 0, 38.2, 8),
  (1, '352122', '1', 3, 8, '418222', '92345678000205', '7104122', 1005, 88371, 'CX C/1', 6, 55.85, 8, 51.38, 0, 53.7, 8),
  (1, '352122', '1', 4, 8, '418222', '92345678000205', '7104122', 1027, 88371, 'CX C/1', 8, 19.89, 8, 18.3, 0, 19.89, 8),
  (1, '352122', '1', 5, 8, '418222', '92345678000205', '7104122', 1006, 88371, 'CX C/12', 5, 80.89, 8, 74.42, 5.95, 80.89, 8),
  (1, '352122', '1', 6, 8, '418222', '92345678000205', '7104122', 1048, 88371, 'CX C/12', 4, 101.69, 8, 93.55, 7.48, 101.69, 8),
  (1, '352123', '1', 1, 8, '418223', '92345678000396', '7104123', 1006, 88371, 'CX C/12', 2, 80.89, 8, 74.42, 5.95, 80.89, 8),
  (1, '352123', '1', 2, 8, '418223', '92345678000396', '7104123', 1027, 88371, 'CX C/1', 4, 19.89, 8, 18.3, 0, 19.89, 8),
  (1, '352123', '1', 3, 8, '418223', '92345678000396', '7104123', 1047, 88371, 'CX C/1', 5, 123.05, 8, 113.21, 0, 118.32, 8),
  (1, '352123', '1', 4, 8, '418223', '92345678000396', '7104123', 1038, 88371, 'CX C/1', 9, 155.3, 8, 142.88, 0, 155.3, 8),
  (1, '352124', '1', 1, 7, '418224', '92345678000558', '7104124', 1013, 88372, 'CX C/1', 20, 7.77, 12, 6.84, 0, 7.77, 12),
  (1, '352124', '1', 2, 7, '418224', '92345678000558', '7104124', 1010, 88372, 'CX C/1', 6, 123.58, 16, 103.81, 0, 123.58, 12),
  (1, '352124', '1', 3, 7, '418224', '92345678000558', '7104124', 1008, 88372, 'CX C/1', 5, 99.48, 12, 87.54, 0, 99.48, 12),
  (1, '352124', '1', 4, 7, '418224', '92345678000558', '7104124', 1017, 88372, 'CX C/1', 7, 59.24, 12, 52.13, 0, 59.24, 12),
  (1, '352125', '1', 1, 7, '418225', '92345678000124', '7104125', 1008, 88372, 'CX C/1', 7, 99.48, 12, 87.54, 0, 99.48, 12),
  (1, '352125', '1', 2, 7, '418225', '92345678000124', '7104125', 1050, 88372, 'CX C/1', 9, 117.19, 12, 103.13, 0, 117.19, 12),
  (1, '352125', '1', 3, 7, '418225', '92345678000124', '7104125', 1048, 88372, 'CX C/12', 4, 102.38, 12, 90.09, 7.21, 102.38, 12),
  (1, '352125', '1', 4, 7, '418225', '92345678000124', '7104125', 1036, 88372, 'CX C/12', 7, 136.55, 12, 120.16, 9.61, 136.55, 12),
  (1, '352125', '1', 5, 7, '418225', '92345678000124', '7104125', 1018, 88372, 'CX C/12', 7, 58.06, 12, 51.09, 4.09, 58.06, 12),
  (1, '352126', '1', 1, 7, '418226', '92345678000558', '7104126', 1037, 88371, 'CX C/1', 7, 178.7, 8, 164.4, 0, 178.7, 8),
  (1, '352126', '1', 2, 7, '418226', '92345678000558', '7104126', 1047, 88371, 'CX C/1', 2, 118.32, 8, 108.85, 0, NULL, NULL),
  (1, '352127', '1', 1, 7, '418227', '92345678000558', '7104126', 1044, 88371, 'CX C/1', 7, 61.39, 8, 56.48, 0, 61.39, 8),
  (1, '352128', '1', 1, 7, '418228', '92345678000205', '7104127', 1015, 88371, 'CX C/1', 9, 35.22, 8, 32.4, 0, 35.22, 8),
  (1, '352128', '1', 2, 7, '418228', '92345678000205', '7104127', 1044, 88371, 'CX C/1', 6, 61.39, 8, 56.48, 0, NULL, NULL),
  (1, '352128', '1', 3, 7, '418228', '92345678000205', '7104127', 1018, 88371, 'CX C/12', 9, 57.67, 8, 53.06, 4.24, 57.67, 8),
  (1, '352128', '1', 4, 7, '418228', '92345678000205', '7104127', 1011, 88371, 'CX C/1', 3, 164.39, 8, 151.24, 0, 164.39, 8),
  (1, '352129', '1', 1, 6, '418229', '92345678000558', '7104128', 1047, 88372, 'CX C/1', 5, 120.16, 16, 100.93, 0, 120.16, 12),
  (1, '352129', '1', 2, 6, '418229', '92345678000558', '7104128', 1023, 88372, 'CX C/1', 8, 129.99, 12, 114.39, 0, 129.99, 12),
  (1, '352129', '1', 3, 6, '418229', '92345678000558', '7104128', 1013, 88372, 'CX C/1', 20, 7.77, 12, 6.84, 0, 7.77, 12),
  (1, '352129', '1', 4, 6, '418229', '92345678000558', '7104128', 1036, 88372, 'CX C/12', 7, 136.55, 12, 120.16, 9.61, 136.55, 12),
  (1, '352130', '1', 1, 6, '418230', '92345678000396', '7104129', 1044, 88372, 'CX C/1', 4, 61.97, 12, 54.53, 0, 61.97, 12),
  (1, '352130', '1', 2, 6, '418230', '92345678000396', '7104129', 1004, 88372, 'CX C/1', 7, 57.94, 12, 50.99, 0, 57.94, 12),
  (1, '352130', '1', 3, 6, '418230', '92345678000396', '7104129', 1030, 88372, 'CX C/12', 7, 64.63, 12, 56.87, 4.55, 64.63, 12),
  (1, '352130', '1', 4, 6, '418230', '92345678000396', '7104129', 1006, 88372, 'CX C/12', 4, 82, 12, 72.16, 5.77, 82, 12),
  (1, '352131', '1', 1, 6, '418231', '92345678000639', '7104130', 1044, 88371, 'CX C/1', 6, 63.85, 8, 58.74, 0, 61.39, 8),
  (1, '352131', '1', 2, 6, '418231', '92345678000639', '7104130', 1040, 88371, 'CX C/1', 3, 21.9, 8, 20.15, 0, 21.06, 8),
  (1, '352131', '1', 3, 6, '418231', '92345678000639', '7104130', 1036, 88371, 'CX C/12', 8, 134.69, 8, 123.91, 9.91, 134.69, 8),
  (1, '352131', '1', 4, 6, '418231', '92345678000639', '7104130', 1001, 88371, 'CX C/1', 5, 14.61, 8, 13.44, 0, 14.61, 8),
  (1, '352132', '1', 1, 5, '418232', '92345678000205', '7104131', 1037, 88372, 'CX C/1', 9, 182.15, 12, 160.29, 0, 182.15, 12),
  (1, '352132', '1', 2, 5, '418232', '92345678000205', '7104131', 1047, 88372, 'CX C/1', 6, 120.16, 12, 105.74, 0, 120.16, 12),
  (1, '352132', '1', 3, 5, '418232', '92345678000205', '7104131', 1050, 88372, 'CX C/1', 7, 117.19, 12, 103.13, 0, 117.19, 12),
  (1, '352132', '1', 4, 5, '418232', '92345678000205', '7104131', 1026, 88372, 'CX C/1', 4, 10.21, 12, 8.98, 0, 10.21, 12),
  (1, '352132', '1', 5, 5, '418232', '92345678000205', '7104131', 1006, 88372, 'CX C/12', 3, 82, 12, 72.16, 5.77, 82, 12),
  (1, '352133', '1', 1, 5, '418233', '92345678000396', '7104132', 1024, 88371, 'CX C/12', 5, 171.47, 8, 157.75, 12.62, 171.47, 8),
  (1, '352133', '1', 2, 5, '418233', '92345678000396', '7104132', 1048, 88371, 'CX C/12', 5, 101.69, 8, 93.55, 7.48, 101.69, 8),
  (1, '352133', '1', 3, 5, '418233', '92345678000396', '7104132', 1040, 88371, 'CX C/1', 1, 21.06, 8, 19.38, 0, 21.06, 8),
  (1, '352133', '1', 4, 5, '418233', '92345678000396', '7104132', 1018, 88371, 'CX C/12', 4, 59.98, 8, 55.18, 4.41, 57.67, 8),
  (1, '352134', '1', 1, 5, '418234', '92345678000558', '7104133', 1046, 88371, 'CX C/1', 8, 83.85, 8, 77.14, 0, 83.85, 8),
  (1, '352134', '1', 2, 5, '418234', '92345678000558', '7104133', 1016, 88371, 'CX C/1', 10, 38.2, 8, 35.14, 0, 38.2, 8),
  (1, '352134', '1', 3, 5, '418234', '92345678000558', '7104133', 1038, 88371, 'CX C/1', 10, 155.3, 8, 142.88, 0, 155.3, 8),
  (1, '352134', '1', 4, 5, '418234', '92345678000558', '7104133', 1031, 88371, 'CX C/1', 6, 60.26, 8, 55.44, 0, 60.26, 8),
  (1, '352134', '1', 5, 5, '418234', '92345678000558', '7104133', 1036, 88371, 'CX C/12', 11, 134.69, 8, 123.91, 9.91, 134.69, 8),
  (1, '352135', '1', 1, 4, '418235', '92345678000639', '7104134', 1044, 88372, 'CX C/1', 6, 65.07, 12, 57.26, 0, 65.07, 12),
  (1, '352135', '1', 2, 4, '418235', '92345678000639', '7104134', 1031, 88372, 'CX C/1', 7, 60.75, 12, 53.46, 0, 60.75, 12),
  (1, '352135', '1', 3, 4, '418235', '92345678000639', '7104134', 1045, 88372, 'CX C/1', 4, 95.45, 12, 84, 0, 95.45, 12),
  (1, '352135', '1', 4, 4, '418235', '92345678000639', '7104134', 1004, 88372, 'CX C/1', 4, 57.94, 12, 50.99, 0, 57.94, 12),
  (1, '352135', '1', 5, 4, '418235', '92345678000639', '7104134', 1011, 88372, 'CX C/1', 7, 167.34, 12, 147.26, 0, 167.34, 12),
  (1, '352136', '1', 1, 4, '418236', '92345678000396', '7104135', 1015, 88372, 'CX C/1', 7, 35.8, 12, 31.5, 0, 35.8, 12),
  (1, '352136', '1', 2, 4, '418236', '92345678000396', '7104135', 1041, 88372, 'CX C/1', 5, 42.85, 12, 37.71, 0, 41.2, 12),
  (1, '352136', '1', 3, 4, '418236', '92345678000396', '7104135', 1031, 88372, 'CX C/1', 9, 60.75, 16, 51.03, 0, 60.75, 12),
  (1, '352136', '1', 4, 4, '418236', '92345678000396', '7104135', 1004, 88372, 'CX C/1', 2, 57.94, 12, 50.99, 0, 57.94, 12),
  (1, '352136', '1', 5, 4, '418236', '92345678000396', '7104135', 1017, 88372, 'CX C/1', 5, 62.2, 12, 54.74, 0, 62.2, 12),
  (1, '352137', '1', 1, 4, '418237', '92345678000396', '7104136', 1043, 88371, 'CX C/1', 6, 67.97, 8, 62.53, 0, 67.97, 8),
  (1, '352138', '1', 1, 4, '418238', '92345678000396', '7104136', 1016, 88371, 'CX C/1', 11, 38.2, 12, 33.62, 0, 38.2, 8),
  (1, '352138', '1', 2, 4, '418238', '92345678000396', '7104136', 1036, 88371, 'CX C/12', 8, 140.08, 8, 128.87, 10.31, 134.69, 8),
  (1, '352138', '1', 3, 4, '418238', '92345678000396', '7104136', 1034, 88371, 'CX C/1', 10, 112.53, 8, 103.53, 0, 112.53, 8),
  (1, '352138', '1', 4, 4, '418238', '92345678000396', '7104136', 1038, 88371, 'CX C/1', 9, 155.3, 8, 142.88, 0, 155.3, 8),
  (1, '352139', '1', 1, 4, '418239', '92345678000558', '7104137', 1040, 88371, 'CX C/1', 6, 21.06, 8, 19.38, 0, 21.06, 8),
  (1, '352139', '1', 2, 4, '418239', '92345678000558', '7104137', 1048, 88371, 'CX C/12', 4, 101.69, 8, 93.55, 7.48, 101.69, 8),
  (1, '352139', '1', 3, 4, '418239', '92345678000558', '7104137', 1003, 88371, 'CX C/1', 4, 34.92, 8, 32.13, 0, 34.92, 8),
  (1, '352139', '1', 4, 4, '418239', '92345678000558', '7104137', 1011, 88371, 'CX C/1', 5, 164.39, 8, 151.24, 0, 164.39, 8),
  (1, '352139', '1', 5, 4, '418239', '92345678000558', '7104137', 1036, 88371, 'CX C/12', 4, 134.69, 12, 118.53, 9.48, 134.69, 8),
  (1, '352140', '1', 1, 3, '418240', '92345678000396', '7104138', 1005, 88372, 'CX C/1', 6, 53.98, 12, 47.5, 0, 53.98, 12),
  (1, '352140', '1', 2, 3, '418240', '92345678000396', '7104138', 1013, 88372, 'CX C/1', 16, 7.77, 12, 6.84, 0, 7.77, 12),
  (1, '352140', '1', 3, 3, '418240', '92345678000396', '7104138', 1001, 88372, 'CX C/1', 4, 14.73, 12, 12.96, 0, 14.73, 12),
  (1, '352140', '1', 4, 3, '418240', '92345678000396', '7104138', 1004, 88372, 'CX C/1', 4, 57.94, 12, 50.99, 0, 57.94, 12),
  (1, '352140', '1', 5, 3, '418240', '92345678000396', '7104138', 1033, 88372, 'CX C/1', 14, 79.48, 12, 69.94, 0, 79.48, 12),
  (1, '352141', '1', 1, 3, '418241', '92345678000639', '7104139', 1041, 88372, 'CX C/1', 6, 41.2, 12, 36.26, 0, 41.2, 12),
  (1, '352141', '1', 2, 3, '418241', '92345678000639', '7104139', 1037, 88372, 'CX C/1', 10, 182.15, 16, 153.01, 0, 182.15, 12),
  (1, '352141', '1', 3, 3, '418241', '92345678000639', '7104139', 1031, 88372, 'CX C/1', 5, 60.75, 12, 53.46, 0, NULL, NULL),
  (1, '352141', '1', 4, 3, '418241', '92345678000639', '7104139', 1005, 88372, 'CX C/1', 7, 53.98, 12, 47.5, 0, 53.98, 12),
  (1, '352141', '1', 5, 3, '418241', '92345678000639', '7104139', 1038, 88372, 'CX C/1', 9, 157.29, 12, 138.42, 0, 157.29, 12),
  (1, '352141', '1', 6, 3, '418241', '92345678000639', '7104139', 1013, 88372, 'CX C/1', 14, 7.77, 12, 6.84, 0, 7.77, 12),
  (1, '352142', '1', 1, 3, '418242', '92345678000639', '7104140', 1016, 88371, 'CX C/1', 9, 38.2, 8, 35.14, 0, 38.2, 8),
  (1, '352142', '1', 2, 3, '418242', '92345678000639', '7104140', 1015, 88371, 'CX C/1', 9, 35.22, 8, 32.4, 0, 35.22, 8),
  (1, '352142', '1', 3, 3, '418242', '92345678000639', '7104140', 1040, 88371, 'CX C/1', 6, 21.06, 8, 19.38, 0, 21.06, 8),
  (1, '352142', '1', 4, 3, '418242', '92345678000639', '7104140', 1018, 88371, 'CX C/12', 11, 57.67, 8, 53.06, 4.24, 57.67, 8),
  (1, '352143', '1', 1, 2, '418243', '92345678000396', '7104141', 1036, 88372, 'CX C/12', 11, 136.55, 12, 120.16, 9.61, 136.55, 12),
  (1, '352143', '1', 2, 2, '418243', '92345678000396', '7104141', 1013, 88372, 'CX C/1', 18, 7.77, 12, 6.84, 0, 7.77, 12),
  (1, '352143', '1', 3, 2, '418243', '92345678000396', '7104141', 1030, 88372, 'CX C/12', 7, 64.63, 12, 56.87, 4.55, 64.63, 12),
  (1, '352143', '1', 4, 2, '418243', '92345678000396', '7104141', 1017, 88372, 'CX C/1', 9, 62.2, 12, 54.74, 0, 62.2, 12),
  (1, '352144', '1', 1, 2, '418244', '92345678000396', '7104142', 1003, 88371, 'CX C/1', 4, 34.92, 8, 32.13, 0, 34.92, 8),
  (1, '352144', '1', 2, 2, '418244', '92345678000396', '7104142', 1050, 88371, 'CX C/1', 5, 116.58, 8, 107.25, 0, 116.58, 8),
  (1, '352144', '1', 3, 2, '418244', '92345678000396', '7104142', 1010, 88371, 'CX C/1', 8, 122.15, 8, 112.38, 0, 122.15, 8),
  (1, '352144', '1', 4, 2, '418244', '92345678000396', '7104142', 1034, 88371, 'CX C/1', 7, 112.53, 8, 103.53, 0, 112.53, 8),
  (1, '352144', '1', 5, 2, '418244', '92345678000396', '7104142', 1031, 88371, 'CX C/1', 8, 60.26, 8, 55.44, 0, 60.26, 8),
  (1, '352144', '1', 6, 2, '418244', '92345678000396', '7104142', 1027, 88371, 'CX C/1', 8, 19.89, 8, 18.3, 0, 19.89, 8),
  (1, '352145', '1', 1, 2, '418245', '92345678000396', '7104143', 1026, 88371, 'CX C/1', 2, 10.53, 8, 9.69, 0, 10.53, 8),
  (1, '352145', '1', 2, 2, '418245', '92345678000396', '7104143', 1033, 88371, 'CX C/1', 20, 78.95, 8, 72.63, 0, 78.95, 8),
  (1, '352146', '1', 1, 1, '418246', '92345678000558', '7104144', 1033, 88372, 'CX C/1', 18, 79.48, 12, 69.94, 0, 79.48, 12),
  (1, '352146', '1', 2, 1, '418246', '92345678000558', '7104144', 1043, 88372, 'CX C/1', 6, 69.14, 12, 60.84, 0, 69.14, 12),
  (1, '352147', '1', 1, 1, '418247', '92345678000558', '7104144', 1036, 88372, 'CX C/12', 10, 136.55, 12, 120.16, 9.61, 136.55, 12),
  (1, '352148', '1', 1, 1, '418248', '92345678000396', '7104145', 1044, 88372, 'CX C/1', 4, 65.07, 12, 57.26, 0, 65.07, 12),
  (1, '352148', '1', 2, 1, '418248', '92345678000396', '7104145', 1034, 88372, 'CX C/1', 9, 114.19, 12, 100.49, 0, 114.19, 12),
  (1, '352148', '1', 3, 1, '418248', '92345678000396', '7104145', 1006, 88372, 'CX C/12', 3, 85.28, 12, 75.05, 6, 82, 12),
  (1, '352149', '1', 1, 1, '418249', '92345678000639', '7104146', 1050, 88371, 'CX C/1', 7, 116.58, 8, 107.25, 0, 116.58, 8),
  (1, '352149', '1', 2, 1, '418249', '92345678000639', '7104146', 1017, 88371, 'CX C/1', 6, 63.7, 8, 58.6, 0, 61.25, 8),
  (1, '352149', '1', 3, 1, '418249', '92345678000639', '7104146', 1038, 88371, 'CX C/1', 7, 155.3, 8, 142.88, 0, 155.3, 8),
  (1, '352149', '1', 4, 1, '418249', '92345678000639', '7104146', 1046, 88371, 'CX C/1', 3, 83.85, 8, 77.14, 0, 83.85, 8),
  (1, '352150', '1', 1, 1, '418250', '92345678000396', '7104147', 1011, 88371, 'CX C/1', 7, 164.39, 12, 144.66, 0, 164.39, 8),
  (1, '352150', '1', 2, 1, '418250', '92345678000396', '7104147', 1047, 88371, 'CX C/1', 8, 118.32, 8, 108.85, 0, 118.32, 8),
  (1, '352150', '1', 3, 1, '418250', '92345678000396', '7104147', 1023, 88371, 'CX C/1', 4, 128.35, 8, 118.08, 0, 128.35, 8),
  (1, '352151', '1', 1, 0, '418251', '92345678000396', '7104148', 1003, 88372, 'CX C/1', 10, 35.16, 16, 29.53, 0, 35.16, 12),
  (1, '352151', '1', 2, 0, '418251', '92345678000396', '7104148', 1034, 88372, 'CX C/1', 7, 118.76, 12, 104.51, 0, 114.19, 12),
  (1, '352151', '1', 3, 0, '418251', '92345678000396', '7104148', 1050, 88372, 'CX C/1', 8, 117.19, 12, 103.13, 0, 117.19, 12),
  (1, '352151', '1', 4, 0, '418251', '92345678000396', '7104148', 1046, 88372, 'CX C/1', 7, 84.53, 12, 74.39, 0, NULL, NULL),
  (1, '352151', '1', 5, 0, '418251', '92345678000396', '7104148', 1041, 88372, 'CX C/1', 4, 41.2, 12, 36.26, 0, 41.2, 12),
  (1, '352152', '1', 1, 0, '418252', '92345678000205', '7104149', 1046, 88371, 'CX C/1', 8, 87.2, 8, 80.22, 0, 83.85, 8),
  (1, '352152', '1', 2, 0, '418252', '92345678000205', '7104149', 1008, 88371, 'CX C/1', 8, 103.13, 8, 94.88, 0, 103.13, 8),
  (1, '352152', '1', 3, 0, '418252', '92345678000205', '7104149', 1015, 88371, 'CX C/1', 10, 35.22, 8, 32.4, 0, 35.22, 8),
  (1, '352152', '1', 4, 0, '418252', '92345678000205', '7104149', 1041, 88371, 'CX C/1', 3, 40.48, 12, 35.62, 0, 40.48, 8),
  (1, '352152', '1', 5, 0, '418252', '92345678000205', '7104149', 1004, 88371, 'CX C/1', 7, 57.1, 12, 50.25, 0, 57.1, 8),
  (1, '352153', '1', 1, 1, '0', '92345678000205', NULL, 1047, 88372, 'CX C/1', 3, 120.16, 12, 105.74, 0, NULL, NULL),
  (1, '352153', '1', 2, 1, '0', '92345678000205', NULL, 1005, 88372, 'CX C/1', 2, 53.98, 12, 47.5, 0, 53.98, 12),
  (1, '352153', '1', 3, 1, '0', '92345678000205', NULL, 1020, 88372, 'CX C/1', 2, 77.55, 12, 68.24, 0, 74.57, 12),
  (1, '352154', '1', 1, 4, '0', '92345678000558', NULL, 1047, 88371, 'CX C/1', 8, 118.32, 8, 108.85, 0, 118.32, 8),
  (1, '352154', '1', 2, 4, '0', '92345678000558', NULL, 1018, 88371, 'CX C/12', 7, 57.67, 8, 53.06, 4.24, 57.67, 8),
  (1, '352154', '1', 3, 4, '0', '92345678000558', NULL, 1025, 88371, 'CX C/1', 5, 148.26, 8, 136.4, 0, 148.26, 8),
  (1, '352155', '1', 1, 6, '0', '92345678000124', NULL, 1010, 88371, 'CX C/1', 6, 122.15, 8, 112.38, 0, 122.15, 8),
  (1, '352155', '1', 2, 6, '0', '92345678000124', NULL, 1027, 88371, 'CX C/1', 7, 19.89, 8, 18.3, 0, 19.89, 8),
  (1, '352155', '1', 3, 6, '0', '92345678000124', NULL, 1045, 88371, 'CX C/1', 7, 93.91, 8, 86.4, 0, 93.91, 8),
  (1, '352156', '1', 1, 9, '0', '92345678000477', NULL, 1040, 88372, 'CX C/1', 4, 21.31, 12, 18.75, 0, 21.31, 12),
  (1, '352156', '1', 2, 9, '0', '92345678000477', NULL, 1027, 88372, 'CX C/1', 2, 20.1, 12, 17.69, 0, 20.1, 12),
  (1, '352156', '1', 3, 9, '0', '92345678000477', NULL, 1006, 88372, 'CX C/12', 4, 82, 12, 72.16, 5.77, 82, 12),
  (1, '352157', '1', 1, 12, '0', '92345678000124', NULL, 1046, 88371, 'CX C/1', 5, 83.85, 12, 73.79, 0, 83.85, 8),
  (1, '352157', '1', 2, 12, '0', '92345678000124', NULL, 1026, 88371, 'CX C/1', 5, 10.03, 8, 9.23, 0, 10.03, 8),
  (1, '352157', '1', 3, 12, '0', '92345678000124', NULL, 1025, 88371, 'CX C/1', 5, 148.26, 8, 136.4, 0, 148.26, 8);


-- ===== portal_cliente.sql =====
SET NAMES utf8mb4;
-- ═══════════════════════════════════════════════════════════════════════════════════════════════
-- Módulo PORTAL DO CLIENTE — ERP sintético (banco demo_erp).
--
-- Espelha, em miniatura, o que as consultas do portal externo leem no ERP de verdade:
--   erp_portal_cliente_clientes  ≈ V_CLIEN  (cadastro: CNPJ, pagador, e-mail, endereço)
--   erp_portal_cliente_estab     ≈ ESTAB    (o emitente: OpenDesk Distribuidora Demo, SC e RS)
--   erp_portal_cliente_agentes   ≈ AGCOB    (agentes de cobrança: BB, Sicredi, BB c/ cessão a FIDC, Itaú)
--   erp_portal_cliente_titulos   ≈ CTREC    (títulos: a vencer, vencidos, pagos e sem boleto)
--   erp_portal_cliente_notas     ≈ NFSCB    (notas de saída: emitidas, cancelada, sem XML, ORC, em aberto)
--   erp_portal_cliente_nota_itens           (itens, com produtos de erp_produtos)
--   erp_portal_cliente_nf_xml    ≈ FS_NFXML (XML nfeProc fictício, homologação = SEM VALOR FISCAL)
--
-- Tudo fictício: CNPJs com raiz 9 e DV válido, endereços inventados, e-mails @opendesk.local.
-- Os dígitos verificadores são calculados aqui mesmo:
--   * chave de acesso da NF-e (44 dígitos, módulo 11);
--   * código de barras do boleto (44 dígitos, DV geral módulo 11 Febraban, fator de vencimento
--     na base nova de 22/02/2025 = 1000), com o campo livre de cada banco (BB convênio de 7
--     dígitos/carteira 17; Sicredi com DV do nosso número e do campo livre; Itaú carteira 109 com
--     os DACs módulo 10).
-- Datas relativas a CURDATE(): a demo parece sempre atual. Idempotente.
-- ═══════════════════════════════════════════════════════════════════════════════════════════════
USE demo_erp;
SET SESSION group_concat_max_len = 4194304;

DROP TABLE IF EXISTS erp_portal_cliente_nf_xml;
DROP TABLE IF EXISTS erp_portal_cliente_nota_itens;
DROP TABLE IF EXISTS erp_portal_cliente_titulos;
DROP TABLE IF EXISTS erp_portal_cliente_notas;
DROP TABLE IF EXISTS erp_portal_cliente_agentes;
DROP TABLE IF EXISTS erp_portal_cliente_estab;
DROP TABLE IF EXISTS erp_portal_cliente_clientes;

-- ─── Estabelecimentos (o emitente) ───────────────────────────────────────────
CREATE TABLE erp_portal_cliente_estab (
  cod_estabe INT PRIMARY KEY,
  razao VARCHAR(120) NOT NULL,
  fantasia VARCHAR(120) NOT NULL,
  cnpj CHAR(14) NOT NULL,
  ie VARCHAR(20) NOT NULL,
  endereco VARCHAR(120) NOT NULL,
  numero VARCHAR(10) NOT NULL,
  complemento VARCHAR(60) NOT NULL,
  bairro VARCHAR(60) NOT NULL,
  cidade VARCHAR(60) NOT NULL,
  cod_mun INT NOT NULL,
  uf CHAR(2) NOT NULL,
  cuf CHAR(2) NOT NULL,
  cep CHAR(8) NOT NULL,
  fone VARCHAR(11) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO erp_portal_cliente_estab VALUES
 (1, 'OpenDesk Distribuidora Demo Ltda', 'OpenDesk Distribuidora Demo', '91234567000188', '259999990',
  'Rua das Acácias Demo', '1000', 'Galpão 2', 'Distrito Industrial Demo', 'São José', 4216602, 'SC', '42', '88100000', '48999990100'),
 (2, 'OpenDesk Distribuidora Demo Ltda', 'OpenDesk Distribuidora Demo', '91234567000269', '0969999990',
  'Avenida dos Ipês Demo', '500', 'Pavilhão B', 'Polo Logístico Demo', 'Canoas', 4304606, 'RS', '43', '92000000', '48999990200');

-- ─── Cadastro de clientes (V_CLIEN) ──────────────────────────────────────────
-- Grupo "Bem Estar": pagador 50101 paga a si e a duas filiais (+ uma filial INATIVA, que a view
-- não traz). É o grupo da conta de demonstração cliente@opendesk.local.
-- "Vida Plena" (RS) e "Saúde Total" (SC) são outros pagadores — servem para conferir o isolamento.
CREATE TABLE erp_portal_cliente_clientes (
  cod_cliente INT PRIMARY KEY,
  cod_clipag INT NOT NULL,
  cnpj CHAR(14) NOT NULL,
  pessoa CHAR(1) NOT NULL,
  razao_social VARCHAR(120) NOT NULL,
  fantasia VARCHAR(120) NOT NULL,
  email VARCHAR(255) NULL,
  cod_vendedor INT NULL,
  id_politica INT NULL,
  ie VARCHAR(20) NOT NULL,
  num_alvara VARCHAR(20) NULL,
  endereco VARCHAR(120) NOT NULL,
  numero VARCHAR(10) NOT NULL,
  bairro VARCHAR(60) NOT NULL,
  cidade VARCHAR(60) NOT NULL,
  cod_mun INT NOT NULL,
  uf CHAR(2) NOT NULL,
  cep CHAR(8) NOT NULL,
  fone VARCHAR(11) NOT NULL,
  cod_estabe INT NOT NULL,
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  KEY (cnpj),
  KEY (cod_clipag)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO erp_portal_cliente_clientes VALUES
 (50101, 50101, '92345678000124', 'J', 'Farmácia Bem Estar Ltda', 'Farmácia Bem Estar', 'cliente@opendesk.local',
  12, 3, '259999101', 'AL-0101/2026', 'Rua das Flores Demo', '120', 'Centro', 'Florianópolis', 4205407, 'SC', '88010000', '48999990111', 1, 1),
 (50102, 50101, '92345678000205', 'J', 'Farmácia Bem Estar Ltda', 'Farmácia Bem Estar - Centro', 'centro.bemestar@opendesk.local',
  12, 3, '259999102', 'AL-0102/2026', 'Avenida Beira-Mar Demo', '455', 'Centro', 'Florianópolis', 4205407, 'SC', '88015000', '48999990112', 1, 1),
 (50103, 50101, '92345678000396', 'J', 'Farmácia Bem Estar Ltda', 'Farmácia Bem Estar - Trindade', 'trindade.bemestar@opendesk.local',
  12, 3, '259999103', 'AL-0103/2026', 'Rua dos Ipês Demo', '88', 'Trindade', 'Florianópolis', 4205407, 'SC', '88036000', '48999990113', 1, 1),
 (50104, 50101, '92345678000477', 'J', 'Farmácia Bem Estar Ltda', 'Farmácia Bem Estar - Lagoa (encerrada)', 'lagoa.bemestar@opendesk.local',
  12, 3, '259999104', NULL, 'Rua das Gaivotas Demo', '15', 'Lagoa', 'Florianópolis', 4205407, 'SC', '88062000', '48999990114', 1, 0),
 (50201, 50201, '93456789000170', 'J', 'Drogaria Vida Plena Ltda', 'Drogaria Vida Plena', 'vidaplena@opendesk.local',
  21, 5, '0969999201', 'AL-0201/2026', 'Rua dos Andradas Demo', '700', 'Centro Histórico', 'Porto Alegre', 4314902, 'RS', '90020000', '48999990121', 2, 1),
 (50202, 50201, '93456789000251', 'J', 'Drogaria Vida Plena Ltda', 'Drogaria Vida Plena - Canoas', 'canoas.vidaplena@opendesk.local',
  21, 5, '0969999202', 'AL-0202/2026', 'Avenida Guilherme Demo', '1500', 'Centro', 'Canoas', 4304606, 'RS', '92010000', '48999990122', 2, 1),
 (50301, 50301, '94567812000167', 'J', 'Farmácia Saúde Total Ltda', 'Farmácia Saúde Total', 'saudetotal@opendesk.local',
  14, 2, '259999301', 'AL-0301/2026', 'Rua Coronel Demo', '33', 'Kobrasol', 'São José', 4216602, 'SC', '88102000', '48999990131', 1, 1);

-- ─── Agentes de cobrança (AGCOB) ─────────────────────────────────────────────
CREATE TABLE erp_portal_cliente_agentes (
  cod_agente INT PRIMARY KEY,
  cod_banco INT NOT NULL,
  agencia VARCHAR(10) NOT NULL,
  conta VARCHAR(15) NOT NULL,
  carteira VARCHAR(5) NOT NULL,
  convenio VARCHAR(7) NULL,          -- BB: convênio de 7 dígitos
  cooperativa CHAR(4) NULL,          -- Sicredi
  posto CHAR(2) NULL,                -- Sicredi
  cod_beneficiario CHAR(5) NULL,     -- Sicredi
  aceite CHAR(1) NOT NULL,
  flg_cedente TINYINT(1) NOT NULL,
  des_cedente VARCHAR(120) NULL,
  cgc_cedente CHAR(14) NULL,
  blq_msg1 VARCHAR(120) NOT NULL,
  blq_obs1 VARCHAR(120) NULL,
  blq_obs2 VARCHAR(120) NULL,
  blq_obs3 VARCHAR(120) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO erp_portal_cliente_agentes VALUES
 (1, 1,   '3401-2', '45678-9', '17',  '2987654', NULL, NULL, NULL, 'N', 0, NULL, NULL,
  'PAGÁVEL EM QUALQUER BANCO ATÉ O VENCIMENTO', 'NÃO RECEBER APÓS 30 DIAS DO VENCIMENTO', 'BOLETO DE DEMONSTRAÇÃO - DADOS FICTÍCIOS', NULL),
 (2, 748, '0716',   '12345-6', '1',   NULL, '0716', '08', '12345', 'N', 0, NULL, NULL,
  'PAGÁVEL PREFERENCIALMENTE NAS COOPERATIVAS SICREDI', 'NÃO RECEBER APÓS 30 DIAS DO VENCIMENTO', 'BOLETO DE DEMONSTRAÇÃO - DADOS FICTÍCIOS', NULL),
 (3, 1,   '3401-2', '78901-3', '17',  '3123456', NULL, NULL, NULL, 'N', 1, 'FIDC RECEBÍVEIS DEMO', '91827364000103',
  'PAGÁVEL EM QUALQUER BANCO ATÉ O VENCIMENTO', 'TÍTULO CEDIDO AO FIDC RECEBÍVEIS DEMO', 'BOLETO DE DEMONSTRAÇÃO - DADOS FICTÍCIOS', NULL),
 (4, 341, '0457',   '23456-7', '109', NULL, NULL, NULL, NULL, 'N', 0, NULL, NULL,
  'ATÉ O VENCIMENTO PAGUE PREFERENCIALMENTE NO ITAÚ', 'BOLETO DE DEMONSTRAÇÃO - DADOS FICTÍCIOS', NULL, NULL);

-- ─── Notas fiscais de saída (NFSCB) ──────────────────────────────────────────
CREATE TABLE erp_portal_cliente_notas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  cod_estabe INT NOT NULL,
  ser_nota VARCHAR(3) NOT NULL,
  num_nota INT NOT NULL,
  cod_cliente INT NOT NULL,
  dat_emissao DATETIME NOT NULL,
  vlr_produtos DECIMAL(14,2) NOT NULL DEFAULT 0,
  vlr_icms DECIMAL(14,2) NOT NULL DEFAULT 0,
  vlr_total DECIMAL(14,2) NOT NULL DEFAULT 0,
  qtd_volumes INT NOT NULL DEFAULT 0,
  status CHAR(1) NOT NULL,             -- F fechada · C cancelada · A em aberto
  tem_xml TINYINT(1) NOT NULL,         -- usado só na geração; a consulta lê o FS_NFXML
  cod_pedido INT NOT NULL,
  cnf CHAR(8) NULL,
  chave_base CHAR(43) NULL,
  chv_acesso CHAR(44) NULL,
  num_protocolo CHAR(15) NULL,
  UNIQUE KEY (cod_estabe, ser_nota, num_nota),
  KEY (cod_cliente, dat_emissao),
  KEY (chv_acesso)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Uma nota a cada `passo` dias por loja, nos últimos ~11 meses.
INSERT INTO erp_portal_cliente_notas (cod_estabe, ser_nota, num_nota, cod_cliente, dat_emissao, status, tem_xml, cod_pedido)
WITH RECURSIVE k(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM k WHERE n < 80),
lojas AS (
  SELECT 50101 AS cod_cliente, 6 AS passo, 1 AS desloc UNION ALL
  SELECT 50102, 8, 3 UNION ALL
  SELECT 50103, 9, 2 UNION ALL
  SELECT 50104, 15, 200 UNION ALL
  SELECT 50201, 10, 4 UNION ALL
  SELECT 50202, 14, 6 UNION ALL
  SELECT 50301, 12, 5
),
base AS (
  SELECT c.cod_cliente, c.cod_estabe, k.n,
         CAST(CURDATE() - INTERVAL 0 + (l.desloc + k.n * l.passo) DAY AS DATETIME)
           + INTERVAL 0 + (8 + MOD(k.n * 5 + c.cod_cliente, 10)) HOUR
           + INTERVAL MOD(k.n * 17 + c.cod_cliente, 60) MINUTE AS dt
  FROM lojas l
  JOIN erp_portal_cliente_clientes c ON c.cod_cliente = l.cod_cliente
  JOIN k ON l.desloc + k.n * l.passo <= 330
)
SELECT cod_estabe, '1',
       IF(cod_estabe = 1, 48000, 21000) + ROW_NUMBER() OVER (PARTITION BY cod_estabe ORDER BY dt, cod_cliente),
       cod_cliente, dt,
       CASE WHEN cod_cliente = 50101 AND n = 2 THEN 'C' ELSE 'F' END,          -- cancelada depois de autorizada
       CASE WHEN cod_cliente = 50102 AND n = 1 THEN 0 ELSE 1 END,              -- emitida, mas sem XML guardado
       0
FROM base;

-- Os casos que o portal NÃO deve mostrar: cancelada nunca autorizada (série ORC, sem XML) e
-- documento em aberto (série XXX, sem chave).
INSERT INTO erp_portal_cliente_notas (cod_estabe, ser_nota, num_nota, cod_cliente, dat_emissao, status, tem_xml, cod_pedido) VALUES
 (1, 'ORC', 900001, 50101, CAST(CURDATE() - INTERVAL 20 DAY AS DATETIME) + INTERVAL 10 HOUR, 'C', 0, 0),
 (1, 'XXX', 990001, 50101, CAST(CURDATE() - INTERVAL 9 DAY AS DATETIME) + INTERVAL 15 HOUR, 'A', 0, 0);

UPDATE erp_portal_cliente_notas SET cod_pedido = 9100000 + num_nota WHERE cod_pedido = 0;

-- ─── Itens (produtos de erp_produtos, do mesmo estabelecimento) ─────────────
CREATE TABLE erp_portal_cliente_nota_itens (
  nota_id INT NOT NULL,
  item INT NOT NULL,
  cod_produto INT NOT NULL,
  descricao VARCHAR(160) NOT NULL,
  ncm CHAR(8) NOT NULL,
  quantidade INT NOT NULL,
  vlr_unitario DECIMAL(12,4) NOT NULL,
  vlr_total DECIMAL(14,2) NOT NULL,
  vlr_icms DECIMAL(14,2) NOT NULL,
  lote VARCHAR(30) NOT NULL,
  validade DATE NOT NULL,
  vlr_pmc DECIMAL(12,2) NOT NULL,
  PRIMARY KEY (nota_id, item)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO erp_portal_cliente_nota_itens
WITH RECURSIVE i(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM i WHERE n < 5),
prod AS (
  SELECT p.*, ROW_NUMBER() OVER (PARTITION BY p.cod_estabe ORDER BY p.codigo) AS rn,
         COUNT(*) OVER (PARTITION BY p.cod_estabe) AS qt
  FROM erp_produtos p
),
qt AS (SELECT cod_estabe, MAX(qt) AS qt FROM prod GROUP BY cod_estabe),
itens AS (
  SELECT nt.id AS nota_id, i.n AS item, nt.cod_estabe,
         1 + MOD(nt.num_nota * 7 + i.n * 11, q.qt) AS rn,
         3 + MOD(nt.num_nota * 3 + i.n * 7, 22) AS quantidade
  FROM erp_portal_cliente_notas nt
  JOIN qt q ON q.cod_estabe = nt.cod_estabe
  JOIN i ON i.n <= 2 + MOD(nt.num_nota, 4)
)
SELECT it.nota_id, it.item, p.codigo, p.nome,
       IF(p.categoria = 'Outros', '33049990', '30049099'),
       it.quantidade,
       ROUND(p.custo_medio_liquido * 1.25, 2),
       ROUND(it.quantidade * ROUND(p.custo_medio_liquido * 1.25, 2), 2),
       ROUND(ROUND(it.quantidade * ROUND(p.custo_medio_liquido * 1.25, 2), 2) * 0.17, 2),
       COALESCE(p.lote, CONCAT('L', p.codigo)),
       COALESCE(p.validade_lote, CURDATE() + INTERVAL 540 DAY),
       ROUND(p.custo_medio_liquido * 1.25 * 1.38, 2)
FROM itens it
JOIN prod p ON p.cod_estabe = it.cod_estabe AND p.rn = it.rn;

UPDATE erp_portal_cliente_notas nt
JOIN (SELECT nota_id, SUM(vlr_total) AS vp, SUM(vlr_icms) AS vi, SUM(quantidade) AS q
      FROM erp_portal_cliente_nota_itens GROUP BY nota_id) s ON s.nota_id = nt.id
SET nt.vlr_produtos = s.vp, nt.vlr_icms = s.vi, nt.vlr_total = s.vp, nt.qtd_volumes = GREATEST(1, CEIL(s.q / 24));

-- ─── Chave de acesso (44 dígitos, DV módulo 11 com pesos 2..9) ──────────────
UPDATE erp_portal_cliente_notas nt
JOIN erp_portal_cliente_estab e ON e.cod_estabe = nt.cod_estabe
SET nt.cnf = LPAD(MOD(nt.num_nota * 7919 + 12345, 100000000), 8, '0'),
    nt.chave_base = CONCAT(e.cuf, DATE_FORMAT(nt.dat_emissao, '%y%m'), e.cnpj, '55', LPAD(nt.ser_nota, 3, '0'),
                           LPAD(nt.num_nota, 9, '0'), '1', LPAD(MOD(nt.num_nota * 7919 + 12345, 100000000), 8, '0'))
WHERE nt.ser_nota = '1';

UPDATE erp_portal_cliente_notas nt
JOIN (
  WITH RECURSIVE pos(k) AS (SELECT 1 UNION ALL SELECT k + 1 FROM pos WHERE k < 43)
  SELECT x.id, SUM(CAST(SUBSTRING(x.chave_base, 44 - pos.k, 1) AS UNSIGNED) * (2 + MOD(pos.k - 1, 8))) AS soma
  FROM erp_portal_cliente_notas x JOIN pos
  WHERE x.chave_base IS NOT NULL
  GROUP BY x.id
) s ON s.id = nt.id
SET nt.chv_acesso = CONCAT(nt.chave_base, IF(MOD(s.soma, 11) < 2, 0, 11 - MOD(s.soma, 11))),
    nt.num_protocolo = CONCAT(LEFT(nt.chave_base, 2), '2', DATE_FORMAT(nt.dat_emissao, '%y'), LPAD(MOD(nt.num_nota * 104729, 10000000000), 10, '0'));

-- ─── Títulos (CTREC): 1 a 3 parcelas por nota emitida ───────────────────────
CREATE TABLE erp_portal_cliente_titulos (
  cod_documento INT PRIMARY KEY,
  cod_estabe INT NOT NULL,
  cod_cliente INT NOT NULL,
  tip_documento VARCHAR(3) NOT NULL,
  num_documento VARCHAR(15) NOT NULL,
  par_documento VARCHAR(3) NOT NULL,
  status CHAR(1) NOT NULL,              -- A em aberto (vencido = A com vencimento passado) · Q quitado
  dat_emissao DATE NOT NULL,
  dat_vencimento DATE NOT NULL,
  dat_pagamento DATE NULL,
  vlr_documento DECIMAL(14,2) NOT NULL,
  vlr_saldo DECIMAL(14,2) NOT NULL,
  per_juros DECIMAL(6,3) NOT NULL,       -- % ao dia
  per_mulatrpag DECIMAL(6,3) NOT NULL,   -- % de multa
  cod_agente INT NOT NULL,
  num_bloqueto VARCHAR(20) NULL,
  dgv_bloqueto VARCHAR(2) NULL,
  cod_barra CHAR(44) NULL,
  ser_nforigem VARCHAR(3) NOT NULL,
  num_nforigem INT NOT NULL,
  cod_pedido INT NOT NULL,
  cod_vendedor INT NULL,
  -- apoio à geração dos dígitos (o ERP não tem): bases sem o DV
  nn_base VARCHAR(30) NULL,
  livre_base VARCHAR(30) NULL,
  campo_livre CHAR(25) NULL,
  barra_base CHAR(43) NULL,
  registrado TINYINT(1) NOT NULL DEFAULT 1,
  KEY (cod_cliente, status),
  KEY (num_nforigem)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO erp_portal_cliente_titulos
  (cod_documento, cod_estabe, cod_cliente, tip_documento, num_documento, par_documento, status,
   dat_emissao, dat_vencimento, dat_pagamento, vlr_documento, vlr_saldo, per_juros, per_mulatrpag,
   cod_agente, ser_nforigem, num_nforigem, cod_pedido, cod_vendedor, registrado)
WITH RECURSIVE p(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM p WHERE n < 3),
parc AS (
  SELECT nt.*, c.cod_vendedor, p.n AS par, 1 + MOD(nt.num_nota, 3) AS qtd_par,
         DATE(nt.dat_emissao) + INTERVAL 0 + (14 + 14 * p.n) DAY AS venc,
         ROUND(nt.vlr_total / (1 + MOD(nt.num_nota, 3)), 2) AS vlr_par
  FROM erp_portal_cliente_notas nt
  JOIN erp_portal_cliente_clientes c ON c.cod_cliente = nt.cod_cliente
  JOIN p ON p.n <= 1 + MOD(nt.num_nota, 3)
  WHERE nt.status = 'F' AND nt.ser_nota = '1'
),
sit AS (
  SELECT parc.*,
         CASE
           WHEN venc >= CURDATE() THEN 'A'
           WHEN venc >= CURDATE() - INTERVAL 40 DAY AND MOD(num_nota + par, 4) = 0 THEN 'A'
           ELSE 'Q'
         END AS st,
         IF(vlr_par * qtd_par <> vlr_total AND par = 1, vlr_total - vlr_par * (qtd_par - 1), vlr_par) AS vlr
  FROM parc
)
SELECT 7100000 + ROW_NUMBER() OVER (ORDER BY dat_emissao, num_nota, par),
       cod_estabe, cod_cliente, 'DP', CAST(num_nota AS CHAR), CAST(par AS CHAR), st,
       DATE(dat_emissao), venc,
       IF(st = 'Q', venc - INTERVAL MOD(num_nota + par, 3) DAY, NULL),
       vlr, IF(st = 'A', vlr, 0), 0.330, 2.000,
       CASE MOD(num_nota, 10) WHEN 6 THEN 2 WHEN 7 THEN 2 WHEN 8 THEN 3 WHEN 9 THEN 4 ELSE 1 END,
       ser_nota, num_nota, cod_pedido, cod_vendedor,
       -- títulos de notas dos últimos 2 dias ainda não foram registrados no banco (sem boleto)
       IF(st = 'A' AND DATE(dat_emissao) >= CURDATE() - INTERVAL 2 DAY, 0, 1)
FROM sit;

-- Bases de cada banco ------------------------------------------------------------------------
-- BB (convênio 7 dígitos, carteira 17): campo livre = 000000 + nosso número (convênio + 10) + carteira.
UPDATE erp_portal_cliente_titulos t JOIN erp_portal_cliente_agentes a ON a.cod_agente = t.cod_agente
SET t.num_bloqueto = CONCAT(a.convenio, LPAD(t.cod_documento, 10, '0')),
    t.dgv_bloqueto = '',
    t.campo_livre = CONCAT('000000', a.convenio, LPAD(t.cod_documento, 10, '0'), a.carteira)
WHERE a.cod_banco = 1;

-- Sicredi: nosso número = AA + byte 2 + sequencial(5) + DV (mód. 11 sobre coop+posto+benef+AA+byte+seq).
UPDATE erp_portal_cliente_titulos t JOIN erp_portal_cliente_agentes a ON a.cod_agente = t.cod_agente
SET t.nn_base = CONCAT(a.cooperativa, a.posto, a.cod_beneficiario, DATE_FORMAT(t.dat_emissao, '%y'), '2', LPAD(MOD(t.cod_documento, 100000), 5, '0'))
WHERE a.cod_banco = 748;

UPDATE erp_portal_cliente_titulos t
JOIN (
  WITH RECURSIVE pos(k) AS (SELECT 1 UNION ALL SELECT k + 1 FROM pos WHERE k < 30)
  SELECT x.cod_documento,
         SUM(CAST(SUBSTRING(x.nn_base, CHAR_LENGTH(x.nn_base) - pos.k + 1, 1) AS UNSIGNED) * (2 + MOD(pos.k - 1, 8))) AS soma
  FROM erp_portal_cliente_titulos x JOIN pos ON pos.k <= CHAR_LENGTH(x.nn_base)
  WHERE x.nn_base IS NOT NULL
  GROUP BY x.cod_documento
) s ON s.cod_documento = t.cod_documento
JOIN erp_portal_cliente_agentes a ON a.cod_agente = t.cod_agente
SET t.num_bloqueto = CONCAT(RIGHT(t.nn_base, 8), IF(11 - MOD(s.soma, 11) > 9, 0, 11 - MOD(s.soma, 11))),
    t.dgv_bloqueto = '';

-- Campo livre Sicredi: tipo 1 · carteira 1 · nosso número(9) · coop(4) · posto(2) · benef(5) · 1 · 0 · DV.
UPDATE erp_portal_cliente_titulos t JOIN erp_portal_cliente_agentes a ON a.cod_agente = t.cod_agente
SET t.livre_base = CONCAT('11', t.num_bloqueto, a.cooperativa, a.posto, a.cod_beneficiario, '10')
WHERE a.cod_banco = 748;

UPDATE erp_portal_cliente_titulos t
JOIN (
  WITH RECURSIVE pos(k) AS (SELECT 1 UNION ALL SELECT k + 1 FROM pos WHERE k < 30)
  SELECT x.cod_documento,
         SUM(CAST(SUBSTRING(x.livre_base, CHAR_LENGTH(x.livre_base) - pos.k + 1, 1) AS UNSIGNED) * (2 + MOD(pos.k - 1, 8))) AS soma
  FROM erp_portal_cliente_titulos x JOIN pos ON pos.k <= CHAR_LENGTH(x.livre_base)
  WHERE x.livre_base IS NOT NULL
  GROUP BY x.cod_documento
) s ON s.cod_documento = t.cod_documento
SET t.campo_livre = CONCAT(t.livre_base, IF(11 - MOD(s.soma, 11) > 9, 0, 11 - MOD(s.soma, 11)));

-- Itaú (carteira 109): carteira · nosso número(8) · DAC · agência(4) · conta(5) · DAC · 000. DACs módulo 10.
UPDATE erp_portal_cliente_titulos t JOIN erp_portal_cliente_agentes a ON a.cod_agente = t.cod_agente
SET t.num_bloqueto = LPAD(MOD(t.cod_documento, 100000000), 8, '0'),
    t.nn_base = CONCAT(a.agencia, LEFT(a.conta, 5), a.carteira, LPAD(MOD(t.cod_documento, 100000000), 8, '0'))
WHERE a.cod_banco = 341;

UPDATE erp_portal_cliente_titulos t
JOIN (
  WITH RECURSIVE pos(k) AS (SELECT 1 UNION ALL SELECT k + 1 FROM pos WHERE k < 30)
  SELECT x.cod_documento,
         SUM(IF(CAST(SUBSTRING(x.nn_base, CHAR_LENGTH(x.nn_base) - pos.k + 1, 1) AS UNSIGNED) * IF(MOD(pos.k, 2) = 1, 2, 1) > 9,
                CAST(SUBSTRING(x.nn_base, CHAR_LENGTH(x.nn_base) - pos.k + 1, 1) AS UNSIGNED) * IF(MOD(pos.k, 2) = 1, 2, 1) - 9,
                CAST(SUBSTRING(x.nn_base, CHAR_LENGTH(x.nn_base) - pos.k + 1, 1) AS UNSIGNED) * IF(MOD(pos.k, 2) = 1, 2, 1))) AS soma
  FROM erp_portal_cliente_titulos x JOIN pos ON pos.k <= CHAR_LENGTH(x.nn_base)
  JOIN erp_portal_cliente_agentes a2 ON a2.cod_agente = x.cod_agente AND a2.cod_banco = 341
  GROUP BY x.cod_documento
) s ON s.cod_documento = t.cod_documento
SET t.dgv_bloqueto = MOD(10 - MOD(s.soma, 10), 10);

-- DAC agência/conta (módulo 10 sobre agência + conta): mesma conta para todos os títulos do agente.
UPDATE erp_portal_cliente_titulos t JOIN erp_portal_cliente_agentes a ON a.cod_agente = t.cod_agente
JOIN (
  WITH RECURSIVE pos(k) AS (SELECT 1 UNION ALL SELECT k + 1 FROM pos WHERE k < 9)
  SELECT a3.cod_agente,
         SUM(IF(CAST(SUBSTRING(CONCAT(a3.agencia, LEFT(a3.conta, 5)), 10 - pos.k, 1) AS UNSIGNED) * IF(MOD(pos.k, 2) = 1, 2, 1) > 9,
                CAST(SUBSTRING(CONCAT(a3.agencia, LEFT(a3.conta, 5)), 10 - pos.k, 1) AS UNSIGNED) * IF(MOD(pos.k, 2) = 1, 2, 1) - 9,
                CAST(SUBSTRING(CONCAT(a3.agencia, LEFT(a3.conta, 5)), 10 - pos.k, 1) AS UNSIGNED) * IF(MOD(pos.k, 2) = 1, 2, 1))) AS soma
  FROM erp_portal_cliente_agentes a3 JOIN pos
  WHERE a3.cod_banco = 341
  GROUP BY a3.cod_agente
) s ON s.cod_agente = a.cod_agente
SET t.campo_livre = CONCAT(a.carteira, t.num_bloqueto, t.dgv_bloqueto, a.agencia, LEFT(a.conta, 5), MOD(10 - MOD(s.soma, 10), 10), '000')
WHERE a.cod_banco = 341;

-- Código de barras: banco(3) · moeda 9 · DV · fator(4) · valor(10) · campo livre(25) -----------------
-- Fator na base nova: 22/02/2025 = 1000.
UPDATE erp_portal_cliente_titulos t JOIN erp_portal_cliente_agentes a ON a.cod_agente = t.cod_agente
SET t.barra_base = CONCAT(LPAD(a.cod_banco, 3, '0'), '9',
                          LPAD(DATEDIFF(t.dat_vencimento, '2025-02-22') + 1000, 4, '0'),
                          LPAD(ROUND(t.vlr_documento * 100), 10, '0'),
                          t.campo_livre)
WHERE t.registrado = 1;

UPDATE erp_portal_cliente_titulos t
JOIN (
  WITH RECURSIVE pos(k) AS (SELECT 1 UNION ALL SELECT k + 1 FROM pos WHERE k < 43)
  SELECT x.cod_documento,
         SUM(CAST(SUBSTRING(x.barra_base, 44 - pos.k, 1) AS UNSIGNED) * (2 + MOD(pos.k - 1, 8))) AS soma
  FROM erp_portal_cliente_titulos x JOIN pos
  WHERE x.barra_base IS NOT NULL
  GROUP BY x.cod_documento
) s ON s.cod_documento = t.cod_documento
SET t.cod_barra = CONCAT(LEFT(t.barra_base, 4),
                         IF(11 - MOD(s.soma, 11) IN (0, 10, 11), 1, 11 - MOD(s.soma, 11)),
                         SUBSTRING(t.barra_base, 5));

-- Sem registro no banco: sem nosso número nem código de barras.
UPDATE erp_portal_cliente_titulos SET num_bloqueto = NULL, dgv_bloqueto = NULL, campo_livre = NULL WHERE registrado = 0;

-- ─── XML autorizado (FS_NFXML) ───────────────────────────────────────────────
CREATE TABLE erp_portal_cliente_nf_xml (
  chv_acesso CHAR(44) PRIMARY KEY,
  xml MEDIUMTEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO erp_portal_cliente_nf_xml (chv_acesso, xml)
SELECT nt.chv_acesso,
  CONCAT(
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">',
    '<NFe xmlns="http://www.portalfiscal.inf.br/nfe">',
    '<infNFe Id="NFe', nt.chv_acesso, '" versao="4.00">',
    '<ide><cUF>', e.cuf, '</cUF><cNF>', nt.cnf, '</cNF><natOp>VENDA DE MERCADORIA ADQUIRIDA DE TERCEIROS</natOp>',
    '<mod>55</mod><serie>', nt.ser_nota, '</serie><nNF>', nt.num_nota, '</nNF>',
    '<dhEmi>', DATE_FORMAT(nt.dat_emissao, '%Y-%m-%dT%H:%i:%s'), '-03:00</dhEmi>',
    '<dhSaiEnt>', DATE_FORMAT(nt.dat_emissao + INTERVAL 1 HOUR, '%Y-%m-%dT%H:%i:%s'), '-03:00</dhSaiEnt>',
    '<tpNF>1</tpNF><idDest>1</idDest><cMunFG>', e.cod_mun, '</cMunFG><tpImp>1</tpImp><tpEmis>1</tpEmis>',
    '<cDV>', RIGHT(nt.chv_acesso, 1), '</cDV><tpAmb>2</tpAmb><finNFe>1</finNFe><indFinal>0</indFinal>',
    '<indPres>9</indPres><procEmi>0</procEmi><verProc>OpenDesk Demo 1.0</verProc></ide>',
    '<emit><CNPJ>', e.cnpj, '</CNPJ><xNome>', e.razao, '</xNome><xFant>', e.fantasia, '</xFant>',
    '<enderEmit><xLgr>', e.endereco, '</xLgr><nro>', e.numero, '</nro><xCpl>', e.complemento, '</xCpl>',
    '<xBairro>', e.bairro, '</xBairro><cMun>', e.cod_mun, '</cMun><xMun>', e.cidade, '</xMun><UF>', e.uf, '</UF>',
    '<CEP>', e.cep, '</CEP><cPais>1058</cPais><xPais>BRASIL</xPais><fone>', e.fone, '</fone></enderEmit>',
    '<IE>', e.ie, '</IE><CRT>3</CRT></emit>',
    '<dest><CNPJ>', c.cnpj, '</CNPJ><xNome>', c.razao_social, '</xNome>',
    '<enderDest><xLgr>', c.endereco, '</xLgr><nro>', c.numero, '</nro><xBairro>', c.bairro, '</xBairro>',
    '<cMun>', c.cod_mun, '</cMun><xMun>', c.cidade, '</xMun><UF>', c.uf, '</UF><CEP>', c.cep, '</CEP>',
    '<cPais>1058</cPais><xPais>BRASIL</xPais><fone>', c.fone, '</fone></enderDest>',
    '<indIEDest>1</indIEDest><IE>', c.ie, '</IE><email>', COALESCE(c.email, ''), '</email></dest>',
    itens.det,
    '<total><ICMSTot><vBC>', nt.vlr_produtos, '</vBC><vICMS>', nt.vlr_icms, '</vICMS><vICMSDeson>0.00</vICMSDeson>',
    '<vFCP>0.00</vFCP><vBCST>0.00</vBCST><vST>0.00</vST><vFCPST>0.00</vFCPST><vFCPSTRet>0.00</vFCPSTRet>',
    '<vProd>', nt.vlr_produtos, '</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>0.00</vDesc><vII>0.00</vII>',
    '<vIPI>0.00</vIPI><vIPIDevol>0.00</vIPIDevol><vPIS>0.00</vPIS><vCOFINS>0.00</vCOFINS><vOutro>0.00</vOutro>',
    '<vNF>', nt.vlr_total, '</vNF></ICMSTot></total>',
    '<transp><modFrete>0</modFrete><transporta><CNPJ>', e.cnpj, '</CNPJ><xNome>', e.razao, ' (frota própria)</xNome>',
    '<IE>', e.ie, '</IE><xEnder>', e.endereco, ', ', e.numero, '</xEnder><xMun>', e.cidade, '</xMun><UF>', e.uf, '</UF></transporta>',
    '<vol><qVol>', nt.qtd_volumes, '</qVol><esp>VOLUMES</esp><marca>OPENDESK</marca>',
    '<pesoL>', FORMAT(nt.qtd_volumes * 4.2, 3, 'en_US'), '</pesoL><pesoB>', FORMAT(nt.qtd_volumes * 4.6, 3, 'en_US'), '</pesoB></vol></transp>',
    COALESCE(CONCAT('<cobr><fat><nFat>', nt.num_nota, '</nFat><vOrig>', nt.vlr_total, '</vOrig><vDesc>0.00</vDesc><vLiq>', nt.vlr_total, '</vLiq></fat>', dups.dup, '</cobr>'), ''),
    '<pag><detPag><indPag>1</indPag><tPag>15</tPag><vPag>', nt.vlr_total, '</vPag></detPag></pag>',
    '<infAdic><infCpl>DOCUMENTO EMITIDO EM AMBIENTE DE DEMONSTRAÇÃO - SEM VALOR FISCAL;DADOS FICTÍCIOS GERADOS PARA PORTFÓLIO;',
    'PEDIDO DE VENDA ', nt.cod_pedido, '</infCpl>',
    '<obsCont xCampo="COD_CLIENTE"><xTexto>', c.cod_cliente, '</xTexto></obsCont>',
    IF(c.num_alvara IS NULL, '', CONCAT('<obsCont xCampo="NUM_ALVARA"><xTexto>', c.num_alvara, '</xTexto></obsCont>')),
    '<obsCont xCampo="COMERCIAL"><xTexto>VENDEDOR ', LPAD(c.cod_vendedor, 5, '0'), '</xTexto></obsCont>',
    '<obsCont xCampo="ROTA"><xTexto>', IF(e.uf = 'SC', 'GRANDE FLORIANÓPOLIS', 'REGIÃO METROPOLITANA POA'), '</xTexto></obsCont>',
    '<obsCont xCampo="PED.VENDA"><xTexto>', nt.cod_pedido, '</xTexto></obsCont>',
    '</infAdic></infNFe></NFe>',
    '<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>DEMO-1.0</verAplic><chNFe>', nt.chv_acesso, '</chNFe>',
    '<dhRecbto>', DATE_FORMAT(nt.dat_emissao + INTERVAL 2 MINUTE, '%Y-%m-%dT%H:%i:%s'), '-03:00</dhRecbto>',
    '<nProt>', nt.num_protocolo, '</nProt><digVal>T3BlbkRlc2tEZW1vU2VtVmFsb3I=</digVal>',
    '<cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe>',
    '</nfeProc>'
  )
FROM erp_portal_cliente_notas nt
JOIN erp_portal_cliente_estab e ON e.cod_estabe = nt.cod_estabe
JOIN erp_portal_cliente_clientes c ON c.cod_cliente = nt.cod_cliente
JOIN (
  SELECT ni.nota_id,
    GROUP_CONCAT(CONCAT(
      '<det nItem="', ni.item, '"><prod><cProd>', ni.cod_produto, '</cProd><cEAN>SEM GTIN</cEAN><xProd>', ni.descricao, '</xProd>',
      '<NCM>', ni.ncm, '</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>', ni.quantidade, '.0000</qCom>',
      '<vUnCom>', ni.vlr_unitario, '</vUnCom><vProd>', ni.vlr_total, '</vProd><cEANTrib>SEM GTIN</cEANTrib>',
      '<uTrib>UN</uTrib><qTrib>', ni.quantidade, '.0000</qTrib><vUnTrib>', ni.vlr_unitario, '</vUnTrib><indTot>1</indTot>',
      '<rastro><nLote>', ni.lote, '</nLote><qLote>', ni.quantidade, '.000</qLote>',
      '<dFab>', DATE_FORMAT(ni.validade - INTERVAL 2 YEAR, '%Y-%m-%d'), '</dFab><dVal>', DATE_FORMAT(ni.validade, '%Y-%m-%d'), '</dVal></rastro>',
      '<med><cProdANVISA>1', LPAD(ni.cod_produto, 12, '0'), '</cProdANVISA><vPMC>', ni.vlr_pmc, '</vPMC></med></prod>',
      '<imposto><ICMS><ICMS00><orig>0</orig><CST>00</CST><modBC>3</modBC><vBC>', ni.vlr_total, '</vBC>',
      '<pICMS>17.00</pICMS><vICMS>', ni.vlr_icms, '</vICMS></ICMS00></ICMS>',
      '<PIS><PISNT><CST>04</CST></PISNT></PIS><COFINS><COFINSNT><CST>04</CST></COFINSNT></COFINS></imposto></det>'
    ) ORDER BY ni.item SEPARATOR '') AS det
  FROM erp_portal_cliente_nota_itens ni
  GROUP BY ni.nota_id
) itens ON itens.nota_id = nt.id
LEFT JOIN (
  SELECT t.num_nforigem, t.cod_estabe,
    GROUP_CONCAT(CONCAT('<dup><nDup>', LPAD(t.par_documento, 3, '0'), '</nDup><dVenc>', DATE_FORMAT(t.dat_vencimento, '%Y-%m-%d'),
                        '</dVenc><vDup>', t.vlr_documento, '</vDup></dup>') ORDER BY t.par_documento SEPARATOR '') AS dup
  FROM erp_portal_cliente_titulos t
  GROUP BY t.num_nforigem, t.cod_estabe
) dups ON dups.num_nforigem = nt.num_nota AND dups.cod_estabe = nt.cod_estabe
WHERE nt.chv_acesso IS NOT NULL AND nt.tem_xml = 1;

-- Resumo
SELECT 'clientes' AS tabela, COUNT(*) AS linhas FROM erp_portal_cliente_clientes
UNION ALL SELECT 'notas', COUNT(*) FROM erp_portal_cliente_notas
UNION ALL SELECT 'itens', COUNT(*) FROM erp_portal_cliente_nota_itens
UNION ALL SELECT 'titulos', COUNT(*) FROM erp_portal_cliente_titulos
UNION ALL SELECT 'xml', COUNT(*) FROM erp_portal_cliente_nf_xml;


-- ===== precificador.sql =====
-- ============================================================================
-- OpenDesk — demo-erp · módulo PRECIFICADOR (Gestão de Negócios → Formação de Preço)
--
-- Dados FICTÍCIOS para as consultas que o wizard do Precificador usa:
--   prod_precificacao (catálogo, `cod_estabe` 1=SC / 2=RS)
--   calc_precificacao_sc / _rs / _pr (custo, ICMS, PIS/COFINS, ST, MC e markup por produto)
--   curva_prod_venda (curva ABC), solicitante_sc/_rs, cliente_sc/_rs, conta_corrente (`estado`)
--
-- Os códigos 1001–1080 são os mesmos de `erp_produtos` (seed.sql) — coerência entre telas: mesmo
-- nome, fornecedor, custo médio e estoque. Os 2001–2016 são não-medicamentos só deste módulo.
-- Nota: todos os 1xxx saem como "MEDICAMENTOS" (são remédios pelo nome); em erp_produtos os de
-- fornecedor GENERIX (n múltiplo de 6) estão em categoria 'Outros' por artefato do gerador do seed.
--
-- Regras tributárias (por UF × classificação tributária `Cod_ClaTri`):
--   10  medicamento — SC 12% · RS/PR com ST (PMPF em parte dos produtos, MVA no resto)
--   20  medicamento com REDUÇÃO DE BASE (SC 17% − 29,41% ≈ 12%; RS 17% − 29,4118%; PR 19,5% − 38,46%)
--   30  higiene/cosmético — SC 17%; RS 17% com DIFERIMENTO 29,4118% e ST por MVA
--   40  correlato — SC 25% com redução de 52%; RS/PR 12% com ST por MVA
--   150 regra só em SC  · 24 sem regra em estado nenhum · '' sem classificação
--   (os três últimos exercitam o alerta de pendência fiscal: o produto não volta do cálculo)
--
-- Rodar:  mysql -h127.0.0.1 -P3307 -uroot -pdev < services/demo-erp/modulos/precificador.sql
-- ============================================================================

SET NAMES utf8mb4;
USE demo_erp;

DROP TABLE IF EXISTS erp_precificador_venda;
DROP TABLE IF EXISTS erp_precificador_estoque;
DROP TABLE IF EXISTS erp_precificador_preco;
DROP TABLE IF EXISTS erp_precificador_regra;
DROP TABLE IF EXISTS erp_precificador_produto;
DROP TABLE IF EXISTS erp_precificador_solicitante;
DROP TABLE IF EXISTS erp_precificador_cliente;
DROP TABLE IF EXISTS erp_precificador_conta_corrente;

-- ─────────────────────────── Catálogo (cadastro corporativo) ───────────────────────────
CREATE TABLE erp_precificador_produto (
  cod_produto   INT PRIMARY KEY,
  descricao     VARCHAR(160) NOT NULL,
  tipo          VARCHAR(20)  NOT NULL,          -- 'MEDICAMENTOS' | 'NÃO MEDICAMENTO'
  fornecedor    VARCHAR(120) NOT NULL,
  sub_linha     VARCHAR(40)  NOT NULL,
  cod_clatri    VARCHAR(10)  NULL,              -- classificação tributária (casa com a regra)
  des_generica  VARCHAR(160) NOT NULL,
  des_comercial VARCHAR(80)  NOT NULL,
  principio     VARCHAR(80)  NOT NULL,
  unidade_venda VARCHAR(5)   NOT NULL,
  caixa_fechada INT          NOT NULL,
  cod_barra     VARCHAR(14)  NOT NULL,
  dun14         VARCHAR(14)  NOT NULL,
  cod_ncm       VARCHAR(10)  NOT NULL,
  cod_cest      VARCHAR(10)  NOT NULL,
  pc_piscofins  DECIMAL(6,2) NOT NULL,          -- 0 (monofásico/isento) ou 9,25
  cod_cst       VARCHAR(3)   NOT NULL,
  custo_ref     DECIMAL(12,4) NOT NULL          -- custo médio de referência (base do vl_cmc por UF)
) ENGINE=InnoDB;

-- 1001–1080: mesmos produtos de erp_produtos.
INSERT INTO erp_precificador_produto
SELECT
  e.codigo,
  CONCAT(e.nome, ' ', ELT(1 + MOD(FLOOR(e.n / 20), 4), 'CX 10', 'CX 20', 'CX 30', 'CX 60'), ' (', e.fabricante, ')'),
  'MEDICAMENTOS',                                 -- todos os 1xxx são medicamentos pelo nome (ver nota no topo)
  e.fornecedor,
  ELT(1 + MOD(e.n, 3), 'GENERICO', 'SIMILAR', 'REFERENCIA'),
  CASE
    WHEN e.n = 17 THEN NULL                       -- sem classificação
    WHEN e.n IN (23, 46) THEN '24'                -- classe sem regra (SC e RS)
    WHEN e.n IN (34, 68) THEN '150'               -- classe com regra só em SC
    ELSE ELT(1 + MOD(e.n, 5), '20', '10', '10', '20', '30')
  END,
  CONCAT(e.nome, ' ', ELT(1 + MOD(FLOOR(e.n / 20), 4), '10 un', '20 un', '30 un', '60 un')),
  SUBSTRING_INDEX(e.nome, ' ', 1),
  SUBSTRING_INDEX(e.nome, ' ', 1),
  'UN',
  ELT(1 + MOD(FLOOR(e.n / 20), 4), 50, 40, 30, 24),
  e.ean,
  IF(MOD(e.n, 5) = 0, CONCAT('1', e.ean), ''),
  '30049099',
  '1300301',
  IF(MOD(e.n, 4) = 1, 9.25, 0.00),
  IF(MOD(e.n, 4) = 1, '01', '04'),
  e.custo_medio_liquido
FROM (
  SELECT b.*, CONCAT(b.base12,
    MOD(10 - MOD(
        (SUBSTRING(b.base12,1,1) + SUBSTRING(b.base12,3,1) + SUBSTRING(b.base12,5,1)
       + SUBSTRING(b.base12,7,1) + SUBSTRING(b.base12,9,1) + SUBSTRING(b.base12,11,1))
      + 3 * (SUBSTRING(b.base12,2,1) + SUBSTRING(b.base12,4,1) + SUBSTRING(b.base12,6,1)
       + SUBSTRING(b.base12,8,1) + SUBSTRING(b.base12,10,1) + SUBSTRING(b.base12,12,1)), 10), 10)) AS ean
  FROM (SELECT p.*, p.codigo - 1000 AS n, CONCAT('7899', LPAD(p.codigo, 8, '0')) AS base12
        FROM erp_produtos p) b
) e;

-- 2001–2016: higiene, dermocosméticos e correlatos (fornecedores fictícios).
INSERT INTO erp_precificador_produto VALUES
  (2001,'SABONETE LIQUIDO ERVA-DOCE 250ML (HIGIPLUS)','NÃO MEDICAMENTO','HIGIPLUS COSMETICOS LTDA','HIGIENE','30','SABONETE LIQUIDO 250ML','SABONETE','SABONETE','UN',24,'','','34013000','2001600',9.25,'01',4.9000),
  (2002,'SHAMPOO ANTICASPA 200ML (HIGIPLUS)','NÃO MEDICAMENTO','HIGIPLUS COSMETICOS LTDA','HIGIENE','30','SHAMPOO ANTICASPA 200ML','SHAMPOO','SHAMPOO','UN',24,'','','33051000','2002000',9.25,'01',8.4500),
  (2003,'CREME DENTAL MENTA 90G (SORRISO BOM)','NÃO MEDICAMENTO','SORRISO BOM IND. LTDA','HIGIENE','30','CREME DENTAL 90G','CREME DENTAL','CREME DENTAL','UN',72,'','','33061000','2002800',9.25,'01',2.3500),
  (2004,'FIO DENTAL 50M (SORRISO BOM)','NÃO MEDICAMENTO','SORRISO BOM IND. LTDA','HIGIENE','30','FIO DENTAL 50M','FIO DENTAL','FIO DENTAL','UN',48,'','','33062000','2002900',9.25,'01',3.1000),
  (2005,'PROTETOR SOLAR FPS50 120ML (BELLA PELE)','NÃO MEDICAMENTO','BELLA PELE DERMOCOSMETICOS','DERMOCOSMETICO','30','PROTETOR SOLAR FPS50 120ML','PROTETOR SOLAR','PROTETOR SOLAR','UN',12,'','','33049990','2003900',9.25,'01',27.8000),
  (2006,'HIDRATANTE CORPORAL 400ML (BELLA PELE)','NÃO MEDICAMENTO','BELLA PELE DERMOCOSMETICOS','DERMOCOSMETICO','30','HIDRATANTE CORPORAL 400ML','HIDRATANTE','HIDRATANTE','UN',12,'','','33049910','2003800',9.25,'01',14.2000),
  (2007,'AGUA MICELAR 200ML (BELLA PELE)','NÃO MEDICAMENTO','BELLA PELE DERMOCOSMETICOS','DERMOCOSMETICO','30','AGUA MICELAR 200ML','AGUA MICELAR','AGUA MICELAR','UN',12,'','','33049990','2003900',9.25,'01',18.6000),
  (2008,'FRALDA INFANTIL G 30UN (CUIDADO DIARIO)','NÃO MEDICAMENTO','CUIDADO DIARIO IND. LTDA','INFANTIL','30','FRALDA INFANTIL G 30UN','FRALDA','FRALDA','PCT',4,'','','96190000','2004800',0.00,'04',31.5000),
  (2009,'LENCO UMEDECIDO 50UN (CUIDADO DIARIO)','NÃO MEDICAMENTO','CUIDADO DIARIO IND. LTDA','INFANTIL','30','LENCO UMEDECIDO 50UN','LENCO UMEDECIDO','LENCO UMEDECIDO','PCT',24,'','','33079000','2004600',9.25,'01',5.7500),
  (2010,'ABSORVENTE NOTURNO 8UN (CUIDADO DIARIO)','NÃO MEDICAMENTO','CUIDADO DIARIO IND. LTDA','HIGIENE','30','ABSORVENTE NOTURNO 8UN','ABSORVENTE','ABSORVENTE','PCT',32,'','','96190000','2004700',0.00,'04',4.4000),
  (2011,'TERMOMETRO DIGITAL (SAUDE EM CASA)','NÃO MEDICAMENTO','SAUDE EM CASA EQUIPAMENTOS','CORRELATOS','40','TERMOMETRO DIGITAL','TERMOMETRO','TERMOMETRO','UN',20,'','','90251190','1001100',9.25,'01',11.9000),
  (2012,'MEDIDOR DE PRESSAO DE PULSO (SAUDE EM CASA)','NÃO MEDICAMENTO','SAUDE EM CASA EQUIPAMENTOS','CORRELATOS','40','MEDIDOR DE PRESSAO DE PULSO','MEDIDOR DE PRESSAO','MEDIDOR DE PRESSAO','UN',10,'','','90189039','1001300',9.25,'01',68.0000),
  (2013,'ATADURA DE CREPOM 10CM (SAUDE EM CASA)','NÃO MEDICAMENTO','SAUDE EM CASA EQUIPAMENTOS','CORRELATOS','40','ATADURA DE CREPOM 10CM','ATADURA','ATADURA','UN',120,'','','30059090','1300800',9.25,'01',1.2000),
  (2014,'ALCOOL GEL 70 500ML (HIGIPLUS)','NÃO MEDICAMENTO','HIGIPLUS COSMETICOS LTDA','HIGIENE','30','ALCOOL GEL 70 500ML','ALCOOL GEL','ALCOOL','UN',24,'','','22089000','',9.25,'01',6.3000),
  (2015,'ESCOVA DENTAL MACIA (SORRISO BOM)','NÃO MEDICAMENTO','SORRISO BOM IND. LTDA','HIGIENE',NULL,'ESCOVA DENTAL MACIA','ESCOVA DENTAL','ESCOVA DENTAL','UN',72,'','','96032100','2003000',9.25,'01',2.9000),
  (2016,'REPELENTE LOCAO 100ML (BELLA PELE)','NÃO MEDICAMENTO','BELLA PELE DERMOCOSMETICOS','DERMOCOSMETICO','24','REPELENTE LOCAO 100ML','REPELENTE','REPELENTE','UN',24,'','','38089419','',9.25,'01',12.4000);

-- EAN com DV válido também para os 2xxx.
UPDATE erp_precificador_produto p
JOIN (
  SELECT cod_produto, CONCAT(base12,
    MOD(10 - MOD(
        (SUBSTRING(base12,1,1) + SUBSTRING(base12,3,1) + SUBSTRING(base12,5,1)
       + SUBSTRING(base12,7,1) + SUBSTRING(base12,9,1) + SUBSTRING(base12,11,1))
      + 3 * (SUBSTRING(base12,2,1) + SUBSTRING(base12,4,1) + SUBSTRING(base12,6,1)
       + SUBSTRING(base12,8,1) + SUBSTRING(base12,10,1) + SUBSTRING(base12,12,1)), 10), 10)) AS ean
  FROM (SELECT cod_produto, CONCAT('7898', LPAD(cod_produto, 8, '0')) AS base12
        FROM erp_precificador_produto WHERE cod_produto >= 2000) x
) b ON b.cod_produto = p.cod_produto
SET p.cod_barra = b.ean;

-- ─────────────────────────── Estoque por estabelecimento (1=SC, 2=RS) ───────────────────────────
CREATE TABLE erp_precificador_estoque (
  cod_produto INT NOT NULL,
  cod_estabe  INT NOT NULL,
  qt_estoque  INT NOT NULL,
  PRIMARY KEY (cod_produto, cod_estabe)
) ENGINE=InnoDB;

-- No estabelecimento "dono" do produto em erp_produtos, o estoque é o mesmo daquela tabela.
INSERT INTO erp_precificador_estoque (cod_produto, cod_estabe, qt_estoque)
SELECT p.codigo, e.cod_estabe,
       CASE WHEN e.cod_estabe = p.cod_estabe THEN p.qtd_estoque
            WHEN MOD(p.codigo, 9) = 0 THEN 0
            ELSE 20 + MOD(p.codigo * 37, 380) END
FROM erp_produtos p
CROSS JOIN (SELECT 1 AS cod_estabe UNION ALL SELECT 2) e;

INSERT INTO erp_precificador_estoque (cod_produto, cod_estabe, qt_estoque)
SELECT p.cod_produto, e.cod_estabe,
       CASE WHEN MOD(p.cod_produto + e.cod_estabe, 7) = 0 THEN 0
            ELSE 30 + MOD(p.cod_produto * (11 + e.cod_estabe), 260) END
FROM erp_precificador_produto p
CROSS JOIN (SELECT 1 AS cod_estabe UNION ALL SELECT 2) e
WHERE p.cod_produto >= 2000;

-- ─────────────────────────── Regras tributárias (UF × classificação) ───────────────────────────
CREATE TABLE erp_precificador_regra (
  uf                CHAR(2)      NOT NULL,
  cod_rt            INT          NOT NULL,      -- regra tributária fixa da consulta (SC 200, RS 51, PR 41)
  ct                VARCHAR(10)  NOT NULL,      -- = Cod_ClaTri do produto
  pc_icms           DECIMAL(8,4) NOT NULL,      -- alíquota NOMINAL
  pc_redicms        DECIMAL(8,4) NOT NULL,      -- redução da base do ICMS (%)
  pc_diferimento    DECIMAL(8,4) NOT NULL,      -- só RS/PR
  pc_mva            DECIMAL(8,4) NOT NULL,      -- só RS/PR (ST, ramo MVA)
  pc_recbaseicmssst DECIMAL(8,4) NOT NULL,      -- redução da base do ICMS-ST (%)
  pc_debicms        DECIMAL(8,4) NOT NULL,      -- alíquota de débito (ramo PMPF)
  PRIMARY KEY (uf, ct)
) ENGINE=InnoDB;

INSERT INTO erp_precificador_regra VALUES
  -- SC (1026): sem ST — redução de base nas classes 20 e 40.
  ('SC', 200, '10',  12.0000,  0.0000, 0.0000,  0.0000,  0.0000, 12.0000),
  ('SC', 200, '20',  17.0000, 29.4100, 0.0000,  0.0000,  0.0000, 17.0000),
  ('SC', 200, '30',  17.0000,  0.0000, 0.0000,  0.0000,  0.0000, 17.0000),
  ('SC', 200, '40',  25.0000, 52.0000, 0.0000,  0.0000,  0.0000, 25.0000),
  ('SC', 200, '150', 12.0000,  0.0000, 0.0000,  0.0000,  0.0000, 12.0000),
  -- RS (1032): ST (PMPF ou MVA), redução de base e diferimento.
  ('RS',  51, '10',  17.0000,  0.0000, 0.0000, 38.2400,  0.0000, 17.0000),
  ('RS',  51, '20',  17.0000, 29.4118, 0.0000, 65.6000, 30.0000, 17.0000),
  ('RS',  51, '30',  17.0000,  0.0000, 29.4118, 30.0000, 0.0000, 17.0000),
  ('RS',  51, '40',  12.0000,  0.0000, 0.0000, 40.0000,  0.0000, 12.0000),
  -- PR (1039): mesma forma do RS, alíquota interna de 19,5%.
  ('PR',  41, '10',  12.0000,  0.0000, 0.0000, 38.2400,  0.0000, 12.0000),
  ('PR',  41, '20',  19.5000, 38.4600, 0.0000, 65.6000, 30.0000, 19.5000),
  ('PR',  41, '30',  19.5000,  0.0000, 0.0000, 30.0000,  0.0000, 19.5000),
  ('PR',  41, '40',  12.0000,  0.0000, 0.0000, 40.0000,  0.0000, 12.0000),
  ('PR',  41, '150', 12.0000,  0.0000, 0.0000,  0.0000,  0.0000, 12.0000);

-- ─────────────────────────── Custo e preço por UF ───────────────────────────
CREATE TABLE erp_precificador_preco (
  cod_produto  INT           NOT NULL,
  uf           CHAR(2)       NOT NULL,
  vl_cmc       DECIMAL(12,4) NOT NULL,          -- custo médio comercial
  prc_fabric17 DECIMAL(12,2) NOT NULL,          -- preço sugerido (tabela)
  prc_venda    DECIMAL(12,2) NOT NULL,          -- preço praticado hoje no ERP (0 = produto novo)
  vl_pmpf      DECIMAL(12,2) NOT NULL,          -- PMPF (só RS/PR; 0 = ramo MVA)
  PRIMARY KEY (cod_produto, uf)
) ENGINE=InnoDB;

INSERT INTO erp_precificador_preco (cod_produto, uf, vl_cmc, prc_fabric17, prc_venda, vl_pmpf)
SELECT x.cod_produto, x.uf, x.vl_cmc, x.prc,
       CASE WHEN MOD(x.n, 13) = 0 THEN 0                                   -- produto novo, sem preço no ERP
            ELSE ROUND(x.prc * (1 + (MOD(x.n, 5) - 2) * 0.03), 2) END,      -- atual entre −6% e +6% do sugerido
       CASE WHEN x.uf <> 'SC' AND x.ct = '10' AND MOD(x.n, 2) = 0
            THEN ROUND(x.prc * (0.95 + MOD(FLOOR(x.n / 2), 3) * 0.30), 2)   -- PMPF 0,95× / 1,25× / 1,55× o preço
            ELSE 0 END
FROM (
  SELECT p.cod_produto, u.uf, p.cod_clatri AS ct,
         IF(p.cod_produto >= 2000, p.cod_produto - 1900, p.cod_produto - 1000) AS n,
         CASE WHEN u.uf = 'SC' AND p.cod_produto = 1029 THEN 0               -- custo zerado: MC não apurada
              ELSE ROUND(p.custo_ref * u.f_custo, 4) END AS vl_cmc,
         ROUND(p.custo_ref * u.f_preco *
               CASE WHEN MOD(IF(p.cod_produto >= 2000, p.cod_produto - 1900, p.cod_produto - 1000), 11) = 0
                    THEN 1.18                                                -- preço apertado: MC negativa
                    ELSE 1.40 + MOD(IF(p.cod_produto >= 2000, p.cod_produto - 1900, p.cod_produto - 1000) * 7, 10) * 0.10
                       + MOD(IF(p.cod_produto >= 2000, p.cod_produto - 1900, p.cod_produto - 1000), 3) * 0.05
               END, 2) AS prc
  FROM erp_precificador_produto p
  CROSS JOIN (SELECT 'SC' AS uf, 1.0000 AS f_custo, 1.0000 AS f_preco
              UNION ALL SELECT 'RS', 1.0350, 1.0600
              UNION ALL SELECT 'PR', 1.0200, 1.0800) u
) x;

-- ─────────────────────────── Venda dos não-medicamentos (curva ABC) ───────────────────────────
-- Os 1xxx já têm venda em erp_vendas; esta tabela completa a curva para os 2xxx.
CREATE TABLE erp_precificador_venda (
  cod_produto INT  NOT NULL,
  data        DATE NOT NULL,
  qtd_venda   INT  NOT NULL,
  PRIMARY KEY (cod_produto, data)
) ENGINE=InnoDB;

INSERT INTO erp_precificador_venda (cod_produto, data, qtd_venda)
WITH RECURSIVE d(k) AS (SELECT 0 UNION ALL SELECT k + 1 FROM d WHERE k < 29)
SELECT p.cod_produto, DATE_SUB(CURDATE(), INTERVAL d.k DAY),
       MOD(p.cod_produto * 7 + d.k * 3, 4) + IF(p.cod_produto IN (2003, 2008, 2014), 3, 0)
FROM erp_precificador_produto p CROSS JOIN d
WHERE p.cod_produto >= 2000 AND p.cod_produto NOT IN (2012, 2016);   -- dois sem venda: curva "—"

-- ─────────────────────────── Solicitantes (código 0 = a própria empresa) ───────────────────────────
CREATE TABLE erp_precificador_solicitante (
  uf     CHAR(2)     NOT NULL,
  codigo INT         NOT NULL,
  nome   VARCHAR(80) NOT NULL,
  PRIMARY KEY (uf, codigo)
) ENGINE=InnoDB;

INSERT INTO erp_precificador_solicitante VALUES
  ('SC',   0, 'OpenDesk'),
  ('SC', 101, 'Televendas SC'),
  ('SC', 102, 'Key Account — Redes'),
  ('SC', 103, 'Representante Carlos M. Duarte'),
  ('SC', 104, 'Representante Juliana P. Rocha'),
  ('SC', 105, 'Trade Marketing'),
  ('SC', 106, 'Compras — Medicamentos'),
  ('SC', 107, 'Licitações e Órgãos Públicos'),
  ('RS',   0, 'OpenDesk'),
  ('RS', 201, 'Televendas RS'),
  ('RS', 202, 'Key Account — Redes'),
  ('RS', 203, 'Representante Marcos T. Lemos'),
  ('RS', 204, 'Representante Patrícia S. Kunz'),
  ('RS', 205, 'Trade Marketing'),
  ('RS', 206, 'Compras — Higiene e Beleza');

-- ─────────────────────────── Clientes (farmácias fictícias, CNPJ com DV válido) ───────────────────────────
CREATE TABLE erp_precificador_cliente (
  uf           CHAR(2)      NOT NULL,
  codigo       INT          NOT NULL,
  cnpj         VARCHAR(18)  NOT NULL,           -- metade mascarado, metade limpo (como a API real)
  razao_social VARCHAR(120) NOT NULL,
  cod_regiao   INT          NOT NULL,
  cidade       VARCHAR(60)  NOT NULL,
  PRIMARY KEY (uf, codigo)
) ENGINE=InnoDB;

INSERT INTO erp_precificador_cliente (uf, codigo, cnpj, razao_social, cod_regiao, cidade) VALUES
  ('SC', 10001, '91.234.000/0001-01', 'FARMÁCIA BEM ESTAR LTDA', 1, 'Florianópolis'),
  ('SC', 10004, '91234037000130', 'DROGARIA VIDA PLENA EIRELI', 2, 'Joinville'),
  ('SC', 10007, '91.234.074/0001-48', 'FARMÁCIA SÃO LUCAS ME', 3, 'Blumenau'),
  ('SC', 10010, '91234111000118', 'DROGARIA BOA SAÚDE S.A.', 4, 'Itajaí'),
  ('SC', 10013, '91.234.148/0002-27', 'FARMA CENTRAL DO BAIRRO LTDA', 1, 'Chapecó'),
  ('SC', 10016, '91234185000154', 'DROGARIA POPULAR DO VALE EIRELI', 2, 'Criciúma'),
  ('SC', 10019, '91.234.222/0001-24', 'FARMÁCIA NOVA ERA ME', 3, 'Lages'),
  ('SC', 10022, '91234259000152', 'FARMÁCIA MAIS VIDA S.A.', 4, 'Brusque'),
  ('SC', 10025, '91.234.296/0001-60', 'DROGARIA PRIMAVERA LTDA', 1, 'Palhoça'),
  ('SC', 10028, '91234333000130', 'FARMÁCIA SOL NASCENTE EIRELI', 2, 'São José'),
  ('SC', 10031, '91.234.370/0001-49', 'DROGARIA DO TRABALHADOR ME', 3, 'Florianópolis'),
  ('SC', 10034, '91234407000139', 'FARMA AVENIDA S.A.', 4, 'Joinville'),
  ('SC', 10037, '91.234.444/0001-47', 'DROGARIA CUIDAR BEM LTDA', 1, 'Blumenau'),
  ('SC', 10040, '91234481000236', 'FARMÁCIA ESTRELA GUIA EIRELI', 2, 'Itajaí'),
  ('SC', 10043, '91.234.518/0001-45', 'FARMÁCIA FAMÍLIA FELIZ ME', 3, 'Chapecó'),
  ('SC', 10046, '91234555000153', 'DROGARIA PONTO DA SAÚDE S.A.', 4, 'Criciúma'),
  ('SC', 10049, '91.234.592/0001-61', 'FARMÁCIA SANTA CLARA LTDA', 1, 'Lages'),
  ('SC', 10052, '91234629000151', 'DROGARIA DOM BOSCO EIRELI', 2, 'Brusque'),
  ('SC', 10055, '91.234.666/0001-60', 'FARMA HORIZONTE ME', 3, 'Palhoça'),
  ('SC', 10058, '91234703000130', 'DROGARIA BOM PASTOR S.A.', 4, 'São José'),
  ('SC', 10061, '91.234.740/0001-48', 'FARMÁCIA VITAL LTDA', 1, 'Florianópolis'),
  ('SC', 10064, '91234777000176', 'FARMÁCIA AURORA EIRELI', 2, 'Joinville'),
  ('SC', 10067, '91.234.814/0002-27', 'DROGARIA REDE CUIDADO ME', 3, 'Blumenau'),
  ('SC', 10070, '91234851000154', 'FARMÁCIA LÍRIO DO CAMPO S.A.', 4, 'Itajaí'),
  ('SC', 10073, '91.234.888/0001-82', 'DROGARIA PRAÇA LTDA', 1, 'Chapecó'),
  ('SC', 10076, '91234925000152', 'FARMA ECONÔMICA EIRELI', 2, 'Criciúma'),
  ('SC', 10079, '91.234.962/0001-60', 'DROGARIA SÃO JOSÉ ME', 3, 'Lages'),
  ('SC', 10082, '91234999000199', 'FARMÁCIA BEM-TE-VI S.A.', 4, 'Brusque'),
  ('SC', 10085, '91.235.036/0001-00', 'FARMÁCIA CRUZ AZUL DO SUL LTDA', 1, 'Palhoça'),
  ('SC', 10088, '91235073000118', 'DROGARIA GIRASSOL EIRELI', 2, 'São José'),
  ('RS', 20001, '95.678.000/0001-51', 'DROGARIA BEM ESTAR LTDA', 11, 'Porto Alegre'),
  ('RS', 20004, '95678037000180', 'FARMA VIDA PLENA EIRELI', 12, 'Caxias do Sul'),
  ('RS', 20007, '95.678.074/0001-98', 'DROGARIA SÃO LUCAS ME', 13, 'Pelotas'),
  ('RS', 20010, '95678111000168', 'FARMÁCIA BOA SAÚDE S.A.', 11, 'Santa Maria'),
  ('RS', 20013, '95.678.148/0002-77', 'FARMÁCIA CENTRAL DO BAIRRO LTDA', 12, 'Passo Fundo'),
  ('RS', 20016, '95678185000102', 'DROGARIA POPULAR DO VALE EIRELI', 13, 'Canoas'),
  ('RS', 20019, '95.678.222/0001-74', 'FARMÁCIA NOVA ERA ME', 11, 'Novo Hamburgo'),
  ('RS', 20022, '95678259000100', 'DROGARIA MAIS VIDA S.A.', 12, 'Santa Cruz do Sul'),
  ('RS', 20025, '95.678.296/0001-00', 'FARMA PRIMAVERA LTDA', 13, 'Erechim'),
  ('RS', 20028, '95678333000180', 'DROGARIA SOL NASCENTE EIRELI', 11, 'Uruguaiana'),
  ('RS', 20031, '95.678.370/0001-99', 'FARMÁCIA DO TRABALHADOR ME', 12, 'Porto Alegre'),
  ('RS', 20034, '95678407000189', 'FARMÁCIA AVENIDA S.A.', 13, 'Caxias do Sul'),
  ('RS', 20037, '95.678.444/0001-97', 'DROGARIA CUIDAR BEM LTDA', 11, 'Pelotas'),
  ('RS', 20040, '95678481000286', 'FARMÁCIA ESTRELA GUIA EIRELI', 12, 'Santa Maria'),
  ('RS', 20043, '95.678.518/0001-95', 'DROGARIA FAMÍLIA FELIZ ME', 13, 'Passo Fundo'),
  ('RS', 20046, '95678555000101', 'FARMA PONTO DA SAÚDE S.A.', 11, 'Canoas'),
  ('RS', 20049, '95.678.592/0001-01', 'DROGARIA SANTA CLARA LTDA', 12, 'Novo Hamburgo'),
  ('RS', 20052, '95678629000100', 'FARMÁCIA DOM BOSCO EIRELI', 13, 'Santa Cruz do Sul'),
  ('RS', 20055, '95.678.666/0001-00', 'FARMÁCIA HORIZONTE ME', 11, 'Erechim'),
  ('RS', 20058, '95678703000180', 'DROGARIA BOM PASTOR S.A.', 12, 'Uruguaiana'),
  ('RS', 20061, '95.678.740/0001-98', 'FARMÁCIA VITAL LTDA', 13, 'Porto Alegre'),
  ('RS', 20064, '95678777000116', 'DROGARIA AURORA EIRELI', 11, 'Caxias do Sul'),
  ('RS', 20067, '95.678.814/0002-77', 'FARMA REDE CUIDADO ME', 12, 'Pelotas'),
  ('RS', 20070, '95678851000102', 'DROGARIA LÍRIO DO CAMPO S.A.', 13, 'Santa Maria'),
  ('RS', 20073, '95.678.888/0001-22', 'FARMÁCIA PRAÇA LTDA', 11, 'Passo Fundo'),
  ('RS', 20076, '95678925000100', 'FARMÁCIA ECONÔMICA EIRELI', 12, 'Canoas'),
  ('RS', 20079, '95.678.962/0001-00', 'DROGARIA SÃO JOSÉ ME', 13, 'Novo Hamburgo'),
  ('RS', 20082, '95678999000139', 'FARMÁCIA BEM-TE-VI S.A.', 11, 'Santa Cruz do Sul'),
  ('RS', 20085, '95.679.036/0001-50', 'DROGARIA CRUZ AZUL DO SUL LTDA', 12, 'Erechim'),
  ('RS', 20088, '95679073000168', 'FARMA GIRASSOL EIRELI', 13, 'Uruguaiana');

-- ─────────────────────────── Contas correntes (verbas) por estado ───────────────────────────
CREATE TABLE erp_precificador_conta_corrente (
  estado CHAR(2)     NOT NULL,
  codigo INT         NOT NULL,
  nome   VARCHAR(80) NOT NULL,
  PRIMARY KEY (estado, codigo)
) ENGINE=InnoDB;

INSERT INTO erp_precificador_conta_corrente VALUES
  ('SC', 301, 'Verba Trade Marketing SC'),
  ('SC', 302, 'Fundo de Rebaixa — Genéricos'),
  ('SC', 303, 'Acordo Comercial Generix'),
  ('SC', 304, 'Acordo Comercial Eurosul'),
  ('SC', 305, 'Verba de Lançamento'),
  ('SC', 306, 'Bonificação Redes Associadas'),
  ('RS', 401, 'Verba Trade Marketing RS'),
  ('RS', 402, 'Fundo de Rebaixa — Genéricos'),
  ('RS', 403, 'Acordo Comercial Neo Química'),
  ('RS', 404, 'Verba de Lançamento'),
  ('RS', 405, 'Bonificação Redes Associadas');


-- ===== relatorios.sql =====
SET NAMES utf8mb4;
-- ============================================================================
-- OpenDesk — demo-erp, módulo RELATÓRIOS (dados sintéticos, nada real).
--
-- Alimenta o hub Relatórios do portal:
--   fabricante (1034) · vw_venda (1036) ........ Vendas por Fabricante
--   estoque_disponivel_quarentena (1048) ....... Estoque Disponível × Quarentena (+ abas SC/RS do Produtos ERP)
--   produtos_quarentena_erp (1062) · zonas_armazem (1063) ... Estoque por Endereço
--   produto_erp (1064) ......................... Produtos Cadastrados
--   produto_farmacia_popular (1040) ............ Cadastro Fiscal - Produto (+ job cadastro-fiscal-alerta)
--
-- Coerência com o seed base: os produtos 1001–1080 de `erp_produtos` entram no cadastro com o mesmo
-- código, nome, custo e estoque disponível; o fabricante do seed é mapeado para um fabricante
-- FICTÍCIO (`erp_relatorios_fabricantes.fabricante_seed`). Os 2001–2060 são novos (perfumaria,
-- alimentos, acessórios, brindes, sem linha), para as categorias e as abas SC × RS terem variedade.
--
-- Datas relativas a CURDATE(): vendas nos últimos ~130 dias (dias úteis), vencimentos à frente e
-- lotes vencidos na quarentena. Idempotente: só derruba/recria as tabelas erp_relatorios_*.
-- ============================================================================

USE demo_erp;

DROP TABLE IF EXISTS erp_relatorios_vendas;
DROP TABLE IF EXISTS erp_relatorios_lotes;
DROP TABLE IF EXISTS erp_relatorios_zonas;
DROP TABLE IF EXISTS erp_relatorios_produtos;
DROP TABLE IF EXISTS erp_relatorios_classes_trib;
DROP TABLE IF EXISTS erp_relatorios_clientes;
DROP TABLE IF EXISTS erp_relatorios_vendedores;
DROP TABLE IF EXISTS erp_relatorios_fabricantes;

-- ─────────────────────────── Fabricantes (consulta 1034) ───────────────────────────
CREATE TABLE erp_relatorios_fabricantes (
  codigo INT PRIMARY KEY,
  fantasia VARCHAR(80) NOT NULL,
  razao_social VARCHAR(120) NOT NULL,
  fabricante_seed VARCHAR(120) NULL,          -- de/para com erp_produtos.fabricante
  UNIQUE KEY uq_fabricante_seed (fabricante_seed)
) ENGINE=InnoDB;

INSERT INTO erp_relatorios_fabricantes (codigo, fantasia, razao_social, fabricante_seed) VALUES
 (101, 'GENERIX',   'LABORATORIO GENERIX FARMACEUTICA LTDA', 'GENERIX'),
 (102, 'MEDIVALE',  'MEDIVALE INDUSTRIA FARMACEUTICA S.A.', 'MEDIVALE'),
 (103, 'EUROSUL',   'EUROSUL LABORATORIOS LTDA',            'EUROSUL'),
 (104, 'NEOVITA',   'NEOVITA QUIMICA FARMACEUTICA LTDA',    'NEOVITA'),
 (105, 'ACQUAPHARMA', 'ACQUAPHARMA LABORATORIOS S.A.',      'ACQUAPHARMA'),
 (106, 'SANTAFARMA', 'SANTAFARMA MEDICAMENTOS LTDA',        'SANTAFARMA'),
 (107, 'GIRASSOL',  'GIRASSOL COSMETICOS LTDA',             NULL),
 (108, 'HORIZONTE', 'HORIZONTE HIGIENE PESSOAL LTDA',       NULL),
 (109, 'IPE NUTRI', 'IPE NUTRICAO E SUPLEMENTOS LTDA',      NULL),
 (110, 'JASMIM',    'JASMIM PRODUTOS INFANTIS LTDA',        NULL),
 (111, 'LAGOA',     'LAGOA ACESSORIOS DE SAUDE LTDA',       NULL),
 (112, 'MARE ORTO', 'MARE ORTOPEDIA LTDA',                  NULL),
 (113, 'NASCENTE',  'NASCENTE DERMOCOSMETICOS LTDA',        NULL),
 (114, 'OASIS',     'OASIS GENERICOS S.A.',                 NULL),
 (115, 'PRAIA',     'PRAIA FARMA LTDA',                     NULL);  -- sem produto: "sem movimento"

-- ─────────────────────────── Classes tributárias ───────────────────────────
CREATE TABLE erp_relatorios_classes_trib (
  cod_clatri VARCHAR(4) PRIMARY KEY,
  des_clatri VARCHAR(60) NOT NULL
) ENGINE=InnoDB;

INSERT INTO erp_relatorios_classes_trib (cod_clatri, des_clatri) VALUES
 ('01', 'TRIBUTADO INTEGRAL'),
 ('10', 'LISTA POSITIVA'),
 ('11', 'LISTA NEGATIVA'),
 ('12', 'LISTA NEUTRA'),
 ('30', 'FCIA POP'),
 ('40', 'ISENTO'),
 ('60', 'SUBSTITUICAO TRIBUTARIA');

-- ─────────────────────────── Cadastro de produtos (consulta 1064) ───────────────────────────
CREATE TABLE erp_relatorios_produtos (
  codigo INT PRIMARY KEY,
  grupo VARCHAR(4) NOT NULL,                  -- MED | PERF | ALIM | ACES | OUTR | SEML (só para gerar os dados)
  descricao VARCHAR(160) NOT NULL,
  des_comercial VARCHAR(120) NULL,
  des_generica VARCHAR(160) NULL,
  principio VARCHAR(120) NULL,
  cod_fabricante INT NOT NULL,
  linha VARCHAR(60) NULL,
  sublinha VARCHAR(60) NULL,
  cod_barra VARCHAR(14) NULL,
  cod_ncm VARCHAR(10) NULL,
  cod_cest VARCHAR(9) NULL,
  unidade_venda VARCHAR(4) NOT NULL,
  caixa_fechada INT NOT NULL,
  qtd_undven INT NOT NULL DEFAULT 1,
  custo_medio DECIMAL(12,4) NOT NULL,
  preco_venda DECIMAL(12,2) NOT NULL,
  pf17 DECIMAL(12,2) NOT NULL DEFAULT 0,      -- preço fábrica com ICMS 17% (0 = sem preço regulado)
  abc_uni CHAR(1) NULL,
  abc_val CHAR(1) NULL,
  controlado TINYINT NOT NULL DEFAULT 0,
  ctrl_preco CHAR(1) NOT NULL DEFAULT 'N',
  tipo CHAR(1) NOT NULL DEFAULT 'A',
  tip_lispis CHAR(1) NULL,
  cod_classif VARCHAR(4) NULL,
  cod_clatri VARCHAR(4) NULL,
  cod_orimer CHAR(1) NULL,                    -- 0 nacional · 1/2 importado · NULL não classificado
  cod_grpprc VARCHAR(4) NULL,
  prc_ref_fpb DECIMAL(12,2) NULL,             -- preço de referência da Farmácia Popular
  KEY ix_fabricante (cod_fabricante)
) ENGINE=InnoDB;

-- (a) Os 80 produtos do seed base, com o fabricante mapeado para o fictício.
INSERT INTO erp_relatorios_produtos
  (codigo, grupo, descricao, des_comercial, des_generica, principio, cod_fabricante, linha, sublinha,
   cod_ncm, cod_cest, unidade_venda, caixa_fechada, qtd_undven, custo_medio, preco_venda, pf17,
   abc_uni, abc_val, controlado, ctrl_preco, tipo, tip_lispis, cod_classif, cod_clatri, cod_orimer,
   cod_grpprc, prc_ref_fpb)
SELECT
  p.codigo,
  'MED',
  p.nome,
  CONCAT(SUBSTRING_INDEX(p.nome, ' ', 1), ' ', f.fantasia),
  CONCAT(SUBSTRING_INDEX(p.nome, ' ', 1), ' ', SUBSTRING_INDEX(p.nome, ' ', -1)),
  SUBSTRING_INDEX(p.nome, ' ', 1),
  f.codigo,
  IF(p.categoria = 'Medicamentos', 'MEDICAMENTOS GRP 60', 'MEDICAMENTOS GRP 62'),
  IF(p.categoria = 'Medicamentos', ELT(1 + MOD(p.codigo, 3), 'GENERICO', 'SIMILAR', 'REFERENCIA'), 'MIP'),
  IF(MOD(p.codigo, 19) = 0, NULL, '30049099'),                       -- alguns sem NCM (cadastro incompleto)
  IF(MOD(p.codigo, 13) = 0, NULL, '1300100'),                        -- alguns sem CEST
  'CX',
  ELT(1 + MOD(p.codigo, 4), 12, 24, 30, 50),
  1,
  p.custo_medio_liquido,
  ROUND(p.preco_politica, 2),
  ROUND(p.preco_politica * 1.08, 2),
  ELT(1 + MOD(p.codigo, 5), 'A', 'B', 'B', 'C', 'C'),
  ELT(1 + MOD(p.codigo * 3, 5), 'A', 'A', 'B', 'C', 'C'),
  IF(SUBSTRING_INDEX(p.nome, ' ', 1) IN ('AMOXICILINA', 'AZITROMICINA'), 1, 0),
  'S',
  'A',
  ELT(1 + MOD(p.codigo, 3), 'P', 'N', 'U'),
  '01',
  IF(SUBSTRING_INDEX(p.nome, ' ', 1) IN ('LOSARTANA', 'METFORMINA'), '30',
     ELT(1 + MOD(p.codigo, 3), '10', '11', '12')),
  CASE WHEN MOD(p.codigo, 17) = 0 THEN NULL WHEN MOD(p.codigo, 9) = 0 THEN '2' ELSE '0' END,
  IF(p.categoria = 'Medicamentos', '60', '62'),
  -- FCIA POP: uns com preço de referência, outros com 0 ou nulo (os que o alerta aponta).
  IF(SUBSTRING_INDEX(p.nome, ' ', 1) IN ('LOSARTANA', 'METFORMINA'),
     CASE WHEN MOD(p.codigo, 3) = 0 THEN NULL
          WHEN MOD(p.codigo, 4) = 0 THEN 0
          ELSE ROUND(p.preco_politica * 0.9, 2) END,
     NULL)
FROM erp_produtos p
JOIN erp_relatorios_fabricantes f ON f.fabricante_seed = p.fabricante;

-- (b) 60 produtos novos (2001–2060).
INSERT INTO erp_relatorios_produtos
  (codigo, grupo, descricao, des_comercial, des_generica, principio, cod_fabricante, linha, sublinha,
   cod_ncm, cod_cest, unidade_venda, caixa_fechada, qtd_undven, custo_medio, preco_venda, pf17,
   abc_uni, abc_val, controlado, ctrl_preco, tipo, tip_lispis, cod_classif, cod_clatri, cod_orimer,
   cod_grpprc, prc_ref_fpb)
WITH novos (n, nome, grupo, fab, custo, linha_outros) AS (
  SELECT  1, 'CAPTOPRIL 25MG 30CPR',            'MED',  114,   3.10, NULL UNION ALL
  SELECT  2, 'ENALAPRIL 10MG 30CPR',            'MED',  114,   4.20, NULL UNION ALL
  SELECT  3, 'HIDROCLOROTIAZIDA 25MG 30CPR',    'MED',  114,   2.80, NULL UNION ALL
  SELECT  4, 'GLIBENCLAMIDA 5MG 30CPR',         'MED',  114,   3.40, NULL UNION ALL
  SELECT  5, 'PROPRANOLOL 40MG 30CPR',          'MED',  114,   3.90, NULL UNION ALL
  SELECT  6, 'SINVASTATINA 20MG 30CPR',         'MED',  114,   6.70, NULL UNION ALL
  SELECT  7, 'ATENOLOL 25MG 30CPR',             'MED',  103,   5.10, NULL UNION ALL
  SELECT  8, 'LORATADINA 10MG 12CPR',           'MED',  105,   7.80, NULL UNION ALL
  SELECT  9, 'SALBUTAMOL SPRAY 100MCG',         'MED',  106,  14.90, NULL UNION ALL
  SELECT 10, 'CETOCONAZOL CREME 30G',           'MED',  104,   9.60, NULL UNION ALL
  SELECT 11, 'PREDNISONA 20MG 10CPR',           'MED',  101,   5.50, NULL UNION ALL
  SELECT 12, 'CLONAZEPAM 2MG 30CPR',            'MED',  102,   8.30, NULL UNION ALL
  SELECT 13, 'SERTRALINA 50MG 30CPR',           'MED',  103,  18.40, NULL UNION ALL
  SELECT 14, 'INSULINA NPH 100UI 10ML',         'MED',  106,  38.00, NULL UNION ALL
  SELECT 15, 'SHAMPOO NEUTRO 300ML',            'PERF', 108,   8.90, NULL UNION ALL
  SELECT 16, 'SABONETE GLICERINA 90G',          'PERF', 108,   2.10, NULL UNION ALL
  SELECT 17, 'PROTETOR SOLAR FPS50 120ML',      'PERF', 113,  32.50, NULL UNION ALL
  SELECT 18, 'HIDRATANTE CORPORAL 200ML',       'PERF', 107,  15.80, NULL UNION ALL
  SELECT 19, 'CREME DENTAL 90G',                'PERF', 108,   3.60, NULL UNION ALL
  SELECT 20, 'DESODORANTE ROLL-ON 50ML',        'PERF', 107,   9.40, NULL UNION ALL
  SELECT 21, 'ENXAGUANTE BUCAL 500ML',          'PERF', 108,  12.70, NULL UNION ALL
  SELECT 22, 'AGUA MICELAR 200ML',              'PERF', 113,  24.90, NULL UNION ALL
  SELECT 23, 'SERUM VITAMINA C 30ML',           'PERF', 113,  48.00, NULL UNION ALL
  SELECT 24, 'CONDICIONADOR 300ML',             'PERF', 107,   9.20, NULL UNION ALL
  SELECT 25, 'LENCO UMEDECIDO 50UN',            'PERF', 110,   7.30, NULL UNION ALL
  SELECT 26, 'FRALDA INFANTIL M 30UN',          'PERF', 110,  36.50, NULL UNION ALL
  SELECT 27, 'ABSORVENTE NOTURNO 8UN',          'PERF', 108,   5.90, NULL UNION ALL
  SELECT 28, 'REPELENTE LOCAO 100ML',           'PERF', 107,  18.60, NULL UNION ALL
  SELECT 29, 'ALCOOL GEL 70 500ML',             'PERF', 108,   7.90, NULL UNION ALL
  SELECT 30, 'ESFOLIANTE FACIAL 100G',          'PERF', 113,  21.40, NULL UNION ALL
  SELECT 31, 'SUPLEMENTO VITAMINICO 60CPS',     'ALIM', 109,  22.00, NULL UNION ALL
  SELECT 32, 'LEITE EM PO INFANTIL 800G',       'ALIM', 110,  41.90, NULL UNION ALL
  SELECT 33, 'BARRA PROTEICA 45G',              'ALIM', 109,   4.80, NULL UNION ALL
  SELECT 34, 'CHA DE CAMOMILA 15 SACHES',       'ALIM', 109,   3.70, NULL UNION ALL
  SELECT 35, 'ADOCANTE LIQUIDO 100ML',          'ALIM', 109,   5.60, NULL UNION ALL
  SELECT 36, 'COMPOSTO LACTEO 400G',            'ALIM', 110,  19.90, NULL UNION ALL
  SELECT 37, 'WHEY PROTEIN 900G',               'ALIM', 109,  89.00, NULL UNION ALL
  SELECT 38, 'OMEGA 3 120CPS',                  'ALIM', 109,  34.50, NULL UNION ALL
  SELECT 39, 'COLAGENO HIDROLISADO 300G',       'ALIM', 109,  45.00, NULL UNION ALL
  SELECT 40, 'GELEIA REAL 30CPS',               'ALIM', 109,  27.80, NULL UNION ALL
  SELECT 41, 'PAPINHA DE FRUTAS 120G',          'ALIM', 110,   4.30, NULL UNION ALL
  SELECT 42, 'POLIVITAMINICO INFANTIL GOTAS',   'ALIM', 110,  16.40, NULL UNION ALL
  SELECT 43, 'TERMOMETRO DIGITAL',              'ACES', 111,  14.50, NULL UNION ALL
  SELECT 44, 'MAMADEIRA 240ML',                 'ACES', 110,  17.90, NULL UNION ALL
  SELECT 45, 'CHUPETA SILICONE',                'ACES', 110,   9.80, NULL UNION ALL
  SELECT 46, 'SERINGA 5ML COM AGULHA',          'ACES', 111,   0.65, NULL UNION ALL
  SELECT 47, 'CURATIVO ADESIVO 10UN',           'ACES', 111,   3.20, NULL UNION ALL
  SELECT 48, 'MEIA DE COMPRESSAO M',            'ACES', 112,  58.00, NULL UNION ALL
  SELECT 49, 'INALADOR PORTATIL',               'ACES', 111, 129.00, NULL UNION ALL
  SELECT 50, 'MUNHEQUEIRA ELASTICA',            'ACES', 112,  22.00, NULL UNION ALL
  SELECT 51, 'MEDIDOR DE PRESSAO DIGITAL',      'ACES', 111,  98.00, NULL UNION ALL
  SELECT 52, 'TIRAS GLICEMIA 50UN',             'ACES', 111,  42.00, NULL UNION ALL
  SELECT 53, 'AMOSTRA HIDRATANTE 30ML',         'OUTR', 107,   0.80, 'AMOSTRA' UNION ALL
  SELECT 54, 'BRINDE NECESSAIRE',               'OUTR', 107,   6.00, 'BRINDE' UNION ALL
  SELECT 55, 'AMOSTRA PROTETOR SOLAR 15ML',     'OUTR', 113,   1.10, 'AMOSTRA' UNION ALL
  SELECT 56, 'SACOLA PERSONALIZADA',            'OUTR', 108,   0.90, 'USO E CONSUMO' UNION ALL
  SELECT 57, 'GEL CONDUTOR 100G',               'SEML', 111,   6.40, NULL UNION ALL
  SELECT 58, 'KIT PRIMEIROS SOCORROS',          'SEML', 111,  35.00, NULL UNION ALL
  SELECT 59, 'VITAMINA D3 2000UI 30CPS',        'SEML', 109,  12.00, NULL UNION ALL
  SELECT 60, 'SORO FISIOLOGICO 500ML',          'SEML', 104,   4.50, NULL
)
SELECT
  2000 + n.n,
  n.grupo,
  n.nome,
  CONCAT(SUBSTRING_INDEX(n.nome, ' ', 1), ' ', f.fantasia),
  n.nome,
  IF(n.grupo = 'MED', SUBSTRING_INDEX(n.nome, ' ', 1), NULL),
  n.fab,
  CASE n.grupo
    WHEN 'MED'  THEN 'MEDICAMENTOS GRP 60'
    WHEN 'PERF' THEN 'PERFUMARIA GRP 28'
    WHEN 'ALIM' THEN 'ALIMENTO GRP 63'
    WHEN 'ACES' THEN 'ACESSORIOS GRP 30'
    WHEN 'OUTR' THEN n.linha_outros
    ELSE NULL END,                                                    -- SEML = sem linha
  CASE n.grupo
    WHEN 'MED'  THEN IF(n.n <= 7, 'GENERICO', 'REFERENCIA')
    WHEN 'PERF' THEN IF(n.fab = 113, 'DERMOCOSMETICO', 'HIGIENE')
    WHEN 'ALIM' THEN IF(n.fab = 110, 'INFANTIL', 'SUPLEMENTO')
    WHEN 'ACES' THEN IF(n.fab = 112, 'ORTOPEDIA', 'CUIDADOS')
    ELSE NULL END,
  CASE n.grupo
    WHEN 'MED'  THEN '30049099'
    WHEN 'PERF' THEN '33049990'
    WHEN 'ALIM' THEN '21069090'
    WHEN 'ACES' THEN '90189099'
    WHEN 'OUTR' THEN '49119900'
    ELSE NULL END,
  CASE n.grupo
    WHEN 'MED'  THEN IF(n.n = 9, NULL, '1300100')
    WHEN 'PERF' THEN '2003800'
    WHEN 'ACES' THEN '1300200'
    ELSE NULL END,
  IF(n.grupo = 'MED', 'CX', 'UN'),
  ELT(1 + MOD(n.n, 3), 12, 24, 48),
  1,
  n.custo,
  ROUND(n.custo * IF(n.grupo = 'MED', 1.42, 1.55), 2),
  IF(n.grupo = 'MED', ROUND(n.custo * 1.42 * 1.08, 2), 0),
  ELT(1 + MOD(n.n, 4), 'A', 'B', 'C', 'C'),
  ELT(1 + MOD(n.n * 7, 4), 'A', 'B', 'B', 'C'),
  IF(n.n IN (12, 13), 1, 0),
  IF(n.grupo = 'MED', 'S', 'N'),
  'A',
  IF(n.grupo = 'MED', ELT(1 + MOD(n.n, 3), 'P', 'N', 'U'), NULL),
  IF(n.grupo = 'SEML', NULL, '01'),
  CASE
    WHEN n.grupo = 'MED' AND (n.n <= 6 OR n.n = 14) THEN '30'
    WHEN n.grupo = 'MED' AND n.n IN (12, 13) THEN '10'
    WHEN n.grupo = 'MED' THEN '11'
    WHEN n.grupo = 'PERF' THEN '60'
    WHEN n.grupo IN ('ALIM', 'ACES') THEN '01'
    WHEN n.grupo = 'OUTR' THEN '40'
    ELSE NULL END,
  CASE WHEN n.grupo = 'SEML' THEN NULL WHEN n.n IN (17, 22, 23, 37) THEN '1' ELSE '0' END,
  CASE n.grupo WHEN 'MED' THEN '60' WHEN 'PERF' THEN '28' WHEN 'ALIM' THEN '63' WHEN 'ACES' THEN '30' ELSE NULL END,
  CASE n.n WHEN 1 THEN 5.20 WHEN 2 THEN NULL WHEN 3 THEN 0 WHEN 4 THEN 4.90
           WHEN 5 THEN NULL WHEN 6 THEN 9.80 WHEN 14 THEN 0 ELSE NULL END
FROM novos n
JOIN erp_relatorios_fabricantes f ON f.codigo = n.fab;

-- EAN-13 sintético na faixa de circulação restrita (prefixo 200), com dígito verificador válido.
UPDATE erp_relatorios_produtos SET cod_barra = CONCAT('200', LPAD(codigo, 9, '0'));
UPDATE erp_relatorios_produtos SET cod_barra = CONCAT(cod_barra, MOD(10 - MOD(
    SUBSTRING(cod_barra, 1, 1) + SUBSTRING(cod_barra, 3, 1) + SUBSTRING(cod_barra, 5, 1)
  + SUBSTRING(cod_barra, 7, 1) + SUBSTRING(cod_barra, 9, 1) + SUBSTRING(cod_barra, 11, 1)
  + 3 * (SUBSTRING(cod_barra, 2, 1) + SUBSTRING(cod_barra, 4, 1) + SUBSTRING(cod_barra, 6, 1)
       + SUBSTRING(cod_barra, 8, 1) + SUBSTRING(cod_barra, 10, 1) + SUBSTRING(cod_barra, 12, 1)), 10), 10));
-- Cadastro em andamento: sem EAN.
UPDATE erp_relatorios_produtos SET cod_barra = NULL WHERE codigo IN (2057, 2058);

-- ─────────────────────────── Zonas do armazém (consulta 1063) ───────────────────────────
CREATE TABLE erp_relatorios_zonas (
  cod_estabe INT NOT NULL,                    -- 1 = SC, 2 = RS, 0 = administrativo
  cod_zon INT NOT NULL,
  des_zon VARCHAR(60) NOT NULL,
  num_rua_ini INT NULL,
  num_rua_fim INT NULL,
  cod_dep INT NOT NULL DEFAULT 1,
  quarentena TINYINT NOT NULL DEFAULT 0,      -- saldo aqui = quarentena na 1048
  PRIMARY KEY (cod_estabe, cod_zon)
) ENGINE=InnoDB;

INSERT INTO erp_relatorios_zonas (cod_estabe, cod_zon, des_zon, num_rua_ini, num_rua_fim, cod_dep, quarentena) VALUES
 (1,  1, 'PICKING MEDICAMENTOS',     1,  6, 1, 0),
 (1,  2, 'PULMAO',                   7, 12, 1, 0),
 (1,  3, 'PERFUMARIA E HIGIENE',    13, 15, 1, 0),
 (1,  4, 'ALIMENTOS E ACESSORIOS',  16, 18, 1, 0),
 (1,  5, 'CONTROLADOS',             20, 20, 1, 0),
 (1, 42, 'AVARIA IDENTF CLIENT',    42, 42, 9, 1),
 (1, 43, 'QUARENTENA VENCIDOS',     43, 43, 9, 1),
 (1, 44, 'RECOLHIMENTO SANITARIO',  44, 44, 9, 1),
 (1, 45, 'DEVOLUCAO EM ANALISE',    45, 45, 9, 1),
 (2,  1, 'PICKING GERAL',            1,  8, 1, 0),
 (2,  2, 'PULMAO',                   9, 14, 1, 0),
 (2,  5, 'CONTROLADOS',             15, 15, 1, 0),
 (2, 42, 'AVARIA IDENTF CLIENT',    42, 42, 9, 1),
 (2, 43, 'QUARENTENA VENCIDOS',     43, 43, 9, 1),
 (2, 46, 'BLOQUEIO FISCAL',         46, 46, 9, 1),
 (0,  1, 'ADMINISTRATIVO',        NULL, NULL, 0, 0),
 (0, 99, 'TRANSITO ENTRE FILIAIS', 99, 99, 0, 0);

-- ─────────────────────────── Lotes por endereço (consultas 1062 e 1048) ───────────────────────────
CREATE TABLE erp_relatorios_lotes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  cod_estabe INT NOT NULL,
  cod_produto INT NOT NULL,
  cod_lote VARCHAR(30) NOT NULL,
  dat_vencim DATE NULL,
  cod_zon INT NOT NULL,
  loc_fis VARCHAR(20) NOT NULL,
  qtd_saldo INT NOT NULL,
  KEY ix_zona (cod_estabe, cod_zon),
  KEY ix_produto (cod_produto)
) ENGINE=InnoDB;

-- Disponível dos 80 produtos do seed = o mesmo `qtd_estoque` (até 120 no picking, o resto no pulmão).
INSERT INTO erp_relatorios_lotes (cod_estabe, cod_produto, cod_lote, dat_vencim, cod_zon, loc_fis, qtd_saldo)
SELECT e.cod_estabe, e.codigo, e.lote, e.validade_lote, x.zona,
       CONCAT(LPAD(z.num_rua_ini + MOD(e.codigo, z.num_rua_fim - z.num_rua_ini + 1), 2, '0'), '.',
              LPAD(1 + MOD(e.codigo * 7, 40), 3, '0'), '.', LPAD(1 + MOD(e.codigo, 4), 2, '0')),
       x.qtd
FROM (
  SELECT e1.codigo, IF(p.controlado = 1, 5, 1) AS zona, LEAST(e1.qtd_estoque, 120) AS qtd
  FROM erp_produtos e1 JOIN erp_relatorios_produtos p ON p.codigo = e1.codigo
  WHERE e1.qtd_estoque > 0
  UNION ALL
  SELECT e2.codigo, 2, e2.qtd_estoque - 120
  FROM erp_produtos e2 JOIN erp_relatorios_produtos p2 ON p2.codigo = e2.codigo
  WHERE e2.qtd_estoque > 120
) x
JOIN erp_produtos e ON e.codigo = x.codigo
JOIN erp_relatorios_zonas z ON z.cod_estabe = e.cod_estabe AND z.cod_zon = x.zona;

-- Disponível dos produtos novos: uns só em SC, uns só no RS, uns nos dois, uns em nenhum.
INSERT INTO erp_relatorios_lotes (cod_estabe, cod_produto, cod_lote, dat_vencim, cod_zon, loc_fis, qtd_saldo)
SELECT s.estab, p.codigo,
       CONCAT('N', s.estab, LPAD(p.codigo - 2000, 3, '0'), 'A'),
       DATE_ADD(CURDATE(), INTERVAL 0 + (90 + MOD(p.codigo * 29, 600)) DAY),
       z.cod_zon,
       CONCAT(LPAD(z.num_rua_ini + MOD(p.codigo, z.num_rua_fim - z.num_rua_ini + 1), 2, '0'), '.',
              LPAD(1 + MOD(p.codigo * 7, 40), 3, '0'), '.', LPAD(1 + MOD(p.codigo, 4), 2, '0')),
       20 + MOD(p.codigo * 37, 300)
FROM erp_relatorios_produtos p
JOIN (SELECT 1 AS estab UNION ALL SELECT 2) s
JOIN erp_relatorios_zonas z
  ON z.cod_estabe = s.estab
 AND z.cod_zon = CASE
       WHEN p.controlado = 1 THEN 5
       WHEN s.estab = 2 THEN 1
       WHEN p.grupo = 'MED' THEN 1
       WHEN p.grupo = 'PERF' THEN 3
       ELSE 4 END
WHERE p.codigo > 2000
  AND MOD(p.codigo - 2000, 11) <> 0
  AND ((s.estab = 1 AND MOD(p.codigo - 2000, 3) <> 2) OR (s.estab = 2 AND MOD(p.codigo - 2000, 3) <> 1));

-- Quarentena: ~1 em 5 produtos com estoque ganha um lote numa zona de quarentena do seu estado.
INSERT INTO erp_relatorios_lotes (cod_estabe, cod_produto, cod_lote, dat_vencim, cod_zon, loc_fis, qtd_saldo)
SELECT d.cod_estabe, d.cod_produto,
       IF(d.zona = 43, CONCAT('V', d.cod_produto, 'X'), d.lote),
       IF(d.zona = 43, DATE_SUB(CURDATE(), INTERVAL 0 + (5 + MOD(d.cod_produto, 60)) DAY), d.venc),
       d.zona,
       CONCAT(d.zona, '.', LPAD(1 + MOD(d.cod_produto * 3, 20), 3, '0'), '.01'),
       2 + MOD(d.cod_produto * 13, 40)
FROM (
  SELECT g.*,
         IF(g.cod_estabe = 1,
            ELT(1 + MOD(g.cod_produto, 4), 42, 43, 44, 45),
            ELT(1 + MOD(g.cod_produto, 3), 42, 43, 46)) AS zona
  FROM (
    SELECT cod_estabe, cod_produto, MIN(cod_lote) AS lote, MIN(dat_vencim) AS venc
    FROM erp_relatorios_lotes
    GROUP BY cod_estabe, cod_produto
  ) g
) d
WHERE MOD(d.cod_produto * 7 + d.cod_estabe, 5) = 0;

-- Segundo lote em avaria para alguns, e estoque SÓ em quarentena para dois produtos zerados no seed.
INSERT INTO erp_relatorios_lotes (cod_estabe, cod_produto, cod_lote, dat_vencim, cod_zon, loc_fis, qtd_saldo)
SELECT l.cod_estabe, l.cod_produto, CONCAT(l.cod_lote, 'B'), l.dat_vencim, 42,
       CONCAT('42.', LPAD(21 + MOD(l.cod_produto, 20), 3, '0'), '.02'), 1 + MOD(l.cod_produto, 9)
FROM erp_relatorios_lotes l
JOIN erp_relatorios_zonas z ON z.cod_estabe = l.cod_estabe AND z.cod_zon = l.cod_zon AND z.quarentena = 0
WHERE MOD(l.cod_produto, 11) = 0 AND l.cod_zon IN (1, 3, 4);

INSERT INTO erp_relatorios_lotes (cod_estabe, cod_produto, cod_lote, dat_vencim, cod_zon, loc_fis, qtd_saldo) VALUES
 (1, 1007, 'V1007X', DATE_SUB(CURDATE(), INTERVAL 12 DAY), 43, '43.004.01', 36),
 (2, 1056, 'V1056X', DATE_SUB(CURDATE(), INTERVAL 30 DAY), 43, '43.011.01', 18);

-- ─────────────────────────── Clientes e vendedores (consulta 1036) ───────────────────────────
CREATE TABLE erp_relatorios_vendedores (
  cod_vendedor INT PRIMARY KEY,
  nome VARCHAR(80) NOT NULL,
  estado CHAR(2) NOT NULL
) ENGINE=InnoDB;

INSERT INTO erp_relatorios_vendedores (cod_vendedor, nome, estado) VALUES
 (11, 'ANA BEATRIZ MOURA',   'SC'),
 (12, 'CARLOS EDUARDO LIMA', 'SC'),
 (13, 'FERNANDA ROCHA',      'SC'),
 (14, 'GUSTAVO PEREIRA',     'SC'),
 (21, 'JULIANA SANTOS',      'RS'),
 (22, 'MARCOS VIEIRA',       'RS'),
 (23, 'PATRICIA ALVES',      'RS'),
 (24, 'RAFAEL COSTA',        'RS');

CREATE TABLE erp_relatorios_clientes (
  cod_cliente INT PRIMARY KEY,
  razao_social VARCHAR(120) NOT NULL,
  cnpj VARCHAR(14) NOT NULL,
  cidade VARCHAR(60) NOT NULL,
  estado CHAR(2) NOT NULL,
  cod_vendedor INT NOT NULL,
  UNIQUE KEY uq_cnpj (cnpj)
) ENGINE=InnoDB;

-- CNPJs fictícios: raiz começando por 9, DV válido.
INSERT INTO erp_relatorios_clientes (cod_cliente, razao_social, cnpj, cidade, estado, cod_vendedor) VALUES
 (5001, 'FARMACIA BEM ESTAR LTDA',          '91234567000188', 'FLORIANOPOLIS',      'SC', 11),
 (5002, 'DROGARIA VIDA PLENA LTDA',         '91274924000131', 'JOINVILLE',          'SC', 12),
 (5003, 'DROGARIA ALIANCA SAUDE LTDA',      '91315281000127', 'BLUMENAU',           'SC', 13),
 (5004, 'FARMACIA RECANTO VERDE LTDA',      '91355638000109', 'CRICIUMA',           'SC', 14),
 (5005, 'DROGARIA PONTE NOVA LTDA',         '91395995000192', 'CHAPECO',            'SC', 11),
 (5006, 'FARMACIA MAR AZUL LTDA',           '91436352000140', 'ITAJAI',             'SC', 12),
 (5007, 'DROGARIA SERRA CLARA LTDA',        '91476709000113', 'LAGES',              'SC', 13),
 (5008, 'FARMACIA BOA FORMA LTDA',          '91517066000109', 'TUBARAO',            'SC', 14),
 (5009, 'DROGARIA CUIDAR MAIS LTDA',        '91557423000162', 'PALHOCA',            'SC', 11),
 (5010, 'FARMACIA FLOR DE LIS LTDA',        '91597780000154', 'SAO JOSE',           'SC', 12),
 (5011, 'DROGARIA SOL NASCENTE LTDA',       '91638137000121', 'BALNEARIO CAMBORIU', 'SC', 13),
 (5012, 'FARMACIA VILA ESPERANCA LTDA',     '91678494000113', 'BRUSQUE',            'SC', 14),
 (5013, 'DROGARIA ILHA SAUDAVEL LTDA',      '91718851000120', 'FLORIANOPOLIS',      'SC', 11),
 (6001, 'FARMACIA PAMPA SAUDE LTDA',        '91759208000144', 'PORTO ALEGRE',       'RS', 21),
 (6002, 'DROGARIA GAUCHA VIDA LTDA',        '91799565000136', 'CAXIAS DO SUL',      'RS', 22),
 (6003, 'FARMACIA LAGOA DOS PATOS LTDA',    '91839922000142', 'PELOTAS',            'RS', 23),
 (6004, 'DROGARIA CORACAO DO SUL LTDA',     '91880279000109', 'SANTA MARIA',        'RS', 24),
 (6005, 'FARMACIA PLANALTO MEDIO LTDA',     '91920636000107', 'PASSO FUNDO',        'RS', 21),
 (6006, 'DROGARIA RIO DOS SINOS LTDA',      '91960993000107', 'CANOAS',             'RS', 22),
 (6007, 'FARMACIA SERRA DOS VINHEDOS LTDA', '92001350000190', 'BENTO GONCALVES',    'RS', 23),
 (6008, 'DROGARIA FRONTEIRA OESTE LTDA',    '92041707000164', 'SANTA ROSA',         'RS', 24),
 (6009, 'FARMACIA CAMPO BOM DO SUL LTDA',   '92082064000105', 'NOVO HAMBURGO',      'RS', 21);

-- ─────────────────────────── Vendas linha a linha (consulta 1036) ───────────────────────────
CREATE TABLE erp_relatorios_vendas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  cod_estabe INT NOT NULL,
  cod_pedido INT NULL,
  num_nota INT NOT NULL,
  ser_nota VARCHAR(3) NOT NULL,
  tipo VARCHAR(20) NOT NULL,                  -- 'Venda' | 'Devolucao' | 'Bonificacao'
  dat_emissao DATE NOT NULL,
  cod_cliente INT NOT NULL,
  cod_vendedor INT NOT NULL,
  cod_produto INT NOT NULL,
  cod_lote VARCHAR(30) NULL,
  qtd INT NOT NULL,
  valor_liquido DECIMAL(14,2) NOT NULL,
  KEY ix_estab_data (cod_estabe, dat_emissao),
  KEY ix_produto (cod_produto)
) ENGINE=InnoDB;

-- Dias úteis dos últimos 130 dias (hoje incluído), 3–5 pedidos por dia, 1–3 itens por pedido.
-- Só produto com estoque disponível no estabelecimento do cliente.
INSERT INTO erp_relatorios_vendas
  (cod_estabe, cod_pedido, num_nota, ser_nota, tipo, dat_emissao, cod_cliente, cod_vendedor,
   cod_produto, cod_lote, qtd, valor_liquido)
WITH RECURSIVE
  dias (k) AS (SELECT 0 UNION ALL SELECT k + 1 FROM dias WHERE k < 129),
  peds (p) AS (SELECT 1 UNION ALL SELECT p + 1 FROM peds WHERE p < 5),
  itens (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM itens WHERE i < 3),
  cli AS (
    SELECT c.*, ROW_NUMBER() OVER (PARTITION BY c.estado ORDER BY c.cod_cliente) AS rn,
           COUNT(*) OVER (PARTITION BY c.estado) AS qt
    FROM erp_relatorios_clientes c
  ),
  prod AS (
    SELECT d.cod_estabe, d.cod_produto, d.lote,
           ROW_NUMBER() OVER (PARTITION BY d.cod_estabe ORDER BY d.cod_produto) AS rn,
           COUNT(*) OVER (PARTITION BY d.cod_estabe) AS qt
    FROM (
      SELECT l.cod_estabe, l.cod_produto, MIN(l.cod_lote) AS lote
      FROM erp_relatorios_lotes l
      JOIN erp_relatorios_zonas z ON z.cod_estabe = l.cod_estabe AND z.cod_zon = l.cod_zon AND z.quarentena = 0
      GROUP BY l.cod_estabe, l.cod_produto
    ) d
  ),
  base AS (
    SELECT DATE_SUB(CURDATE(), INTERVAL d.k DAY) AS dia, d.k, pe.p, it.i,
           IF(MOD(d.k + pe.p, 5) < 3, 1, 2) AS estab,
           CASE WHEN MOD(d.k * 5 + pe.p, 19) = 0 THEN 'Devolucao'
                WHEN MOD(d.k * 3 + pe.p * 7, 23) = 0 THEN 'Bonificacao'
                ELSE 'Venda' END AS tipo
    FROM dias d
    CROSS JOIN peds pe
    CROSS JOIN itens it
    WHERE DAYOFWEEK(DATE_SUB(CURDATE(), INTERVAL d.k DAY)) NOT IN (1, 7)
      AND pe.p <= 3 + MOD(d.k, 3)
      AND it.i <= 1 + MOD(d.k * 3 + pe.p, 3)
  )
SELECT
  b.estab,
  700000 + b.k * 10 + b.p,
  300000 + (129 - b.k) * 10 + b.p,
  CAST(b.estab AS CHAR),
  b.tipo,
  b.dia,
  c.cod_cliente,
  c.cod_vendedor,
  pr.cod_produto,
  pr.lote,
  IF(b.tipo = 'Bonificacao', 1 + MOD(b.k + b.i, 6), 1 + MOD(b.k * 13 + b.p * 7 + b.i * 5, 24)),
  ROUND(IF(b.tipo = 'Bonificacao', 1 + MOD(b.k + b.i, 6), 1 + MOD(b.k * 13 + b.p * 7 + b.i * 5, 24))
        * p.preco_venda * (1 - MOD(b.k + b.i, 4) * 0.03), 2)
FROM base b
JOIN cli c ON c.estado = IF(b.estab = 1, 'SC', 'RS') AND c.rn = 1 + MOD(b.k * 7 + b.p * 3, c.qt)
JOIN prod pr ON pr.cod_estabe = b.estab AND pr.rn = 1 + MOD(b.k * 11 + b.p * 17 + b.i * 29, pr.qt)
JOIN erp_relatorios_produtos p ON p.codigo = pr.cod_produto;
