import { useSyncExternalStore } from "react";
import {
  applyMove,
  changeCode,
  createSchool,
  enroll,
  initialState,
  moveRequest,
  requireSchool,
  setBlocked,
  setPublication,
  type State,
  type Publication,
} from "./model.ts";
import type { SchoolAction } from "./api.ts";

// Shared by the local console and its synthetic registration tab. No login data.
const key = "sansphase.schools.local-preview.v1";
const subscriptions = new Set<() => void>();
let snapshot: State;
function read() {
  const raw = localStorage.getItem(key);
  return raw ? (JSON.parse(raw) as State) : initialState();
}
export function getState() {
  return (snapshot ??= read());
}
function notify() {
  subscriptions.forEach((fn) => fn());
}
window.addEventListener("storage", (event) => {
  if (event.key === key || event.key === null) {
    snapshot = read();
    notify();
  }
});
export function subscribe(fn: () => void) {
  subscriptions.add(fn);
  return () => {
    subscriptions.delete(fn);
  };
}
export function simulate(action: SchoolAction) {
  updateSchools((s) => {
    if (action.action === "create") return createSchool(s, action.name);
    if (action.action === "review") return applyMove(s, action.requestId, action.approve);
    const school = requireSchool(s, action.schoolId);
    if (action.action === "settings") {
      if (action.rotate) changeCode(school);
      if (action.free !== undefined) school.free = action.free;
      if (action.enabled !== undefined) school.enabled = action.enabled;
    } else if (action.action === "policy") {
      school.pages = action.pages;
      const ids = new Set(action.blocked);
      for (const item of s.items) setBlocked(s, school.id, item.id, ids.has(item.id));
    } else {
      school.community = action.blocks;
    }
  });
  return { ...getState(), revision: 0 };
}
export function useSchools() {
  return useSyncExternalStore(subscribe, getState);
}
export function updateSchools<T>(fn: (draft: State) => T) {
  const next = structuredClone(localStorage.getItem(key) ? read() : getState());
  const result = fn(next);
  localStorage.setItem(key, JSON.stringify(next));
  snapshot = next;
  notify();
  return result;
}
export function registerStudent(code: string, name: string) {
  return updateSchools((s) => enroll(s, code, name));
}
export function requestMove(uid: string, to: string | null) {
  updateSchools((s) => moveRequest(s, uid, to));
}
export function publishEntry(entry: Publication, blocked: string[]) {
  updateSchools((s) => setPublication(s, entry, blocked));
}
