import {
  createContext,
  useContext,
  useEffect,
  useState,
  useRef,
  ReactNode,
  useCallback,
} from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  getIdToken,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  reload,
  GoogleAuthProvider,
} from 'firebase/auth';
import { auth } from '../firebase';
import {
  User,
  Product,
  CartItem,
  Order,
  Page,
  AuthStatus,
  Address
} from '../types';
import { track } from '../utils/analytics';
import { trackMetaAddToCart, trackMetaPurchase } from '../utils/metaPixel';
import { getCurrencyForCountry } from '../utils/currencies';
import { getVariantUnitPrice, getMaxAllowedCartQty } from '../utils/productVariants';

/* ================================
   Types
================================ */

export interface ShippingDetails {
  name: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  country?: string; // optional for backwards compatibility; defaults to 'India' on backend
}

interface AppContextType {
  products: Product[];
  totalProducts: number;
  isLoading: boolean;
  error: string | null;
  filters: any; // Metadata for Shop filters

  currentPage: Page;
  selectedProductPid: string | null;
  selectedOrderId: string | null;
  shopFilter: 'all' | 'skin' | 'hair' | 'body' | 'lip' | 'makeup' | 'other';

  cartItems: CartItem[];
  wishlist: Product[];
  orders: Order[];
  recentlyBought: Product[];

  user: User | null;
  authStatus: AuthStatus;
  authLoading: boolean;
  isAuthenticated: boolean;
  isPrimaryAdmin: boolean;

  storeSettings: {
    storeName: string;
    supportEmail: string;
    shippingThreshold: number;
    shippingCost: number;
    announcementBar: { text: string; isActive: boolean; link: string };
    launchModal: {
      isActive: boolean;
      badge: string;
      title: string;
      description: string;
      ctaLabel: string;
      ctaLink: string;
      image: string;
      showDelaySeconds: number;
      exitIntentTrigger: boolean;
      // theme
      headerBg: string;
      headerBgAnimated: boolean;
      orb1Color: string;
      orb2Color: string;
      orb3Color: string;
      badgeBg: string;
      badgeTextColor: string;
      titleColor: string;
      descriptionColor: string;
      ctaGradient: string;
      ctaTextColor: string;
      ctaGlow: boolean;
      contentBg: string;
      // emojis
      floatingEmojisEnabled: boolean;
      floatingEmojis: string[];
      emojiTrailPhysics: boolean;
      // urgency
      urgencyEnabled: boolean;
      urgencyText: string;
      countdownEnabled: boolean;
      countdownTargetDate: string;
      countdownExpiredText: string;
      // motion
      entranceStyle: 'spring' | 'zoomFade' | 'slideUp' | 'flip3D';
      parallaxOnMouse: boolean;
      staggerContent: boolean;
      effectsIntensity: 'low' | 'medium' | 'high';
      // interactions
      ctaShimmer: boolean;
      ctaParticleBurst: boolean;
      closeButtonSpin: boolean;
      backdropBlurAnimated: boolean;
      imageRevealStyle: 'none' | 'clipWipe' | 'fadeScale';
    };
    maintenanceMode: boolean;
    maintenanceMessage: string;
    bestSellerPids: string[];
    reviewSkinTypeTaggingEnabled: boolean;
    reviewBeforeAfterPhotosEnabled: boolean;
    reviewVerifiedBadgeEnabled: boolean;
    autoCurrencySwitchingEnabled: boolean;
    detectedCountryCode: string;
    usdExchangeRate: number;
    // INR → currency rates for the currencies checkout supports. Needed so display
    // prices are shown in the same currency the customer is actually charged in.
    checkoutExchangeRates: Record<string, number>;
    internationalShippingEnabled: boolean;
    internationalShippingCost: number;
    internationalShippingThreshold: number;
    codEnabled: boolean;
    codInternationalEnabled: boolean;
    codExtraCharge: number;
    minOrderValueForCOD: number;
    returnWindowDays: number;
    // supportedCountries and exchangeRates intentionally removed — no longer
    // included in the public settings response to save bandwidth.
  };

  userCurrency: string;
  setUserCurrency: (currency: string) => void;

  isChatOpen: boolean;
  setIsChatOpen: (isOpen: boolean) => void;
  toggleChat: () => void;

  cartLoading: boolean;

  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string, name: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  triggerPasswordReset: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshAuthState: () => Promise<void>;
  updateUserProfile: (data: Partial<User>) => Promise<void>;

  getAuthHeaders: (json?: boolean) => Promise<HeadersInit>;

  navigateTo: (page: Page, pid?: string, orderId?: string) => void;
  setShopFilter: (f: 'all' | 'skin' | 'hair' | 'body' | 'lip' | 'makeup' | 'other') => void;
  fetchProducts: (query?: string) => Promise<void>;

  addToCart: (product: Product, quantity?: number, skipRedirect?: boolean, variant?: string | null) => void;
  removeFromCart: (pid: string, variant?: string | null) => void;
  updateQuantity: (pid: string, qty: number, variant?: string | null) => void;

  checkout: (shippingDetails: ShippingDetails, billingDetails?: ShippingDetails | null, couponCode?: string) => Promise<{ order: Order }>;
  initRazorpayOrder: (items: { productId: string; quantity: number, variant?: string | null }[], shippingDetails: ShippingDetails, billingDetails?: ShippingDetails | null, quoteId?: string, couponCode?: string) => Promise<{ razorpayOrder: any; calculatedAmount: number }>;
  verifyPayment: (razorpay_order_id: string, razorpay_payment_id: string, razorpay_signature: string, items: { productId: string; quantity: number, variant?: string | null }[], shippingDetails: ShippingDetails) => Promise<Order>;
  fetchShippingQuote: (items: any[], shippingDetails: any, couponCode?: string) => Promise<any>;

  appliedCoupon: string | null;
  setAppliedCoupon: (code: string | null) => void;

  cancelOrder: (orderId: string) => Promise<void>;
  deleteOrder: (orderId: string) => Promise<void>;
  requestReturn: (orderId: string, reason: string) => Promise<Order>;
  updateOrderAddress: (orderId: string, address: Partial<ShippingDetails>) => Promise<Order>;

  addAddress: (address: Omit<Address, '_id'>) => Promise<void>;
  updateAddress: (addressId: string, address: Partial<Address>) => Promise<void>;
  deleteAddress: (addressId: string) => Promise<void>;
  setDefaultAddress: (addressId: string) => Promise<void>;

  toggleWishlist: (product: Product) => void;
  isInWishlist: (pid: string) => boolean;

  cartCount: number;
  cartTotal: number;

  refreshProfile: () => Promise<void>;
}

export const AppContext = createContext<AppContextType | null>(null);

const API_BASE = `${import.meta.env.VITE_API_URL}/api/v1`;
const USER_BASE = `${API_BASE}/user`;

// Stored UTM attribution. A corrupted/foreign value made JSON.parse throw, which
// aborted checkout entirely — attribution is optional, so ignore anything bad.
const parseStoredUtm = (raw: string | null) => {
  if (!raw) return undefined;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : undefined;
  } catch {
    return undefined;
  }
};
const CART_STORAGE_KEY = 'bodilicious_guest_cart';

