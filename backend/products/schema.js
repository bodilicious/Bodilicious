import { z } from "zod";

/*
  PRODUCT CREATION
  - No rating
  - No reviews
  - No isActive
  - No extra fields allowed
*/
const baseProductSchema = z
  .object({
    pid: z.string().min(1, "Product ID is required"),
    name: z.string().min(1, "Name is required"),
    slug: z.string().optional(),
    brand: z.string().optional(),
    images: z
      .array(z.string().url("Each image must be a valid URL"))
      .min(1, "At least one image is required"),
    description: z.string().min(1, "Description is required"),

    category: z.enum(["skin", "hair", "body", "makeup", "lip", "other"]),
    sub_category: z.string().optional(),
    product_type: z.string().optional(),
    item_form: z.string().optional(),
    // Exact Google product taxonomy path — see the note on the Mongoose field.
    // Not enum-validated here because the taxonomy has ~5,500 nodes and Google
    // revises it; `scripts/fix_product_taxonomy.js` validates against the real
    // list. Kept in this .strict() schema so an admin edit isn't rejected 400.
    google_product_category: z.string().max(300).optional(),

    ingredients: z.object({
      key_actives: z.array(z.string()).optional(),
      botanical_extracts: z.array(z.string()).optional(),
      others: z.array(z.string()).optional(),
    }).optional(),

    benefits: z.array(z.string()).optional(),
    concerns_targeted: z.array(z.string()).optional(),

    usage: z.object({
      time: z.string().optional(),
      frequency: z.string().optional(),
      routine_step: z.string().optional(),
    }).optional(),

    price: z.number().min(0, "Price must be non-negative"),
    original_price: z.number().min(0, "Original price must be non-negative").optional().nullable(),
    price_inr: z.number().min(0).optional(),
    stock: z.number().int("Stock must be an integer").min(0, "Stock cannot be negative"),

    product_weight_ml: z.number().optional(),
    product_weight_g: z.number().optional(),
    availability: z.string().optional(),

    skin_type_suitable: z.array(z.string()).optional(),
    skin_type_not_suitable: z.array(z.string()).optional(),
    hair_type_suitable: z.array(z.string()).optional(),

    how_to_use: z.array(z.string()).optional(),
    tips: z.array(z.string()).optional(),
    texture: z.string().optional(),
    warnings: z.array(z.string()).optional(),
    is_active_based: z.boolean().optional(),
    seo_keywords: z.object({
      primary: z.array(z.string()).optional(),
      secondary: z.array(z.string()).optional(),
    }).optional(),

    // Editorial SEO overrides. Lengths mirror the Mongoose maxlengths so a value
    // that would be silently truncated by Mongoose is rejected here instead.
    // NOTE: this schema is .strict() — omitting a field here makes the whole
    // request 400 rather than dropping just that field.
    seo_title: z.string().max(200).optional(),
    seo_description: z.string().max(500).optional(),
    seo_h1: z.string().max(200).optional(),
    seo_h2: z.array(z.string()).optional(),
    seo_image_alt: z.string().max(300).optional(),
    variantLabel: z.string().max(100).optional(),
    variantOptions: z
      .array(
        z.object({
          name: z.string().min(1, "Option name cannot be empty").trim(),
          skuSuffix: z.string().max(60).optional(),
          price: z.number().min(0, "Option price must be non-negative"),
          original_price: z.number().min(0).optional().nullable(),
          image: z.string().optional(),
          stock: z.number().int("Option stock must be an integer").min(0).optional(),
          subtitle: z.string().max(200).optional(),
          badge: z.string().max(60).optional(),
          swatchColor: z.string().max(40).optional(),
          isBundle: z.boolean().optional(),
          bundleItems: z.array(z.string()).optional(),
          weight_g: z.number().min(0).optional().nullable(),
        })
      )
      .refine(
        (items) => new Set(items.map((i) => i.name.trim().toLowerCase())).size === items.length,
        "Option names must be unique"
      )
      .optional(),

    variants: z
      .array(z.string().min(1, "Variant names cannot be empty").trim())
      .refine(
        (items) => new Set(items).size === items.length,
        "Variant names must be unique"
      )
      .optional(),

    // Both fields required per entry — a question with no answer makes the
    // whole FAQPage block invalid, so reject it at the edge rather than
    // emitting broken structured data.
    faqs: z.array(z.object({
      question: z.string().min(1).max(300),
      answer: z.string().min(1).max(1000),
    })).optional(),
  })
  .strict();

/*
  PRODUCT UPDATE
  - Partial updates
  - Still no forbidden fields
*/
export const createProductSchema = baseProductSchema.refine(
  (data) => {
    if (data.original_price != null && data.original_price > 0 && data.price != null) {
      return data.original_price > data.price;
    }
    return true;
  },
  {
    message: "Original price (MRP) must be greater than the selling price",
    path: ["original_price"],
  }
);

export const updateProductSchema =
  baseProductSchema.partial().strict().refine(
    (data) => {
      if (data.original_price != null && data.original_price > 0 && data.price != null) {
        return data.original_price > data.price;
      }
      return true;
    },
    {
      message: "Original price (MRP) must be greater than the selling price",
      path: ["original_price"],
    }
  );

/*
  REVIEW CREATION
  - user comes from req.user
  - client cannot fake identity
*/
export const createReviewSchema = z
  .object({
    rating: z
      .number()
      .min(1, "Rating must be at least 1")
      .max(5, "Rating cannot exceed 5"),

    comment: z.string().trim().optional(),
  })
  .strict();
