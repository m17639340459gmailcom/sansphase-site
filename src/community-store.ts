import { communityHomeHref, stardustHref } from './community-routing.mjs';
import type { ShopItem } from './community-rules.ts';
import type { CommunityShopItem } from './community-pages.ts';
import type { Common, CommunityMe } from './community.ts';

// The existing shop catalogue uses fen. Display prices are never submitted to checkout.
export type CommunityProduct = {
  id: string;
  title: string;
  description: string;
  plan: string;
  cat?: ShopItem["cat"];
  price: number;
  cover: { src: string; alt: string };
};

export type CommunityStore = {
  products: readonly CommunityProduct[];
  // Initiate checkout only. Order amount, ownership and paid status belong to the server.
  beginCheckout?: (productId: string) => Promise<void>;
};

export function storeHeaderHTML({ t, esc, icons = {} }: Common, balance?: number, ownedOnly = false) {
  const wallet = balance === undefined ? '' : `<a class="community-store-balance" href="${stardustHref()}">${icons.sparkles || ''}${esc(balance)} ${t('星尘', 'stardust')}${icons.outward || ''}</a>`;
  return `<header class="community-store-head"><a class="community-store-back" href="${communityHomeHref}">${icons.left || '←'}${t('社区首页', 'Community home')}</a>`
    + `<h1>${ownedOnly ? t('我的兑换', 'My redemptions') : t('商店', 'Shop')}</h1>${wallet}</header>`;
}

const yuan = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' });
const listed = (item: CommunityProduct) => item.id.trim() && Number.isSafeInteger(item.price) && item.price > 0;
const eligible = (me: CommunityMe | null) => me?.uid && me.role === 'reader' && !me.owner
  && !me.management?.browsingAsReader && me.agreed && me.convention?.agreed !== false;

export type PaymentOffer = { product: CommunityProduct; linked: boolean; canBuy: boolean; pending: boolean };

export function paymentPrice(offer: PaymentOffer) {
  return yuan.format(offer.product.price / 100);
}

export function paymentActionHTML(offer: PaymentOffer, { esc, t }: Common) {
  return offer.canBuy
    ? `<button type="button" class="community-button is-small" data-action="community-checkout" data-id="${esc(offer.product.id)}"${offer.pending ? ' disabled' : ''}>${t('购买', 'Buy')}</button>`
    : '';
}

// Standalone priced products occupy the same grid as the community inventory.
export function productCardHTML(offer: PaymentOffer, common: Common) {
  const { esc } = common, item = offer.product;
  const cover = /^\/(?![\\/])/.test(item.cover.src)
    ? `<img src="${esc(item.cover.src)}" alt="${esc(item.cover.alt)}" loading="lazy" decoding="async">` : '';
  return `<article class="community-product">${cover}<h3>${esc(item.title)}</h3><p>${esc(item.description)}</p>`
    + `<footer><div><strong>${paymentPrice(offer)}</strong> <small>${esc(item.plan)}</small></div>`
    + paymentActionHTML(offer, common) + '</footer></article>';
}

export function createCommunityStore(store?: CommunityStore) {
  let pending = false;

  // A matching catalogue ID adds a payment option to the existing item.
  // Insufficient stardust alone does not prohibit a money purchase.
  function offers(me: CommunityMe | null, items: readonly CommunityShopItem[], tab: string) {
    const result = new Map<string, PaymentOffer>();
    if (!store?.products.length || tab === 'mine' || me?.shopBlocked) return result;
    const inventory = new Map(items.map(item => [item.id, item]));
    const enabled = Boolean(store.beginCheckout && eligible(me));
    for (const product of store.products) {
      if (!listed(product) || result.has(product.id)) continue;
      const item = inventory.get(product.id);
      // A filtered linked item must not reappear as a standalone purchase.
      if (me?.shopScope && !item) continue;
      if (tab !== 'all' && tab !== (item?.cat ?? product.cat) && tab !== item?.category) continue;
      const available = !item || (item.active && !item.state.owned && (item.state.ok || item.state.code === 'short'));
      result.set(product.id, { product, linked: Boolean(item), canBuy: enabled && available, pending });
    }
    return result;
  }

  async function checkout(id: string, me: CommunityMe | null, items: readonly CommunityShopItem[], tab: string, update: (busy: boolean) => void) {
    if (pending || !store?.beginCheckout || !offers(me, items, tab).get(id)?.canBuy) return;
    pending = true;
    try {
      update(true);
      await store.beginCheckout(id);
    } finally {
      pending = false;
      update(false);
    }
  }

  return { offers, checkout };
}
