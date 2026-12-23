import mongoose from "mongoose";
import UserProfile from "./models.js";
import Product from "../products/models.js";
import Order, { customerVisibleOrderFilter } from "../tracker/models.js";
import admin from "../config/firebaseAdmin.js";
import { sendVerificationEmail, sendPasswordResetEmail } from "../email/emailService.js";
import { logAction } from "../admin/controller.js";
/*
  GET PROFILE
  GET /api/v1/user
*/
export const getProfile = async (req, res) => {
  try {
    // Slim projections: only send what the frontend actually uses.
    // cartHistory and productViewCounts are analytics-only and never read by the client.
    const productCardFields = 'pid name price original_price images rating ratingCount stock category brand variants variantLabel variantOptions';

    const user = await UserProfile.findById(req.user._id, {
      // Exclude heavy analytics arrays that the frontend never reads
      cartHistory: 0,
      productViewCounts: 0,
      // Cap recentlyBought at DB level to avoid inflating the profile payload
      // for long-time customers who have bought many different products.
      recentlyBought: { $slice: -6 },
    })
      .populate('wishlist', productCardFields)
      .populate('cart.product', productCardFields)
      .populate('recentlyBought', productCardFields)
      .lean();

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    // NOTE: Mongoose silently ignores `options.limit` for array ref populations.
    // Fetching orders via a separate query is the only way to guarantee the cap.
    const recentOrders = await Order.find(customerVisibleOrderFilter(req.user._id))
      .sort({ createdAt: -1 })
      .limit(20)
      .select('items totalAmount orderStatus paymentStatus paymentMethod createdAt estimatedDeliveryDate deliveredAt returnStatus invoiceNumber awb isWelcomeOfferApplied shippingCost codCharge discountAmount originalAmount currency exchangeRate taxAmount refundStatus customerComments')
      .populate('items.product', productCardFields)
      .lean();

    // Trim populated product images to prevent massive bandwidth payloads
    if (user.wishlist) {
      user.wishlist.forEach(p => {
        if (p && p.images && p.images.length > 0) {
          p.images = p.images.slice(0, 1);
        }
      });
    }
    if (user.cart) {
      user.cart.forEach(item => {
        if (item.product && item.product.images && item.product.images.length > 0) {
          item.product.images = item.product.images.slice(0, 1);
        }
      });
    }
    if (user.recentlyBought) {
      user.recentlyBought.forEach(p => {
        if (p && p.images && p.images.length > 0) {
          p.images = p.images.slice(0, 1);
        }
      });
    }

    recentOrders.forEach(order => {
      if (order.items) {
        order.items.forEach(item => {
          if (item.product && item.product.images && item.product.images.length > 0) {
            item.product.images = item.product.images.slice(0, 1);
          }
        });
      }
    });

    res.json({
      success: true,
      data: { ...user, orders: recentOrders },
    });
  } catch (err) {
    console.error('GET PROFILE ERROR:', err);
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

/*
  UPDATE PROFILE
*/
export const updateProfile = async (req, res) => {
  try {
    const allowedUpdates = [
      "name", "avatar", "phone", "gender", "dateOfBirth",
      "skinType", "skinConcerns", "preferredRoutine"
    ];

    // The account page uses Firebase-style names (displayName / photoURL).
    const body = { ...req.body };
    if (body.name === undefined && body.displayName !== undefined) body.name = body.displayName;
    if (body.avatar === undefined && body.photoURL !== undefined) body.avatar = body.photoURL;

    const updates = {};
    for (const key of allowedUpdates) {
      if (body[key] !== undefined) {
        updates[key] = body[key];
      }
    }
    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ success: false, message: "Nothing to update" });
    }

    const updatedUser = await UserProfile.findByIdAndUpdate(
      req.user._id,
      { $set: updates },
      { new: true, runValidators: true }
    ).select("-cartHistory -productViewCounts -cart -wishlist -recentlyBought");

    res.json({ success: true, data: updatedUser });
  } catch (err) {
    // CastError: e.g. an unparseable dateOfBirth — the client's input, not a server fault.
    if (err.name === 'ValidationError' || err.name === 'CastError') {
      return res.status(400).json({ success: false, message: err.message });
    }
    res.status(500).json({ success: false, message: err.message });
  }
};