const ENFORCEMENT_DATE = new Date("2026-05-31T00:00:00Z").getTime();

/* ================================
   Provider
================================ */

export function AppProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();

  const [products, setProducts] = useState<Product[]>([]);
  const [totalProducts, setTotalProducts] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<any>(null);
  // Refs used as fetch-once guards so fetchFilters/fetchSettings have stable [] deps
  // and don't create new references (which would re-trigger their useEffect every render).
  const filtersFetchedRef = useRef(false);
  const productsReqRef = useRef(0);
  const settingsFetchedRef = useRef(false);

  const [currentPage, setCurrentPage] = useState<Page>('home');
  const [selectedProductPid, setSelectedProductPid] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [shopFilter, setShopFilter] =
    useState<'all' | 'skin' | 'hair' | 'body' | 'lip' | 'makeup' | 'other'>('all');

  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [wishlist, setWishlist] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [recentlyBought, setRecentlyBought] = useState<Product[]>([]);

  const [user, setUser] = useState<User | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus>('loading');
  const [authLoading, setAuthLoading] = useState(true);

  const [storeSettings, setStoreSettings] = useState({
    storeName: 'Bodilicious',
    supportEmail: 'bodiliciousnaturalproducts@gmail.com',
    shippingThreshold: 999,
    shippingCost: 99,
    announcementBar: { text: '', isActive: false, link: '' },
    launchModal: {
      isActive: false,
      badge: 'Just Launched',
      title: 'New Collection',
      description: 'Discover our latest additions, crafted with rare botanical extracts.',
      ctaLabel: 'Explore Collection',
      ctaLink: '/shop',
      image: '',
      showDelaySeconds: 2.5,
      exitIntentTrigger: false,
      headerBg: '',
      headerBgAnimated: true,
      orb1Color: '#F97316',
      orb2Color: '#EC4899',
      orb3Color: '#FBBF24',
      badgeBg: 'rgba(255,255,255,0.15)',
      badgeTextColor: '#FDE68A',
      titleColor: '#ffffff',
      descriptionColor: 'rgba(255,255,255,0.75)',
      ctaGradient: '135deg, #FBBF24, #F97316',
      ctaTextColor: '#2C1208',
      ctaGlow: false,
      contentBg: '#ffffff',
      floatingEmojisEnabled: false,
      floatingEmojis: [] as string[],
      emojiTrailPhysics: true,
      urgencyEnabled: false,
      urgencyText: '⏰ Limited time offer',
      countdownEnabled: false,
      countdownTargetDate: '',
      countdownExpiredText: 'Offer ended',
      entranceStyle: 'spring' as const,
      parallaxOnMouse: false,
      staggerContent: true,
      effectsIntensity: 'medium' as const,
      ctaShimmer: true,
      ctaParticleBurst: true,
      closeButtonSpin: true,
      backdropBlurAnimated: true,
      imageRevealStyle: 'fadeScale' as const,
    },
    maintenanceMode: false,
    maintenanceMessage: 'We are currently down for maintenance. Please check back later.',
    bestSellerPids: [] as string[],
    reviewSkinTypeTaggingEnabled: true,
    reviewBeforeAfterPhotosEnabled: true,
    reviewVerifiedBadgeEnabled: true,
    autoCurrencySwitchingEnabled: true,
    detectedCountryCode: 'IN',
    usdExchangeRate: 83.5,
    checkoutExchangeRates: {},
    internationalShippingEnabled: false,
    internationalShippingCost: 2000,
    internationalShippingThreshold: 10000,
    codEnabled: true,
    codInternationalEnabled: false,
    codExtraCharge: 0,
    minOrderValueForCOD: 0,
    returnWindowDays: 7,
    // supportedCountries and exchangeRates removed from public API response to save bandwidth.
  });

  const [userCurrency, _setUserCurrency] = useState<string>('INR');
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);

  const setUserCurrency = useCallback((_currency: string) => {
    // Disabled manual currency selection; currency is strictly IP-detected
    console.warn("Manual currency selection is disabled.");
  }, []);

  const [isChatOpen, setIsChatOpen] = useState(false);
  const toggleChat = useCallback(() => setIsChatOpen(prev => !prev), []);

  // true while the initial cart sync from the backend is in progress
  const [cartLoading, setCartLoading] = useState(true);

  // Ref to hold syncCartToBackend to avoid circular dependency in fetchUserProfileAndSync
  const syncCartToBackendRef = useRef<((cart: CartItem[]) => Promise<void>) | null>(null);

  // Load cart from localStorage on mount (for guest users)
  useEffect(() => {
    const savedCart = localStorage.getItem(CART_STORAGE_KEY);
    if (savedCart) {
      try {
        const parsed = JSON.parse(savedCart);
        if (Array.isArray(parsed)) {
          setCartItems(parsed);
        }
      } catch (err) {
        console.error('Failed to parse saved cart', err);
      }
    }
  }, []);

  // Persist cart to localStorage whenever it changes
  useEffect(() => {
    if (cartItems.length > 0) {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cartItems));
    } else {
      localStorage.removeItem(CART_STORAGE_KEY);
    }
  }, [cartItems]);

  /* =============================
     Auth headers (Memoized)
  ============================== */
  const getAuthHeaders = useCallback(async (json: boolean = true): Promise<HeadersInit> => {
    const headers: HeadersInit = {};
    if (json) headers['Content-Type'] = 'application/json';

    if (auth.currentUser) {
      const token = await getIdToken(auth.currentUser);
      headers['Authorization'] = `Bearer ${token}`;
    }

    return headers;
  }, []);

  /* =============================
     Profile sync
  ============================== */
