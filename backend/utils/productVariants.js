import Product from "../products/models.js";

/**
 * Resolves a named variant/option on a product's structured `variantOptions` array.
 * Uses exact trimmed match first, then case-insensitive match.
 */
export function resolveVariantOption(product, variantName) {
  const options = product?.variantOptions;
  if (!Array.isArray(options) || options.length === 0 || !variantName) {
    return { option: null, index: -1 };
  }
  const needle = String(variantName).trim();
  if (!needle) return { option: null, index: -1 };

  let index = options.findIndex((o) => String(o?.name || "").trim() === needle);
  if (index === -1) {
    const lower = needle.toLowerCase();
    index = options.findIndex((o) => String(o?.name || "").trim().toLowerCase() === lower);
  }
  return index >= 0 ? { option: options[index], index } : { option: null, index: -1 };
}

/**
 * True if an option is a bundle whose stock is derived from component options.
 */
export function isLinkedBundleOption(product, option) {
  if (!option?.isBundle || !Array.isArray(option.bundleItems) || option.bundleItems.length === 0) {
    return false;
  }
  const options = product?.variantOptions || [];
  return option.bundleItems.every((itemName) => {
    const { option: comp } = resolveVariantOption({ variantOptions: options }, itemName);
    return comp && !(comp.isBundle && Array.isArray(comp.bundleItems) && comp.bundleItems.length > 0);
  });
}

/**
 * Returns effective available stock for a product + optional variant name.
 * For linked bundles, availability is the minimum stock among included items.
 */
export function getEffectiveVariantStock(product, variantOrOption = null) {
  const options = product?.variantOptions;
  if (!Array.isArray(options) || options.length === 0) {
    return Math.max(0, Number(product?.stock) || 0);
  }

  const option =
    typeof variantOrOption === "string"
      ? resolveVariantOption(product, variantOrOption).option
      : variantOrOption;

  if (!option) return 0;

  if (option.isBundle && Array.isArray(option.bundleItems) && option.bundleItems.length > 0) {
    const componentStocks = [];
    for (const itemName of option.bundleItems) {
      const { option: comp } = resolveVariantOption(product, itemName);
      if (!comp) {
        return Math.max(0, Number(option.stock) || 0);
      }
      componentStocks.push(Math.max(0, Number(comp.stock) || 0));
    }
    return componentStocks.length > 0 ? Math.min(...componentStocks) : 0;
  }

  return Math.max(0, Number(option.stock) || 0);
}

/**
 * Returns authoritative INR selling price, MRP, weight (grams), and SKU suffix
 * for a product + optional variant name.
 */
export function getEffectiveUnitPrice(product, variantName = null) {
  const fallbackWeight =
    product?.product_weight_g ||
    (product?.product_weight_ml ? product.product_weight_ml * 1.05 : 200);

  const { option } = resolveVariantOption(product, variantName);
  if (option) {
    const price =
      typeof option.price === "number" && Number.isFinite(option.price) && option.price >= 0
        ? option.price
        : Number(product?.price || 0);
    const originalPrice =
      option.original_price != null && Number(option.original_price) > 0
        ? Number(option.original_price)
        : null;
    const weightG =
      option.weight_g != null && Number(option.weight_g) > 0
        ? Number(option.weight_g)
        : fallbackWeight;
    const skuSuffix =
      (option.skuSuffix && String(option.skuSuffix).trim()) ||
      String(option.name || "").replace(/\s+/g, "");

    return {
      price,
      original_price: originalPrice,
      weight_g: weightG,
      skuSuffix,
      option,
    };
  }

  return {
    price: Number(product?.price || 0),
    original_price:
      product?.original_price != null && Number(product.original_price) > 0
        ? Number(product.original_price)
        : null,
    weight_g: fallbackWeight,
    skuSuffix: variantName ? String(variantName).trim().replace(/\s+/g, "") : "",
    option: null,
  };
}

/**
 * Computes total aggregate stock across purchasable non-bundle options
 * (or across all options when a product consists solely of standalone bundles).
 */
