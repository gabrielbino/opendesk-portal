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
