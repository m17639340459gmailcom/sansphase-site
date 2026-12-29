import {
  isBlocked,
  kinds,
  pageLabels,
  type CommunityBlock,
  type Entry,
  type Page,
  type State,
} from "./model.ts";

export type SchoolSnapshot = State & { revision: number };
export type SchoolAction =
  | { action: "create"; name: string }
  | { action: "settings"; schoolId: string; enabled?: boolean; free?: boolean; rotate?: boolean }
  | { action: "policy"; schoolId: string; pages: Page[]; blocked: string[] }
  | { action: "community"; schoolId: string; blocks: CommunityBlock[] }
  | { action: "review"; requestId: string; approve: boolean };
type Named = { id: string; name: string };
export type SchoolCatalog = {
  boards: { id: string; zh: string }[];
  shopTypes: Named[];
  groups: Named[];
  items: (Named & { cat: string; category?: string | null })[];
};

export function blockedItems(items: Entry[], schoolId: string, edits: Record<string, boolean>) {
  // A page-level exclusion does not change the underlying item-level choices.
  return items.filter((item) => edits[item.id] ?? isBlocked(item, schoolId)).map((item) => item.id);
}

type Row = Record<string, unknown>;
const record = (value: unknown): value is Row =>
  !!value && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string";
const list = (value: unknown, valid: (row: Row) => boolean) =>
  Array.isArray(value) && value.every((row: unknown) => record(row) && valid(row));
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(text);
const named = (row: Row) => text(row.id) && text(row.name);
function snapshot(value: unknown): SchoolSnapshot {
  if (
    !record(value) ||
    typeof value.revision !== "number" ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 0 ||
    !list(
      value.schools,
      (s) =>
        named(s) &&
        text(s.code) &&
        typeof s.enabled === "boolean" &&
        typeof s.free === "boolean" &&
        strings(s.pages) &&
        s.pages.every((page) => Object.hasOwn(pageLabels, page)) &&
        (s.community === undefined || strings(s.community)),
    ) ||
    !list(
      value.students,
      (u) =>
        text(u.uid) &&
        text(u.name) &&
        (u.schoolId === null || text(u.schoolId)) &&
        text(u.joined) &&
        typeof u.vip === "boolean",
    ) ||
    !list(
      value.requests,
      (r) =>
        text(r.id) &&
        text(r.uid) &&
        text(r.from) &&
        (r.to === null || text(r.to)) &&
        text(r.date) &&
        text(r.status) &&
        ["pending", "approved", "rejected"].includes(r.status),
    ) ||
    !list(
      value.items,
      (item) =>
        text(item.id) &&
        text(item.title) &&
        text(item.kind) &&
        Object.hasOwn(kinds, item.kind) &&
        typeof item.vip === "boolean" &&
        (item.blocked === null || strings(item.blocked)),
    )
  ) {
    throw Error("学校数据不完整，请刷新后重试。");
  }
  return value as SchoolSnapshot;
}

export function createSchoolApi(fetcher: typeof fetch = globalThis.fetch) {
  async function request(
    path: "" | "/community",
    signal?: AbortSignal,
    body?: SchoolAction & { revision: number },
  ): Promise<unknown> {
    const response = await fetcher("/api/author/schools" + path, {
      method: body ? "POST" : "GET",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      signal,
      ...(body && {
        headers: { "X-Author-Request": "1", "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
    const value: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const message = record(value) && text(value.error) ? value.error : "无法读取或保存学校数据。";
      throw Object.assign(Error(message), { status: response.status });
    }
    return value;
  }
  return {
    async load(signal?: AbortSignal) {
      return snapshot(await request("", signal));
    },
    async save(revision: number, action: SchoolAction, signal?: AbortSignal) {
      return snapshot(await request("", signal, { ...action, revision }));
    },
    async community(signal?: AbortSignal): Promise<SchoolCatalog> {
      const value = await request("/community", signal);
      if (
        !record(value) ||
        !list(value.boards, (b) => text(b.id) && text(b.zh)) ||
        !list(value.shopTypes, named) ||
        !list(value.groups, named) ||
        !list(value.items, (i) => named(i) && text(i.cat) && (i.category == null || text(i.category)))
      ) {
        throw Error("社区目录不完整，暂时无法编辑社区权限。");
      }
      return value as SchoolCatalog;
    },
  };
}
