import { MigrationInterface, QueryRunner } from 'typeorm';

// ─── Supabase PostgREST hardening ────────────────────────────────────────────
//
// Context:
//   - The backend connects as the `postgres` superuser via DATABASE_URL (port
//     5432). Superusers bypass RLS, so these policies never affect NestJS.
//   - Supabase exposes every public-schema table through PostgREST (port 443)
//     under the `anon` and `authenticated` roles. THIS is what we are locking
//     down here.
//   - We do NOT use Supabase Auth (auth.uid()), so we cannot write row-level
//     policies based on the JWT subject. Instead we revoke all PostgREST
//     access at the role level and enable RLS as a second layer of defence.
//
// Result after migration:
//   - public.migrations  → RLS ON, no policies  → PostgREST returns 0 rows /
//                          blocks writes for every role.
//   - public.users       → RLS ON, no policies  → same.
//   - public.tasks       → RLS ON, no policies  → same.
//   - anon / authenticated have no privileges on these tables.
//   - The NestJS backend (postgres superuser) is completely unaffected.
// ─────────────────────────────────────────────────────────────────────────────

export class SupabaseRls1700000002000 implements MigrationInterface {
  name = 'SupabaseRls1700000002000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (queryRunner.connection.options.type !== 'postgres') return;

    // ── 1. Enable RLS on all three tables ──────────────────────────────────
    await queryRunner.query(`ALTER TABLE public.migrations ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE public.users      ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE public.tasks      ENABLE ROW LEVEL SECURITY`);

    // ── 2. Drop any stale policies from previous attempts ──────────────────
    for (const policy of [
      'users_select_own', 'users_insert_own', 'users_update_own', 'users_delete_own',
      'tasks_select_own', 'tasks_insert_own', 'tasks_update_own', 'tasks_delete_own',
    ]) {
      await queryRunner.query(`DROP POLICY IF EXISTS ${policy} ON public.users`);
      await queryRunner.query(`DROP POLICY IF EXISTS ${policy} ON public.tasks`);
    }

    // ── 3. Revoke all PostgREST role privileges ─────────────────────────────
    // anon  = unauthenticated requests to the Supabase REST API
    // authenticated = requests with a Supabase JWT (not used by this app)
    await queryRunner.query(`REVOKE ALL ON TABLE public.migrations FROM anon, authenticated`);
    await queryRunner.query(`REVOKE ALL ON TABLE public.users      FROM anon, authenticated`);
    await queryRunner.query(`REVOKE ALL ON TABLE public.tasks      FROM anon, authenticated`);

    // ── 4. Drop the user_profiles view if it exists from a previous run ────
    await queryRunner.query(`DROP VIEW IF EXISTS public.user_profiles`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (queryRunner.connection.options.type !== 'postgres') return;

    await queryRunner.query(`GRANT ALL ON TABLE public.migrations TO anon, authenticated`);
    await queryRunner.query(`GRANT ALL ON TABLE public.users      TO anon, authenticated`);
    await queryRunner.query(`GRANT ALL ON TABLE public.tasks      TO anon, authenticated`);

    await queryRunner.query(`ALTER TABLE public.migrations DISABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE public.users      DISABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE public.tasks      DISABLE ROW LEVEL SECURITY`);
  }
}
