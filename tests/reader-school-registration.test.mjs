import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getPayload } from 'payload';
import { makePayloadConfig } from '../server/payload/config.ts';
import { createReaderService } from '../server/reader-service.ts';
import { createReaderWorkflow } from '../server/reader-workflow.ts';
import { createReaderUidStore, readerUidsTableSql, readerUidsTriggerSql } from '../server/reader-uids.ts';
import { createSchoolService, prepareSchools } from '../server/school-service.ts';

test('only a new verified reader joins a school, and only the signed-in student manages their request', { timeout: 90000 }, async t => {
  const directory = await mkdtemp(resolve(tmpdir(), 'reader-school-service-'));
  const sent = [], siteOrigin = 'https://site.example.test';
  const config = makePayloadConfig({ directory, secret: randomBytes(48).toString('hex'), siteOrigin, push: true,
    emailAdapter: () => ({ name: 'school-test', defaultFromAddress: 'mail@example.test', defaultFromName: 'Test',
      sendEmail: async mail => { sent.push(mail); } }),
  });
  const payload = await getPayload({ config });
  const db = new DatabaseSync(resolve(directory, 'content.db'));
  db.exec(readerUidsTableSql + readerUidsTriggerSql);
  const uidStore = createReaderUidStore(directory);
  const workflow = createReaderWorkflow(directory, payload.config.secret);
  prepareSchools(directory);
  const schools = createSchoolService(directory);
  const first = schools.listSchools()[0];
  schools.createSchool('另一所大学');
  const second = schools.listSchools().find(item => item.id !== first.id);
  let rotateDuringCreate = false, failUid = false, lastId;
  const service = createReaderService({ payload, siteOrigin, directory, emailReady: true, workflow,
    schools: { ...schools, reserveRegistration(id, code, schoolId) {
      lastId = id;
      schools.reserveRegistration(id, code, schoolId);
      if (rotateDuringCreate) schools.updateSchool(schoolId, { rotate: true });
    } },
    uidStore: { ...uidStore, assignRandom(id) {
      if (failUid) throw Error('synthetic UID failure');
      return uidStore.assignRandom(id);
    } },
  });
  const server = createServer((req, res) => { void service.handle(req, res); });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(async () => {
    await new Promise(done => server.close(done));
    schools.close(); uidStore.close(); db.close();
    await payload.destroy(); await payload.db.client.close();
    await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const api = 'http://127.0.0.1:' + server.address().port + '/api/reader/';
  const post = (path, body, cookie = '', origin = siteOrigin) => fetch(api + path, { method: 'POST',
    headers: { origin, 'X-Reader-Request': '1', 'Content-Type': 'application/json', cookie }, body: JSON.stringify(body) });
  const school = (cookie = '') => fetch(api + 'school', { headers: { cookie } });
  const reader = email => db.prepare('SELECT id FROM readers WHERE email=?').get(email);
  const profile = { nickname: '校园读者', phone: '13800000000', password: 'example-password' };
  const register = async (email, schoolCode) => {
    const result = await post('register', { ...profile, email, schoolCode, schoolId: second.id });
    assert.equal(result.status, 200, await result.clone().text());
    assert.equal(reader(email), undefined);
    return { email, requestId: (await result.json()).requestId, code: /\b(\d{6})\b/.exec(sent.at(-1).text)[1] };
  };
  const login = async email => {
    const result = await post('login', { email, password: profile.password, schoolCode: first.code });
    assert.equal(result.status, 200, await result.clone().text());
    assert.equal((await result.json()).student, email === 'student@example.test' ? true : undefined);
    return result.headers.get('set-cookie').split(';')[0];
  };

  const lookup = await post('school-registration', { schoolCode: first.code });
  assert.equal(lookup.status, 200);
  assert.deepEqual(await lookup.json(), { name: first.name });
  assert.equal((await school()).status, 401);
  assert.equal((await post('school-move', { to: null })).status, 401);
  const bad = await post('register', { ...profile, email: 'bad@example.test', schoolCode: randomUUID() });
  assert.ok(bad.status >= 400 && bad.status < 500);
  assert.equal(sent.length, 0);
  const old = await payload.create({ collection: 'readers', data: {
    ...profile, nickname: '老读者', email: 'existing@example.test', _verified: true, disabled: false,
  }, disableVerificationEmail: true });
  const existing = await post('register', { ...profile, email: old.email, schoolCode: first.code });
  assert.equal(existing.status, 200, 'return the ordinary generic response for registered email addresses');
  assert.equal(reader(old.email).id, old.id);
  assert.equal(workflow.registrationByEmail(old.email), null);
  assert.equal(schools.studentInfo(old.id), null);
  assert.equal(sent.length, 0);
  const renewalEmail = 'renewal@example.test';
  const renewal = workflow.putRegistration({ ...profile, email: renewalEmail, schoolCode: first.code, schoolId: first.id });
  const resent = await post('resend', { email: renewalEmail, requestId: renewal.id, schoolCode: second.code });
  assert.equal(resent.status, 200);
  assert.notEqual((await resent.json()).requestId, renewal.id);
  assert.equal(workflow.registrationByEmail(renewalEmail).schoolId, first.id);
  assert.equal(workflow.registrationByEmail(renewalEmail).schoolCode, first.code);
  const student = await register('student@example.test', first.code);
  assert.equal(workflow.registrationByEmail(student.email).schoolId, first.id);
  const verified = await post('verify', { ...student, schoolCode: second.code, schoolId: second.id });
  assert.equal(verified.status, 200, await verified.clone().text());
  assert.equal(reader(student.email).id, lastId, 'Payload must honor the preassigned UUID used in the insert trigger');
  assert.equal(schools.studentInfo(lastId).school.id, first.id);
  assert.equal((await post('verify', student)).status, 400);
  const cookie = await login(student.email);
  const initial = await school(cookie);
  assert.match(initial.headers.get('cache-control'), /no-store/);
  const info = await initial.json();
  assert.equal(info.school.id, first.id);
  assert.equal(info.pending, null);
  assert.ok(!JSON.stringify(info).includes(second.code));
  assert.equal((await post('school-move', { to: second.id }, cookie, 'https://other.example.test')).status, 403);
  for (const body of [{}, { readerId: randomUUID(), to: null }, { to: 0 }]) {
    assert.equal((await post('school-move', body, cookie)).status, 400);
  }
  for (const to of [second.id, null]) {
    assert.equal((await post('school-move', { to }, cookie)).status, 200);
    const pending = await (await school(cookie)).json();
    assert.equal(pending.school.id, first.id);
    assert.equal(pending.pending.to, to);
    assert.equal((await post('school-move/cancel', {}, cookie)).status, 200);
    assert.equal((await (await school(cookie)).json()).pending, null);
  }

  const ordinary = await register('ordinary@example.test');
  assert.equal((await post('verify', { ...ordinary, schoolCode: first.code })).status, 200);
  const ordinaryCookie = await login(ordinary.email);
  const before = sent.length;
  assert.equal((await post('register', { ...profile, email: ordinary.email, schoolCode: first.code })).status, 429);
  assert.equal(sent.length, before);
  assert.equal(await (await school(ordinaryCookie)).json(), null);
  assert.ok((await post('school-move', { to: second.id }, ordinaryCookie)).status >= 400);
  assert.equal(schools.studentInfo(reader(ordinary.email).id), null);

  const paused = await register('paused@example.test', first.code);
  schools.updateSchool(first.id, { enabled: false });
  assert.ok((await post('verify', paused)).status >= 400);
  assert.equal(reader(paused.email), undefined);
  schools.updateSchool(first.id, { enabled: true });
  const retry = await register('retry@example.test', second.code);
  failUid = true;
  assert.ok((await post('verify', retry)).status >= 500);
  assert.equal(reader(retry.email), undefined);
  assert.equal(schools.studentInfo(lastId), null);
  failUid = false;
  assert.equal((await post('verify', retry)).status, 200);
  const raced = await register('raced@example.test', second.code);
  rotateDuringCreate = true;
  assert.ok((await post('verify', raced)).status >= 400);
  assert.equal(reader(raced.email), undefined, 'rotating the link after reservation must abort the reader insert');
  assert.equal(schools.studentInfo(lastId), null);
  assert.ok(workflow.registrationByEmail(raced.email));
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM school_registrations').get().count, 0);
  assert.ok((await post('verify', raced)).status >= 400);
  assert.equal(reader(raced.email), undefined);
});