/*
  ADD TO WISHLIST
  POST /api/v1/user/wishlist
*/
export const addToWishlist = async (req, res) => {
  try {
    const { productId } = req.body;

    if (!productId || !mongoose.isValidObjectId(productId)) {
      return res.status(400).json({ message: "Product ID required" });
    }

    const product = await Product.findById(productId);
    if (!product) {
      return res.status(404).json({ message: "Product not found" });
    }

    await UserProfile.findByIdAndUpdate(
      req.user._id,
      { $addToSet: { wishlist: productId } }, // prevents duplicates
      { new: true }
    );

    res.json({ success: true, message: "Added to wishlist" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

/*
  REMOVE FROM WISHLIST
  DELETE /api/v1/user/wishlist/:productId
*/
export const removeFromWishlist = async (req, res) => {
  try {
    const { productId } = req.params;

    if (!productId || !mongoose.isValidObjectId(productId)) {
      return res.status(400).json({ message: "Product ID required" });
    }

    const updatedUser = await UserProfile.findByIdAndUpdate(
      req.user._id,
      { $pull: { wishlist: productId } },
      { new: true }
    );

    if (!updatedUser) {
      return res.status(404).json({ message: "User not found" });
    }

    res.json({ success: true, message: "Removed from wishlist" });
  } catch (err) {
    console.error("Wishlist delete error:", err);
    res.status(500).json({ success: false, message: err.message });
  }
};
/*
  SYNC CART
  POST /api/v1/user/cart
*/
export const syncCart = async (req, res) => {
  try {
    const { cartItems } = req.body;

    if (!Array.isArray(cartItems)) {
      return res.status(400).json({ message: "Invalid cart payload" });
    }

    const user = await UserProfile.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const getItemKey = (pid, variant) => `${pid || "unknown"}:${variant || ""}`;

    // Sanitise what the browser sent. It was stored verbatim: a malformed id threw a
    // CastError (500 — cart sync silently stopped working), and zero/negative/
    // fractional quantities or deleted products were saved into the cart.
    const validIds = [...new Set(cartItems
      .map(i => i?.productId?.toString())
      .filter(id => id && mongoose.isValidObjectId(id)))];
    const products = await Product.find({ _id: { $in: validIds } }).select("name variants variantOptions");
    const productMap = new Map(products.map(p => [p._id.toString(), p]));

    const merged = new Map();
    for (const raw of cartItems) {
      const id = raw?.productId?.toString();
      if (!id || !productMap.has(id)) continue;
      const qty = Math.floor(Number(raw.quantity));
      if (!Number.isFinite(qty) || qty < 1) continue;
      const variant = typeof raw.variant === "string" && raw.variant.trim() ? raw.variant.trim() : null;
      const key = getItemKey(id, variant);
      const prev = merged.get(key);
      merged.set(key, { productId: id, variant, quantity: Math.min((prev?.quantity || 0) + qty, 999) });
    }
    const cleanItems = [...merged.values()];

    const oldCartMap = new Map(user.cart.map(i => [getItemKey(i.product?.toString(), i.variant), i.quantity]));
    const newCartMap = new Map(cleanItems.map(i => [getItemKey(i.productId, i.variant), i.quantity]));

    for (const item of cleanItems) {
      const key = getItemKey(item.productId, item.variant);
      const oldQty = oldCartMap.get(key) || 0;
      if (item.quantity > oldQty) {
        const product = productMap.get(item.productId);
        const hasVariants = (product?.variantOptions?.length > 0) || (product?.variants?.length > 0);
        if (product && hasVariants && !item.variant) {
          return res.status(400).json({ message: `Variant selection required for ${product.name}` });
        }
      }
    }

    // Targeted update rather than user.save(): saving re-validated the whole profile,
    // so one bad legacy field anywhere on it made every cart sync fail.
    await UserProfile.updateOne(
      { _id: user._id },
      { $set: {
        cart: cleanItems.map(item => ({ product: item.productId, quantity: item.quantity, variant: item.variant })),
        cartUpdatedAt: new Date(),
      } }
    );

    // 🚀 Audit Cart Changes & Update cartHistory
    const bulkOps = [];
    for (const [key, newQty] of newCartMap.entries()) {
      const [pid, variant] = key.split(":");
      const oldQty = oldCartMap.get(key) || 0;
      if (newQty > oldQty) {
        const addedQty = newQty - oldQty;
        
        // Track cartHistory additions securely via $inc
        bulkOps.push({
          updateOne: {
            filter: { _id: user._id, "cartHistory.productId": pid },
            update: {
              $inc: { "cartHistory.$.timesAdded": addedQty },
              $set: { "cartHistory.$.lastAddedAt": new Date() }
            }
          }
        });
        bulkOps.push({
          updateOne: {
            filter: { _id: user._id, "cartHistory.productId": { $ne: pid } },
            update: {
              $push: {
                cartHistory: {
                  $each: [{
                    productId: pid,
                    timesAdded: addedQty,
                    lastAddedAt: new Date()
                  }],
                  $slice: -100
                }
              }
            }
          }
        });

        import("../analytics/interactionModel.js").then(({ default: UserInteractionLog }) => {
          UserInteractionLog.create({
            userId: user._id,
            productId: pid,
            eventType: "cart_add",
            quantity: addedQty
          }).catch(err => console.error(err));
        }).catch(err => console.error(err));

        logAction(req, "cart_item_added", "product", pid, {
          quantity_added: addedQty,
          total_quantity: newQty
        }).catch(err => console.error("Cart Item Added Audit Failed:", err));
      } else if (newQty < oldQty) {
        const removedQty = oldQty - newQty;
        
        // Track cartHistory removals
        bulkOps.push({
          updateOne: {
            filter: { _id: user._id, "cartHistory.productId": pid },
            update: {
              $inc: { "cartHistory.$.timesRemoved": removedQty },
              $set: { "cartHistory.$.lastRemovedAt": new Date() }
            }
          }
        });
        bulkOps.push({
          updateOne: {
            filter: { _id: user._id, "cartHistory.productId": { $ne: pid } },
            update: {
              $push: {
                cartHistory: {
                  $each: [{
                    productId: pid,
                    timesRemoved: removedQty,
                    lastRemovedAt: new Date()
                  }],
                  $slice: -100
                }
              }
            }
          }
        });

        import("../analytics/interactionModel.js").then(({ default: UserInteractionLog }) => {
          UserInteractionLog.create({
            userId: user._id,
            productId: pid,
            eventType: "cart_remove",
            quantity: removedQty
          }).catch(err => console.error(err));
        }).catch(err => console.error(err));

        logAction(req, "cart_item_removed", "product", pid, {
          quantity_removed: removedQty,
          total_quantity: newQty
        }).catch(err => console.error("Cart Item Removed Audit Failed:", err));
      }
    }
    // Handle items completely removed
    for (const [key, oldQty] of oldCartMap.entries()) {
      if (!newCartMap.has(key)) {
        const [pid, variant] = key.split(":");
        const removedQty = oldQty;
        
        bulkOps.push({
          updateOne: {
            filter: { _id: user._id, "cartHistory.productId": pid },
            update: {
              $inc: { "cartHistory.$.timesRemoved": removedQty },
              $set: { "cartHistory.$.lastRemovedAt": new Date() }
            }
          }
        });
        bulkOps.push({
          updateOne: {
            filter: { _id: user._id, "cartHistory.productId": { $ne: pid } },
            update: {
              $push: {
                cartHistory: {
                  $each: [{
                    productId: pid,
                    timesRemoved: removedQty,
                    lastRemovedAt: new Date()
                  }],
                  $slice: -100
                }
              }
            }
          }
        });

        import("../analytics/interactionModel.js").then(({ default: UserInteractionLog }) => {
          UserInteractionLog.create({
            userId: user._id,
            productId: pid,
            eventType: "cart_remove",
            quantity: removedQty
          }).catch(err => console.error(err));
        }).catch(err => console.error(err));

        logAction(req, "cart_item_removed", "product", pid, {
          quantity_removed: removedQty,
          total_quantity: 0
        }).catch(err => console.error("Cart Item Removed Audit Failed:", err));
      }
    }

    if (bulkOps.length > 0) {
      await UserProfile.bulkWrite(bulkOps).catch(err => console.error("Failed to bulk write cartHistory:", err));
    }

    const productCardFields = 'pid name price original_price images rating ratingCount stock category brand variants variantLabel variantOptions';
    const userWithPopulatedCart = await UserProfile.findById(user._id)
      .populate('cart.product', productCardFields)
      .lean();
    
    if (userWithPopulatedCart.cart) {
      userWithPopulatedCart.cart.forEach(item => {
        if (item.product && item.product.images && item.product.images.length > 0) {
          item.product.images = item.product.images.slice(0, 1);
        }
      });
    }
    // Return only the updated cart — client manages wishlist state independently
    // and re-populating the full wishlist on every cart sync is a significant bandwidth waste.
    res.json({ success: true, cart: userWithPopulatedCart.cart });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

/*
  GET MY ORDERS
*/
export const getMyOrders = async (req, res) => {
  try {
    const orders = await Order.find(customerVisibleOrderFilter(req.user._id))
      .sort({ createdAt: -1 })
      .select('items totalAmount orderStatus paymentStatus paymentMethod createdAt estimatedDeliveryDate deliveredAt returnStatus invoiceNumber awb isWelcomeOfferApplied shippingCost codCharge discountAmount originalAmount currency exchangeRate taxAmount refundStatus customerComments')
      .populate('items.product', 'name images price pid slug')
      .lean();

    if (orders) {
      orders.forEach(order => {
        if (order.items) {
          order.items.forEach(item => {
            if (item.product && item.product.images && item.product.images.length > 0) {
              item.product.images = item.product.images.slice(0, 1);
            }
          });
        }
      });
    }

    res.json({ success: true, data: orders });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

/*
  GET RECENTLY BOUGHT
*/
export const getRecentlyBought = async (req, res) => {
  try {
    const productCardFields = 'pid name price original_price images rating ratingCount stock category brand variants variantLabel variantOptions';
    const user = await UserProfile.findById(req.user._id)
      .populate('recentlyBought', productCardFields)
      .lean();

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (user.recentlyBought) {
      user.recentlyBought.forEach(p => {
        if (p && p.images && p.images.length > 0) {
          p.images = p.images.slice(0, 1);
        }
      });
    }

    res.json({ success: true, data: user.recentlyBought });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

/*
  ADDRESS MANAGEMENT
*/
export const addAddress = async (req, res) => {
  try {
    const { name, phone, houseNumber, addressLine, area, city, state, country, pincode, isDefault } = req.body;
    const user = await UserProfile.findById(req.user._id);

    // If it's the first address, or isDefault is true, make it default.
    // Strict: a form sending "false" (a truthy string) made every new address default.
    let makeDefault = isDefault === true || isDefault === "true" || user.addresses.length === 0;

    if (makeDefault) {
      user.addresses.forEach(addr => addr.isDefault = false);
    }

    user.addresses.push({
      name, phone, houseNumber, addressLine, area, city, state, country, pincode, isDefault: makeDefault
    });

    await user.save();
    res.status(201).json({ success: true, data: user.addresses });
  } catch (err) {
    // A missing required field is the client's error, not a server fault.
    res.status(err.name === "ValidationError" ? 400 : 500).json({ success: false, message: err.message });
  }
};

export const updateAddress = async (req, res) => {
  try {
    const { addressId } = req.params;
    const { name, phone, houseNumber, addressLine, area, city, state, country, pincode, isDefault } = req.body;

    const user = await UserProfile.findById(req.user._id);
    const address = user.addresses.id(addressId);

    if (!address) {
      return res.status(404).json({ success: false, message: "Address not found" });
    }

    if (isDefault === true || isDefault === "true") {
      user.addresses.forEach(addr => addr.isDefault = false);
      address.isDefault = true;
    }

    if (name) address.name = name;
    if (phone) address.phone = phone;
    if (houseNumber !== undefined) address.houseNumber = houseNumber;
    if (addressLine) address.addressLine = addressLine;
    if (area !== undefined) address.area = area;
    if (city) address.city = city;
    if (state) address.state = state;
    if (country) address.country = country;
    if (pincode) address.pincode = pincode;

    await user.save();
    res.json({ success: true, data: user.addresses });
  } catch (err) {
    res.status(err.name === "ValidationError" ? 400 : 500).json({ success: false, message: err.message });
  }
};

export const deleteAddress = async (req, res) => {
  try {
    const { addressId } = req.params;
    const user = await UserProfile.findById(req.user._id);

    const address = user.addresses.id(addressId);
    if (!address) {
      return res.status(404).json({ success: false, message: "Address not found" });
    }

    const wasDefault = address.isDefault;
    user.addresses.pull(addressId);

    // If we deleted the default address, and we still have other addresses, make the first one default
    if (wasDefault && user.addresses.length > 0) {
      user.addresses[0].isDefault = true;
    }

    await user.save();
    res.json({ success: true, data: user.addresses });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const setDefaultAddress = async (req, res) => {
  try {
    const { addressId } = req.params;
    const user = await UserProfile.findById(req.user._id);

    const address = user.addresses.id(addressId);
    if (!address) {
      return res.status(404).json({ success: false, message: "Address not found" });
    }

    user.addresses.forEach(addr => addr.isDefault = false);
    address.isDefault = true;

    await user.save();
    res.json({ success: true, data: user.addresses });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

/*
  TRIGGER EMAIL VERIFICATION
  POST /api/v1/user/send-verification
*/
export const triggerEmailVerification = async (req, res) => {
  try {
    const userEmail = req.user?.email;
    console.log("Triggering verification for:", userEmail);

    if (!userEmail) {
      return res.status(400).json({
        success: false,
        message: "User email not found in profile",
      });
    }

    const frontendUrl = process.env.FRONTEND_URL || "https://www.bodilicious.in";
    console.log("Using FRONTEND_URL for link:", frontendUrl);

    // 1. Generate the standard Firebase verification link
    let firebaseLink;
    try {
      firebaseLink = await admin
        .auth()
        .generateEmailVerificationLink(userEmail);
    } catch (firebaseErr) {
      console.error("Firebase Link Gen Error:", firebaseErr.message);
      return res.status(500).json({
        success: false,
        message: "Failed to generate verification link from Firebase",
      });
    }

    // 2. Extract the oobCode from the Firebase link
    const url = new URL(firebaseLink);
    const oobCode = url.searchParams.get("oobCode");

    // 3. Construct our BRANDED link
    const brandedLink = `${frontendUrl}/auth/action?mode=verifyEmail&oobCode=${oobCode}`;
    console.log("Branded link generated:", brandedLink);

    try {
      await sendVerificationEmail(userEmail, brandedLink);
    } catch (emailErr) {
      console.error("Email Service Error:", emailErr.message);
      return res.status(500).json({
        success: false,
        message: "Link generated but failed to send email",
      });
    }

    console.log("Verification email sequence completed successfully.");
    return res.json({
      success: true,
      message: "Verification email sent successfully",
    });
  } catch (error) {
    console.error("Unexpected verification error:", error);
    return res.status(500).json({
      success: false,
      message: "Verification failed",
    });
  }
};

/*
  TRIGGER PASSWORD RESET
  POST /api/v1/user/forgot-password
*/
export const triggerPasswordReset = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, message: "Email is required" });
    }

    const frontendUrl = process.env.FRONTEND_URL || "https://www.bodilicious.in";

    // 1. Generate the standard Firebase password reset link
    let firebaseLink;
    try {
      firebaseLink = await admin
        .auth()
        .generatePasswordResetLink(email);
    } catch (firebaseErr) {
      // Don't expose whether the email exists or not for security reasons
      if (firebaseErr.code === 'auth/user-not-found') {
        return res.json({ success: true, message: "If an account exists, a reset link was sent." });
      }
      throw firebaseErr;
    }

    // 2. Extract the oobCode from the Firebase link
    const url = new URL(firebaseLink);
    const oobCode = url.searchParams.get("oobCode");

    if (!oobCode) {
      throw new Error("Could not extract oobCode from Firebase reset link");
    }

    // 3. Construct our BRANDED link
    const brandedLink = `${frontendUrl}/auth/action?mode=resetPassword&oobCode=${oobCode}`;

    try {
      await sendPasswordResetEmail(email, brandedLink);
    } catch (emailErr) {
      console.error("Email Service Error:", {
        message: emailErr.message,
        code: emailErr.code,
        command: emailErr.command,
        response: emailErr.response,
        responseCode: emailErr.responseCode,
      });
      return res.status(500).json({
        success: false,
        message: "Failed to send reset email.",
      });
    }

    return res.json({
      success: true,
      message: "If an account exists, a reset link was sent.",
    });
  } catch (error) {
    console.error("Password reset error:", error);
    return res.status(500).json({
      success: false,
      message: "Password reset failed",
    });
  }
};