const fetchUserProfileAndSync = useCallback(async () => {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(USER_BASE, { headers });

    if (!res.ok) {
      const errorBody = await res.text();
      console.error('Profile fetch failed:', res.status, errorBody);
      throw new Error(`Profile fetch failed: ${res.status}`);
    }

    const { data } = await res.json();

    setWishlist(data?.wishlist ?? []);
    
    // Merge guest cart with backend cart
    const backendCart: CartItem[] = data?.cart ?? [];
    
    setCartItems(prevItems => {
      if (prevItems.length === 0) return backendCart;

      // Create a map for faster lookup and merging
      const mergedMap = new Map<string, CartItem>();

      // Start with backend items (authoritative for existing user data)
      backendCart.forEach(item => {
        if (item.product?.pid) {
          mergedMap.set(`${item.product.pid}:${item.variant || ''}`, { ...item });
        }
      });

      // Merge local guest items
      let hasChanges = false;
      prevItems.forEach(localItem => {
        if (!localItem.product?.pid) return;

        const mergeKey = `${localItem.product.pid}:${localItem.variant || ''}`;
        const existing = mergedMap.get(mergeKey);
        if (existing) {
          // Take the higher quantity rather than summing to prevent accidental
          // doubling when the same item was added both as a guest and while logged in.
          const mergedQty = Math.max(Number(existing.quantity || 0), Number(localItem.quantity || 1));
          if (mergedQty !== existing.quantity) {
            existing.quantity = mergedQty;
            hasChanges = true;
          }
        } else {
          // New item from guest session
          mergedMap.set(mergeKey, { ...localItem });
          hasChanges = true;
        }
      });

      const nextCart = Array.from(mergedMap.values());
      
      // If we added guest items to a logged-in user, sync back to backend immediately
      if (hasChanges && auth.currentUser) {
        setTimeout(() => syncCartToBackendRef.current?.(nextCart), 0);
      }

      return nextCart;
    });

    const validOrders = (data?.orders ?? []).filter((o: any) => o !== null);
    setOrders(validOrders);

    setRecentlyBought(data?.recentlyBought ?? []);

    const hasPastSuccessfulOrders = validOrders.some((o: any) => 
      !['abandoned', 'cancelled', 'returned'].includes(o.orderStatus)
    );

    setUser(prev => {
      if (!prev) return null;
      return {
        ...prev,
        // Edited name/photo live on the profile; Firebase's values are the fallback.
        displayName: data?.name || prev.displayName,
        photoURL: data?.avatar || prev.photoURL,
        phone: data?.phone,
        gender: data?.gender,
        dateOfBirth: data?.dateOfBirth,
        skinType: data?.skinType,
        skinConcerns: data?.skinConcerns,
        preferredRoutine: data?.preferredRoutine,
        addresses: data?.addresses ?? [],
        welcomeOfferUsed: data?.welcomeOfferUsed,
        welcomeOffer: {
          eligible: !data?.welcomeOfferUsed && !hasPastSuccessfulOrders,
          type: "first_order",
          value: 10,
          message: "Welcome Offer: Get 10% off on your first order!"
        },
        address: data?.address,
        city: data?.city,
        state: data?.state,
        pincode: data?.pincode,
        role: data?.role,
        isBlocked: data?.isBlocked,
      };
    });

    setCartLoading(false);
  } catch (err) {
    console.error('Profile sync failed', err);
    setCartLoading(false);
  }
}, [getAuthHeaders]);

  const refreshCartFromCatalog = useCallback((
    freshByPid: Map<string, { price: number; original_price?: number | null; stock: number; name: string; variantLabel?: string; variantOptions?: any[] }>
  ) => {
    if (freshByPid.size === 0) return;
    setCartItems(prev => {
      let changed = false;
      const next = prev.map(item => {
        const latest = item.product?.pid ? freshByPid.get(item.product.pid) : undefined;
        if (!latest) return item;
        const normalizedOriginal = latest.original_price && latest.original_price > 0 ? latest.original_price : undefined;
        const latestOptionsJson = JSON.stringify(latest.variantOptions || []);
        const currentOptionsJson = JSON.stringify(item.product.variantOptions || []);
        if (
          item.product.price === latest.price &&
          item.product.original_price === normalizedOriginal &&
          item.product.stock === latest.stock &&
          item.product.name === latest.name &&
          (item.product.variantLabel || '') === (latest.variantLabel || '') &&
          currentOptionsJson === latestOptionsJson
        ) {
          return item;
        }
        changed = true;
        return {
          ...item,
          product: {
            ...item.product,
            price: latest.price,
            original_price: normalizedOriginal,
            stock: latest.stock,
            name: latest.name,
            ...(latest.variantLabel !== undefined ? { variantLabel: latest.variantLabel } : {}),
            ...(latest.variantOptions !== undefined ? { variantOptions: latest.variantOptions } : {}),
          },
        };
      });
      return changed ? next : prev;
    });
  }, []);

  const fetchShippingQuote = useCallback(async (items: any[], shippingDetails: any, couponCode?: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000); // 12s timeout

    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`${import.meta.env.VITE_API_URL || ''}/api/v1/payment/quote`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ items, shippingDetails, targetCurrency: userCurrency, couponCode }),
        signal: controller.signal,
      });

      // Handle rate limiting before parsing JSON — attach retry timing for the UI
      if (res.status === 429) {
        const data = await res.json().catch(() => ({}));
        // RateLimit-Reset = seconds until the window resets (express-rate-limit draft-6)
        const resetHeader = res.headers.get('RateLimit-Reset');
        const retryAfterMs = resetHeader
          ? Math.max(1000, parseInt(resetHeader) * 1000)
          : 60_000; // fallback: 1 minute
        const err: any = new Error(data.message || 'Too many requests. Please wait before retrying.');
        err.isRateLimit = true;
        err.retryAfterMs = retryAfterMs;
        throw err;
      }

      const data = await res.json();
      if (!data.success) throw new Error(data.message);

      if (data.data?.itemPrices && typeof data.data.itemPrices === 'object') {
        refreshCartFromCatalog(new Map(Object.entries(data.data.itemPrices)));
      }

      // Notify the user if their selected display currency isn't supported at checkout
      if (data.data?.isFallback && data.data?.requestedCurrency) {
        const { toast } = await import('react-hot-toast');
        toast(`${data.data.requestedCurrency} isn't available at checkout — your order will be charged in INR.`, {
          icon: 'ℹ️',
          duration: 6000,
        });
      }

      return data.data;
    } catch (err: any) {
      console.error('Failed to fetch shipping quote:', err);
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }, [getAuthHeaders, userCurrency, refreshCartFromCatalog]);


  /* =============================
     Firebase auth listener
  ============================== */

const syncUserState = useCallback(async (firebaseUser: any) => {
  if (!firebaseUser) {
    setUser(null);
    setWishlist([]);
    setCartItems([]);
    setOrders([]);
    setRecentlyBought([]);
    setAuthStatus('unauthenticated');
    setCartLoading(false);
    setAuthLoading(false);
    return;
  }

  try {
    await reload(firebaseUser);
    const refreshedUser = auth.currentUser;

    if (!refreshedUser) {
      setUser(null);
      setAuthStatus('unauthenticated');
      setAuthLoading(false);
      return;
    }

    setUser({
      uid: refreshedUser.uid,
      email: refreshedUser.email,
      displayName: refreshedUser.displayName,
      photoURL: refreshedUser.photoURL,
    });

    await getIdToken(refreshedUser, true);

    const isNewUser = new Date(refreshedUser.metadata.creationTime || 0).getTime() >= ENFORCEMENT_DATE;

    if (!refreshedUser.emailVerified && isNewUser) {
      setAuthStatus('awaiting-verification');
      setCartLoading(false);
    } else {
      setAuthStatus('authenticated');
      await fetchUserProfileAndSync();
    }
  } catch (err) {
    console.error('Auth state sync failed:', err);
    setUser(null);
    setAuthStatus('unauthenticated');
    setCartLoading(false);
  } finally {
    setAuthLoading(false);
  }
}, [fetchUserProfileAndSync]);
  useEffect(() => {
    if (window.location.pathname === '/internal/homepage-preview') return;
    const unsub = onAuthStateChanged(auth, async firebaseUser => {
      await syncUserState(firebaseUser);
    });

    return () => unsub();
  }, [syncUserState]);

