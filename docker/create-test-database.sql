-- Runs once, when the Postgres volume is first created.
-- The integration tests use this database, so they never touch the real one.
CREATE DATABASE image_relevance_test;
