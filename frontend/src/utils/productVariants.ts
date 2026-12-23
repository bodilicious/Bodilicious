import type { Product, VariantOption } from '../types';

/**
 * Resolves a selected variant/option name against `product.variantOptions`.
 * Matches exact trimmed name first, then case-insensitively.
 */
export function resolveVariantOption(
  product: Pick<Product, 'variantOptions'> | null | undefined,
  variantName: string | null | undefined
): VariantOption | null {
  const options = product?.variantOptions;
  if (!Array.isArray(options) || options.length === 0 || !variantName) return null;
  const needle = variantName.trim();
  if (!needle) return null;
  return (
    options.find((o) => o.name.trim() === needle) ??
    options.find((o) => o.name.trim().toLowerCase() === needle.toLowerCase()) ??
    null
  );
}

/**
 * Returns whether the product requires option/variant selection before adding to bag.
 */
export function productHasOptions(product: Pick<Product, 'variants' | 'variantOptions'> | null | undefined): boolean {
  return Boolean(
    (product?.variantOptions && product.variantOptions.length > 0) ||
    (product?.variants && product.variants.length > 0)
  );
}

/**
 * Returns effective available stock for a product or specific variant option.
 * Linked bundle options take the minimum stock of their included component items.
 */
export function getEffectiveVariantStock(
  product: Pick<Product, 'stock' | 'variantOptions'> | null | undefined,
  variantName?: string | null
): number {
  const options = product?.variantOptions;
  if (!Array.isArray(options) || options.length === 0) {
    return Math.max(0, Number(product?.stock ?? 0));
  }

  const option = variantName ? resolveVariantOption(product, variantName) : null;
  if (!option) {
    // If no variant selected yet, sum/max availability across options determines if product is purchasable
    return Math.max(0, Number(product?.stock ?? 0));
  }

  if (option.isBundle && Array.isArray(option.bundleItems) && option.bundleItems.length > 0) {
    const compStocks: number[] = [];
    for (const itemName of option.bundleItems) {
      const comp = resolveVariantOption(product, itemName);
      if (!comp) return Math.max(0, Number(option.stock ?? 0));
      compStocks.push(Math.max(0, Number(comp.stock ?? 0)));
    }
    return compStocks.length > 0 ? Math.min(...compStocks) : 0;
  }

  return Math.max(0, Number(option.stock ?? product?.stock ?? 0));
}

/**
 * Returns the selling price and MRP (original_price) for a product + optional variant.
 */
export function getVariantUnitPrice(
  product: Pick<Product, 'price' | 'original_price' | 'variantOptions'> | null | undefined,
  variantName?: string | null
): { price: number; original_price?: number } {
  const option = resolveVariantOption(product, variantName);
  if (option && typeof option.price === 'number' && Number.isFinite(option.price)) {
    return {
      price: option.price,
      original_price:
        option.original_price && option.original_price > option.price
          ? option.original_price
          : undefined,
    };
  }
  const basePrice = Number(product?.price ?? 0);
  const baseOriginal =
    product?.original_price && product.original_price > basePrice
      ? product.original_price
      : undefined;
  return { price: basePrice, original_price: baseOriginal };
}

/**
 * Returns the best image URL for a product + optional variant (falling back to product.images[0]).
 */
export function getVariantDisplayImage(
  product: Pick<Product, 'images' | 'variantOptions'> | null | undefined,
  variantName?: string | null
): string {
  const option = resolveVariantOption(product, variantName);
  if (option?.image) return option.image;
  return product?.images?.[0] || '';
}

/**
 * Computes the min/max price range across structured options for catalog cards & SEO.
 */
export function getProductPriceRange(
  product: Pick<Product, 'price' | 'variantOptions'> | null | undefined
): { minPrice: number; maxPrice: number; hasRange: boolean } {
  const options = product?.variantOptions;
  if (!Array.isArray(options) || options.length === 0) {
    const p = Number(product?.price ?? 0);
    return { minPrice: p, maxPrice: p, hasRange: false };
  }
  const prices = options
    .map((o) => Number(o.price))
    .filter((p) => Number.isFinite(p) && p >= 0);
  if (prices.length === 0) {
    const p = Number(product?.price ?? 0);
    return { minPrice: p, maxPrice: p, hasRange: false };
  }
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  return { minPrice, maxPrice, hasRange: maxPrice > minPrice };
}

/**
 * Human-readable label for a product's selected variant in Cart / Checkout / Orders.
 */
export function getVariantFieldLabel(
  product: Pick<Product, 'variantLabel' | 'variantOptions'> | null | undefined
): string {
  if (product?.variantLabel?.trim()) return product.variantLabel.trim();
  if (product?.variantOptions && product.variantOptions.length > 0) return 'Option';
  return 'Shade';
}

/**
 * Returns the maximum total quantity allowed for `(product, variantName)` in a cart,
 * accounting for stock already committed to OTHER line items of the same product
 * (for example, individual Watermelon balms + Complete Collection bundles sharing stock).
 */
export function getMaxAllowedCartQty(
  product: Pick<Product, 'pid' | 'stock' | 'variantOptions'> | null | undefined,
  variantName: string | null | undefined,
  cartItems: Array<{ product?: Pick<Product, 'pid'> | null; variant?: string | null; quantity?: number }>
): number {
  if (!product) return 0;
  const targetVar = (variantName || '').trim().toLowerCase();
  const options = product.variantOptions;

  if (!Array.isArray(options) || options.length === 0) {
    const otherQty = cartItems.reduce((sum, item) => {
      if (item.product?.pid !== product.pid) return sum;
      if ((item.variant || '').trim().toLowerCase() === targetVar) return sum;
      return sum + Math.max(0, Number(item.quantity || 0));
    }, 0);
    return Math.max(0, Math.max(0, Number(product.stock ?? 0)) - otherQty);
  }

  const targetOpt = resolveVariantOption(product, variantName);
  if (!targetOpt) return 0;

  // Tally how much of each component/option is already reserved by OTHER cart rows
  const reserved = new Map<string, number>();
  for (const item of cartItems) {
    if (item.product?.pid !== product.pid) continue;
    const itemVar = (item.variant || '').trim().toLowerCase();
    if (itemVar === targetVar) continue;
    const qty = Math.max(0, Number(item.quantity || 0));
    if (qty <= 0) continue;

    const opt = resolveVariantOption(product, item.variant);
    if (!opt) continue;
    if (opt.isBundle && Array.isArray(opt.bundleItems) && opt.bundleItems.length > 0) {
      for (const compName of opt.bundleItems) {
        const key = compName.trim().toLowerCase();
        reserved.set(key, (reserved.get(key) || 0) + qty);
      }
    } else {
      const key = opt.name.trim().toLowerCase();
      reserved.set(key, (reserved.get(key) || 0) + qty);
    }
  }

  if (targetOpt.isBundle && Array.isArray(targetOpt.bundleItems) && targetOpt.bundleItems.length > 0) {
    const remaining = targetOpt.bundleItems.map((compName) => {
      const comp = resolveVariantOption(product, compName);
      if (!comp) return Math.max(0, Number(targetOpt.stock ?? 0));
      const used = reserved.get(comp.name.trim().toLowerCase()) || 0;
      return Math.max(0, Math.max(0, Number(comp.stock ?? 0)) - used);
    });
    return remaining.length > 0 ? Math.min(...remaining) : 0;
  }

  const used = reserved.get(targetOpt.name.trim().toLowerCase()) || 0;
  return Math.max(0, Math.max(0, Number(targetOpt.stock ?? product.stock ?? 0)) - used);
}
