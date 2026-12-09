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
