import { Trash2, Minus, Plus, ShoppingBag, ArrowRight, Truck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { useCurrency } from '../hooks/useCurrency';
import Footer from '../components/Footer';
import { useState, useEffect, useMemo, useRef } from 'react';
import { useSEO } from '../hooks/useSEO';
import { getCountryNameFromIso } from '../utils/countries';
import { formatCurrency } from '../utils/currencies';
import { productImage } from '../utils/productImage';
import { trackMetaInitiateCheckout } from '../utils/metaPixel';
import {
  resolveVariantOption,
  getVariantUnitPrice,
  getVariantDisplayImage,
  getMaxAllowedCartQty,
  getVariantFieldLabel,
} from '../utils/productVariants';

export default function CartPage() {
  useSEO({
    title: 'Your Shopping Cart',
    description: 'Review your cart items.',
    noIndex: true
  });

  const { cartItems, removeFromCart, updateQuantity, cartTotal, navigateTo, isAuthenticated, user, storeSettings, fetchShippingQuote, appliedCoupon, setAppliedCoupon } = useApp();
  // Keep storeSettings in a ref so we can read the latest value inside the
  // quote-fetch effect without adding it to the dep array (which would cause
  // an extra quote API call every time settings load from the server).
  const storeSettingsRef = useRef(storeSettings);
  storeSettingsRef.current = storeSettings;
  const { formatPrice, userCurrency } = useCurrency();
  const navigate = useNavigate();

  // ── Country used for the cart's shipping preview ───────────────────────────
  // The customer enters their real address on the next step; until then we use the
  // IP-detected country. It must be the full NAME, because the backend validates
  // against `supportedCountries` — the old code sent the bare ISO code 'US', which
  // the quote endpoint rejected ("We do not currently ship to US"). That error was
  // then surfaced as a bogus coupon error and the cart silently fell back to showing
  // domestic ₹99 shipping to international shoppers.
  const previewCountry = getCountryNameFromIso(storeSettings.detectedCountryCode);
  const isPreviewIndia = ['india', 'in', 'bharat', 'ind'].includes(previewCountry.toLowerCase());

  // 1. Memoize validCartItems to avoid creating a new array reference on every render
  const validCartItems = useMemo(
    () => cartItems.filter(item => item && item.product),
    [cartItems]
  );
  // Key only on identity/variant/quantity so refreshing price/stock/name metadata
  // from the quote response updates the UI without triggering a second quote call.
  const cartQuoteKey = useMemo(
    () => validCartItems
      .map((item: any) => `${item.product?._id || item.product?.pid || item.product}:${item.variant || ''}:${item.quantity}`)
      .join('|'),
    [validCartItems]
  );
  const validCartItemsRef = useRef(validCartItems);
  validCartItemsRef.current = validCartItems;

  // 2. Call all hooks BEFORE any conditional returns (Rules of Hooks)
  // ── Currency note ──────────────────────────────────────────────────────────
  // Everything the quote endpoint returns is ALREADY converted into `currency`.
  // Only `threshold` (read from storeSettings) and the locally-summed `cartTotal`
  // are in INR. That distinction decides which formatter to use:
  //   formatPrice(x)              converts x FROM INR  -> use for INR values
  //   formatCurrency(x, currency) formats x as-is      -> use for quote values
  // Passing a quote value to formatPrice converts it twice, which rendered a
  // $40.24 cart as $0.46. `isFetched` marks when the quote has landed.
  const [quoteData, setQuoteData] = useState<{
    shippingCost: number;
    discountAmount: number;
    total: number;
    threshold: number;
    subtotal?: number;
    currency: string;
    isFetched: boolean;
    isWelcomeOfferApplied?: boolean;
    isFreeShippingCouponApplied?: boolean;
  }>({
    shippingCost: storeSettings.shippingCost,
    discountAmount: 0,
    total: cartTotal + storeSettings.shippingCost,
    threshold: storeSettings.shippingThreshold,
    currency: 'INR',
    isFetched: false
  });

  const [couponInput, setCouponInput] = useState('');
  const [couponError, setCouponError] = useState<string | null>(null);
  const [isApplyingCoupon, setIsApplyingCoupon] = useState(false);
  // Problems with the bag itself (an item that's no longer sold, not enough stock).
  // These used to be shown as a coupon error and silently removed the coupon.
  const [cartError, setCartError] = useState<string | null>(null);
  // Set when this effect itself clears the coupon from a quote it already has, so
  // the appliedCoupon change doesn't trigger a second, identical quote request.
  const skipNextQuoteRef = useRef(false);

  useEffect(() => {
    if (!cartQuoteKey) return;
    if (skipNextQuoteRef.current) {
      skipNextQuoteRef.current = false;
      return;
    }
    let isMounted = true;
    
    // Prepare lightweight items list to send to the API (avoid sending full product objects)
    const itemsForQuote = validCartItemsRef.current.map((item: any) => ({
      productId: item.product?._id || item.product,
      pid: item.product?.pid,
      quantity: item.quantity,
      variant: item.variant || null,
    }));

    fetchShippingQuote(itemsForQuote, { country: previewCountry }, appliedCoupon || undefined)
      .then(data => {
        if (isMounted) {
          const s = storeSettingsRef.current;
          setQuoteData({
            shippingCost: data.shippingCost,
            discountAmount: data.discountAmount,
            total: data.totalAmount,
            subtotal: data.subtotal,
            currency: data.currency || 'INR',
            isFetched: true,
            threshold: isPreviewIndia ? s.shippingThreshold : s.internationalShippingThreshold,
            isWelcomeOfferApplied: data.isWelcomeOfferApplied,
            isFreeShippingCouponApplied: data.isFreeShippingCouponApplied
          });
          setCartError(null);
          // Also set the applied coupon code from backend (in case it got invalidated e.g. min order value not met)
          if (appliedCoupon && !data.couponCode) {
             skipNextQuoteRef.current = true;
             setAppliedCoupon(null);
             setCouponError("Coupon is no longer valid for this cart.");
          }
        }
      })
      .catch(err => {
         if (err.isRateLimit) {
            console.error("Rate limit hit");
            return;
         }
         if (!isMounted) return;
         if (!appliedCoupon) {
            setCartError(err.message || 'Could not price your bag. Please try again.');
            return;
         }
         // Retry without the coupon to tell a bad coupon from a problem with the bag.
         fetchShippingQuote(itemsForQuote, { country: previewCountry }).then(d => {
           if (!isMounted) return;
           const s = storeSettingsRef.current;
           setQuoteData({ shippingCost: d.shippingCost, discountAmount: d.discountAmount, total: d.totalAmount, subtotal: d.subtotal, currency: d.currency || 'INR', isFetched: true, threshold: isPreviewIndia ? s.shippingThreshold : s.internationalShippingThreshold, isWelcomeOfferApplied: d.isWelcomeOfferApplied, isFreeShippingCouponApplied: d.isFreeShippingCouponApplied });
           setCartError(null);
           skipNextQuoteRef.current = true;
           setAppliedCoupon(null);
           setCouponError(err.message || "Invalid coupon");
         }).catch(e => {
           // Fails without the coupon too — the bag is the problem; keep the coupon.
           if (isMounted) setCartError(e.message || 'Could not price your bag. Please try again.');
         });
      });
      
    return () => { isMounted = false; };
  // storeSettings intentionally excluded — use storeSettingsRef inside to avoid
  // a double quote fetch when settings load from the server after initial render.
  // cartQuoteKey tracks identity/variant/quantity only so metadata price syncs
  // from fetchShippingQuote do not re-trigger the effect.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartQuoteKey, previewCountry, fetchShippingQuote, appliedCoupon]);

  const handleApplyCoupon = async () => {
    if (!couponInput.trim()) return;
    setIsApplyingCoupon(true);
    setCouponError(null);
    try {
      const itemsForQuote = validCartItems.map((item: any) => ({
        productId: item.product?._id || item.product,
        pid: item.product?.pid,
        quantity: item.quantity,
        variant: item.variant || null,
      }));
      const data = await fetchShippingQuote(itemsForQuote, { country: previewCountry }, couponInput.trim());
      setQuoteData({
        shippingCost: data.shippingCost,
        discountAmount: data.discountAmount,
        total: data.totalAmount,
        subtotal: data.subtotal,
        currency: data.currency || 'INR',
        isFetched: true,
        threshold: isPreviewIndia ? storeSettings.shippingThreshold : storeSettings.internationalShippingThreshold,
        isWelcomeOfferApplied: data.isWelcomeOfferApplied,
        isFreeShippingCouponApplied: data.isFreeShippingCouponApplied
      });
      setAppliedCoupon(data.couponCode);
      setCouponInput('');
    } catch (err: any) {
      setCouponError(err.message || 'Invalid coupon code');
    } finally {
      setIsApplyingCoupon(false);
    }
  };

  // 3. Early return can now safely happen after all hooks
  if (validCartItems.length === 0) {
    return (
      <div className="min-h-screen bg-white flex flex-col">
        <div className="flex-1 flex flex-col items-center justify-center text-center px-6 pt-24 pb-16">
          <ShoppingBag size={48} className="text-silk-dark mb-6" />
          <h2 className="font-serif text-dark-red text-3xl mb-3">Your Bag is Empty</h2>
          <p className="font-sans text-grey-beige text-sm mb-8">
            Discover our premium skincare and haircare collection.
          </p>
          <button
            onClick={() => navigateTo('shop')}
            className="flex items-center gap-2 bg-dark-red text-silk px-8 py-4 font-sans text-xs tracking-widest uppercase hover:bg-ruby-red transition-colors"
          >
            Continue Shopping <ArrowRight size={14} />
          </button>
        </div>
        <Footer />
      </div>
    );
  }


  const shipping = quoteData.shippingCost;
  const currentThreshold = quoteData.threshold;
  const total = quoteData.total;
  const discountAmount = quoteData.discountAmount;

  return (
    <div className="min-h-screen bg-white flex flex-col">
      <div className="flex-1 max-w-7xl mx-auto w-full px-6 pt-28 pb-16">
        <h1 className="font-serif text-dark-red text-4xl mb-10">Your Bag</h1>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-10">
          <div className="lg:col-span-2 space-y-0 divide-y divide-silk">
            {user?.welcomeOffer?.eligible && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-4 mb-6 flex items-center justify-center text-sm font-sans">
                ✨ {user.welcomeOffer.message} ✨
              </div>
            )}
            {validCartItems.map(item => {
              const selectedOpt = resolveVariantOption(item.product, item.variant);
              const unitPricing = getVariantUnitPrice(item.product, item.variant);
              const itemImage = getVariantDisplayImage(item.product, item.variant);
              const maxStock = getMaxAllowedCartQty(item.product, item.variant, validCartItems);
              return (
              <div key={`${item.product.pid}-${item.variant || ''}`} className="flex gap-5 py-6">
                <button
                  onClick={() => navigateTo('product', item.product.pid)}
                  className="w-24 h-28 bg-silk-light overflow-hidden flex-shrink-0"
                >
                  <img
                    loading="lazy"
                    src={productImage(itemImage, 'thumb')}
                    alt={item.product.name}
                    className="w-full h-full object-contain p-1 mix-blend-multiply"
                  />
                </button>

                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-sans tracking-widest uppercase text-grey-beige mb-1">
                        {{
                          skin: 'Skin Care',
                          hair: 'Hair Care',
                          body: 'Body Care',
                          makeup: 'Makeup',
                          lip: 'Lip Care',
                          other: 'Other'
                        }[item.product.category] || item.product.category || ''}
                      </p>
                      <h3 className="font-serif text-dark-red text-base">{item.product.name}</h3>
                      {item.variant && (
                        <p className="font-sans text-xs text-dark-red/70 mt-1 uppercase tracking-wider">
                          {getVariantFieldLabel(item.product)}: {item.variant}
                        </p>
                      )}
                      {selectedOpt?.isBundle && selectedOpt.bundleItems && selectedOpt.bundleItems.length > 0 && (
                        <p className="font-sans text-[11px] text-ruby-red/85 mt-0.5">
                          Includes: {selectedOpt.bundleItems.join(' + ')}
                        </p>
                      )}
                    </div>
                    <span className="font-sans font-semibold text-dark-red whitespace-nowrap tabular-nums">
                      {formatPrice(unitPricing.price * item.quantity)}
                      {userCurrency === 'USD' && <span className="text-xs ml-0.5 opacity-60">*</span>}
                    </span>
                  </div>

                  <p className="font-sans text-grey-beige text-xs mt-1 mb-4 tabular-nums">
                    {unitPricing.original_price && unitPricing.original_price > unitPricing.price ? (
                      <span className="line-through text-stone-500 mr-1">
                        {formatPrice(unitPricing.original_price)}
                      </span>
                    ) : null}
                    {formatPrice(unitPricing.price)} {selectedOpt?.isBundle ? 'per bundle' : 'each'}
                  </p>

                  <div className="flex items-center justify-between">
                    <div className="flex items-center border border-silk">
                      <button
                        onClick={() => {
                          if (item.quantity > 1) {
                            updateQuantity(item.product.pid, item.quantity - 1, item.variant);
                          }
                        }}
                        className="w-8 h-8 flex items-center justify-center text-dark-red hover:bg-silk-light"
                      >
                        <Minus size={12} />
                      </button>
                      <span className="w-8 text-center font-sans text-dark-red text-sm tabular-nums">
                        {item.quantity}
                      </span>
                      <button
                        onClick={() => updateQuantity(item.product.pid, item.quantity + 1, item.variant)}
                        disabled={item.quantity >= maxStock}
                        title={item.quantity >= maxStock ? `Only ${maxStock} in stock` : undefined}
                        className="w-8 h-8 flex items-center justify-center text-dark-red hover:bg-silk-light disabled:opacity-30 disabled:cursor-not-allowed"
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                    <button
                      onClick={() => removeFromCart(item.product.pid, item.variant)}
                      className="text-grey-beige hover:text-ruby-red transition-colors"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              </div>
              );
            })}
          </div>

          <div>
            <div className="bg-silk-light p-6 sticky top-24">
              <h2 className="font-serif text-dark-red text-xl mb-6">Order Summary</h2>
              <div className="space-y-3 mb-6">
                <div className="flex justify-between text-sm font-sans">
                  <span className="text-grey-beige">Subtotal</span>
                  <span className="text-dark-red">
                    {quoteData.isFetched && quoteData.subtotal !== undefined
                      ? formatCurrency(quoteData.subtotal, quoteData.currency)
                      : formatPrice(cartTotal)}
                  </span>
                </div>
                <div className="flex justify-between text-sm font-sans">
                  <span className="text-grey-beige">Shipping</span>
                  <span className={shipping === 0 ? 'text-ruby-red font-medium' : 'text-dark-red'}>
                    {shipping === 0
                      ? 'Free'
                      : quoteData.isFetched
                        ? formatCurrency(shipping, quoteData.currency)
                        : formatPrice(shipping)}
                  </span>
                </div>
                {shipping > 0 && !quoteData.isFreeShippingCouponApplied && (
                  <p className="text-xs font-sans mt-2 text-dark-red/80 flex items-center gap-1.5 justify-center">
                    <Truck size={14} /> 
                    Free shipping on orders above {formatPrice(currentThreshold)}
                  </p>
                )}

                {(discountAmount > 0 || quoteData.isFreeShippingCouponApplied) && (
                  <div className="flex justify-between text-sm font-sans text-emerald-600">
                    <span>{quoteData.isWelcomeOfferApplied ? 'Welcome Offer (10%)' : quoteData.isFreeShippingCouponApplied && discountAmount === 0 ? 'Free Shipping Coupon' : 'Coupon Applied'}</span>
                    <span>{discountAmount > 0
                      ? `-${quoteData.isFetched ? formatCurrency(discountAmount, quoteData.currency) : formatPrice(discountAmount)}`
                      : 'Applied'}</span>
                  </div>
                )}

                <div className="border-t border-silk pt-3 flex justify-between font-sans font-semibold text-dark-red">
                  <span>Total</span>
                  <span>
                    {quoteData.isFetched
                      ? formatCurrency(total, quoteData.currency)
                      : formatPrice(total)}
                    {userCurrency === 'USD' && <span className="text-xs ml-1 opacity-60">*</span>}
                  </span>
                </div>

                <div className="pt-4 border-t border-silk">
                  {!appliedCoupon ? (
                    <div className="space-y-2">
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={couponInput}
                          onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                          placeholder="Promo code"
                          className="flex-1 bg-transparent border border-silk px-3 py-2 text-sm font-sans text-dark-red placeholder:text-grey-beige focus:outline-none focus:border-dark-red"
                        />
                        <button
                          onClick={handleApplyCoupon}
                          disabled={isApplyingCoupon || !couponInput.trim()}
                          className="bg-dark-red text-silk px-4 py-2 font-sans text-xs tracking-widest uppercase hover:bg-ruby-red transition-colors disabled:opacity-50"
                        >
                          {isApplyingCoupon ? '...' : 'Apply'}
                        </button>
                      </div>
                      {couponError && <p className="text-xs text-ruby-red font-sans">{couponError}</p>}
                      {/* Coupons don't stack with the welcome offer (pricing.js) — a smaller
                          code would otherwise silently cost the customer their 10%. */}
                      {quoteData.isWelcomeOfferApplied && (
                        <p className="text-[11px] text-grey-beige font-sans">
                          A promo code replaces your 10% welcome offer.
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between bg-emerald-50 border border-emerald-100 px-3 py-2 text-sm">
                      <div className="flex items-center gap-2 text-emerald-700 font-sans font-medium">
                        <span className="opacity-60">🏷️</span>
                        {appliedCoupon}
                      </div>
                      <button
                        onClick={() => {
                          setAppliedCoupon(null);
                          setCouponInput('');
                          setCouponError(null);
                        }}
                        className="text-xs text-grey-beige hover:text-ruby-red font-sans"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {cartError && (
                <p className="text-xs text-ruby-red font-sans mb-3 border border-ruby-red/30 bg-ruby-red/5 px-3 py-2">{cartError}</p>
              )}
              <button
                onClick={() => {
                  // 🎯 Meta Pixel Tracking - InitiateCheckout
                  trackMetaInitiateCheckout({
                    items: validCartItems.map((i: any) => ({
                      id: String(i.product?.pid || ''),
                      quantity: Number(i.quantity || 1),
                    })),
                    value: Number(quoteData.total || 0),
                    currency: quoteData.currency || userCurrency || 'INR',
                  });

                  // 🎯 Google Analytics/Ads Tracking - Begin Checkout
                  if (typeof window !== 'undefined' && (window as any).gtag) {
                    (window as any).gtag('event', 'begin_checkout', {
                      currency: quoteData.currency || userCurrency || 'INR',
                      value: quoteData.total,
                      items: validCartItems.map((i: any) => ({
                        item_id: i.product?.pid,
                        item_name: i.product?.name,
                        item_variant: i.variant || undefined,
                        price: getVariantUnitPrice(i.product, i.variant).price,
                        quantity: i.quantity
                      }))
                    });
                  }

                  if (isAuthenticated) {
                    navigateTo('shipping');
                  } else {
                    navigate('/signin', {
                      state: { returnTo: '/cart', reason: 'checkout' },
                      replace: true
                    });
                  }
                }}
                className="w-full bg-dark-red text-silk py-4 font-sans text-xs tracking-widest uppercase hover:bg-ruby-red transition-colors flex items-center justify-center gap-2 mb-3">
                Proceed to Checkout <ArrowRight size={14} />
              </button>
              <button
                onClick={() => navigateTo('shop')}
                className="w-full border border-silk text-dark-red/60 py-3 font-sans text-xs tracking-widest uppercase hover:border-dark-red hover:text-dark-red transition-colors"
              >
                Continue Shopping
              </button>
            </div>
          </div>
        </div>
      </div>
      <Footer />
    </div>
  );
}
