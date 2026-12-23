/**
 * Standalone, single-product seed script for the Bodilicious pH Lip Balm.
 * Touches ONLY `pid: "BD-PH-LIP"` — never modifies or deletes any other product.
 *
 * Usage (Windows CMD / PowerShell / macOS / Linux):
 *   node scripts/seed_christmas_lip_balms.js --mongo-uri="<your-uri>" --db-name="<db-name>"
 *
 * Optional price/stock overrides:
 *   node scripts/seed_christmas_lip_balms.js --mongo-uri="<your-uri>" --db-name="<db-name>" --single-price=399 --bundle-price=999 --bundle-mrp=1197 --stock=25
 *   Add --force-update to overwrite if BD-PH-LIP already exists.
 */
import mongoose from "mongoose";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import Product from "../products/models.js";
import { normalizeVariantFields } from "../utils/productVariants.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, "..", ".env") });

function getArg(name, fallback) {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

const SINGLE_PRICE = Number(getArg("single-price", process.env.SINGLE_PRICE || 399));
const SINGLE_MRP_RAW = getArg("single-mrp", process.env.SINGLE_MRP || "");
const SINGLE_MRP = SINGLE_MRP_RAW ? Number(SINGLE_MRP_RAW) : null;
const BUNDLE_PRICE = Number(getArg("bundle-price", process.env.BUNDLE_PRICE || 999));
const BUNDLE_MRP = Number(getArg("bundle-mrp", process.env.BUNDLE_MRP || SINGLE_PRICE * 3));
const OPTION_STOCK = Math.max(0, Math.floor(Number(getArg("stock", process.env.OPTION_STOCK || 25))));
const FORCE_UPDATE = process.argv.includes("--force-update");

export function buildChristmasLipBalmProduct({
  singlePrice = SINGLE_PRICE,
  singleMrp = SINGLE_MRP,
  bundlePrice = BUNDLE_PRICE,
  bundleMrp = BUNDLE_MRP,
  stock = OPTION_STOCK,
} = {}) {
  const validSingleMrp = singleMrp && singleMrp > singlePrice ? singleMrp : null;
  const validBundleMrp = bundleMrp && bundleMrp > bundlePrice ? bundleMrp : null;

  const doc = {
    pid: "BD-PH-LIP",
    name: "Bodilicious pH Lip Balm",
    slug: "bodilicious-ph-lip-balm",
    brand: "Bodilicious",
    images: [
      "/products/christmas-lip-balm-collection.jpg",
      "/products/christmas-lip-balm-watermelon.jpg",
      "/products/christmas-lip-balm-apple.jpg",
      "/products/christmas-lip-balm-strawberry.jpg",
    ],
    description:
      "<p><strong>Sweet as the frost. A winter's kiss kept in your pocket.</strong></p>" +
      "<p>Meet the Bodilicious <strong>pH Lip Balm</strong> — a cushiony, colour-changing pocket lip balm that reacts to your lips' natural pH to reveal a custom, flattering rosy tint unique to you.</p>" +
      "<p>Enriched with <strong>Shea Butter</strong>, <strong>Cocoa Butter</strong>, <strong>Almond Oil</strong>, and <strong>Argan Oil</strong>, it melts effortlessly onto dry lips for deep winter nourishment without stickiness. Buy your favourite fruit compact on its own (₹399) or save with the complete 3-piece festive bundle (₹999).</p>" +
      "<ul>" +
      "<li><strong>Watermelon</strong> — Refreshing, juicy pH-adaptive tint in a playful watermelon slice compact.</li>" +
      "<li><strong>Red Apple</strong> — Crisp orchard comfort with a personalised, dewy flush.</li>" +
      "<li><strong>Strawberry</strong> — Berry-sweet nourishment that adapts to your unique lip tone.</li>" +
      "<li><strong>Complete Bundle (All 3)</strong> — All three pH lip balms combined in our festive gift box.</li>" +
      "</ul>",
    category: "lip",
    sub_category: "lip balm",
    product_type: "pH Lip Balm",
    item_form: "Balm",
    google_product_category:
      "Health & Beauty > Personal Care > Cosmetics > Skin Care > Lip Balms & Treatments > Lip Balms",
    ingredients: {
      key_actives: ["Shea Butter", "Cocoa Butter"],
      botanical_extracts: ["Sweet Almond Oil", "Argan Oil"],
      others: [],
    },
    benefits: [
      "pH-reactive custom lip tint",
      "Deeply nourishes dry, chapped lips",
      "Long-lasting winter moisture barrier",
      "Pocket-friendly festive compact",
    ],
    concerns_targeted: ["hydration", "dry lips"],
    usage: {
      time: "AM / PM",
      frequency: "Daily, as needed",
      routine_step: "Lip Care",
    },
    price: singlePrice,
    original_price: validSingleMrp,
    price_inr: singlePrice,
    stock: stock * 3,
    product_weight_g: 15,
    availability: stock > 0 ? "In Stock" : "Out of Stock",
    skin_type_suitable: ["Dry", "Normal", "Sensitive", "Combination", "All Skin Types"],
    how_to_use: [
      "Slide open the pocket fruit compact.",
      "Swipe an even layer across clean, dry lips and wait a few seconds for your natural pH tint to develop.",
      "Reapply whenever your lips need extra moisture or a fresh wash of colour.",
    ],
    tips: [
      "Apply one swipe for a soft everyday flush, or layer for a deeper rosy tint.",
    ],
    texture: "Rich, non-sticky cushiony balm",
    seo_keywords: {
      primary: ["pH lip balm", "colour changing pH lip balm", "Christmas fruit lip balm"],
      secondary: ["shea butter cocoa butter almond oil argan oil lip balm", "Bodilicious pH lip balm trio"],
    },
    seo_title: "Bodilicious pH Lip Balm — Singles & 3-Piece Bundle",
    seo_description:
      "pH-reactive colour-changing lip balm with Shea Butter, Cocoa Butter, Almond Oil & Argan Oil. ₹399 each or ₹999 for the 3-piece bundle.",
    faqs: [
      {
        question: "How does a pH lip balm work?",
        answer:
          "It reacts with the natural pH level and moisture of your lips within seconds of application, shifting from clear/soft pastel in the pan to a personalised rosy tint tailored to your skin tone.",
      },
      {
        question: "Can I buy one flavour or all three together?",
        answer:
          "Yes — select Watermelon, Red Apple, or Strawberry individually for ₹399 each, or choose Complete Collection (All 3) for ₹999 (saving ₹198).",
      },
    ],
    variantLabel: "Choose Flavour / Bundle",
    variantOptions: [
      {
        name: "Watermelon",
        skuSuffix: "WATERMELON",
        price: singlePrice,
        original_price: validSingleMrp,
        image: "/products/christmas-lip-balm-watermelon.jpg",
        stock,
        subtitle: "Single pH Lip Balm · Custom rosy tint",
        badge: "",
        swatchColor: "#E11D48",
        isBundle: false,
        bundleItems: [],
        weight_g: 15,
      },
      {
        name: "Red Apple",
        skuSuffix: "APPLE",
        price: singlePrice,
        original_price: validSingleMrp,
        image: "/products/christmas-lip-balm-apple.jpg",
        stock,
        subtitle: "Single pH Lip Balm · Custom rosy tint",
        badge: "",
        swatchColor: "#DC2626",
        isBundle: false,
        bundleItems: [],
        weight_g: 15,
      },
      {
        name: "Strawberry",
        skuSuffix: "STRAWBERRY",
        price: singlePrice,
        original_price: validSingleMrp,
        image: "/products/christmas-lip-balm-strawberry.jpg",
        stock,
        subtitle: "Single pH Lip Balm · Custom rosy tint",
        badge: "",
        swatchColor: "#F43F5E",
        isBundle: false,
        bundleItems: [],
        weight_g: 15,
      },
      {
        name: "Complete Collection (All 3)",
        skuSuffix: "TRIO-BUNDLE",
        price: bundlePrice,
        original_price: validBundleMrp,
        image: "/products/christmas-lip-balm-collection.jpg",
        stock,
        subtitle: "All 3 pH Lip Balms combined in festive gift box",
        badge: "Bundle · Save ₹198",
        swatchColor: "#8B0000",
        isBundle: true,
        bundleItems: ["Watermelon", "Red Apple", "Strawberry"],
        weight_g: 45,
      },
    ],
    isActive: true,
  };

  const err = normalizeVariantFields(doc);
  if (err) throw new Error(err);
  return doc;
}

async function run() {
  const MONGO_URI = getArg("mongo-uri", process.env.MONGO_URI);
  const DB_NAME = getArg("db-name", process.env.DB_NAME || "bodilicious");

  if (!MONGO_URI) {
    console.error("ERROR: MONGO_URI is not set. Pass --mongo-uri=\"...\" or set it in .env.");
    process.exit(1);
  }

  await mongoose.connect(MONGO_URI, { dbName: DB_NAME });
  console.log(`Connected to MongoDB (db: ${DB_NAME})`);

  const doc = buildChristmasLipBalmProduct();

  if (FORCE_UPDATE) {
    const res = await Product.updateOne(
      { pid: doc.pid },
      { $set: doc },
      { upsert: true, runValidators: true }
    );
    console.log(
      res.upsertedCount
        ? `Inserted ${doc.pid} (${doc.name})`
        : `Updated ${doc.pid} (${doc.name})`
    );
  } else {
    const existing = await Product.findOne({ pid: doc.pid }).select("_id pid name").lean();
    if (existing) {
      console.log(`Skipped: ${doc.pid} already exists (pass --force-update to overwrite).`);
    } else {
      await Product.create(doc);
      console.log(`Inserted ${doc.pid} (${doc.name})`);
    }
  }

  await mongoose.disconnect();
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  run().catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  });
}
