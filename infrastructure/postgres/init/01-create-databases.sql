-- Runs once, when the Postgres data volume is empty (docker-entrypoint-initdb.d).
-- One database per app: the API owns corgi_api (pgvector is enabled there by its migrations),
-- the agent owns corgi_agent (threads and checkpoints).
CREATE DATABASE corgi_api;
CREATE DATABASE corgi_agent;
