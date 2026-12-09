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
