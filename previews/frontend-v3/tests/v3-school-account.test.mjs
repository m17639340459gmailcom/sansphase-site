import assert from "node:assert/strict";
import test from "node:test";
import { accountSchool, accountFlowHref, studentReturnPage } from "../src/components/account/account-paths.ts";
import {
  readRegistrationSchool, readStudentSchool, registerReader, verifyReaderCode,
  requestSchoolMove, cancelSchoolMove, signIn,
} from "../src/lib/account-session.ts";

const code = "1022c6f3-ccaf-4c60-9b89-2f26a78b6e26";
const requestId = "ab48eff1-c1d2-4acc-913f-8cc0f45593dc";
const signal = new AbortController().signal;

test("school login checks only local restricted destinations, preserving community returns and language", async () => {
  const account = await signIn("student@example.test", "example-password", null, signal,
    async () => Response.json({ nickname: "学生", student: true }));
  assert.equal(account.student, true);
  const visited = [];
  const check = async (path, init) => {
    visited.push(path);
    assert.equal(init.method, "HEAD");
    assert.equal(init.credentials, "same-origin");
    assert.equal(init.redirect, "manual");
    return new Response(null, { status: path === "/resources/public" ? 200 : 404 });
  };
  assert.equal(await studentReturnPage("/en/about#blog", signal, check), "/en");
  assert.equal(await studentReturnPage("/resources/hidden", signal, check), "/");
  assert.equal(await studentReturnPage("/resources/public?read=1#part", signal, check), "/resources/public?read=1#part");
  assert.equal(await studentReturnPage("/community", signal, check), "/community");
  assert.equal(await studentReturnPage("https://example.test/", signal, check), null);
  assert.equal(await studentReturnPage("//example.test", signal, check), null);
  assert.deepEqual(visited, ["/en/about", "/resources/hidden", "/resources/public"]);
});

test("V3 keeps invalid school links distinct from ordinary registration and removes school codes from other pages", () => {
  assert.deepEqual(accountSchool(new URLSearchParams()), { present: false, code: null });
  assert.deepEqual(accountSchool(new URLSearchParams({ school: code })), { present: true, code });
  for (const value of ["school", "school=bad", "school=" + code.toUpperCase(), "school=" + code + "&school=" + code]) {
    assert.deepEqual(accountSchool(new URLSearchParams(value)), { present: true, code: null });
  }
  const requested = { page: "/about", admin: null };
  assert.equal(accountFlowHref("register", requested, null, code), "/account?mode=register&school=" + code + "&return=%2Fabout");
  for (const mode of ["sign-in", "forgot", "verify"]) assert.ok(!accountFlowHref(mode, requested, null, code).includes(code));
});

test("V3 uses same-origin reader requests and never posts a chosen reader ID or changes school during verification", async () => {
  const school = { name: "测试学校", id: "one" };
  const destination = { name: "另一所学校", id: "two" };
  const student = { school, choices: [destination], pending: null };
  const calls = [];
  const request = async (path, options) => {
    assert.equal(options.headers.get("X-Reader-Request"), "1");
    assert.equal(options.cache, "no-store");
    assert.equal(options.credentials, "same-origin");
    calls.push([path, options.method, options.body && JSON.parse(options.body)]);
    if (path.endsWith("school-registration")) return Response.json({ name: school.name });
    if (path.endsWith("register")) return Response.json({ requestId });
    return Response.json(student);
  };
  const registration = { email: "test@example.test", nickname: "学生", password: "example-password", phone: "13800000000", schoolCode: code };
  assert.equal(await readRegistrationSchool(code, signal, request), school.name);
  assert.equal(await registerReader(registration, signal, request), requestId);
  await verifyReaderCode(registration.email, requestId, "123456", signal, request);
  assert.deepEqual(await readStudentSchool(signal, request), student);
  await requestSchoolMove("two", signal, request);
  await requestSchoolMove(null, signal, request);
  await cancelSchoolMove(signal, request);
  assert.deepEqual(calls, [
    ["/api/reader/school-registration", "POST", { schoolCode: code }],
    ["/api/reader/register", "POST", registration],
    ["/api/reader/verify", "POST", { email: registration.email, requestId, code: "123456" }],
    ["/api/reader/school", "GET", undefined],
    ["/api/reader/school-move", "POST", { to: "two" }],
    ["/api/reader/school-move", "POST", { to: null }],
    ["/api/reader/school-move/cancel", "POST", {}],
  ]);
  assert.equal(await readStudentSchool(signal, async () => Response.json(null)), null);
  await assert.rejects(readStudentSchool(signal, async () => Response.json({ school, choices: [{ code }], pending: null })));
  await assert.rejects(readRegistrationSchool(code, signal, async () => Response.json({})));
});
