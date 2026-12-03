-- PostgreSQL / pgvector production repository schema.
-- The zero-dependency demo uses data/research.json, but both repositories
-- expose the same document/fact concepts.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS research_documents (
  id TEXT PRIMARY KEY,
  company_name TEXT NOT NULL,
  stock_code TEXT,
  fiscal_year INTEGER,
  title TEXT NOT NULL,
  source TEXT,
  source_url TEXT,
  content TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  parser TEXT,
  parse_status TEXT,
  segments JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (content_hash)
);

CREATE TABLE IF NOT EXISTS research_chunks (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES research_documents(id) ON DELETE CASCADE,
  chunk_text TEXT NOT NULL,
  section_path TEXT,
  page_number INTEGER,
  embedding vector(1536),
  search_text TSVECTOR GENERATED ALWAYS AS (to_tsvector('simple', chunk_text)) STORED
);

CREATE INDEX IF NOT EXISTS research_chunks_embedding_hnsw
  ON research_chunks USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS research_chunks_search_text
  ON research_chunks USING gin (search_text);

CREATE TABLE IF NOT EXISTS financial_facts (
  fact_id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES research_documents(id) ON DELETE CASCADE,
  company_name TEXT NOT NULL,
  stock_code TEXT,
  fiscal_year INTEGER,
  metric TEXT NOT NULL,
  display_name TEXT NOT NULL,
  value NUMERIC NOT NULL,
  unit TEXT NOT NULL,
  value_type TEXT NOT NULL,
  formula TEXT,
  input_fact_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  source_page INTEGER,
  source_section TEXT,
  confidence NUMERIC,
  verification_status TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (document_id, metric, fiscal_year)
);

CREATE INDEX IF NOT EXISTS financial_facts_company_year
  ON financial_facts (company_name, stock_code, fiscal_year);

-- Product comparison data is deliberately isolated from financial facts.
CREATE TABLE IF NOT EXISTS product_comparison_runs (
  run_id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  query_generation INTEGER NOT NULL,
  category_group TEXT,
  filters JSONB NOT NULL DEFAULT '{}'::jsonb,
  fallback_mode TEXT NOT NULL CHECK (fallback_mode IN ('strict', 'allow_alternative')),
  score_version TEXT,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS product_offers (
  offer_id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES product_comparison_runs(run_id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  category_group TEXT,
  title TEXT NOT NULL,
  brand TEXT,
  model TEXT,
  price NUMERIC,
  listed_price NUMERIC,
  price_type TEXT,
  specs JSONB NOT NULL DEFAULT '{}'::jsonb,
  conflict_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  hard_constraint_result JSONB NOT NULL DEFAULT '{}'::jsonb,
  score NUMERIC,
  score_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_url TEXT,
  captured_at TIMESTAMPTZ,
  raw_offer JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS product_offers_run_platform
  ON product_offers (run_id, platform);

CREATE INDEX IF NOT EXISTS product_offers_product_sku
  ON product_offers (product_id, platform, captured_at);

CREATE TABLE IF NOT EXISTS product_platform_metrics (
  id BIGSERIAL PRIMARY KEY,
  run_id TEXT,
  business_tag TEXT NOT NULL DEFAULT 'product_comparison',
  platform TEXT NOT NULL,
  status TEXT NOT NULL,
  result_count INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER,
  error_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS product_platform_metrics_lookup
  ON product_platform_metrics (business_tag, platform, created_at);

CREATE TABLE IF NOT EXISTS product_eval_cases (
  case_id TEXT PRIMARY KEY,
  suite TEXT NOT NULL,
  input JSONB NOT NULL,
  expected JSONB NOT NULL,
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS product_feedback_events (
  id BIGSERIAL PRIMARY KEY,
  run_id TEXT,
  conversation_id TEXT,
  feedback TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
