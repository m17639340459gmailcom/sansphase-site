import { defaultCommunityBoards } from "../../community.ts";
import {
  communityBuiltinItems,
  communityShopCats,
  type ShopCategory,
  type ShopItem,
} from "../../community-rules.ts";
import { productParentBlock, requireSchool, type CommunityBlock, type State, type Student } from "./model.ts";

// Preview only. Dynamic boards and author-created shop groups use sample IDs.
const shopTypes = communityShopCats.map(({ id, name }) => ({
  id,
  name: id === "digital" ? "数字商品" : id === "goods" ? "实物" : name,
}));
const groups: ShopCategory[] = [{ id: "demo-ai", name: "AI 工具" }];
type Product = Pick<ShopItem, "id" | "name" | "cat" | "category">;
const items: Product[] = [
  { id: "demo-month", name: "GPT 月卡", cat: "digital", category: groups[0].id },
  { id: "demo-template", name: "工作流模板", cat: "digital" },
  ...communityBuiltinItems.filter((item) => item.id === "frame-orbit" || item.id === "card-makeup"),
  { id: "demo-book", name: "無相笔记本", cat: "goods" },
];
export const communityPreview = {
  boards: [{ id: "demo-news", zh: "AI 资讯" }, ...defaultCommunityBoards, { id: "campus-ncwu", zh: "华水校园" }],
  shopTypes,
  groups,
  items,
};

export function setCommunityBlocks(s: State, id: string, blocks: readonly CommunityBlock[]) {
  requireSchool(s, id).community = [...new Set(blocks)];
}

export function communityViewFor(s: State, user: Student) {
  const school = s.schools.find((a) => a.id === user.schoolId);
  const blocks = new Set(school?.community);
  const boards = communityPreview.boards.filter(
    (b) => (b.id !== "vip" || user.vip) && !blocks.has(`board:${b.id}`),
  );
  if (blocks.has("shop")) return { boards, shop: null };
  const checked = (key: CommunityBlock) => blocks.has(key);
  return {
    boards,
    shop: {
      categories: [...shopTypes, ...groups].filter((c) => !checked(`category:${c.id}`)),
      items: items.filter((item) => !productParentBlock(item, checked) && !checked(`product:${item.id}`)),
    },
  };
}
