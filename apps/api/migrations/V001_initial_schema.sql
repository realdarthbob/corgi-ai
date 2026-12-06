CREATE EXTENSION IF NOT EXISTS vector;

CREATE TYPE corgi_breed AS ENUM ('pembroke', 'cardigan');
CREATE TYPE indexing_job_outcome AS ENUM ('accepted', 'rejected');
CREATE TYPE indexing_job_status AS ENUM ('pending', 'processing', 'succeeded', 'failed');
CREATE TYPE document_kind AS ENUM (
  'vet_record',
  'vaccination',
  'pedigree',
  'feeding_plan',
  'training_note',
  'other'
);

CREATE TABLE corgis (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  name text NOT NULL,
  normalized_name text NOT NULL,
  breed corgi_breed,
  birth_date date,
  description text DEFAULT '' NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  corgi_id uuid,
  filename text NOT NULL,
  mime_type text NOT NULL,
  byte_size integer NOT NULL,
  content bytea NOT NULL,
  parsed_markdown text,
  title text,
  document_kind document_kind,
  document_date date,
  notes text,
  submitted_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  name text,
  notes text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE indexing_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  job_id uuid NOT NULL,
  position smallint NOT NULL,
  document_id uuid NOT NULL,
  status indexing_job_status DEFAULT 'pending' NOT NULL,
  outcome indexing_job_outcome,
  reason text,
  corgi_id uuid,
  attempts integer DEFAULT 0 NOT NULL,
  claimed_at timestamp with time zone,
  lease_expires_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE document_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  document_id uuid NOT NULL,
  corgi_id uuid NOT NULL,
  chunk_index integer NOT NULL,
  content text NOT NULL,
  embedding vector(1024) NOT NULL
);

ALTER TABLE document_chunks ADD CONSTRAINT document_chunks_document_id_documents_id_fk FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE document_chunks ADD CONSTRAINT document_chunks_corgi_id_corgis_id_fk FOREIGN KEY (corgi_id) REFERENCES corgis(id) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE documents ADD CONSTRAINT documents_corgi_id_corgis_id_fk FOREIGN KEY (corgi_id) REFERENCES corgis(id) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE indexing_jobs ADD CONSTRAINT indexing_jobs_job_id_jobs_id_fk FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE indexing_jobs ADD CONSTRAINT indexing_jobs_document_id_documents_id_fk FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE indexing_jobs ADD CONSTRAINT indexing_jobs_corgi_id_corgis_id_fk FOREIGN KEY (corgi_id) REFERENCES corgis(id) ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE UNIQUE INDEX corgis_normalized_name_key ON corgis USING btree (normalized_name);
CREATE INDEX document_chunks_corgi_id_idx ON document_chunks USING btree (corgi_id);
CREATE INDEX document_chunks_embedding_idx ON document_chunks USING hnsw (embedding vector_cosine_ops);
CREATE UNIQUE INDEX document_chunks_document_chunk_key ON document_chunks USING btree (document_id, chunk_index);
CREATE INDEX documents_corgi_id_idx ON documents USING btree (corgi_id);
CREATE INDEX indexing_jobs_status_idx ON indexing_jobs USING btree (status);
CREATE UNIQUE INDEX indexing_jobs_job_position_key ON indexing_jobs USING btree (job_id, position);
CREATE INDEX jobs_created_at_id_idx ON jobs USING btree (created_at DESC, id DESC);
