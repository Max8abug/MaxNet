// Databases created before usernames could be changed refuse to rename anyone
// with planner entries or playlists. Rebuild those links once so the entries
// follow the new name; later start-ups find nothing to do.
export const renameableUsersSchema = `
  DO $$
  DECLARE link record;
  BEGIN
    FOR link IN
      SELECT conname, conrelid::regclass AS source FROM pg_constraint
      WHERE contype = 'f' AND confupdtype = 'a' AND confrelid = 'users'::regclass
        AND conrelid IN ('planner_entries'::regclass, 'personal_youtube_playlists'::regclass)
    LOOP
      EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', link.source, link.conname);
      EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I FOREIGN KEY (username) REFERENCES users(username) ON DELETE CASCADE ON UPDATE CASCADE', link.source, link.conname);
    END LOOP;
  END $$;
`;