export function computeAggregateProductStock(variantOptions, fallbackStock = 0) {
  if (!Array.isArray(variantOptions) || variantOptions.length === 0) {
    return Math.max(0, Math.floor(Number(fallbackStock) || 0));
  }
  const nonLinked = variantOptions.filter(
    (v) => !(v?.isBundle && Array.isArray(v?.bundleItems) && v.bundleItems.length > 0)
  );
  const source = nonLinked.length > 0 ? nonLinked : variantOptions;
  return source.reduce((sum, v) => sum + Math.max(0, Math.floor(Number(v?.stock) || 0)), 0);
}

/**
 * Sanitizes and synchronizes `variantOptions`, `variants`, and aggregate `stock`
 * on admin/product create & update payloads.
 * Returns an error string on invalid input, or null when valid.
 */
export function normalizeVariantFields(fields) {
  if (!Array.isArray(fields.variantOptions)) {
    return null;
  }

  const seen = new Set();
  const normalized = [];

  for (const raw of fields.variantOptions) {
    const name = String(raw?.name || "").trim();
    if (!name) {
      return "Each product option must have a name.";
    }
    const lower = name.toLowerCase();
    if (seen.has(lower)) {
      return `Duplicate option name "${name}". Option names must be unique.`;
    }
    seen.add(lower);

    const price = Number(raw?.price);
    if (!Number.isFinite(price) || price < 0) {
      return `Price for option "${name}" must be a valid non-negative number.`;
    }

    let originalPrice = null;
    if (raw?.original_price !== undefined && raw?.original_price !== null && raw?.original_price !== "" && Number(raw.original_price) > 0) {
      originalPrice = Number(raw.original_price);
      if (!Number.isFinite(originalPrice) || originalPrice <= price) {
        return `Original price (MRP) for option "${name}" must be greater than its selling price.`;
      }
    }

    const stock = raw?.stock === "" || raw?.stock === undefined || raw?.stock === null
      ? 0
      : Math.floor(Number(raw.stock));
    if (!Number.isFinite(stock) || stock < 0) {
      return `Stock for option "${name}" must be a non-negative whole number.`;
    }

    let weightG = null;
    if (raw?.weight_g !== undefined && raw?.weight_g !== null && raw?.weight_g !== "" && Number(raw.weight_g) > 0) {
      weightG = Number(raw.weight_g);
      if (!Number.isFinite(weightG) || weightG < 0) {
        return `Weight for option "${name}" must be a valid non-negative number.`;
      }
    }

    const isBundle = Boolean(raw?.isBundle);
    const bundleItems = isBundle && Array.isArray(raw?.bundleItems)
      ? Array.from(new Set(raw.bundleItems.map((s) => String(s || "").trim()).filter(Boolean)))
      : [];

    normalized.push({
      name,
      skuSuffix: String(raw?.skuSuffix || "").trim(),
      price,
      original_price: originalPrice,
      image: String(raw?.image || "").trim(),
      stock,
      subtitle: String(raw?.subtitle || "").trim(),
      badge: String(raw?.badge || "").trim(),
      swatchColor: String(raw?.swatchColor || "").trim(),
      isBundle,
      bundleItems,
      weight_g: weightG,
    });
  }

  // Validate bundle references and mirror linked bundle stock
  const byLower = new Map(normalized.map((opt) => [opt.name.toLowerCase(), opt]));
  for (const opt of normalized) {
    if (opt.isBundle && opt.bundleItems.length > 0) {
      const validComponents = [];
      for (const compName of opt.bundleItems) {
        const comp = byLower.get(compName.toLowerCase());
        if (!comp) {
          return `Bundle "${opt.name}" references unknown option "${compName}".`;
        }
        if (comp.name.toLowerCase() === opt.name.toLowerCase()) {
          return `Bundle "${opt.name}" cannot include itself.`;
        }
        if (comp.isBundle && comp.bundleItems.length > 0) {
          return `Bundle "${opt.name}" cannot include another bundle ("${comp.name}").`;
        }
        validComponents.push(comp);
      }
      opt.bundleItems = validComponents.map((c) => c.name);
      opt.stock = Math.min(...validComponents.map((c) => c.stock));
    }
  }

  fields.variantOptions = normalized;

  if (normalized.length > 0) {
    fields.variants = normalized.map((o) => o.name);
    fields.stock = computeAggregateProductStock(normalized, fields.stock);
  }

  return null;
}