const refreshAuthState = async () => {
  const currentUser = auth.currentUser;

  if (!currentUser) {
    setUser(null);
    setAuthStatus('unauthenticated');
    return;
  }

  await reload(currentUser);
  await getIdToken(currentUser, true);

  const refreshedUser = auth.currentUser;

  if (!refreshedUser) {
    setUser(null);
    setAuthStatus('unauthenticated');
    return;
  }

  setUser({
    uid: refreshedUser.uid,
    email: refreshedUser.email,
    displayName: refreshedUser.displayName,
    photoURL: refreshedUser.photoURL,
  });

  const isNewUser = new Date(refreshedUser.metadata.creationTime || 0).getTime() >= ENFORCEMENT_DATE;

  if (!refreshedUser.emailVerified && isNewUser) {
    setAuthStatus('awaiting-verification');
  } else {
    setAuthStatus('authenticated');
    await fetchUserProfileAndSync();
  }
};

  /* =============================
     Auth actions
  ============================== */
  const signInWithGoogle = async () => {
    const provider = new GoogleAuthProvider();
    // The resolver must be passed explicitly: firebase.ts deliberately builds
    // `auth` without a default popupRedirectResolver so the auth iframe isn't
    // downloaded on every page load. This is the one place that needs it, and
    // importing it here means the iframe loads only once sign-in is clicked.
    const { browserPopupRedirectResolver } = await import('firebase/auth');
    await signInWithPopup(auth, provider, browserPopupRedirectResolver);
    await refreshAuthState();
  };

  const signInWithEmail = async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email, password);
    await refreshAuthState();
  };

const signUpWithEmail = async (email: string, password: string, name: string) => {
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, password);

    if (cred.user) {
      await updateProfile(cred.user, { displayName: name });

      const headers = await getAuthHeaders();
      await fetch(`${USER_BASE}/send-verification`, {
        method: "POST",
        headers,
      });
    }

    await refreshAuthState();
  } catch (err: any) {
    console.error("Signup failed:", err);
    throw err;
  }
};

const resendVerificationEmail = async () => {
  try {
    const headers = await getAuthHeaders();

    const res = await fetch(`${USER_BASE}/send-verification`, {
      method: "POST",
      headers,
    });

    const data = await res.json();

    if (!res.ok) {
      throw new Error(data?.message || "Failed to send verification email");
    }

    console.log("Verification email sent");
  } catch (err) {
    console.error("Resend verification failed:", err);
    throw err;
  }
};

