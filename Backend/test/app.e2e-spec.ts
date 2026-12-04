import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const password = 'Temporary-example-42!';
const adminEmail = 'admin@example.test';
const parentEmail = 'parent@example.test';
const otherEmail = 'other@example.test';
const doctorEmail = 'doctor@example.test';
const databaseName = `task1_e2e_${randomBytes(6).toString('hex')}`;
const testHost = process.env.TEST_DB_HOST;

describe.skipIf(!testHost)('Task 1 HTTP APIs with PostgreSQL', () => {
  let app: INestApplication;
  let controlDatabase: DataSource;
  let databaseCreated = false;
  let adminId: string;
  let doctorId: string;
  let adminToken: string;
  let parentToken: string;
  let otherToken: string;
  let doctorToken: string;

  const api = () => request(app.getHttpServer());
  const bearer = (token: string) => `Bearer ${token}`;
  const authorization = 'Authorization';

  async function login(email: string, secret = password): Promise<string> {
    const { body } = await api()
      .post('/api/auth/login')
      .send({ email, password: secret })
      .expect(200);
    expect(body.expiresIn).toBe(3600);
    expect(body.user).not.toHaveProperty('passwordHash');
    return body.accessToken;
  }

  beforeAll(async () => {
    const connection = {
      host: testHost,
      port: Number(process.env.TEST_DB_PORT ?? '5432'),
      username: process.env.TEST_DB_USER ?? 'postgres',
      password: process.env.TEST_DB_PASSWORD ?? '',
    };
    controlDatabase = await new DataSource({
      type: 'postgres',
      ...connection,
      database: 'postgres',
    }).initialize();
    await controlDatabase.query(`CREATE DATABASE "${databaseName}"`);
    databaseCreated = true;
    vi.stubEnv('DB_HOST', connection.host);
    vi.stubEnv('DB_PORT', String(connection.port));
    vi.stubEnv('DB_USERNAME', connection.username);
    vi.stubEnv('DB_PASSWORD', connection.password);
    vi.stubEnv('DB_NAME', databaseName);
    vi.stubEnv('DB_SYNCHRONIZE', 'true');
    vi.stubEnv('JWT_SECRET', randomBytes(32).toString('hex'));

    const { AppModule } = await import('../dist/app.module.js');
    const { configureApp } = await import('../dist/app.setup.js');
    const { UsersService } =
      await import('../dist/modules/users/users.service.js');
    const { UserRole } =
      await import('../dist/modules/users/enums/user.enum.js');
    app = await NestFactory.create(AppModule, {
      logger: false,
      abortOnError: false,
    });
    configureApp(app);
    await app.init();

    const admin = await app
      .get(UsersService)
      .createAccount(
        { fullName: 'Admin', email: adminEmail },
        password,
        UserRole.ADMIN,
      );
    adminId = admin.userId;
    adminToken = await login(adminEmail);
    for (const email of [parentEmail, otherEmail]) {
      await api()
        .post('/api/auth/register')
        .send({ fullName: 'Parent', email, password })
        .expect(201);
    }
    parentToken = await login(parentEmail);
    otherToken = await login(otherEmail);
    const doctor = await api()
      .post('/api/users')
      .set(authorization, bearer(adminToken))
      .send({
        fullName: 'Doctor',
        email: doctorEmail,
        temporaryPassword: password,
        role: 'DOCTOR',
      })
      .expect(201);
    doctorId = doctor.body.userId;
    doctorToken = await login(doctorEmail);
  }, 30_000);

  afterAll(async () => {
    await app?.close();
    if (databaseCreated)
      await controlDatabase.query(`DROP DATABASE "${databaseName}"`);
    await controlDatabase?.destroy();
    vi.unstubAllEnvs();
  });

  it('validates registration, authenticates tokens, and revokes tokens after password changes', async () => {
    await api().get('/api/exercises').expect(401);
    await api()
      .get('/api/auth/me')
      .set(authorization, bearer('invalid.token'))
      .expect(401);
    await api()
      .post('/api/auth/register')
      .send({ fullName: 'Parent', email: 'PARENT@EXAMPLE.TEST', password })
      .expect(409);
    await api()
      .post('/api/auth/register')
      .send({
        fullName: 'Parent',
        email: 'extra@example.test',
        password,
        role: 'ADMIN',
      })
      .expect(400);
    await api()
      .post('/api/auth/login')
      .send({ email: parentEmail, password: 'wrong' })
      .expect(401);

    const profile = await api()
      .get('/api/auth/me')
      .set(authorization, bearer(otherToken))
      .expect(200);
    expect(profile.body.role).toBe('PARENT');
    const newPassword = `${password}-updated`;
    await api()
      .patch('/api/auth/password')
      .set(authorization, bearer(otherToken))
      .send({ currentPassword: password, newPassword })
      .expect(204);
    await api()
      .get('/api/auth/me')
      .set(authorization, bearer(otherToken))
      .expect(401);
    otherToken = await login(otherEmail, newPassword);
  });

  it('enforces account administration and preserves at least one active administrator', async () => {
    await api()
      .get('/api/users')
      .set(authorization, bearer(parentToken))
      .expect(403);
    const users = await api()
      .get('/api/users')
      .set(authorization, bearer(adminToken))
      .expect(200);
    expect(users.body).toHaveLength(4);
    expect(users.body.every((user: object) => !('passwordHash' in user))).toBe(
      true,
    );
    await api()
      .patch(`/api/users/${adminId}/status`)
      .set(authorization, bearer(adminToken))
      .send({ status: 'LOCKED' })
      .expect(409);
    await api()
      .patch(`/api/users/${adminId}/role`)
      .set(authorization, bearer(adminToken))
      .send({ role: 'PARENT' })
      .expect(403);
    await api()
      .patch(`/api/users/${doctorId}/status`)
      .set(authorization, bearer(adminToken))
      .send({ status: 'LOCKED' })
      .expect(200);
    await api()
      .get('/api/auth/me')
      .set(authorization, bearer(doctorToken))
      .expect(401);
    await api()
      .post('/api/auth/login')
      .send({ email: doctorEmail, password })
      .expect(401);
    await api()
      .patch(`/api/users/${doctorId}/status`)
      .set(authorization, bearer(adminToken))
      .send({ status: 'ACTIVE' })
      .expect(200);
    await api()
      .get('/api/auth/me')
      .set(authorization, bearer(doctorToken))
      .expect(401);
    await api()
      .patch(`/api/users/${doctorId}/role`)
      .set(authorization, bearer(adminToken))
      .send({ role: 'PARENT' })
      .expect(200);
    const formerDoctorToken = await login(doctorEmail);
    await api()
      .post('/api/exercises')
      .set(authorization, bearer(formerDoctorToken))
      .send({ name: 'Blocked exercise' })
      .expect(403);
    await api()
      .patch(`/api/users/${doctorId}/role`)
      .set(authorization, bearer(adminToken))
      .send({ role: 'DOCTOR' })
      .expect(200);
    doctorToken = await login(doctorEmail);
  });

  it('allows library changes only for doctors and administrators', async () => {
    const library = '/api/exercises';
    await api()
      .post(library)
      .set(authorization, bearer(parentToken))
      .send({ name: 'Heel raise' })
      .expect(403);
    const response = await api()
      .post(library)
      .set(authorization, bearer(doctorToken))
      .send({ name: 'Heel raise', videoUrl: 'https://example.com/video' })
      .expect(201);
    const item = `${library}/${response.body.exerciseId}`;
    await api().get(item).set(authorization, bearer(parentToken)).expect(200);
    await api()
      .patch(item)
      .set(authorization, bearer(adminToken))
      .send({ status: 'INACTIVE' })
      .expect(200);
    await api()
      .delete(item)
      .set(authorization, bearer(doctorToken))
      .expect(204);
    await api().get(item).set(authorization, bearer(parentToken)).expect(404);
  });

  it('scopes child profiles and daily logs and enforces the Vietnam calendar', async () => {
    const profiles = '/api/child-profiles';
    const dailyLogs = '/api/daily-logs';
    const body = {
      fullName: 'Child profile',
      dob: '2018-02-28',
      gender: 'FEMALE',
    };
    await api()
      .post(profiles)
      .set(authorization, bearer(doctorToken))
      .send(body)
      .expect(403);
    await api()
      .post(profiles)
      .set(authorization, bearer(parentToken))
      .send({ ...body, dob: '2018-02-29' })
      .expect(400);
    const profile = await api()
      .post(profiles)
      .set(authorization, bearer(parentToken))
      .send(body)
      .expect(201);
    expect(profile.body.age).toBeGreaterThanOrEqual(0);
    expect(profile.body.dob).toBe(body.dob);
    const childId = profile.body.childId;
    const child = `${profiles}/${childId}`;
    await api().get(child).set(authorization, bearer(otherToken)).expect(404);
    await api().get(child).set(authorization, bearer(doctorToken)).expect(404);
    await api()
      .patch(`${child}/assignment`)
      .set(authorization, bearer(adminToken))
      .send({ doctorId })
      .expect(200);
    await api()
      .patch(child)
      .set(authorization, bearer(doctorToken))
      .send({ weight: 27, severityLevel: 'LEVEL_1' })
      .expect(200);
    await api()
      .patch(child)
      .set(authorization, bearer(parentToken))
      .send({ severityLevel: 'LEVEL_2' })
      .expect(403);
    await api()
      .patch(child)
      .set(authorization, bearer(parentToken))
      .send({ fullName: null })
      .expect(400);
    await api()
      .patch(child)
      .set(authorization, bearer(parentToken))
      .send({})
      .expect(400);
    const doctorProfiles = await api()
      .get(profiles)
      .set(authorization, bearer(doctorToken))
      .expect(200);
    expect(
      doctorProfiles.body.map((child: { childId: string }) => child.childId),
    ).toEqual([childId]);

    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      dateStyle: 'short',
    });
    const today = formatter.format(new Date());
    const yesterday = formatter.format(new Date(Date.now() - 86_400_000));
    const tomorrow = formatter.format(new Date(Date.now() + 86_400_000));
    const log = { childId, date: today, isCompleted: true, painLevel: 0 };
    await api()
      .post(dailyLogs)
      .set(authorization, bearer(otherToken))
      .send(log)
      .expect(404);
    await api()
      .post(dailyLogs)
      .set(authorization, bearer(parentToken))
      .send({ ...log, date: tomorrow })
      .expect(400);
    const inserts = await Promise.all(
      [1, 2].map(() =>
        api().post(dailyLogs).set(authorization, bearer(parentToken)).send(log),
      ),
    );
    expect(inserts.map((insert) => insert.status).sort()).toEqual([201, 409]);
    const current = inserts.find((insert) => insert.status === 201);
    expect(current?.body.planId).toBeNull();
    const currentLog = `${dailyLogs}/${current?.body.logId}`;
    await api()
      .patch(currentLog)
      .set(authorization, bearer(parentToken))
      .send({ painLevel: 2 })
      .expect(200);
    await api()
      .patch(currentLog)
      .set(authorization, bearer(doctorToken))
      .send({ painLevel: 3 })
      .expect(403);
    const { TreatmentPlan } =
      await import('../dist/modules/treatment-plans/entities/treatment-plan.entity.js');
    const { PlanDetail } =
      await import('../dist/modules/treatment-plans/entities/plan-detail.entity.js');
    const source = app.get(DataSource);
    const plan = await source
      .getRepository(TreatmentPlan)
      .save({ childId, doctorId, startDate: yesterday, endDate: today });
    const linkedExercise = await api()
      .post('/api/exercises')
      .set(authorization, bearer(doctorToken))
      .send({ name: 'Exercise linked to a plan' })
      .expect(201);
    const exerciseId = linkedExercise.body.exerciseId;
    await source
      .getRepository(PlanDetail)
      .save({ planId: plan.planId, exerciseId });
    await api()
      .delete(`/api/exercises/${exerciseId}`)
      .set(authorization, bearer(doctorToken))
      .expect(409);

    const past = await api()
      .post(dailyLogs)
      .set(authorization, bearer(parentToken))
      .send({
        ...log,
        date: yesterday,
        planId: plan.planId,
      })
      .expect(201);
    expect(past.body.planId).toBe(plan.planId);
    await api()
      .patch(`${dailyLogs}/${past.body.logId}`)
      .set(authorization, bearer(parentToken))
      .send({ painLevel: 1 })
      .expect(409);
    await api()
      .get(currentLog)
      .set(authorization, bearer(otherToken))
      .expect(404);
    const history = await api()
      .get(dailyLogs)
      .set(authorization, bearer(doctorToken))
      .query({ childId, from: yesterday, to: today })
      .expect(200);
    expect(history.body.map((log: { date: string }) => log.date)).toEqual([
      today,
      yesterday,
    ]);
    await source.getRepository(TreatmentPlan).delete({ planId: plan.planId });
    const retainedLog = await api()
      .get(`${dailyLogs}/${past.body.logId}`)
      .set(authorization, bearer(parentToken))
      .expect(200);
    expect(retainedLog.body.planId).toBeNull();
    await api()
      .patch(`${child}/assignment`)
      .set(authorization, bearer(adminToken))
      .send({ doctorId: null })
      .expect(200);
    await api()
      .get(currentLog)
      .set(authorization, bearer(doctorToken))
      .expect(404);
  });
});