/**
 * Computes per-option index deltas for a list of order line items belonging to one product.
 * Expands linked bundle options into their component option indices.
 */
function buildOptionDeltas(product, items, { strictVariant = true } = {}) {
  const options = product?.variantOptions || [];
  const deltas = new Map(); // optionIndex -> qty
  let fallbackProductDelta = 0;

  for (const item of items) {
    const qty = Math.floor(Number(item.quantity) || 0);
    if (qty <= 0) continue;

    if (options.length === 0) {
      fallbackProductDelta += qty;
      continue;
    }

    const { option, index } = resolveVariantOption(product, item.variant);
    if (!option || index < 0) {
      if (strictVariant) {
        throw new Error(
          item.variant
            ? `Option "${item.variant}" is no longer available for ${product.name}`
            : `Please select an option for ${product.name}`
        );
      }
      fallbackProductDelta += qty;
      continue;
    }

    if (option.isBundle && Array.isArray(option.bundleItems) && option.bundleItems.length > 0) {
      let resolvedAll = true;
      const compIndices = [];
      for (const compName of option.bundleItems) {
        const { index: compIdx } = resolveVariantOption(product, compName);
        if (compIdx < 0) {
          resolvedAll = false;
          break;
        }
        compIndices.push(compIdx);
      }
      if (resolvedAll && compIndices.length > 0) {
        for (const compIdx of compIndices) {
          deltas.set(compIdx, (deltas.get(compIdx) || 0) + qty);
        }
        continue;
      }
    }

    deltas.set(index, (deltas.get(index) || 0) + qty);
  }

  // How much aggregate `product.stock` should change
  const hasNonLinked = options.some(
    (v) => !(v?.isBundle && Array.isArray(v?.bundleItems) && v.bundleItems.length > 0)
  );
  let aggregateDelta = fallbackProductDelta;
  for (const [idx, qty] of deltas.entries()) {
    const opt = options[idx];
    const isLinked = opt?.isBundle && Array.isArray(opt?.bundleItems) && opt.bundleItems.length > 0;
    if (!hasNonLinked || !isLinked) {
      aggregateDelta += qty;
    }
  }

  return { deltas, aggregateDelta };
}

/**
 * Validates combined stock across all cart/quote items without mutating the DB.
 * Catches cases where a single option + a linked bundle exceed shared stock.
 * Returns an error string or null when all items have sufficient stock.
 */
export function validateCartItemsStock(mergedItems, { mapById, mapByPid }, resolveFn) {
  const grouped = new Map();
  for (const item of mergedItems) {
    const product = resolveFn(item, mapById, mapByPid);
    if (!product) continue;
    const id = product._id.toString();
    if (!grouped.has(id)) grouped.set(id, { product, items: [] });
    grouped.get(id).items.push({ quantity: item.quantity, variant: item.variant || null });
  }

  for (const { product, items } of grouped.values()) {
    const { deltas, aggregateDelta } = buildOptionDeltas(product, items, { strictVariant: true });
    if (Array.isArray(product.variantOptions) && product.variantOptions.length > 0 && deltas.size > 0) {
      for (const [idx, needed] of deltas.entries()) {
        const opt = product.variantOptions[idx];
        const avail = Math.max(0, Number(opt?.stock || 0));
        if (avail < needed) {
          return `Insufficient stock for ${product.name} (${opt?.name || "selected option"})`;
        }
      }
    } else if (aggregateDelta > 0 && Math.max(0, Number(product.stock || 0)) < aggregateDelta) {
      return `Insufficient stock for ${product.name}`;
    }
  }
  return null;
}

/**
 * Atomically validates and deducts stock for order items (supports legacy stock,
 * single-option stock, and linked bundle options that share component inventory).
 */
