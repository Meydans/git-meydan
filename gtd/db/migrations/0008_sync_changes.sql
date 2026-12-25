CREATE TYPE "public"."sync_entity" AS ENUM('task', 'project');--> statement-breakpoint
CREATE TABLE "sync_changes" (
	"entity" "sync_entity" NOT NULL,
	"id" uuid NOT NULL,
	"xid" bigint NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	"field_times" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "sync_changes_entity_id_pk" PRIMARY KEY("entity","id")
);
--> statement-breakpoint
CREATE INDEX "sync_changes_xid_idx" ON "sync_changes" USING btree ("xid");--> statement-breakpoint
-- The time a write counts from. A device syncing an offline edit sets gtd.change_time for its
-- transaction; for everyone else it's the current time.
CREATE OR REPLACE FUNCTION gtd_change_time() RETURNS timestamptz AS $$
  SELECT coalesce(nullif(current_setting('gtd.change_time', true), '')::timestamptz, clock_timestamp())
$$ LANGUAGE sql VOLATILE;
--> statement-breakpoint
-- TG_ARGV[0] is the entity. Records the transaction and the time of every column that changed.
CREATE OR REPLACE FUNCTION gtd_track_change() RETURNS trigger AS $$
DECLARE
  this_xid bigint := pg_current_xact_id()::text::bigint;
  old_row jsonb := CASE WHEN TG_OP = 'INSERT' THEN '{}'::jsonb ELSE to_jsonb(OLD) END;
  new_row jsonb;
  changed jsonb;
BEGIN
  IF TG_OP = 'DELETE' THEN
    INSERT INTO sync_changes (entity, id, xid, deleted) VALUES (TG_ARGV[0]::sync_entity, OLD.id, this_xid, true)
    ON CONFLICT (entity, id) DO UPDATE SET xid = excluded.xid, deleted = true, field_times = '{}';
    RETURN NULL;
  END IF;
  new_row := to_jsonb(NEW);
  SELECT coalesce(jsonb_object_agg(key, gtd_change_time()), '{}') INTO changed
  FROM jsonb_each(new_row)
  WHERE key NOT IN ('id', 'created_at', 'updated_at') AND value IS DISTINCT FROM old_row -> key;
  INSERT INTO sync_changes (entity, id, xid, field_times) VALUES (TG_ARGV[0]::sync_entity, NEW.id, this_xid, changed)
  ON CONFLICT (entity, id) DO UPDATE
    SET xid = excluded.xid, deleted = false, field_times = sync_changes.field_times || excluded.field_times;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER gtd_track_task AFTER INSERT OR UPDATE OR DELETE ON tasks
  FOR EACH ROW EXECUTE FUNCTION gtd_track_change('task');
--> statement-breakpoint
CREATE TRIGGER gtd_track_project AFTER INSERT OR UPDATE OR DELETE ON projects
  FOR EACH ROW EXECUTE FUNCTION gtd_track_change('project');
--> statement-breakpoint
-- Same rule as migration 0007, but a task completed offline keeps the time it was completed.
CREATE OR REPLACE FUNCTION gtd_completed_at() RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'done' THEN
    IF TG_OP = 'INSERT' OR OLD.status <> 'done' THEN
      NEW.completed_at := gtd_change_time();
    END IF;
  ELSE
    NEW.completed_at := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
INSERT INTO sync_changes (entity, id, xid) SELECT 'task', id, pg_current_xact_id()::text::bigint FROM tasks
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO sync_changes (entity, id, xid) SELECT 'project', id, pg_current_xact_id()::text::bigint FROM projects
ON CONFLICT DO NOTHING;
