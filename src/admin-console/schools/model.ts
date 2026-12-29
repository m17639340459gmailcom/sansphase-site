// The API enforces access. The console shares display rules with the local simulation.
export const pageLabels = {
  works: "作品",
  resources: "资源中心",
  software: "软件推荐",
  about: "关于我",
  contact: "联系方式",
};
export type Page = keyof typeof pageLabels;
export const kinds = { book: "书籍", guide: "指南", article: "文章", work: "作品", software: "软件" };
export type CommunityBlock = "shop" | `board:${string}` | `category:${string}` | `product:${string}`;
// Inherited exclusions never overwrite the school's selection for an individual product.
export function productParentBlock(
  item: { cat: string; category?: string | null },
  checked: (key: CommunityBlock) => boolean,
) {
  if (checked("shop")) return "shop";
  if (checked(`category:${item.cat}`)) return "type";
  if (item.category && checked(`category:${item.category}`)) return "group";
  return null;
}
export type School = {
  id: string;
  name: string;
  code: string;
  enabled: boolean;
  free: boolean;
  pages: Page[];
  community?: CommunityBlock[];
};
export type Student = { uid: string; name: string; schoolId: string | null; joined: string; vip: boolean };
export type Move = {
  id: string;
  uid: string;
  from: string;
  to: string | null;
  date: string;
  status: "pending" | "approved" | "rejected";
};
export type Entry = {
  id: string;
  title: string;
  kind: keyof typeof kinds;
  vip: boolean;
  blocked: string[] | null;
};
export type State = { schools: School[]; students: Student[]; requests: Move[]; items: Entry[] };
export type Publication = Omit<Entry, "blocked"> & { previousId?: string };
export const parentPage: Record<Entry["kind"], Page> = {
  book: "resources",
  guide: "resources",
  article: "about",
  work: "works",
  software: "software",
};

// Only the local preview imports the simulation below.
export function initialState(): State {
  const sample = (
    id: string,
    title: string,
    kind: Entry["kind"],
    vip = false,
    blocked: string[] | null = [],
  ): Entry => ({ id, title, kind, vip, blocked });
  return {
    schools: [
      { id: "ncwu", name: "华北水利水电大学", code: "ncwu-demo", enabled: true, free: true, pages: [] },
      { id: "example", name: "示例大学", code: "example-demo", enabled: true, free: false, pages: [] },
    ],
    students: Array.from({ length: 20 }, (_, i) => ({
      uid: String(900001 + i),
      name: "演示用户" + String(i + 1).padStart(2, "0"),
      schoolId: i < 14 ? "ncwu" : "example",
      vip: i >= 4 && i < 12,
      joined: new Date(Date.now() - (1 + i) * 86400000).toISOString(),
    })),
    requests: [
      {
        id: "example-request",
        uid: "900004",
        from: "ncwu",
        to: "example",
        date: new Date().toISOString(),
        status: "pending",
      },
    ],
    items: [
      sample("github", "GitHub 小白入门指南", "guide", false, ["ncwu"]),
      sample("book1", "图解 Agent 工作原理", "book", true),
      sample("book2", "山海经", "book"),
      sample("book3", "道德经", "book"),
      sample("book4", "孙子兵法", "book"),
      sample("demo-book", "资源中心演示1", "book", true),
      sample("demo-blog", "博客文章演示1", "article"),
      sample("demo-work", "作品演示1", "work"),
      sample("demo-software", "软件推荐演示1", "software"),
      sample("server-draft", "运营直发示例 · 未设置学校范围", "article", false, null),
    ],
  };
}
export function requireSchool(s: State, id: string) {
  const school = s.schools.find((x) => x.id === id);
  if (!school) throw Error("找不到这所学校");
  return school;
}
export function createSchool(s: State, raw: string) {
  const name = raw.trim();
  if (!name || name.length > 60) throw Error("学校名称需要 1 至 60 个字");
  if (s.schools.some((x) => x.name === name)) throw Error("学校已存在");
  const school: School = {
    id: crypto.randomUUID(),
    name,
    enabled: true,
    free: false,
    code: crypto.randomUUID(),
    pages: [],
  };
  s.schools.push(school);
  return school;
}
export function changeCode(a: School) {
  a.code = crypto.randomUUID();
}
export function enroll(s: State, code: string, raw: string) {
  const a = s.schools.find((x) => x.code === code && x.enabled);
  if (!a) throw Error("学校链接已失效");
  const name = raw.trim();
  if (!name || name.length > 30) throw Error("请检查昵称");
  const uid = String(910001 + s.students.length);
  s.students.unshift({ uid, name, joined: new Date().toISOString(), vip: false, schoolId: a.id });
  return uid;
}
export function moveRequest(s: State, uid: string, to: string | null) {
  const u = s.students.find((x) => x.uid === uid);
  if (!u?.schoolId || u.schoolId === to) throw Error("请检查当前学校");
  if (to !== null) requireSchool(s, to);
  if (s.requests.some((x) => x.uid === uid && x.status === "pending")) throw Error("申请正在处理");
  s.requests.unshift({
    id: crypto.randomUUID(),
    uid,
    from: u.schoolId,
    to,
    date: new Date().toISOString(),
    status: "pending",
  });
}
export function applyMove(s: State, id: string, approve: boolean) {
  const r = s.requests.find((x) => x.id === id && x.status === "pending");
  const u = s.students.find((x) => x.uid === r?.uid);
  if (!r || !u || u.schoolId !== r.from) throw Error("该申请已处理或学校已变更");
  if (approve) u.schoolId = r.to;
  r.status = approve ? "approved" : "rejected";
}
export function isBlocked(entry: Entry, schoolId: string) {
  // null = server publication pending school selection, even for future schools.
  return entry.blocked === null || entry.blocked.includes(schoolId);
}
export function readingAccess(s: State, u: Student, entry: Entry) {
  const school = s.schools.find((a) => a.id === u.schoolId);
  if (school && (school.pages.includes(parentPage[entry.kind]) || isBlocked(entry, school.id)))
    return "hidden";
  return entry.vip && !u.vip && !school?.free ? "trial" : "read";
}
export function setBlocked(s: State, schoolId: string, entryId: string, blocked: boolean) {
  const e = s.items.find((x) => x.id === entryId);
  if (!e) throw Error("内容已变更");
  if (isBlocked(e, schoolId) === blocked) return;
  const ids = new Set(e.blocked ?? s.schools.map((a) => a.id));
  if (blocked) ids.add(schoolId);
  else ids.delete(schoolId);
  e.blocked = [...ids];
}
export function setPublication(s: State, data: Publication, blocked: string[] | null) {
  const { previousId, ...entry } = data;
  let pos = s.items.findIndex((x) => x.id === entry.id);
  if (pos === -1)
    pos = s.items.findIndex(
      (x) =>
        x.id === previousId || (x.title === entry.title && x.kind === entry.kind && x.id.startsWith("demo-")),
    );
  if (pos !== -1) s.items.splice(pos, 1);
  s.items.unshift({ ...entry, blocked });
}