export async function deductOrderItemsStock(orderItems, { session = null, productMap = null } = {}) {
  if (!Array.isArray(orderItems) || orderItems.length === 0) return;

  const grouped = new Map();
  for (const item of orderItems) {
    const id = (item.product?._id || item.product)?.toString();
    if (!id) continue;
    if (!grouped.has(id)) grouped.set(id, []);
    grouped.get(id).push(item);
  }

  const missingIds = [...grouped.keys()].filter((id) => {
    if (!productMap) return true;
    return productMap instanceof Map ? !productMap.has(id) : !productMap[id];
  });

  const fetchedMap = new Map();
  if (missingIds.length > 0) {
    const query = Product.find({ _id: { $in: missingIds } });
    if (session) query.session(session);
    const docs = await query;
    for (const d of docs) fetchedMap.set(d._id.toString(), d);
  }

  const getProductDoc = (id) => {
    if (productMap instanceof Map && productMap.has(id)) return productMap.get(id);
    if (productMap && !(productMap instanceof Map) && productMap[id]) return productMap[id];
    return fetchedMap.get(id);
  };

  for (const [productId, items] of grouped.entries()) {
    const product = getProductDoc(productId);
    if (!product) {
      throw new Error("Product not found");
    }

    const { deltas, aggregateDelta } = buildOptionDeltas(product, items, { strictVariant: true });

    if (Array.isArray(product.variantOptions) && product.variantOptions.length > 0 && deltas.size > 0) {
      const filter = { _id: product._id };
      const incUpdate = {};

      for (const [idx, qty] of deltas.entries()) {
        filter[`variantOptions.${idx}.stock`] = { $gte: qty };
        incUpdate[`variantOptions.${idx}.stock`] = -qty;
      }
      if (aggregateDelta > 0) {
        filter.stock = { $gte: aggregateDelta };
        incUpdate.stock = -aggregateDelta;
      }

      const updated = await Product.findOneAndUpdate(
        filter,
        { $inc: incUpdate },
        { new: true, ...(session ? { session } : {}) }
      );

      if (!updated) {
        throw new Error(`Insufficient stock for ${product.name}. Another customer may have just purchased the last unit.`);
      }
    } else if (aggregateDelta > 0) {
      const updated = await Product.findOneAndUpdate(
        { _id: product._id, stock: { $gte: aggregateDelta } },
        { $inc: { stock: -aggregateDelta } },
        { new: true, ...(session ? { session } : {}) }
      );
      if (!updated) {
        throw new Error(`Insufficient stock for ${product.name}. Another customer may have just purchased the last unit.`);
      }
    }
  }
}

/**
 * Restores stock for cancelled/abandoned/failed/returned order items.
 * Safely handles both legacy `product.stock` and `variantOptions` / linked bundles.
 */
export async function restoreOrderItemsStock(orderItems, { session = null } = {}) {
  if (!Array.isArray(orderItems) || orderItems.length === 0) return;

  const grouped = new Map();
  for (const item of orderItems) {
    const id = (item.product?._id || item.product)?.toString();
    if (!id) continue;
    if (!grouped.has(id)) grouped.set(id, []);
    grouped.get(id).push(item);
  }

  const ids = [...grouped.keys()];
  if (ids.length === 0) return;

  const query = Product.find({ _id: { $in: ids } }).select("name stock variantOptions");
  if (session) query.session(session);
  const products = await query;
  const productMap = new Map(products.map((p) => [p._id.toString(), p]));

  for (const [productId, items] of grouped.entries()) {
    const product = productMap.get(productId);
    if (!product) continue;

    const { deltas, aggregateDelta } = buildOptionDeltas(product, items, { strictVariant: false });
    const incUpdate = {};

    for (const [idx, qty] of deltas.entries()) {
      incUpdate[`variantOptions.${idx}.stock`] = qty;
    }
    if (aggregateDelta > 0) {
      incUpdate.stock = aggregateDelta;
    }

    if (Object.keys(incUpdate).length > 0) {
      await Product.updateOne(
        { _id: product._id },
        { $inc: incUpdate },
        session ? { session } : {}
      );
    }
  }
}