const triggerPasswordReset = async (email: string) => {
  try {
    const res = await fetch(`${USER_BASE}/forgot-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.message || "Failed to trigger password reset");
    }
  } catch (err) {
    console.error("Forgot password failed:", err);
    throw err;
  }
};

  const logout = async () => {
    // Clear local state synchronously before Firebase signOut so the UI never
    // briefly renders stale user data while onAuthStateChanged propagates.
    setUser(null);
    setCartItems([]);
    setOrders([]);
    setWishlist([]);
    setRecentlyBought([]);
    setAuthStatus('unauthenticated');
    await signOut(auth);
    navigateTo('home');
  };

  const updateUserProfile = async (updateData: Partial<User>) => {
    if (authStatus !== 'authenticated') return;

    const headers = await getAuthHeaders();
    const res = await fetch(USER_BASE, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(updateData),
    });

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body?.message || 'Failed to update profile');
    }

    const { data } = await res.json();
    // The profile stores name/avatar; the app's user object calls them displayName/photoURL.
    const { name, avatar, ...rest } = data || {};
    setUser(prev => (prev ? {
      ...prev,
      ...rest,
      ...(name ? { displayName: name } : {}),
      ...(avatar ? { photoURL: avatar } : {}),
    } : null));
  };

  /* =============================
     Products
  ============================== */
  const fetchProducts = useCallback(async (query: string = '') => {
    // Only the newest request may update state: with quick filter clicks an older,
    // slower response could land last and show results for the previous filters.
    const reqId = ++productsReqRef.current;
    setIsLoading(true);
    setError(null);
    try {
      let url = `${API_BASE}/products`;
      if (query) {
        url += query.startsWith('?') ? query : `?${query}`;
      }

      // Default limit to 24 for homepage/ritual-finder (enough for best-seller matching);
      // the shop page stays at 50 since it paginates.
      if (!url.includes('limit=')) {
        const defaultLimit = window.location.pathname.startsWith('/shop') ? 50 : 24;
        url += (url.includes('?') ? '&' : '?') + `limit=${defaultLimit}`;
      }

      // Always request slim mode for list endpoints — descriptions, ingredients and reviews
      // are only needed on the individual product page which has its own /products/:pid route.
      if (!url.includes('slim=')) {
        url += '&slim=true';
      }

      const res = await fetch(url);
      const json = await res.json();
      if (reqId !== productsReqRef.current) return;
      const freshList: Product[] = json?.data ?? [];
      setProducts(freshList);
      setTotalProducts(json?.total ?? 0);

      // Refresh cached cart product prices/stock/MRP from live catalog so
      // localStorage guest carts don't stay stuck on pre-edit prices.
      if (freshList.length > 0) {
        refreshCartFromCatalog(new Map(freshList.map(p => [p.pid, p])));
      }
    } catch (err) {
      if (reqId !== productsReqRef.current) return;
      console.error(err);
      setError('Failed to load products');
    } finally {
      if (reqId === productsReqRef.current) setIsLoading(false);
    }
  }, [refreshCartFromCatalog]);

  const fetchFilters = useCallback(async () => {
    // Guard via ref (not state) so this useCallback has stable [] deps.
    // Using [filters] as deps was the root cause of the bandwidth blowout:
    // filters: null → object caused a new fetchFilters ref → re-triggered the
    // useEffect([fetchFilters, fetchSettings]) → called fetchSettings again →
    // _setUserCurrency() state update → re-render → new ref → infinite loop.
    if (filtersFetchedRef.current) return;
    filtersFetchedRef.current = true;
    try {
      const res = await fetch(`${API_BASE}/products/filters`);
      const json = await res.json();
      if (json.success) setFilters(json.data);
    } catch (err) {
      console.error('Failed to fetch filters', err);
      filtersFetchedRef.current = false; // allow retry on error
    }
  }, []); // stable [] deps — no re-creation, no re-trigger loop

  const fetchSettings = useCallback(async () => {
    // Guard via ref: fetchSettings should run exactly once on mount.
    // Without this, the useEffect([fetchFilters, fetchSettings]) loop would
    // re-call this on every cycle, firing _setUserCurrency → state update → re-render.
    if (settingsFetchedRef.current) return;
    settingsFetchedRef.current = true;
    try {
      const bypassToken = localStorage.getItem('maintenance_bypass');
      const query = bypassToken ? `?bypass=${bypassToken}` : '';
      const res = await fetch(`${API_BASE}/settings/public${query}`);
      const json = await res.json();
      if (json.success && json.data) {
        setStoreSettings(json.data);

        // ── Bot guard ──────────────────────────────────────────────────────
        // Search engine crawlers (Googlebot, Bingbot, etc.) always visit from
        // their own IP addresses, which are often geo-detected as US/non-IN.
        // This causes the site to render prices in USD, which Google then picks
        // up as the snippet text — showing "$4.13" instead of "₹699".
        // Fix: if the visitor is a known bot, always display prices in INR
        // so the page content matches the INR price in the JSON-LD schema.
        const ua = navigator.userAgent.toLowerCase();
        const isBot = /googlebot|bingbot|slurp|duckduckbot|baiduspider|yandexbot|sogou|exabot|facebot|ia_archiver|semrush|ahrefsbot|mj12bot|dotbot/.test(ua);

        if (isBot) {
          _setUserCurrency('INR');
          return;
        }
        // ──────────────────────────────────────────────────────────────────

        // Handle currency detection
        if (json.data.autoCurrencySwitchingEnabled === false) {
          _setUserCurrency('INR');
          localStorage.removeItem('bodilicious_currency_preference');
          localStorage.setItem('bodilicious_currency_auto', 'INR');
        } else {
          // Strictly force auto-detect: map the IP-detected country code to its local currency
          const detected = getCurrencyForCountry(json.data.detectedCountryCode || 'IN');
          _setUserCurrency(detected);
          localStorage.setItem('bodilicious_currency_auto', detected);
          // Clear any old preference
          localStorage.removeItem('bodilicious_currency_preference');
        }
      }
    } catch (err) {
      console.error('Failed to fetch store settings', err);
      settingsFetchedRef.current = false; // allow retry on error
    }
  }, []); // stable [] deps — runs exactly once

  // Sync products with URL query and fetch filters once
  // Skip entirely inside the preview iframe — it receives all data via postMessage.
  useEffect(() => {
    if (window.location.pathname === '/internal/homepage-preview') return;
    fetchFilters();
    fetchSettings();
  }, [fetchFilters, fetchSettings]);

  // Route-aware product fetch: only runs on pages that actually render products.
  // Explicit equality checks prevent '/' matching every route via startsWith.
  // NOTE: '/internal/homepage-preview' is intentionally excluded — the preview iframe
  // receives content exclusively via postMessage from VisualHomepageEditor and must
  // not fire its own API calls (doing so doubles every fetch and wastes bandwidth).
  useEffect(() => {
    const pathname = location.pathname;

    const isProductRoute = 
      pathname === '/' ||
      pathname === '/shop' ||
      pathname === '/ritual-finder' ||
      pathname === '/admin/homepage-editor';

    if (!isProductRoute) return;

    // 150ms debounce absorbs rapid search-param churn from the shop filter UI.
    const timeout = setTimeout(() => {
      fetchProducts(location.search);
    }, 150);

    return () => clearTimeout(timeout);
  }, [fetchProducts, location.pathname, location.search]);

  /* =============================
     Navigation
  ============================== */
  useEffect(() => {
    const path = location.pathname.substring(1) || 'home';
    setCurrentPage(path as Page);

    // 🎯 Google Analytics/Ads Tracking - Page View for SPAs
    if (typeof window !== 'undefined' && (window as any).gtag) {
      // Update the global gtag state with the new path and title
      (window as any).gtag('set', {
        page_path: location.pathname,
        page_title: document.title || path
      });

      // Fire a generic page_view event which will be routed to ALL initialized tags (GA4 and Google Ads)
      (window as any).gtag('event', 'page_view');

      // 🎯 Google Ads Specific Conversion for Page View
      (window as any).gtag('event', 'conversion', {
        'send_to': 'AW-306323373/aOQeCMmPgdwcEK2_iJIB',
        'value': 1.0,
        'currency': 'INR'
      });
    }
  }, [location.pathname]);

  const navigateTo = (page: Page, pid?: string, orderId?: string) => {
    setCurrentPage(page);
    setSelectedProductPid(pid ?? null);
    setSelectedOrderId(orderId ?? null);
    window.scrollTo({ top: 0, behavior: 'smooth' });

    if (page === 'home') navigate('/');
    else if (page === 'product' && pid) navigate(`/product/${pid}`);
    else if (page === 'order-details' && orderId) navigate(`/orders/${orderId}`);
    else navigate(`/${page}`);
  };

  /* =============================
     Helpers: resolve productId
     (prevents checkout 400 when cart items miss _id)
  ============================== */
  const resolveProductId = useCallback(
    (p: Product): string | null => {
      const anyP = p as any;
      if (anyP?._id) return String(anyP._id);

      const match = products.find(x => x.pid === p.pid) as any;
      if (match?._id) return String(match._id);

      return null;
    },
    [products]
  );

  /* =============================
     Cart helpers
  ============================== */
  const syncCartToBackend = useCallback(async (newCart: CartItem[]) => {
    if (authStatus !== 'authenticated') return;

    const headers = await getAuthHeaders();

    await fetch(`${USER_BASE}/cart`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        cartItems: newCart
          .filter(i => i.product)
          .map(i => {
            const productId = resolveProductId(i.product);
            return productId ? { productId, pid: i.product.pid, quantity: i.quantity, variant: i.variant || null } : null;
          })
          .filter(Boolean),
      }),
    });
  }, [authStatus, getAuthHeaders, resolveProductId]);

  // Keep the ref always pointing to the latest syncCartToBackend
  useEffect(() => {
    syncCartToBackendRef.current = syncCartToBackend;
  }, [syncCartToBackend]);

  const addToCart = (product: Product, quantity: number = 1, skipRedirect: boolean = false, variant: string | null = null) => {
    if (!product) return;

    // Never let the bag hold more than is in stock — the excess was only rejected at
    // the payment step ("Insufficient stock"), after the customer had filled in
    // the whole checkout.
    const effectiveStock = getMaxAllowedCartQty(product, variant, cartItems);
    const maxQty = Number.isFinite(effectiveStock) && effectiveStock >= 0 ? effectiveStock : Infinity;
    const inBag = cartItems.find(i => i.product?.pid === product.pid && (i.variant || null) === (variant || null));
    const room = maxQty - Number(inBag?.quantity ?? 0);
    const variantSuffix = variant ? ` (${variant})` : '';
    if (room <= 0) {
      import('react-hot-toast').then(({ toast }) => toast.error(
        maxQty === 0 ? `${product.name}${variantSuffix} is out of stock.` : `Only ${maxQty} of ${product.name}${variantSuffix} available — they're all in your bag.`,
        { id: `stock-${product.pid}-${variant || ''}` }
      ));
      return;
    }
    if (Number(quantity) > room) {
      import('react-hot-toast').then(({ toast }) => toast(`Only ${maxQty} of ${product.name}${variantSuffix} available — added ${room}.`, { id: `stock-${product.pid}-${variant || ''}` }));
      quantity = room;
    }

    setCartItems(prev => {
      let isMutated = false;
      const newItems = prev.map(i => {
        if (i.product && i.product.pid === product.pid && (i.variant || null) === (variant || null)) {
          isMutated = true;
          return { ...i, quantity: Math.min(Number(i.quantity ?? 0) + Number(quantity), maxQty) };
        }
        return i;
      });

      if (!isMutated) {
        newItems.push({ product, quantity, variant });
      }

      // Sync inside the updater so `newItems` is always the authoritative
      // computed value — avoids stale-closure race conditions.
      setTimeout(() => syncCartToBackend(newItems), 0);
      return newItems;
    });

    const { price: unitPrice } = getVariantUnitPrice(product, variant);

    // 🚀 PostHog Client-Side Tracking (queued until the lazily-loaded SDK is ready)
    track('Added to Cart', {
      productId: product.pid,
      name: product.name,
      variant: variant || undefined,
      price: unitPrice,
      quantity: quantity
    });

    // 🎯 Meta Pixel Tracking - AddToCart
    trackMetaAddToCart({
      id: product.pid,
      name: product.name,
      category: product.category,
      value: Number(unitPrice || 0) * Number(quantity),
      quantity: Number(quantity),
      currency: 'INR',
    });

    // 🎯 Google Analytics/Ads Tracking
    if (typeof window !== 'undefined' && (window as any).gtag) {
      // GA4 Event
      (window as any).gtag('event', 'add_to_cart', {
        currency: userCurrency || 'INR',
        value: Number(unitPrice || 0) * Number(quantity),
        items: [
          {
            item_id: product.pid,
            item_name: product.name,
            item_variant: variant || undefined,
            price: Number(unitPrice || 0),
            quantity: Number(quantity)
          }
        ]
      });

      // Google Ads Specific Conversion
      (window as any).gtag('event', 'conversion', {
        send_to: 'AW-306323373/Y1B7CPHyt5gYEK2_iJIB',
        value: Number(unitPrice || 0) * Number(quantity),
        currency: userCurrency || 'INR'
      });

      // 🎯 Dedicated Google Ads Campaign Conversion for CoQ10 Serum Add to Cart
      if (product.pid === 'BD-SER-COQ10') {
        (window as any).gtag('event', 'conversion', {
          send_to: 'AW-306323373/e2Y2CJWVgtwcEK2_iJIB',
          value: Number(product.price || 0) * Number(quantity),
          currency: userCurrency || 'INR'
        });
      }

      // 🎯 Dedicated Google Ads Campaign Conversion for Vitamin C Serum Add to Cart
      if (product.pid === 'BD-SER-VITC') {
        (window as any).gtag('event', 'conversion', {
          send_to: 'AW-306323373/5--dCJiVgtwcEK2_iJIB',
          value: Number(product.price || 0) * Number(quantity),
          currency: userCurrency || 'INR'
        });
      }
    }

    if (!skipRedirect) {
      navigateTo('cart');
    }
  };

  const removeFromCart = (pid: string, variant: string | null = null) => {
    setCartItems(prev => {
      const nextCart = prev.filter(i => !(i.product && i.product.pid === pid && (i.variant || null) === (variant || null)));
      setTimeout(() => syncCartToBackend(nextCart), 0);
      return nextCart;
    });
  };

  const updateQuantity = (pid: string, qty: number, variant: string | null = null) => {
    setCartItems(prev => {
      const nextCart = prev.map(i => {
        if (!(i.product && i.product.pid === pid && (i.variant || null) === (variant || null))) return i;
        const stock = getMaxAllowedCartQty(i.product, i.variant, prev);
        const cap = Number.isFinite(stock) && stock >= 0 ? stock : Infinity;
        // Clamp to 1..stock (never below 1 here — removal is removeFromCart's job).
        return { ...i, quantity: Math.max(1, Math.min(Math.floor(Number(qty)) || 1, cap)) };
      });
      setTimeout(() => syncCartToBackend(nextCart), 0);
      return nextCart;
    });
  };

  /* =============================
     Checkout (COD only)
  ============================== */
  const checkout = async (
    shippingDetails: ShippingDetails,
    billingDetails?: ShippingDetails | null,
    couponCode?: string
  ): Promise<{ order: Order }> => {
    if (authStatus !== 'authenticated') throw new Error('Please sign in to checkout');
    if (cartItems.length === 0) throw new Error('Your cart is empty');

    // State is required for Indian addresses only (matches the server); many
    // countries have none, and the shipping form allows leaving it blank for them.
    const needsState = ['india', 'in', 'bharat', 'ind'].includes((shippingDetails?.country || 'India').toLowerCase().trim());
    if (!shippingDetails?.name || !shippingDetails?.phone || !shippingDetails?.address ||
      !shippingDetails?.city || (needsState && !shippingDetails?.state) || !shippingDetails?.pincode) {
      throw new Error('Please fill all required shipping details.');
    }

    const headers = await getAuthHeaders();
    const items = cartItems
      .filter(i => i.product)
      .map(i => {
        const productId = resolveProductId(i.product);
        return productId ? { productId, pid: i.product.pid, quantity: i.quantity, variant: i.variant || null } : null;
      })
      .filter(Boolean) as { productId: string; quantity: number, variant?: string | null }[];

    if (items.length === 0) throw new Error('Cart items are missing product IDs. Refresh and add again.');

    const utmStorage = localStorage.getItem('bodilicious_utm');
    const marketing = parseStoredUtm(utmStorage);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);

    let response;
    try {
      response = await fetch(`${API_BASE}/orders`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ items, shippingDetails, billingDetails, paymentMethod: 'cod', marketing, couponCode }),
        signal: controller.signal
      });
    } catch (err: any) {
      if (err.name === 'AbortError') throw new Error('Server took too long to respond. Please try again.');
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }

    if (!response.ok) {
      const errorData = await response.json().catch(() => null);
      throw new Error(errorData?.message || 'Failed to checkout');
    }

    const json = await response.json();
    const { order } = json.data;

    // 🎯 Meta Pixel Tracking - Purchase (COD)
    trackMetaPurchase({
      orderId: String(order._id || order.orderId),
      items: (order.items || []).map((i: any) => ({
        id: String(i.product?.pid || i.product || ''),
        quantity: Number(i.quantity || 1),
        item_price: typeof (i.priceAtPurchase ?? i.price) === 'number' ? Number(i.priceAtPurchase ?? i.price) : undefined,
      })),
      value: Number(order.totalAmount || 0),
      currency: order.currency || 'INR',
    });

    // 🎯 Google Analytics/Ads Tracking - Purchase
    if (typeof window !== 'undefined' && (window as any).gtag) {
      (window as any).gtag('event', 'purchase', {
        transaction_id: order._id || order.orderId,
        currency: order.currency || userCurrency || 'INR',
        value: order.totalAmount,
        items: order.items.map((i: any) => ({
          item_id: i.product?.pid || i.product,
          item_name: i.product?.name || 'Product',
          price: i.priceAtPurchase ?? i.price, // order items carry priceAtPurchase
          quantity: i.quantity
        }))
      });

      // 🎯 Dedicated Google Ads Campaign Conversion for CoQ10 Serum Purchase
      if (order.items.some((i: any) => (i.product?.pid || i.product) === 'BD-SER-COQ10')) {
        (window as any).gtag('event', 'conversion', {
          'send_to': 'AW-306323373/dfX0CJeY6dscEK2_iJIB',
          'value': 1.0,
          'currency': 'INR',
          'transaction_id': order._id || order.orderId
        });
      }

      // 🎯 Dedicated Google Ads Campaign Conversion for Vitamin C Serum Purchase
      if (order.items.some((i: any) => (i.product?.pid || i.product) === 'BD-SER-VITC')) {
        (window as any).gtag('event', 'conversion', {
          'send_to': 'AW-306323373/s6W3CJqY6dscEK2_iJIB',
          'value': 1.0,
          'currency': 'INR',
          'transaction_id': order._id || order.orderId
        });
      }
    }

    // Only remove purchased items from local cart to match backend $pull logic
    const purchasedKeys = new Set(order.items.map((i: any) => `${i.product._id || i.product}:${i.variant || ''}`));
    setCartItems(prev => {
      const newCart = prev.filter(item => !purchasedKeys.has(`${item.product._id}:${item.variant || ''}`));
      if (newCart.length === 0) {
        localStorage.removeItem(CART_STORAGE_KEY);
      } else {
        localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(newCart));
      }
      return newCart;
    });
    setOrders(prev => [order, ...prev]);

    // Clear UTM tracking after successful checkout
    localStorage.removeItem('bodilicious_utm');

    return { order };
  };

  /* =============================
     Init Razorpay Order (no DB record created)
  ============================== */
  const initRazorpayOrder = async (
    items: { productId: string; quantity: number, variant?: string | null }[],
    shippingDetails: ShippingDetails,
    billingDetails?: ShippingDetails | null,
    quoteId?: string,
    couponCode?: string
  ): Promise<{ razorpayOrder: any; calculatedAmount: number }> => {
    if (authStatus !== 'authenticated') throw new Error('Please sign in');

    const headers = await getAuthHeaders();
    // Include UTM marketing attribution — same as COD checkout does
    const utmStorage = localStorage.getItem('bodilicious_utm');
    const marketing = parseStoredUtm(utmStorage);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);

    let res;
    try {
      res = await fetch(`${API_BASE}/payment/razorpay/init`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ items, shippingDetails, billingDetails, marketing, quoteId, couponCode }),
        signal: controller.signal
      });
    } catch (err: any) {
      if (err.name === 'AbortError') throw new Error('Server took too long to respond. Please try again.');
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }

    if (!res.ok) {
      const err = await res.json().catch(() => null);
      throw new Error(err?.message || 'Failed to initialize payment');
    }

    const json = await res.json();
    return json.data;
  };

  /* =============================
     Verify Payment & Create Order
  ============================== */
  const verifyPayment = async (
    razorpay_order_id: string,
    razorpay_payment_id: string,
    razorpay_signature: string,
    items: { productId: string; quantity: number, variant?: string | null }[],
    shippingDetails: ShippingDetails
  ): Promise<Order> => {
    const headers = await getAuthHeaders();
    const utmStorage = localStorage.getItem('bodilicious_utm');
    const marketing = parseStoredUtm(utmStorage);

    const controller = new AbortController();
    // 35s timeout to allow for backend retries (which take ~5-15s) and UI timeout to trigger first
    const timeoutId = setTimeout(() => controller.abort(), 35000);

    let res;
    try {
      res = await fetch(`${API_BASE}/payment/verify`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          razorpay_order_id,
          razorpay_payment_id,
          razorpay_signature,
          items,
          shippingDetails,
          marketing,
        }),
        signal: controller.signal
      });
    } catch (err: any) {
      if (err.name === 'AbortError') throw new Error('Server took too long to confirm payment. Please check your account in a few minutes.');
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }

    // ── 202: Payment captured but order creation failed after all retries ──────
    // The backend tried 3 times with exponential backoff. The money IS taken.
    // The Razorpay webhook (payment.captured) will still process the order async.
    // Throw a TYPED error so PaymentPage shows a proper screen — not just a toast.
    if (res.status === 202) {
      const body = await res.json().catch(() => ({}));
      // Fallback local wipe if 202 because we don't have the final order structure yet
      // The backend pulls specific items, so a refresh will correct this.
      setCartItems([]);
      localStorage.removeItem(CART_STORAGE_KEY);
      const err: any = new Error(body.message || 'Payment captured, order pending');
      err.paymentCaptured = true;
      err.razorpayPaymentId = body.razorpay_payment_id || razorpay_payment_id;
      err.orderId = body.orderId;
      throw err;
    }

    if (!res.ok) {
      const errorData = await res.json().catch(() => null);
      throw new Error(errorData?.message || 'Payment verification failed');
    }

    const { data: order } = await res.json();

    // 🎯 Meta Pixel Tracking - Purchase (Razorpay)
    trackMetaPurchase({
      orderId: String(order._id || order.orderId),
      items: (order.items || []).map((i: any) => ({
        id: String(i.product?.pid || i.product || ''),
        quantity: Number(i.quantity || 1),
        item_price: typeof (i.priceAtPurchase ?? i.price) === 'number' ? Number(i.priceAtPurchase ?? i.price) : undefined,
      })),
      value: Number(order.totalAmount || 0),
      currency: order.currency || 'INR',
    });

    // 🎯 Google Analytics/Ads Tracking - Purchase
    if (typeof window !== 'undefined' && (window as any).gtag) {
      (window as any).gtag('event', 'purchase', {
        transaction_id: order._id || order.orderId,
        currency: order.currency || userCurrency || 'INR',
        value: order.totalAmount,
        items: order.items.map((i: any) => ({
          item_id: i.product?.pid || i.product,
          item_name: i.product?.name || 'Product',
          price: i.priceAtPurchase ?? i.price, // order items carry priceAtPurchase
          quantity: i.quantity
        }))
      });

      // 🎯 Dedicated Google Ads Campaign Conversion for CoQ10 Serum Purchase
      if (order.items.some((i: any) => (i.product?.pid || i.product) === 'BD-SER-COQ10')) {
        (window as any).gtag('event', 'conversion', {
          'send_to': 'AW-306323373/dfX0CJeY6dscEK2_iJIB',
          'value': 1.0,
          'currency': 'INR',
          'transaction_id': order._id || order.orderId
        });
      }

      // 🎯 Dedicated Google Ads Campaign Conversion for Vitamin C Serum Purchase
      if (order.items.some((i: any) => (i.product?.pid || i.product) === 'BD-SER-VITC')) {
        (window as any).gtag('event', 'conversion', {
          'send_to': 'AW-306323373/s6W3CJqY6dscEK2_iJIB',
          'value': 1.0,
          'currency': 'INR',
          'transaction_id': order._id || order.orderId
        });
      }
    }

    // Only remove purchased items from local cart to match backend $pull logic
    const purchasedProductIds = new Set(order.items.map((i: any) => i.product._id || i.product));
    setCartItems(prev => {
      const newCart = prev.filter(item => {
        const id = (item.product as any)?._id || (item.product as any)?.pid || (typeof item.product === 'string' ? item.product : null);
        return !purchasedProductIds.has(id);
      });
      if (newCart.length === 0) {
        localStorage.removeItem(CART_STORAGE_KEY);
      } else {
        localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(newCart));
      }
      return newCart;
    });

    // Deduplicate: only prepend if this order is not already in state
    // (prevents double-entry when verifyPayment returns an already-processed order)
    setOrders(prev => {
      const alreadyExists = prev.some(o => o._id === order._id);
      if (alreadyExists) {
        return prev.map(o => o._id === order._id ? order : o);
      }
      return [order, ...prev];
    });

    // Clear UTM tracking after successful checkout
    localStorage.removeItem('bodilicious_utm');

    return order;
  };

  /* =============================
     Orders
  ============================== */
  const cancelOrder = async (orderId: string) => {
    // Returning silently here made the page toast "Order cancelled" for a no-op.
    if (authStatus !== 'authenticated') throw new Error('Please sign in again to cancel this order.');
    const headers = await getAuthHeaders();
    const res = await fetch(`${API_BASE}/orders/${orderId}/cancel`, {
      method: 'PATCH',
      headers,
    });
    const body = await res.json().catch(() => ({}));
    // Surface the server's reason ("cannot be cancelled" once it has shipped, etc.).
    if (!res.ok) throw new Error(body?.message || 'Failed to cancel order');

    const patch = body?.data || {};
    setOrders(prev =>
      prev.map(o => o._id === orderId
        ? {
            ...o,
            orderStatus: 'cancelled',
            ...(patch.paymentStatus ? { paymentStatus: patch.paymentStatus } : {}),
            ...(patch.refundStatus !== undefined ? { refundStatus: patch.refundStatus } : {}),
          }
        : o)
    );
    };

    const requestReturn = async (orderId: string, reason: string): Promise<Order> => {
        if (authStatus !== 'authenticated') {
            throw new Error('Unauthenticated');
        }
        const headers = await getAuthHeaders();
        const res = await fetch(`${API_BASE}/orders/${orderId}/return`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ reason }),
        });

        if (!res.ok) {
            const err = await res.json();
            throw new Error(err.message || 'Failed to submit return request');
        }

        const { data } = await res.json();
        setOrders(prev => prev.map(o => (o._id === orderId ? data : o)));
        return data;
    };

    const deleteOrder = async (orderId: string) => {
    if (authStatus !== 'authenticated') return;
    const headers = await getAuthHeaders();
    const res = await fetch(`${API_BASE}/orders/${orderId}`, {
      method: 'DELETE',
      headers,
    });
    if (!res.ok) throw new Error('Failed to delete order');

    setOrders(prev => prev.filter(o => o._id !== orderId));
  };


  const updateOrderAddress = async (
    orderId: string,
    address: Partial<ShippingDetails>
  ): Promise<Order> => {
    if (authStatus !== 'authenticated') {
      throw new Error('Unauthenticated');
    }
    const headers = await getAuthHeaders();
    const res = await fetch(`${API_BASE}/orders/${orderId}/address`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(address),
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.message || 'Failed to update address');
    }

    const { data } = await res.json();
    setOrders(prev => prev.map(o => (o._id === orderId ? data : o)));
    return data;
  };

  /* =============================
     Address Management
  ============================== */
  const addAddress = async (address: Omit<Address, '_id'>) => {
    if (authStatus !== 'authenticated') return;
    const headers = await getAuthHeaders();
    const res = await fetch(`${USER_BASE}/address`, {
      method: 'POST',
      headers,
      body: JSON.stringify(address),
    });
    if (!res.ok) throw new Error('Failed to add address');
    const { data } = await res.json();
    setUser(prev => (prev ? { ...prev, addresses: data } : null));
  };

  const updateAddress = async (addressId: string, address: Partial<Address>) => {
    if (authStatus !== 'authenticated') return;
    const headers = await getAuthHeaders();
    const res = await fetch(`${USER_BASE}/address/${addressId}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(address),
    });
    if (!res.ok) throw new Error('Failed to update address');
    const { data } = await res.json();
    setUser(prev => (prev ? { ...prev, addresses: data } : null));
  };

  const deleteAddress = async (addressId: string) => {
    if (authStatus !== 'authenticated') return;
    const headers = await getAuthHeaders();
    const res = await fetch(`${USER_BASE}/address/${addressId}`, {
      method: 'DELETE',
      headers,
    });
    if (!res.ok) throw new Error('Failed to delete address');
    const { data } = await res.json();
    setUser(prev => (prev ? { ...prev, addresses: data } : null));
  };

  const setDefaultAddress = async (addressId: string) => {
    if (authStatus !== 'authenticated') return;
    const headers = await getAuthHeaders();
    const res = await fetch(`${USER_BASE}/address/${addressId}/default`, {
      method: 'PATCH',
      headers,
    });
    if (!res.ok) throw new Error('Failed to set default address');
    const { data } = await res.json();
    setUser(prev => (prev ? { ...prev, addresses: data } : null));
  };

  /* =============================
     Wishlist
  ============================== */
  const toggleWishlist = async (product: Product) => {
    const exists = wishlist.some(p => p.pid === product.pid);
    const pWithId = product as Product & { _id?: string };

    setWishlist(prev => (exists ? prev.filter(p => p.pid !== product.pid) : [...prev, product]));

    if (authStatus === 'authenticated') {
      const headers = await getAuthHeaders();

      const productId = pWithId._id || resolveProductId(product);

      // If we still don't have productId, skip backend sync (but keep local wishlist)
      if (!productId) return;

      // Roll the optimistic change back if the server didn't take it — the heart
      // otherwise showed a state that vanished on the next reload.
      const revert = () =>
        setWishlist(prev => (exists ? (prev.some(p => p.pid === product.pid) ? prev : [...prev, product]) : prev.filter(p => p.pid !== product.pid)));
      try {
        const res = await fetch(exists ? `${USER_BASE}/wishlist/${productId}` : `${USER_BASE}/wishlist`, {
          method: exists ? 'DELETE' : 'POST',
          headers,
          body: exists ? undefined : JSON.stringify({ productId }),
        });
        if (!res.ok) throw new Error(`Wishlist update failed (${res.status})`);
      } catch (err) {
        console.error(err);
        revert();
        import('react-hot-toast').then(({ toast }) => toast.error("Couldn't update your wishlist. Please try again."));
      }
    }
  };

  const isInWishlist = (pid: string) => wishlist.some(p => p.pid === pid);

  /* =============================
     Derived values
  ============================== */
  const cartCount = cartItems.reduce(
    (sum, i) => sum + (i.product ? Number(i.quantity ?? 0) : 0),
    0
  );

  const cartTotal = cartItems.reduce((sum, i) => {
    if (!i.product) return sum;
    const qty = Number(i.quantity ?? 0);
    const { price } = getVariantUnitPrice(i.product, i.variant);
    return sum + price * qty;
  }, 0);

  return (
    <AppContext.Provider
      value={{
        products,
        totalProducts,
        isLoading,
        error,
        filters,
        currentPage,
        selectedProductPid,
        selectedOrderId,
        shopFilter,
        cartItems,
        wishlist,
        orders,
        recentlyBought,
        user,
        authStatus,
        authLoading,
        isAuthenticated: !!user && authStatus === 'authenticated',
        isPrimaryAdmin: user?.role === 'primary_admin',
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        resendVerificationEmail,
        triggerPasswordReset,
        logout,
        refreshAuthState,
        updateUserProfile,
        getAuthHeaders,
        navigateTo,
        setShopFilter,
        fetchProducts,
        addToCart,
        removeFromCart,
        updateQuantity,
        checkout,
        initRazorpayOrder,
        verifyPayment,
        fetchShippingQuote,
        appliedCoupon,
        setAppliedCoupon,
        cancelOrder,
        deleteOrder,
        requestReturn,
        updateOrderAddress,
        addAddress,
        updateAddress,
        deleteAddress,
        setDefaultAddress,
        toggleWishlist,
        isInWishlist,
        cartCount,
        cartTotal,
        isChatOpen,
        setIsChatOpen,
        toggleChat,
        userCurrency,
        setUserCurrency,
        cartLoading,
        refreshProfile: fetchUserProfileAndSync,
        storeSettings,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

/* ================================
   Hook
================================ */
// The hook is kept here for backward compatibility with the 40+ files that
// import from this module. New code should import from `./useApp` instead,
// which isolates the hook in its own file and satisfies the
// react-refresh/only-export-components HMR rule.
// eslint-disable-next-line react-refresh/only-export-components
export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}