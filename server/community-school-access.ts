import { createHash } from 'node:crypto';
import { communityShopCats, type ShopItem } from '../src/community-rules.ts';
import { fail } from './community-db.ts';
import type { CommunityStore } from './community-store.ts';

// The signed account service supplies restrictions only. No school data grants
// membership, a staff role or ownership, and no policy is persisted in HK.
export function communitySchoolAccess(blocks?: readonly string[]) {
  if (blocks !== undefined && (!Array.isArray(blocks) || blocks.some(entry =>
    typeof entry !== 'string' || !/^(?:shop|(?:board|category|product):[a-zA-Z0-9_-]{1,128})$/.test(entry))))
    throw fail('社区访问设置暂不可用。', 503);
  const rules = new Set(blocks);
  const blockedBoards = [...rules].filter(entry => entry.startsWith('board:')).map(entry => entry.slice(6)).sort();
  const shopRules = [...rules].filter(entry => !entry.startsWith('board:')).sort();
  const shopBlocked = rules.has('shop');
  const boardAllowed = (id: string) => !rules.has('board:' + id);
  const categoryAllowed = (id: string) => !shopBlocked && !rules.has('category:' + id);
  const itemAllowed = (item: Pick<ShopItem, 'id' | 'cat' | 'category'>) => categoryAllowed(item.cat)
    && (!item.category || categoryAllowed(item.category)) && !rules.has('product:' + item.id);
  return {
    blockedBoards, boardAllowed, shopBlocked, categoryAllowed, itemAllowed,
    shopLimited: shopRules.length > 0,
    boardCatalog(store: CommunityStore) {
      const catalog = store.boards.catalog();
      return blockedBoards.length ? { ...catalog, blockedBoards, items: catalog.items.filter(board => boardAllowed(board.id)) } : catalog;
    },
    // Invalidate stale item dialogs without sending hidden item IDs to clients.
    navigation: {
      ...(blockedBoards.length ? { blockedBoards } : {}),
      ...(shopBlocked ? { shopBlocked: true } : {}),
      ...(shopRules.length ? { shopScope: createHash('sha256').update(JSON.stringify(shopRules)).digest('hex') } : {}),
    },
  };
}

export function communitySchoolCatalog(store: CommunityStore) {
  return {
    boards: store.boards.list().map(({ id, zh }) => ({ id, zh })),
    shopTypes: communityShopCats.map(({ id, name }) => ({ id, name })),
    groups: store.economy.categories().map(({ id, name }) => ({ id, name })),
    items: store.economy.items().filter(item => item.active).map(({ id, name, cat, category }) =>
      ({ id, name, cat, ...(category ? { category } : {}) })),
  };
}
