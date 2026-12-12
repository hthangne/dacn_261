import { TableForeignKey } from 'typeorm';
import type { MigrationInterface, QueryRunner } from 'typeorm';

const exerciseForeignKey = 'FK_plan_details_exercise';
const planForeignKey = 'FK_daily_logs_treatment_plan';

export class ImplementTaskOne1796342400000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(
      'ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "authVersion" integer NOT NULL DEFAULT 0',
    );

    const hadDoctorAssignment = await runner.hasColumn(
      'child_profiles',
      'doctorId',
    );
    if (!hadDoctorAssignment) {
      await runner.query(`
        ALTER TABLE "child_profiles"
        ADD COLUMN "doctorId" uuid CONSTRAINT "FK_child_profiles_assigned_doctor"
        REFERENCES "doctors" ("userId") ON DELETE SET NULL
      `);
      await runner.query(`
        UPDATE "child_profiles" AS child
        SET "doctorId" = assignment."doctorId"
        FROM (
          SELECT plan."childId", MIN(plan."doctorId"::text)::uuid AS "doctorId"
          FROM "treatment_plans" AS plan
          JOIN "users" AS account ON account."userId" = plan."doctorId"
          WHERE plan.status = 'ACTIVE' AND account.role = 'DOCTOR' AND account.status = 'ACTIVE'
            AND plan."startDate" <= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
            AND (plan."endDate" IS NULL OR plan."endDate" >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
          GROUP BY plan."childId"
          HAVING COUNT(DISTINCT plan."doctorId") = 1
        ) AS assignment
        WHERE child."childId" = assignment."childId"
      `);
    }
    await runner.query(
      'CREATE INDEX IF NOT EXISTS "IDX_child_profiles_doctor" ON "child_profiles" ("doctorId")',
    );

    const logTable = await runner.getTable('daily_logs');
    if (
      !logTable?.uniques.some(
        (unique) => unique.name === 'UQ_daily_logs_child_date',
      )
    ) {
      const duplicates = await runner.query(`
        SELECT 1 FROM "daily_logs" GROUP BY "childId", "date" HAVING COUNT(*) > 1 LIMIT 1
      `);
      if (duplicates.length) {
        throw new Error(
          'Resolve daily_logs with the same childId and date before migrating',
        );
      }
      await runner.query(
        'ALTER TABLE "daily_logs" ADD CONSTRAINT "UQ_daily_logs_child_date" UNIQUE ("childId", "date")',
      );
    }

    await runner.query(
      'ALTER TABLE "daily_logs" ALTER COLUMN "planId" DROP NOT NULL',
    );
    await this.replaceForeignKey(
      runner,
      'daily_logs',
      'planId',
      'treatment_plans',
      'planId',
      'SET NULL',
      planForeignKey,
    );
    await this.replaceForeignKey(
      runner,
      'plan_details',
      'exerciseId',
      'exercises',
      'exerciseId',
      'RESTRICT',
      exerciseForeignKey,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(
      'ALTER TABLE "daily_logs" ALTER COLUMN "planId" SET NOT NULL',
    );
    await this.replaceForeignKey(
      runner,
      'daily_logs',
      'planId',
      'treatment_plans',
      'planId',
      'CASCADE',
    );
    await this.replaceForeignKey(
      runner,
      'plan_details',
      'exerciseId',
      'exercises',
      'exerciseId',
      'SET NULL',
    );
    await runner.query(
      'ALTER TABLE "daily_logs" DROP CONSTRAINT "UQ_daily_logs_child_date"',
    );
    await runner.query('DROP INDEX "IDX_child_profiles_doctor"');
    await runner.query('ALTER TABLE "child_profiles" DROP COLUMN "doctorId"');
    await runner.query('ALTER TABLE "users" DROP COLUMN "authVersion"');
  }

  private async replaceForeignKey(
    runner: QueryRunner,
    tableName: string,
    column: string,
    referencedTableName: string,
    referencedColumn: string,
    onDelete: 'SET NULL' | 'CASCADE' | 'RESTRICT',
    name?: string,
  ) {
    const table = await runner.getTable(tableName);
    if (!table) throw new Error(`Missing required table ${tableName}`);
    const previous = table.foreignKeys.find(
      (key) => key.columnNames.length === 1 && key.columnNames[0] === column,
    );
    if (previous && previous.name === name && previous.onDelete === onDelete)
      return;
    if (previous) await runner.dropForeignKey(table, previous);
    await runner.createForeignKey(
      table,
      new TableForeignKey({
        name,
        columnNames: [column],
        referencedTableName,
        referencedColumnNames: [referencedColumn],
        onDelete,
      }),
    );
  }
}
