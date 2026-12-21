export function up(pgm) {
  pgm.sql(`
    ALTER TABLE app_private.designs ADD COLUMN extra_urls jsonb NOT NULL DEFAULT '[]'::jsonb
      CHECK (jsonb_typeof(extra_urls) = 'array' AND jsonb_array_length(extra_urls) <= 50);
    GRANT SELECT(extra_urls), INSERT(extra_urls), UPDATE(extra_urls) ON app_private.designs TO app_runtime;
  `);
}

export function down() {
  throw new Error('Retain named design URLs; roll back only to a compatible reader.');
}
