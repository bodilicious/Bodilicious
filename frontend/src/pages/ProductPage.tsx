
import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Heart,
  ShoppingBag,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  Loader2,
  Star,
  Droplets,
  ShieldCheck,
  Dna,
  Sparkles,
  Leaf,
  FlaskConical,
  Wind,
  Hand,
  SunMoon,
  Truck,
  Activity,
  ChevronDown,
  Zap,
  Moon,
  Layers,
  Flower2,
  Droplet,
  HeartPulse,
  Eye,
  Wand2,
  Gauge,
  RefreshCw,
  CloudSun,
  Pipette,
  Waves,
  CheckCircle2,
  Clock,
  HelpCircle,
  MessageCircleQuestion,
  type LucideIcon
} from 'lucide-react';
import { m, useReducedMotion, AnimatePresence } from 'framer-motion';
import { fadeUpVariant, staggerContainerVariant, getAccessibleVariant } from '../utils/motionTokens';
import { useApp } from '../context/AppContext';
import StarRating from '../components/StarRating';
import Footer from '../components/Footer';
import ProductCard from '../components/ProductCard';
import IngredientTooltip from '../components/IngredientTooltip';
import AmazonBadge from '../components/AmazonBadge';
import { useSearchParams, useParams, useNavigate } from 'react-router-dom';
import { Product } from '../types';
import { getIngredientData } from '../data/ingredientMeta';
import { useSEO } from '../hooks/useSEO';
import {
  buildProductTitle,
  buildProductKeywords,
  buildProductOgAlt,
  buildProductDescription,
  buildProductH1,
  buildFaqSchema,
  usableFaqs,
} from '../utils/seo';
import { track } from '../utils/analytics';
import { trackMetaViewContent } from '../utils/metaPixel';
import { useCurrency } from '../hooks/useCurrency';
import DOMPurify from 'dompurify';
import { toTrustedHTML } from '../utils/trustedTypes';
import { productImage } from '../utils/productImage';
import {
  resolveVariantOption,
  getVariantUnitPrice,
  getEffectiveVariantStock,
  getProductPriceRange,
  getVariantFieldLabel,
  productHasOptions,
} from '../utils/productVariants';

const AccordionItem = ({
  title,
  content,
  isOpen,
  onClick
}: {
  title: string;
  content: React.ReactNode;
  isOpen: boolean;
  onClick: () => void;
}) => (
  <div className="border-b border-silk/60 text-dark-red">
    <button
      onClick={onClick}
      className="w-full flex justify-between items-center py-5 font-sans text-[11px] sm:text-sm tracking-[0.18em] uppercase hover:text-ruby-red transition-colors text-left"
    >
      <span>{title}</span>
      <ChevronDown
        size={16}
        className={`shrink-0 transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`}
      />
    </button>

    <AnimatePresence>
      {isOpen && (
        <m.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.3 }}
          className="overflow-hidden"
        >
          <div className="pb-5 font-sans text-sm text-dark-red/80 leading-relaxed">
            {content}
          </div>
        </m.div>
      )}
    </AnimatePresence>
  </div>
);

export default function ProductPage() {
  const { pid } = useParams<{ pid: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const {
    selectedProductPid: contextPid,
    addToCart,
    toggleWishlist,
    isInWishlist,
    navigateTo,
    authStatus,
    getAuthHeaders,
    storeSettings,
  } = useApp();

  const { formatPrice, userCurrency } = useCurrency();

  const productId = pid || searchParams.get('id') || contextPid;

  // Enforce canonical URL if we are using fallback IDs
  useEffect(() => {
    if (productId && !pid) {
      navigate(`/product/${productId}`, { replace: true });
    }
  }, [productId, pid, navigate]);

  const shouldReduceMotion = useReducedMotion();
  const fadeUp = getAccessibleVariant(fadeUpVariant, !!shouldReduceMotion);
  const stagger = getAccessibleVariant(staggerContainerVariant, !!shouldReduceMotion);

  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedVariant, setSelectedVariant] = useState<string | null>(null);

  // ── SEO: update meta tags + inject Product JSON-LD when loaded ──
  // Shared with the Cloudflare bot renderer so both emit the same description,
  // and so an editorial seo_description set in the admin panel is honoured here.
  const productDesc = buildProductDescription(product);

  const structuredOptions = product?.variantOptions && product.variantOptions.length > 0 ? product.variantOptions : null;
  const activeOption = product && selectedVariant ? resolveVariantOption(product, selectedVariant) : null;
  const activePricing = product
    ? getVariantUnitPrice(product, selectedVariant)
    : { price: 0, original_price: undefined };
  const priceRange = product ? getProductPriceRange(product) : { minPrice: 0, maxPrice: 0, hasRange: false };
  const effectiveStock = product
    ? (selectedVariant ? getEffectiveVariantStock(product, selectedVariant) : product.stock)
    : 0;
  const hasAnyOptions = product ? productHasOptions(product) : false;

  const productSchema = product
    ? {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: product.name,
        image: (() => {
          const img = product.images[0];
          if (!img) return '';
          return img.startsWith('http') ? img : `https://bodilicious.in${img.startsWith('/') ? '' : '/'}${img}`;
        })(),
        // schema.org description must be plain text — strip Tiptap HTML.
        // productDesc is already stripped by buildProductDescription, reuse it.
        description: productDesc,
        sku: product.pid,
        brand: { '@type': 'Brand', name: 'Bodilicious' },
        // Google reads schema.org `category` when classifying a product it
        // crawls rather than reads from the feed, so keep it identical to the
        // <g:google_product_category> the feed emits for this pid. Omitted
        // entirely when unset — a wrong category is worse than none.
        ...(product.google_product_category
          ? { category: product.google_product_category }
          : {}),
        // When the product has named shades/variants, tell Google that colour
        // is the differentiating dimension. This signals the product is part
        // of a product group and helps Google surface the right variant in
        // Shopping results.
        ...(!structuredOptions && product.variants && product.variants.length > 0
          ? { variesBy: 'https://schema.org/color' }
          : {}),
        offers: structuredOptions
          ? {
              '@type': 'AggregateOffer',
              priceCurrency: 'INR',
              lowPrice: String(priceRange.minPrice),
              highPrice: String(priceRange.maxPrice),
              offerCount: String(structuredOptions.length),
              availability:
                product.stock > 0
                  ? 'https://schema.org/InStock'
                  : 'https://schema.org/OutOfStock',
              itemCondition: 'https://schema.org/NewCondition',
              url: `https://bodilicious.in/product/${product.pid}`,
              seller: { '@type': 'Organization', name: 'Bodilicious' },
              offers: structuredOptions.map(opt => {
                const optStock = getEffectiveVariantStock(product, opt.name);
                return {
                  '@type': 'Offer',
                  name: `${product.name} — ${opt.name}`,
                  priceCurrency: 'INR',
                  price: String(opt.price),
                  ...(opt.image ? { image: opt.image.startsWith('http') ? opt.image : `https://bodilicious.in${opt.image.startsWith('/') ? '' : '/'}${opt.image}` } : {}),
                  availability:
                    optStock > 0
                      ? 'https://schema.org/InStock'
                      : 'https://schema.org/OutOfStock',
                  itemCondition: 'https://schema.org/NewCondition',
                  url: `https://bodilicious.in/product/${product.pid}?option=${encodeURIComponent(opt.name)}`,
                  seller: { '@type': 'Organization', name: 'Bodilicious' },
                };
              }),
            }
          : product.variants && product.variants.length > 0
          ? {
              '@type': 'AggregateOffer',
              priceCurrency: 'INR',
              lowPrice: String(product.price),
              highPrice: String(product.price),
              offerCount: String(product.variants.length),
              availability:
                product.stock > 0
                  ? 'https://schema.org/InStock'
                  : 'https://schema.org/OutOfStock',
              itemCondition: 'https://schema.org/NewCondition',
              url: `https://bodilicious.in/product/${product.pid}`,
              seller: { '@type': 'Organization', name: 'Bodilicious' },
              // Individual per-variant offers so Google can distinguish shades
              offers: product.variants.map(v => ({
                '@type': 'Offer',
                name: `${product.name} — ${v}`,
                priceCurrency: 'INR',
                price: String(product.price),
                availability:
                  product.stock > 0
                    ? 'https://schema.org/InStock'
                    : 'https://schema.org/OutOfStock',
                itemCondition: 'https://schema.org/NewCondition',
                url: `https://bodilicious.in/product/${product.pid}?shade=${encodeURIComponent(v)}`,
                seller: { '@type': 'Organization', name: 'Bodilicious' },
              })),
            }
          : {
              '@type': 'Offer',
              priceCurrency: 'INR',
              price: String(product.price),
              availability:
                product.stock > 0
                  ? 'https://schema.org/InStock'
                  : 'https://schema.org/OutOfStock',
              itemCondition: 'https://schema.org/NewCondition',
              url: `https://bodilicious.in/product/${product.pid}`,
              seller: { '@type': 'Organization', name: 'Bodilicious' },
            },
        ...(product.rating && product.ratingCount && product.ratingCount > 0
          ? {
              aggregateRating: {
                '@type': 'AggregateRating',
                ratingValue: String(product.rating.toFixed(1)),
                reviewCount: String(product.ratingCount),
                bestRating: '5',
                worstRating: '1',
              },
            }
          : {}),
      }
    : null;

  // Title/keyword/alt construction lives in utils/seo.ts because the Cloudflare
  // bot renderer must emit exactly the same values — see that file's header.
  const productKeywords = buildProductKeywords(product);
  const pageTitle = buildProductTitle(product);
  const ogAlt = buildProductOgAlt(product);

  const breadcrumbSchema = product
    ? {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: 'Home',
            item: 'https://bodilicious.in/',
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'Shop',
            item: 'https://bodilicious.in/shop',
          },
          {
            '@type': 'ListItem',
            position: 3,
            name: product.name,
            item: `https://bodilicious.in/product/${product.pid}`,
          },
        ],
      }
    : null;

  const faqSchema = buildFaqSchema(product?.faqs);
  const productFaqs = usableFaqs(product?.faqs);

  const productJsonLd =
    productSchema && breadcrumbSchema
      ? [productSchema, breadcrumbSchema, ...(faqSchema ? [faqSchema] : [])]
      : productSchema ?? undefined;

  useSEO({
    title: pageTitle,
    description: productDesc,
    keywords: productKeywords,
    canonical: `/product/${product?.pid || productId}`,
    ogImage: (() => {
      const img = product?.images[0];
      if (!img) return undefined;
      return img.startsWith('http') ? img : `https://bodilicious.in${img.startsWith('/') ? '' : '/'}${img}`;
    })(),
    ogImageAlt: ogAlt,
    jsonLd: productJsonLd,
  });


  const [activeImage, setActiveImage] = useState(0);
  const [overrideImageUrl, setOverrideImageUrl] = useState<string | null>(null);
  const [isWideImage, setIsWideImage] = useState(false);
  const mainImgRef = useRef<HTMLImageElement>(null);
  const [qty, setQty] = useState(1);
  const [activeAccordion, setActiveAccordion] = useState<string | null>(null);

  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const [reviewFeedback, setReviewFeedback] = useState<{ type: 'error' | 'success'; msg: string } | null>(null);
  const [showReviewForm, setShowReviewForm] = useState(false);

  const [zoomStyle, setZoomStyle] = useState({
    display: 'none',
    backgroundPosition: '0% 0%'
  });

  const [showIngredientSidebar, setShowIngredientSidebar] = useState(false);
  const [relatedProducts, setRelatedProducts] = useState<Product[]>([]);
  const [isRelatedLoading, setIsRelatedLoading] = useState(false);

  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [showStickyBar, setShowStickyBar] = useState(false);
  const addToCartRef = useRef<HTMLDivElement>(null);

  const fetchProduct = useCallback(async (isInitial = true) => {
    try {
      if (isInitial) setLoading(true);

      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/v1/products/${productId}`);
      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error('Failed to fetch product');
      }

      setProduct(data.data);
      setError(null);
    } catch {
      setError('Product not found');
    } finally {
      if (isInitial) setLoading(false);
    }
  }, [productId]);

  useEffect(() => {
    if (!productId) {
      setError('No product selected');
      setLoading(false);
      return;
    }

    fetchProduct();
  }, [fetchProduct, productId]);


  const submitReview = async (e: React.FormEvent) => {
    e.preventDefault();

    if (authStatus !== 'authenticated') {
      setReviewFeedback({ type: 'error', msg: 'Please sign in to write a review' });
      return;
    }

    setIsSubmittingReview(true);
    setReviewFeedback(null);

    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/v1/products/${product?.pid}/reviews`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ rating: reviewRating, comment: reviewComment })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to submit review');

      setReviewFeedback({ type: 'success', msg: 'Review submitted successfully!' });
      setReviewComment('');
      setReviewRating(5);

      fetchProduct(false);
    } catch (err: any) {
      setReviewFeedback({ type: 'error', msg: err.message });
    } finally {
      setIsSubmittingReview(false);
    }
  };

  useEffect(() => {
    setActiveImage(0);
    setOverrideImageUrl(null);
    setQty(1);
    setActiveAccordion(null);

    const requestedOption = searchParams.get('option') || searchParams.get('shade');
    if (requestedOption && product) {
      const matchedOpt = resolveVariantOption(product, requestedOption);
      if (matchedOpt) {
        setSelectedVariant(matchedOpt.name);
        if (matchedOpt.image) {
          const idx = product.images.findIndex((img) => img === matchedOpt.image);
          if (idx >= 0) setActiveImage(idx);
          else setOverrideImageUrl(matchedOpt.image);
        }
      } else if (product.variants?.includes(requestedOption)) {
        setSelectedVariant(requestedOption);
      } else {
        setSelectedVariant(null);
      }
    } else {
      setSelectedVariant(null);
    }

    setOpenFaqIndex(0);
    setShowIngredientSidebar(false);
    setZoomStyle({ display: 'none', backgroundPosition: '0% 0%' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [product?.pid]);

  // ── Sticky mobile "Add to Bag" bar ──
  // Shows once the main add-to-cart control scrolls out of view, so the CTA
  // stays reachable on this long, content-rich page without a second look.
  useEffect(() => {
    const el = addToCartRef.current;
    if (!el || !product || product.stock <= 0) {
      setShowStickyBar(false);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => setShowStickyBar(!entry.isIntersecting),
      { rootMargin: '-96px 0px 0px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [product?.pid, product?.stock]);

  const inWishlist = product ? isInWishlist(product.pid) : false;

  useEffect(() => {
    if (!product?.category || !product?.pid) return;

    const fetchRelated = async () => {
      setIsRelatedLoading(true);
      try {
        const res = await fetch(
          `${import.meta.env.VITE_API_URL}/api/v1/products?category=${product.category}&excludePid=${product.pid}&limit=4&slim=true`
        );
        const data = await res.json();
        if (data.success) {
          setRelatedProducts(data.products);
        }
      } catch (err) {
        console.error('Error fetching related products:', err);
      } finally {
        setIsRelatedLoading(false);
      }
    };

    fetchRelated();
  }, [product?.category, product?.pid]);

  // ── Product View Tracking ──
  // Reported to /admin/analytics/track (public, optional auth). The comment here used
  // to say the product fetch tracked views server-side — it couldn't (that request
  // carries no token and logged nothing), so admin product views/funnels stayed at 0.
  const viewTrackedPid = useRef<string | null>(null);
  useEffect(() => {
    if (!product?.pid || viewTrackedPid.current === product.pid) return;
    const sessionKey = `pv_${product.pid}`;
    if (sessionStorage.getItem(sessionKey)) {
      viewTrackedPid.current = product.pid;
      return;
    }
    viewTrackedPid.current = product.pid;
    sessionStorage.setItem(sessionKey, '1');

    // First-party view event (feeds the admin product-velocity ETL + CRM)
    (async () => {
      try {
        const headers = await getAuthHeaders().catch(() => ({}));
        await fetch(`${import.meta.env.VITE_API_URL}/api/v1/admin/analytics/track`, {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ event: 'product_viewed', productId: product._id, productName: product.name }),
          keepalive: true,
        });
      } catch { /* tracking must never affect the page */ }
    })();

    // 🚀 PostHog Client-Side Tracking (queued until the lazily-loaded SDK is ready)
    track('Product Viewed', {
      productId: product.pid,
      name: product.name,
      category: product.category,
      price: product.price
    });

    // 🎯 Meta Pixel Tracking - ViewContent
    trackMetaViewContent({
      id: product.pid,
      name: product.name,
      category: product.category,
      value: Number(product.price || 0),
      currency: 'INR',
    });

    // 🎯 Google Analytics/Ads Client-Side Tracking (Dynamic Remarketing)
    if (typeof window !== 'undefined' && (window as any).gtag) {
      (window as any).gtag('event', 'view_item', {
        currency: userCurrency || 'INR',
        value: Number(product.price || 0),
        items: [
          {
            item_id: product.pid,
            item_name: product.name,
            price: Number(product.price || 0),
            item_category: product.category
          }
        ]
      });

      // 🎯 Dedicated Google Ads Campaign Conversion for CoQ10 Serum
      if (product.pid === 'BD-SER-COQ10') {
        (window as any).gtag('event', 'conversion', {
          'send_to': 'AW-306323373/HCQECNrH_dscEK2_iJIB',
          'value': 1.0,
          'currency': 'INR'
        });
      }
      
      // 🎯 Dedicated Google Ads Campaign Conversion for Vitamin C Serum
      if (product.pid === 'BD-SER-VITC') {
        (window as any).gtag('event', 'conversion', {
          'send_to': 'AW-306323373/-dxmCMrAgdwcEK2_iJIB',
          'value': 1.0,
          'currency': 'INR'
        });
      }
    }
  }, [product?.pid, product?.name, product?.category, product?.price, userCurrency]); // pid is the primary dep; viewTracked ref + sessionStorage deduplicate

  const prevImage = useCallback(() => {
    setOverrideImageUrl(null);
    setActiveImage((i) => (i === 0 ? (product?.images.length || 1) - 1 : i - 1));
  }, [product?.images.length]);

  const nextImage = useCallback(() => {
    setOverrideImageUrl(null);
    setActiveImage((i) => (i === (product?.images.length || 1) - 1 ? 0 : i + 1));
  }, [product?.images.length]);

  const [variantError, setVariantError] = useState(false);

  const handleSelectOption = useCallback((optionName: string) => {
    setSelectedVariant(optionName);
    setVariantError(false);
    if (!product) return;
    const opt = resolveVariantOption(product, optionName);
    if (opt?.image) {
      const idx = product.images.findIndex((img) => img === opt.image);
      if (idx >= 0) {
        setOverrideImageUrl(null);
        setActiveImage(idx);
      } else {
        setOverrideImageUrl(opt.image);
      }
    }
    const maxAllowed = getEffectiveVariantStock(product, optionName);
    if (maxAllowed > 0) {
      setQty((q) => Math.min(q, maxAllowed));
    }
  }, [product]);

  const handleAddToCart = useCallback(() => {
    if (product) {
      if (hasAnyOptions && !selectedVariant) {
        setVariantError(true);
        setTimeout(() => setVariantError(false), 1800);
        return;
      }
      if (effectiveStock <= 0) return;
      setVariantError(false);
      addToCart(product, qty, false, selectedVariant);
    }
  }, [qty, addToCart, product, selectedVariant, hasAnyOptions, effectiveStock]);

  const displayedImageUrl = overrideImageUrl || product?.images[activeImage] || '';

  useEffect(() => {
    const img = mainImgRef.current;
    if (img && img.complete && img.naturalHeight > 0) {
      setIsWideImage(img.naturalWidth / img.naturalHeight > 0.72);
    } else {
      setIsWideImage(false);
    }
  }, [displayedImageUrl]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    // Disable hover-zoom on touch devices / smaller screens or wide non-portrait images
    if (window.innerWidth < 1024 || showIngredientSidebar || activeImage !== 0 || overrideImageUrl || isWideImage) return;

    const { left, top, width, height } = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - left) / width) * 100;
    const y = ((e.clientY - top) / height) * 100;

    setZoomStyle({
      display: 'block',
      backgroundPosition: `${x}% ${y}%`,
    });
  };

  const handleMouseLeave = () => {
    if (window.innerWidth < 1024) return;
    setZoomStyle({ display: 'none', backgroundPosition: '0% 0%' });
  };

  const handleMobileTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (window.innerWidth >= 1024 || showIngredientSidebar || activeImage !== 0) return;

    if (zoomStyle.display === 'block') {
      setZoomStyle({ display: 'none', backgroundPosition: '0% 0%' });
    } else {
      const { left, top, width, height } = e.currentTarget.getBoundingClientRect();
      const x = ((e.clientX - left) / width) * 100;
      const y = ((e.clientY - top) / height) * 100;

      setZoomStyle({
        display: 'block',
        backgroundPosition: `${Math.max(0, Math.min(100, x))}% ${Math.max(0, Math.min(100, y))}%`,
      });
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (window.innerWidth >= 1024 || zoomStyle.display !== 'block' || showIngredientSidebar || activeImage !== 0) return;

    const touch = e.touches[0];
    const { left, top, width, height } = e.currentTarget.getBoundingClientRect();
    const x = ((touch.clientX - left) / width) * 100;
    const y = ((touch.clientY - top) / height) * 100;

    setZoomStyle({
      display: 'block',
      backgroundPosition: `${Math.max(0, Math.min(100, x))}% ${Math.max(0, Math.min(100, y))}%`,
    });
  };

  const isZoomed = zoomStyle.display === 'block';

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FDFBF7] flex flex-col items-center justify-center">
        <Loader2 className="w-10 h-10 animate-spin text-dark-red mb-4" />
        <h1 className="text-xs uppercase tracking-widest font-sans text-dark-red">
          Loading Bodilicious...
        </h1>
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="min-h-screen bg-[#FDFBF7] flex flex-col items-center justify-center -mt-10 px-6 text-center">
        <p className="font-serif text-3xl text-dark-red mb-5">{error ?? 'Product not found'}</p>
        <button
          onClick={() => navigateTo('shop')}
          className="text-xs uppercase font-sans tracking-widest text-grey-beige hover:text-dark-red transition-colors border-b border-grey-beige hover:border-dark-red pb-1"
        >
          Return to shop
        </button>
      </div>
    );
  }

  const BENEFIT_ICON_MAP: Array<[string, LucideIcon]> = [
    ['hydrat', Droplets], ['moisture', Droplets], ['locks in', Droplets],
    ['plump', Droplets], ['dehydrat', Droplets], ['barrier', ShieldCheck],
    ['protect', ShieldCheck], ['uv', CloudSun], ['sun damage', CloudSun],
    ['spf', CloudSun], ['collagen', Dna], ['peptide', Dna],
    ['fine line', Dna], ['aging', Dna], ['elasticity', Dna],
    ['firm', Dna], ['texture', Sparkles], ['exfoliat', Sparkles],
    ['smooth', Sparkles], ['brightens', Sparkles], ['glow', Sparkles],
    ['radiance', Sparkles], ['complexion', Sparkles], ['brighten', Sparkles],
    ['even tone', Wand2], ['dark spot', Wand2], ['pigment', Wand2],
    ['tone', Wand2], ['discolor', Wand2], ['sooth', Leaf],
    ['calm', Leaf], ['inflam', Leaf], ['sensitiv', Leaf],
    ['nourish', Leaf], ['natural', Leaf], ['botanical', Flower2],
    ['acne', Zap], ['pore', Zap], ['blackhead', Zap],
    ['blemish', Zap], ['oil control', Gauge], ['controls oil', Gauge],
    ['controls excess oil', Gauge], ['sebum', Gauge], ['non-greasy', Gauge],
    ['hair fall', HeartPulse], ['breakage', HeartPulse], ['strengthen', Dna],
    ['frizz', Wind], ['scalp', Flower2], ['cleans', RefreshCw],
    ['purif', RefreshCw], ['wash', RefreshCw], ['lip', Droplet],
    ['overnight', Moon], ['repair', Moon], ['rejuvenat', Moon],
    ['under-eye', Eye], ['puffiness', Eye], ['dark circle', Eye],
    ['long last', CheckCircle2], ['coverage', Layers], ['matte finish', Layers],
    ['long lasting', CheckCircle2], ['smudge', CheckCircle2], ['tint', Wand2],
    ['shine', Sparkles], ['adds shine', Sparkles],
  ];

  const getBenefitIcon = (benefit: string): LucideIcon => {
    const lower = benefit.toLowerCase();
    for (const [kw, icon] of BENEFIT_ICON_MAP) {
      if (lower.includes(kw)) return icon;
    }
    return Activity;
  };

  const benefitsMap = (product.benefits ?? []).slice(0, 6).map((b) => ({
    label: b.charAt(0).toUpperCase() + b.slice(1),
    icon: getBenefitIcon(b),
  }));

  const rawIngredientsList = [
    ...(product.ingredients?.key_actives ?? []),
    ...(product.ingredients?.botanical_extracts ?? []),
    ...(product.ingredients?.others ?? []),
  ].filter(Boolean);

  const uniqueNormalizedIngredients = Array.from(
    new Map(rawIngredientsList.map((name) => [name.trim().toLowerCase(), name])).values()
  );

  const ingredientsHighlights = uniqueNormalizedIngredients.map((name) => {
    const data = getIngredientData(name);
    return {
      title: data.name || name,
      desc:
        data.description ||
        'A key active that works synergistically for visible, effective results.',
      imagePath: data.imagePath || '/ingredients/fallback.webp',
      altText: data.altText || `${name} ingredient`,
    };
  });

  const STEP_TEMPLATES: Record<string, { title: string; icon: LucideIcon; desc: string }[]> = {
    cleanser: [
      { title: 'Dampen Skin', icon: Droplets, desc: 'Wet face or body with lukewarm water.' },
      { title: 'Apply & Lather', icon: Hand, desc: 'Work the cleanser into a gentle lather.' },
      { title: 'Massage In', icon: RefreshCw, desc: 'Massage in circular motions for 30–60 seconds.' },
      { title: 'Rinse Well', icon: Waves, desc: 'Rinse thoroughly and pat dry with a soft towel.' },
    ],
    serum: [
      { title: 'Cleanse First', icon: Wind, desc: 'Start with a freshly cleansed, dry face.' },
      { title: 'Dispense', icon: Pipette, desc: 'Apply 2–3 drops onto your fingertips.' },
      { title: 'Press & Pat', icon: Hand, desc: 'Gently press and pat into skin; do not rub.' },
      { title: 'Layer Up', icon: Layers, desc: 'Follow with moisturiser to seal in actives.' },
    ],
    moisturizer: [
      { title: 'Cleanse Face', icon: Wind, desc: 'Start with a fresh, clean canvas.' },
      { title: 'Apply Product', icon: Droplets, desc: 'Take a pea-sized amount; warm between fingertips.' },
      { title: 'Massage Gently', icon: Hand, desc: 'Use upward circular motions for absorption.' },
      { title: 'Day & Night', icon: SunMoon, desc: 'Use daily morning and evening for best results.' },
    ],
    sunscreen: [
      { title: 'After Skincare', icon: Layers, desc: 'Apply as the last step in your morning routine.' },
      { title: 'Generous Layer', icon: Droplets, desc: 'Use two finger-lengths for the face.' },
      { title: 'Blend In', icon: Hand, desc: 'Spread evenly and allow to settle for 2 minutes.' },
      { title: 'Reapply', icon: RefreshCw, desc: 'Reapply every 2–3 hours when outdoors.' },
    ],
    'eye care': [
      { title: 'Final Step', icon: Layers, desc: 'Use after all other serums and creams.' },
      { title: 'Small Amount', icon: Pipette, desc: 'Take a grain-of-rice-sized amount.' },
      { title: 'Ring Finger', icon: Hand, desc: 'Gently tap around the orbital bone; never drag.' },
      { title: 'Daily Ritual', icon: Clock, desc: 'Consistent daily use delivers the best results.' },
    ],
    shampoo: [
      { title: 'Wet Hair', icon: Waves, desc: 'Thoroughly wet your hair before applying.' },
      { title: 'Apply', icon: Droplets, desc: 'Dispense and distribute through wet hair.' },
      { title: 'Massage Scalp', icon: Hand, desc: 'Work into the scalp with gentle circular motions.' },
      { title: 'Rinse Well', icon: RefreshCw, desc: 'Rinse thoroughly and follow with conditioner.' },
    ],
    'hair oil': [
      { title: 'Section Hair', icon: Layers, desc: 'Part hair into sections for even application.' },
      { title: 'Apply to Scalp', icon: Pipette, desc: 'Massage oil directly onto scalp and roots.' },
      { title: 'Work Through', icon: Hand, desc: 'Work remaining oil through the hair lengths.' },
      { title: 'Leave & Wash', icon: Clock, desc: 'Leave for 30–60 mins then shampoo out.' },
    ],
    'hair styling': [
      { title: 'Damp or Dry', icon: Wind, desc: 'Can be used on damp or dry hair.' },
      { title: 'Small Amount', icon: Pipette, desc: 'Apply a pea-sized amount to your palm.' },
      { title: 'Mid to Ends', icon: Hand, desc: 'Smooth through mid-lengths and ends; avoid roots.' },
      { title: 'Style', icon: Sparkles, desc: 'Style as usual for frizz-free, glossy results.' },
    ],
    'lip care': [
      { title: 'Clean Lips', icon: Wind, desc: 'Start with clean, dry lips.' },
      { title: 'Apply Product', icon: Pipette, desc: 'Glide on an even layer of the product.' },
      { title: 'Press Lips', icon: Hand, desc: 'Press lips together for full coverage.' },
      { title: 'Reapply', icon: RefreshCw, desc: 'Reapply as needed throughout the day.' },
    ],
    makeup: [
      { title: 'Prep Skin', icon: Layers, desc: 'Apply primer or moisturiser as a base.' },
      { title: 'Apply Evenly', icon: Pipette, desc: 'Use a brush or sponge to apply the product.' },
      { title: 'Blend Well', icon: Hand, desc: 'Blend outward for a seamless, natural finish.' },
      { title: 'Set & Go', icon: Sparkles, desc: 'Set with powder if needed and enjoy all day.' },
    ],
    treatment: [
      { title: 'Cleanse First', icon: Wind, desc: 'Apply to freshly cleansed skin.' },
      { title: 'Spread Evenly', icon: Hand, desc: 'Apply an even layer to the desired area.' },
      { title: 'Leave On', icon: Clock, desc: 'Allow to absorb fully — no need to rinse.' },
      { title: 'Daily Use', icon: SunMoon, desc: 'Use consistently morning and night for results.' },
    ],
  };

  const routineStep = (product.usage?.routine_step ?? '').toLowerCase();
  const howToUseSteps = STEP_TEMPLATES[routineStep] ?? [
    { title: 'Cleanse First', icon: Wind, desc: 'Begin with clean, dry skin or hair.' },
    { title: 'Apply Product', icon: Droplets, desc: 'Dispense the recommended amount.' },
    { title: 'Massage In', icon: Hand, desc: 'Work in using gentle, circular motions.' },
    { title: 'Daily Ritual', icon: SunMoon, desc: 'Use consistently for the best results.' },
  ];

  const toggleAccordion = (id: string) => {
    setActiveAccordion((prev) => (prev === id ? null : id));
  };

  return (
    <div className="bg-[#FDFBF7] min-h-screen text-dark-red">
      <main className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-10 pt-24 sm:pt-28 lg:pt-32 pb-16 sm:pb-20">
        <button
          onClick={() => navigateTo('shop')}
          className="group flex items-center gap-1.5 text-[10px] sm:text-xs font-sans tracking-[0.18em] uppercase text-grey-beige hover:text-dark-red transition-colors mb-8 sm:mb-10"
        >
          <ChevronLeft size={14} className="group-hover:-translate-x-1 transition-transform" />
          Back to shop
        </button>

        <m.div
          className="grid grid-cols-1 xl:grid-cols-[minmax(0,620px)_minmax(0,560px)] gap-10 lg:gap-14 xl:gap-20 items-start"
          initial="hidden"
          animate="visible"
          variants={stagger}
        >
          {/* Images Section */}
          <m.div variants={fadeUp} className="flex flex-col lg:flex-row gap-4 lg:gap-5 items-start">
            {product.images.length > 1 && (
              <div className="order-2 lg:order-1 w-full lg:w-20 xl:w-24 shrink-0">
                <div className="flex lg:flex-col gap-3 overflow-x-auto lg:overflow-y-auto scrollbar-hide pb-1 lg:pb-0">
                  {product.images.map((img, idx) => (
                    <button
                      key={idx}
                      onClick={() => { setOverrideImageUrl(null); setActiveImage(idx); }}
                      className={`relative w-16 h-16 sm:w-20 sm:h-20 lg:w-full lg:h-auto lg:aspect-[9/16] shrink-0 overflow-hidden bg-white/70 border rounded-sm ${
                        !overrideImageUrl && activeImage === idx
                          ? 'border-dark-red'
                          : 'border-silk/60 hover:border-silk-dark'
                      } transition-colors duration-200`}
                    >
                      <img
                        loading="lazy"
                        src={img}
                        alt={`${product.name} thumbnail ${idx + 1}`}
                        className="w-full h-full object-contain mix-blend-multiply p-1.5"
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="order-1 lg:order-2 w-full max-w-[760px] mx-auto">
              {(() => {
                const currentImageSrc = overrideImageUrl || product.images[activeImage];
                const zoomEnabled = !overrideImageUrl && activeImage === 0 && !isWideImage;
                return (
              <div
                className={`relative w-full ${isWideImage ? 'aspect-[4/5] bg-white' : 'aspect-[9/16] bg-white/60'} overflow-hidden flex items-center justify-center ${zoomEnabled ? 'cursor-pointer lg:cursor-crosshair' : ''} shadow-sm border border-silk/40 rounded-sm ${isZoomed ? 'touch-none' : ''}`}
                onMouseMove={handleMouseMove}
                onMouseLeave={handleMouseLeave}
                onClick={handleMobileTap}
                onTouchMove={handleTouchMove}
              >
                <img
                  ref={mainImgRef}
                  src={currentImageSrc}
                  alt={activeOption ? `${product.name} — ${activeOption.name}` : (ogAlt || product.name)}
                  loading="eager"
                  fetchPriority="high"
                  decoding="async"
                  onLoad={(e) => {
                    const { naturalWidth, naturalHeight } = e.currentTarget;
                    if (naturalHeight > 0) {
                      setIsWideImage(naturalWidth / naturalHeight > 0.72);
                    }
                  }}
                  className={`w-full h-full ${isWideImage ? 'object-contain p-3 sm:p-5' : 'object-cover'} transition-opacity duration-300 ${
                    !showIngredientSidebar && zoomEnabled && isZoomed ? 'opacity-0' : 'opacity-100'
                  }`}
                />

                {zoomEnabled && (
                  <div
                    className={`absolute inset-0 bg-no-repeat pointer-events-none transition-opacity duration-300 z-10 ${
                      showIngredientSidebar || !isZoomed ? 'opacity-0' : 'opacity-100'
                    }`}
                    style={{
                      backgroundImage: `url("${currentImageSrc}")`,
                      backgroundSize: '180%',
                      backgroundRepeat: 'no-repeat',
                      backgroundPosition: zoomStyle.backgroundPosition,
                      display: zoomStyle.display,
                    }}
                  />
                )}

                {ingredientsHighlights.length > 0 && (
                  <>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowIngredientSidebar(!showIngredientSidebar);
                      }}
                      className={`absolute top-4 left-4 z-40 w-10 h-10 rounded-full flex items-center justify-center transition-all duration-300 shadow-md ${
                        showIngredientSidebar
                          ? 'bg-ruby-red text-white'
                          : 'bg-white/85 text-dark-red hover:bg-white'
                      } backdrop-blur-sm focus:outline-none`}
                      aria-label="Toggle Ingredient Highlights"
                    >
                      <FlaskConical size={18} />
                    </button>

                    <div
                      className={`absolute top-0 left-0 bottom-0 w-[54%] sm:w-[45%] bg-black/60 backdrop-blur-sm pointer-events-none z-20 transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                        showIngredientSidebar ? 'opacity-100 translate-x-0' : 'opacity-0 -translate-x-full'
                      }`}
                    >
                      <div className="h-full flex flex-col justify-end p-4 sm:p-5 lg:p-6">
                        <p className="text-[9px] md:text-[10px] font-sans tracking-[0.3em] uppercase text-[#FDFBF7]/80 mb-4 font-semibold">
                          Key Ingredients
                        </p>

                        <div className="flex flex-col gap-4 sm:gap-5">
                          {ingredientsHighlights.slice(0, 3).map((ing, i) => (
                            <div key={i} className="flex flex-col">
                              <span className="font-sans font-semibold text-[11px] md:text-xs text-[#FDFBF7] pb-1 tracking-wide line-clamp-1">
                                {ing.title}
                              </span>
                              <span className="font-sans text-[10px] md:text-xs text-white/75 line-clamp-2 leading-relaxed font-light">
                                {ing.desc}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {product.images.length > 1 && (
                  <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 flex justify-between px-3 sm:px-4 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity duration-300 z-30 pointer-events-none">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        prevImage();
                      }}
                      className="w-9 h-9 sm:w-10 sm:h-10 bg-white/90 hover:bg-white text-dark-red flex items-center justify-center rounded-full shadow-sm backdrop-blur-sm transition-all hover:scale-105 pointer-events-auto"
                    >
                      <ChevronLeft size={18} />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        nextImage();
                      }}
                      className="w-9 h-9 sm:w-10 sm:h-10 bg-white/90 hover:bg-white text-dark-red flex items-center justify-center rounded-full shadow-sm backdrop-blur-sm transition-all hover:scale-105 pointer-events-auto"
                    >
                      <ChevronRight size={18} />
                    </button>
                  </div>
                )}
              </div>
                );
              })()}
            </div>
          </m.div>

          {/* Product Info */}
          <m.div variants={fadeUp} className="w-full max-w-2xl xl:max-w-xl xl:pt-4">
            <p className="text-[10px] font-sans tracking-[0.3em] uppercase text-ruby-red mb-3">
              {{
                skin: 'Skin Care',
                hair: 'Hair Care',
                body: 'Body Care',
                lip: 'Lip Care',
                makeup: 'Makeup',
                other: 'Wellness',
              }[product.category] ?? 'Beauty'}
            </p>

            {/* Honours the seo_h1 override so this matches the bot-rendered <h1> */}
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-serif text-dark-red mb-4 leading-[1.05]">
              {buildProductH1(product)}
            </h1>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-6">
              <StarRating rating={product.rating ?? 0} size={15} />
              <span className="text-xs font-sans text-grey-beige">
                ({product.ratingCount ?? 0} reviews)
              </span>
            </div>

            {/* Price display with optional strikethrough original price & Limited Offer badge */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-5 sm:mb-6">
              {structuredOptions && !selectedVariant && priceRange.hasRange ? (
                <span className="text-2xl sm:text-[32px] font-sans font-bold text-dark-red tabular-nums leading-none">
                  {formatPrice(priceRange.minPrice)} – {formatPrice(priceRange.maxPrice)}
                  {userCurrency === 'USD' && <span className="text-sm ml-1 opacity-60">*</span>}
                </span>
              ) : (
                <>
                  <span className="text-2xl sm:text-[32px] font-sans font-bold text-dark-red tabular-nums leading-none">
                    {formatPrice(activePricing.price)}
                    {userCurrency === 'USD' && <span className="text-sm ml-1 opacity-60">*</span>}
                  </span>

                  {Boolean(activePricing.original_price && activePricing.original_price > activePricing.price) && (() => {
                    const savings = activePricing.original_price! - activePricing.price;
                    const savingsPercent = Math.round((savings / activePricing.original_price!) * 100);
                    return (
                      <>
                        <span className="text-lg sm:text-xl font-sans text-stone-500 line-through tabular-nums leading-none">
                          {formatPrice(activePricing.original_price!)}
                        </span>
                        <span className="inline-flex items-center gap-1.5 bg-indian-red/10 border border-indian-red/20 text-indian-red text-xs font-sans font-bold px-2.5 py-1 rounded-full uppercase tracking-wider">
                          <span className="w-1.5 h-1.5 rounded-full bg-indian-red motion-safe:animate-pulse" />
                          Limited Offer · {savingsPercent >= 1 ? `Save ${savingsPercent}%` : `Save ${formatPrice(savings)}`}
                        </span>
                      </>
                    );
                  })()}
                </>
              )}
            </div>

            <div
              className="prose prose-sm max-w-2xl mb-7 sm:mb-8
                prose-p:text-dark-red/80 prose-p:font-sans prose-p:leading-7
                prose-strong:text-dark-red prose-strong:font-semibold
                prose-h2:text-dark-red prose-h2:font-serif prose-h2:text-xl
                prose-h3:text-dark-red prose-h3:font-serif prose-h3:text-lg
                prose-ul:text-dark-red/80 prose-ol:text-dark-red/80
                prose-li:font-sans prose-li:text-sm sm:prose-li:text-base
                prose-blockquote:border-l-dark-red/30 prose-blockquote:text-dark-red/70
                prose-a:text-ruby-red hover:prose-a:text-dark-red"
              dangerouslySetInnerHTML={{
                __html: toTrustedHTML(
                  DOMPurify.sanitize(product.description || '', {
                    ALLOWED_TAGS: [
                      'p','br','strong','em','u','s','h1','h2','h3','h4','h5','h6',
                      'ul','ol','li','blockquote','pre','code',
                      'a','img','figure','figcaption','hr',
                    ],
                    ALLOWED_ATTR: ['href','target','rel','src','alt','class','title'],
                    FORCE_BODY: true,
                  })
                )
              }}
            />

            {product.skin_type_suitable && product.skin_type_suitable.length > 0 && (
              <div className="mb-8">
                <p className="text-[10px] font-sans tracking-[0.2em] uppercase text-grey-beige mb-3">
                  Suitable For
                </p>

                <div className="flex flex-wrap gap-2">
                  {Array.from(
                    new Set(product.skin_type_suitable.map((s) => s.trim().toLowerCase()))
                  ).map((skinType, i) => {
                    let Icon = CheckCircle2;
                    const label = skinType
                      .split(' ')
                      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                      .join(' ');

                    if (skinType.includes('dry')) Icon = Droplet;
                    else if (skinType.includes('oily')) Icon = Sparkles;
                    else if (skinType.includes('sensitive')) Icon = ShieldCheck;
                    else if (skinType.includes('combination')) Icon = Layers;
                    else if (skinType.includes('normal')) Icon = CheckCircle2;
                    else if (skinType.includes('all')) Icon = Heart;

                    return (
                      <div
                        key={i}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-silk-light/50 border border-silk/60 rounded-full cursor-default hover:border-ruby-red/30 transition-colors"
                      >
                        <Icon size={14} className="text-ruby-red/80" strokeWidth={1.5} />
                        <span className="text-xs font-sans text-dark-red">{label}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {structuredOptions ? (
              <div className="mb-6">
                {/* Header row */}
                <div className="flex items-center justify-between mb-3">
                  <p className="text-[10px] sm:text-[11px] font-sans tracking-[0.12em] uppercase text-dark-red/70 font-medium">
                    {product.variantLabel?.trim() || 'Select Option'} <span className="text-ruby-red">*</span>
                  </p>
                  {selectedVariant && (
                    <span className="text-[11px] font-sans text-ruby-red font-medium tracking-wide">
                      {selectedVariant}
                    </span>
                  )}
                </div>

                {/* Rich Option Cards (Singles + Combined Bundles) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {structuredOptions.map((opt) => {
                    const optStock = getEffectiveVariantStock(product, opt.name);
                    const isOut = optStock <= 0;
                    const isSelected = selectedVariant === opt.name;
                    const optThumb = opt.image || product.images[0];
                    const hasOptDiscount = Boolean(opt.original_price && opt.original_price > opt.price);

                    return (
                      <button
                        key={opt.name}
                        type="button"
                        onClick={() => handleSelectOption(opt.name)}
                        aria-pressed={isSelected}
                        aria-label={`Select ${opt.name} — ${formatPrice(opt.price)}`}
                        className={`group relative flex items-center gap-3 p-3 border rounded-sm text-left transition-all duration-200 ${
                          opt.isBundle ? 'sm:col-span-2' : ''
                        } ${
                          isSelected
                            ? 'border-ruby-red bg-ruby-red/[0.04] shadow-[0_0_0_1px] shadow-ruby-red/30'
                            : isOut
                              ? 'border-silk/50 bg-white/40 opacity-70 hover:border-dark-red/30'
                              : 'border-silk/70 bg-white/80 hover:border-dark-red/40 hover:bg-silk-light/40'
                        }`}
                      >
                        {optThumb && (
                          <div className="w-12 h-14 shrink-0 bg-silk-light/50 border border-silk/40 rounded-sm overflow-hidden">
                            <img
                              src={productImage(optThumb, 'thumb')}
                              alt={opt.name}
                              loading="lazy"
                              className="w-full h-full object-contain mix-blend-multiply p-0.5"
                            />
                          </div>
                        )}

                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {opt.swatchColor && (
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0 ring-1 ring-black/10"
                                style={{ backgroundColor: opt.swatchColor }}
                                aria-hidden="true"
                              />
                            )}
                            <span className={`text-xs sm:text-[13px] font-sans font-semibold truncate ${
                              isSelected ? 'text-ruby-red' : 'text-dark-red'
                            }`}>
                              {opt.name}
                            </span>
                            {opt.badge && (
                              <span className="text-[9px] font-sans font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-sm bg-ruby-red text-white">
                                {opt.badge}
                              </span>
                            )}
                            {isOut && (
                              <span className="text-[9px] font-sans font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-sm bg-stone-200 text-stone-700">
                                Sold Out
                              </span>
                            )}
                          </div>

                          {opt.subtitle && (
                            <p className="text-[11px] font-sans text-dark-red/70 mt-0.5 line-clamp-1">
                              {opt.subtitle}
                            </p>
                          )}

                          {opt.isBundle && opt.bundleItems && opt.bundleItems.length > 0 && (
                            <p className="text-[10px] font-sans text-ruby-red/85 mt-0.5">
                              Includes: {opt.bundleItems.join(' + ')}
                            </p>
                          )}

                          <div className="flex items-baseline gap-1.5 mt-1 tabular-nums">
                            <span className="text-xs sm:text-sm font-sans font-bold text-dark-red">
                              {formatPrice(opt.price)}
                            </span>
                            {hasOptDiscount && (
                              <span className="text-[11px] font-sans text-stone-500 line-through">
                                {formatPrice(opt.original_price!)}
                              </span>
                            )}
                          </div>
                        </div>

                        {isSelected && (
                          <span className="w-5 h-5 rounded-full bg-ruby-red text-white flex items-center justify-center shrink-0">
                            <svg className="w-3 h-3" fill="none" viewBox="0 0 12 12" aria-hidden="true">
                              <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {variantError && (
                  <p
                    className="mt-2.5 text-[11px] font-sans text-ruby-red flex items-center gap-1.5 animate-shake"
                    role="alert"
                  >
                    <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 16 16" aria-hidden="true">
                      <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.5" />
                      <path d="M8 5v3.5M8 10.5v.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    </svg>
                    Please select an option to continue
                  </p>
                )}
              </div>
            ) : product.variants && product.variants.length > 0 && (
              <div className="mb-6">
                {/* Header row */}
                <div className="flex items-center justify-between mb-3">
                  <p className="text-[10px] sm:text-[11px] font-sans tracking-[0.12em] uppercase text-dark-red/70 font-medium">
                    {product.variantLabel?.trim() || 'Select Shade'} <span className="text-ruby-red">*</span>
                  </p>
                  {selectedVariant && (
                    <span className="text-[11px] font-sans text-ruby-red font-medium tracking-wide">
                      {selectedVariant}
                    </span>
                  )}
                </div>

                {/* Swatch grid */}
                <div className="flex flex-wrap gap-3">
                  {product.variants.map((v) => {
                    const swatchColor: Record<string, string> = {
                      'Fair Skin':   '#F5D5C0',
                      'Medium Skin': '#C8956C',
                      'Bold Skin':   '#7B4A2D',
                    };
                    const color = swatchColor[v] ?? '#C8956C';
                    const isSelected = selectedVariant === v;
                    return (
                      <button
                        key={v}
                        onClick={() => { setSelectedVariant(v); setVariantError(false); }}
                        aria-pressed={isSelected}
                        aria-label={`Select ${getVariantFieldLabel(product).toLowerCase()}: ${v}`}
                        className={`group flex items-center gap-2.5 px-3.5 py-2.5 border rounded-sm transition-all duration-200 ${
                          isSelected
                            ? 'border-ruby-red bg-ruby-red/[0.04] shadow-[0_0_0_1px] shadow-ruby-red/30'
                            : 'border-silk/70 bg-white/70 hover:border-dark-red/40 hover:bg-silk-light/40'
                        }`}
                      >
                        {/* Colour swatch circle */}
                        <span
                          className={`w-5 h-5 rounded-full shrink-0 transition-all duration-200 ${
                            isSelected ? 'ring-2 ring-offset-1 ring-ruby-red/60' : 'ring-1 ring-black/10'
                          }`}
                          style={{ backgroundColor: color }}
                          aria-hidden="true"
                        />
                        {/* Label */}
                        <span
                          className={`text-[11px] sm:text-xs font-sans transition-colors duration-200 ${
                            isSelected ? 'text-ruby-red font-semibold' : 'text-dark-red/75 group-hover:text-dark-red'
                          }`}
                        >
                          {v}
                        </span>
                        {/* Selected tick */}
                        {isSelected && (
                          <svg className="w-3 h-3 text-ruby-red shrink-0" fill="none" viewBox="0 0 12 12" aria-hidden="true">
                            <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        )}
                      </button>
                    );
                  })}
                </div>


                {/* Inline error */}
                {variantError && (
                  <p
                    className="mt-2.5 text-[11px] font-sans text-ruby-red flex items-center gap-1.5 animate-shake"
                    role="alert"
                  >
                    <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 16 16" aria-hidden="true">
                      <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.5" />
                      <path d="M8 5v3.5M8 10.5v.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    </svg>
                    Please select an option to continue
                  </p>
                )}
              </div>
            )}

            {effectiveStock > 0 ? (
              <div ref={addToCartRef} className="flex flex-col sm:flex-row sm:flex-wrap xl:flex-nowrap gap-3 sm:gap-4 mb-4 w-full">
                <div className="flex border border-silk/80 h-14 w-full sm:w-36 items-center justify-between px-4 bg-white/60 shadow-sm rounded-sm">
                  <button
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    className="text-dark-red/60 hover:text-dark-red transition-colors p-2 -ml-2"
                  >
                    <Minus size={14} />
                  </button>

                  <span className="font-sans text-sm font-semibold text-dark-red tabular-nums">{qty}</span>

                  <button
                    onClick={() => setQty((q) => Math.min(effectiveStock, q + 1))}
                    className="text-dark-red/60 hover:text-dark-red transition-colors p-2 -mr-2"
                  >
                    <Plus size={14} />
                  </button>
                </div>

                <button
                  onClick={handleAddToCart}
                  className="flex-1 min-h-[56px] w-full sm:w-auto bg-ruby-red text-white px-6 sm:px-8 font-sans text-[11px] sm:text-xs tracking-[0.22em] uppercase hover:bg-dark-red transition-colors flex items-center justify-center gap-3 shadow-md border border-ruby-red rounded-sm"
                >
                  <ShoppingBag size={16} />
                  Add to Bag
                </button>

                <button
                  onClick={() => toggleWishlist(product)}
                  className={`h-14 w-full sm:w-14 border flex items-center justify-center transition-all shadow-sm rounded-sm ${
                    inWishlist
                      ? 'border-ruby-red bg-ruby-red text-white'
                      : 'border-silk/80 text-dark-red bg-white/60 hover:bg-white hover:border-dark-red'
                  }`}
                >
                  <Heart size={18} fill={inWishlist ? 'currentColor' : 'none'} />
                </button>
              </div>
            ) : (
              <div className="h-14 bg-silk/30 flex items-center justify-center text-dark-red/60 font-sans text-xs tracking-widest uppercase mb-4 rounded-sm">
                {selectedVariant ? `${selectedVariant} — Out of Stock` : 'Out of Stock'}
              </div>
            )}

            <p className="text-[10px] font-sans text-grey-beige uppercase tracking-wider mb-8 sm:mb-10 tabular-nums">
              {effectiveStock > 0 && effectiveStock <= 5
                ? `Only ${effectiveStock} left in stock`
                : effectiveStock > 5
                  ? 'In stock and ready to ship'
                  : 'We are restocking soon'}
            </p>

            <div className="mb-8">
              <AmazonBadge url={product.amazon_link || "https://www.amazon.in/s?k=bodilicious"} className="w-full sm:w-auto justify-center" />
            </div>

            {/* Trust Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-6 py-8 border-y border-silk/60 mb-10 bg-silk-light/20 rounded-sm px-4">
              {[
                { label: '7-Day Returns', icon: RefreshCw, desc: 'Hassle-free' },
                { label: 'Secure SSL', icon: ShieldCheck, desc: '100% Secure' },
                { label: 'Delivery SLA', icon: Truck, desc: 'Fast Shipping' },
                { label: 'Verified Science', icon: FlaskConical, desc: 'Proven Actives' },
              ].map((badge, i) => (
                <div key={i} className="flex flex-col items-center text-center gap-1.5 group">
                  <div className="w-10 h-10 rounded-full bg-white flex items-center justify-center shadow-sm group-hover:bg-ruby-red group-hover:text-white transition-all duration-300">
                    <badge.icon size={18} strokeWidth={1.5} />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[10px] sm:text-[11px] font-sans font-bold uppercase tracking-wider text-dark-red">
                      {badge.label}
                    </span>
                    <span className="text-[9px] font-sans text-grey-beige uppercase tracking-tight">
                      {badge.desc}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Key Actives Highlight */}
            {ingredientsHighlights.length > 0 && (
              <div className="mb-10">
                <p className="text-[10px] font-sans tracking-[0.2em] uppercase text-grey-beige mb-5">
                  Key Actives
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {ingredientsHighlights.slice(0, 2).map((ing, i) => (
                    <div key={i} className="flex items-center gap-4 p-4 bg-white/60 border border-silk/30 rounded-2xl shadow-sm hover:shadow-md transition-all group">
                      <div className="w-12 h-12 rounded-full overflow-hidden bg-silk-light/30 shrink-0 border border-silk/20">
                        <img 
                          src={ing.imagePath} 
                          alt={ing.title} 
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover mix-blend-multiply group-hover:scale-110 transition-transform duration-500" 
                        />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <IngredientTooltip name={ing.title} className="text-xs font-bold text-dark-red" />
                        <span className="text-[10px] text-grey-beige line-clamp-1 italic mt-0.5">{ing.desc}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="mb-4">


              <AccordionItem
                title="Full Ingredients"
                isOpen={activeAccordion === 'ingredients'}
                onClick={() => toggleAccordion('ingredients')}
                content={
                  <div className="flex flex-wrap gap-2">
                    {product.ingredients &&
                      Object.values(product.ingredients)
                        .flat()
                        .filter(Boolean)
                        .map((ing, idx) => (
                          <span
                            key={idx}
                            className="after:content-[','] last:after:content-[''] mr-1"
                          >
                            <IngredientTooltip name={String(ing)} className="text-sm" />
                          </span>
                        ))}
                  </div>
                }
              />

              <AccordionItem
                title="Shipping & Returns"
                isOpen={activeAccordion === 'shipping'}
                onClick={() => toggleAccordion('shipping')}
                // From store settings — this hardcoded ₹1,500 / "7 days of purchase", which
                // disagreed with the cart's real threshold and the server's return rule
                // (N days from delivery).
                content={`${storeSettings.shippingThreshold > 0
                  ? `Complimentary shipping within India on orders over ${formatPrice(storeSettings.shippingThreshold)}. `
                  : ''}We gladly accept returns of unused or gently used items within ${storeSettings.returnWindowDays ?? 7} days of delivery. Bodilicious is dedicated to your complete satisfaction.`}
              />
            </div>
          </m.div>
        </m.div>

        {/* FAQs — visible content backing the FAQPage structured data above.
            Each answer stays permanently mounted in the DOM (collapsed purely
            via a CSS grid-rows transition) so crawlers and no-JS clients still
            see the full text, while sighted users get an interactive accordion. */}
        {productFaqs.length > 0 && (
          <m.section
            className="mt-24 sm:mt-28 lg:mt-32 max-w-3xl mx-auto"
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, amount: 0.2 }}
            variants={stagger}
          >
            <m.div variants={fadeUp} className="text-center mb-12 sm:mb-14">
              <p className="text-[10px] font-sans tracking-[0.3em] uppercase text-ruby-red mb-3">
                Got Questions?
              </p>
              <h2 className="font-serif text-3xl md:text-4xl text-dark-red">Frequently Asked Questions</h2>
            </m.div>

            <dl className="flex flex-col gap-3">
              {productFaqs.map((faq, i) => {
                const isOpen = openFaqIndex === i;
                return (
                  <m.div
                    key={i}
                    variants={fadeUp}
                    className={`bg-white/50 border rounded-xl transition-colors ${
                      isOpen ? 'border-ruby-red/30 shadow-sm' : 'border-silk/50'
                    }`}
                  >
                    <dt>
                      <button
                        type="button"
                        onClick={() => setOpenFaqIndex(isOpen ? null : i)}
                        aria-expanded={isOpen}
                        className="w-full flex items-center gap-3 text-left px-5 sm:px-6 py-5 font-sans font-semibold text-sm sm:text-base text-dark-red"
                      >
                        <HelpCircle size={18} className="shrink-0 text-ruby-red/70" strokeWidth={1.5} />
                        <span className="flex-1">{faq.question}</span>
                        <ChevronDown
                          size={16}
                          className={`shrink-0 text-grey-beige transition-transform duration-300 ${
                            isOpen ? 'rotate-180 text-ruby-red' : ''
                          }`}
                        />
                      </button>
                    </dt>
                    <div
                      className="grid transition-[grid-template-rows] duration-300 ease-in-out"
                      style={{ gridTemplateRows: isOpen ? '1fr' : '0fr' }}
                    >
                      <div className="overflow-hidden">
                        <dd className="px-5 sm:px-6 pb-5 pl-[46px] sm:pl-[54px] -mt-1 font-sans text-sm text-dark-red/80 leading-relaxed">
                          {faq.answer}
                        </dd>
                      </div>
                    </div>
                  </m.div>
                );
              })}
            </dl>

            <m.div variants={fadeUp} className="text-center mt-10">
              <a
                href="/contact"
                className="inline-flex items-center gap-2 text-xs uppercase font-sans tracking-widest text-dark-red border-b border-dark-red pb-1 hover:text-ruby-red hover:border-ruby-red transition-colors"
              >
                <MessageCircleQuestion size={15} />
                Still have questions? Contact us
              </a>
            </m.div>
          </m.section>
        )}

        {/* Related articles — the product half of product↔blog interlinking */}
        {(product.relatedBlogs?.length ?? 0) > 0 && (
          <section className="mt-20 max-w-3xl mx-auto">
            <h2 className="font-serif text-2xl md:text-3xl text-dark-red mb-8 text-center">
              Read More
            </h2>
            <ul className="space-y-3">
              {product.relatedBlogs!.map(blog => (
                <li key={blog.slug}>
                  <a
                    href={`/blogs/${blog.slug}`}
                    className="font-sans text-sm text-dark-red underline underline-offset-4 hover:text-ruby-red transition-colors"
                  >
                    {blog.title}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Key Benefits Grid */}
        {benefitsMap.length > 0 && (
          <m.div
            className="mt-24 sm:mt-28 lg:mt-32 max-w-5xl mx-auto text-center"
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, amount: 0.2 }}
            variants={stagger}
          >
            <m.h2 variants={fadeUp} className="font-serif text-3xl md:text-4xl text-dark-red mb-12 sm:mb-16">
              Key Benefits
            </m.h2>

            <div
              className={`grid grid-cols-2 gap-4 sm:gap-6 ${
                benefitsMap.length <= 3
                  ? 'md:grid-cols-3'
                  : benefitsMap.length === 4
                    ? 'md:grid-cols-4'
                    : 'md:grid-cols-5'
              }`}
            >
              {benefitsMap.map((benefit, i) => (
                <m.div
                  key={i}
                  variants={fadeUp}
                  className="group flex flex-col items-center p-5 sm:p-6 bg-white/40 border border-silk/30 hover:border-ruby-red/30 transition-all shadow-sm hover:shadow-md hover:-translate-y-1"
                >
                  <div className="w-14 h-14 rounded-full bg-silk-light flex items-center justify-center mb-4 group-hover:bg-ruby-red group-hover:text-white transition-colors">
                    <benefit.icon
                      size={24}
                      strokeWidth={1.5}
                      className="group-hover:scale-110 transition-transform"
                    />
                  </div>
                  <p className="font-sans text-[10px] sm:text-xs uppercase tracking-[0.18em] text-dark-red">
                    {benefit.label}
                  </p>
                </m.div>
              ))}
            </div>
          </m.div>
        )}

        {/* Powered by Ingredients */}
        {ingredientsHighlights.length > 0 && (
          <m.div
            className="mt-24 sm:mt-28 lg:mt-32 max-w-6xl mx-auto"
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, amount: 0.2 }}
            variants={stagger}
          >
            <div className="text-center mb-14 sm:mb-16">
              <p className="text-[10px] font-sans tracking-[0.3em] uppercase text-ruby-red mb-3">
                Science Meets Nature
              </p>
              <m.h2 variants={fadeUp} className="font-serif text-3xl md:text-4xl text-dark-red">
                Powered by Ingredients
              </m.h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mt-12">
              {ingredientsHighlights.slice(0, 4).map((ing, i) => (
                <m.div
                  key={i}
                  variants={fadeUp}
                  className="bg-white/70 p-6 border border-silk/50 shadow-sm hover:shadow-md transition-all duration-300 hover:-translate-y-1 flex flex-col items-center text-center rounded-3xl mt-8 group"
                >
                  <div className="w-24 h-24 md:w-28 md:h-28 shrink-0 mb-4 relative -mt-14 rounded-full overflow-hidden bg-[#FDFBF7] shadow-sm border border-silk/30">
                    <img
                      src={ing.imagePath}
                      alt={ing.altText}
                      onError={(e) => {
                        e.currentTarget.src = '/ingredients/fallback.webp';
                      }}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500 ease-out"
                    />
                  </div>
                  <h3 className="font-serif text-lg md:text-xl mb-2 text-dark-red">{ing.title}</h3>
                  <p className="font-sans text-xs text-dark-red/70 leading-relaxed">{ing.desc}</p>
                </m.div>
              ))}
            </div>
          </m.div>
        )}

        {/* How to Use */}
        <m.div
          className="mt-24 sm:mt-28 lg:mt-32 max-w-6xl mx-auto bg-dark-red text-[#FDFBF7] px-6 py-12 sm:p-12 lg:p-20"
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, amount: 0.2 }}
          variants={stagger}
        >
          <div className="text-center mb-12 sm:mb-16">
            <h2 className="font-serif text-3xl md:text-4xl text-silk">How to Use</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10 sm:gap-12 relative">
            <div className="hidden lg:block absolute top-8 left-1/4 right-1/4 h-px bg-silk/20" />

            {howToUseSteps.map((step, i) => (
              <m.div
                key={i}
                variants={fadeUp}
                className="relative z-10 flex flex-col items-center text-center"
              >
                <div className="w-16 h-16 rounded-full bg-[#FDFBF7]/10 flex items-center justify-center mb-6 border border-silk/30 backdrop-blur-sm">
                  <step.icon size={26} className="text-silk" strokeWidth={1.5} />
                </div>
                <h4 className="font-sans text-sm uppercase tracking-[0.18em] text-silk mb-2">
                  {step.title}
                </h4>
                <p className="font-sans text-xs text-silk-dark leading-relaxed max-w-[200px]">
                  {step.desc}
                </p>
              </m.div>
            ))}
          </div>
        </m.div>

        {/* Reviews Section */}
        <m.div
          className="mt-24 sm:mt-28 lg:mt-32 max-w-5xl mx-auto"
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, amount: 0.2 }}
          variants={stagger}
        >
          <m.div variants={fadeUp} className="text-center mb-14 sm:mb-16">
            <p className="text-[10px] font-sans tracking-[0.3em] uppercase text-ruby-red mb-3">
              Real Results
            </p>
            <h2 className="font-serif text-dark-red text-3xl md:text-4xl">Customer Reviews</h2>
          </m.div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8 mb-16 sm:mb-20">
            {product.reviews && product.reviews.length > 0 ? (
              product.reviews.map((review, idx) => (
                <m.div
                  key={idx}
                  variants={fadeUp}
                  className="bg-white/50 p-6 sm:p-8 lg:p-10 border border-silk/30 hover:border-ruby-red/30 transition-colors shadow-sm relative overflow-hidden"
                >
                  <StarRating rating={review.rating} size={14} />

                  <p className="font-sans text-dark-red/80 text-sm leading-relaxed mt-5 mb-8 italic relative z-10">
                    "{review.comment}"
                  </p>

                  <div className="border-t border-silk/60 pt-5 flex items-end justify-between gap-3 relative z-10">
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-sans font-semibold text-dark-red">{review.user}</p>
                        {storeSettings.reviewVerifiedBadgeEnabled && review.isVerified && (
                          <span className="flex items-center gap-0.5 px-1.5 py-0.5 bg-green-50 text-green-700 border border-green-100 rounded-full text-[8px] font-bold uppercase tracking-tighter">
                            <CheckCircle2 size={10} strokeWidth={3} />
                            Verified
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] font-sans text-grey-beige uppercase tracking-widest leading-none">
                        {new Date((review as any).createdAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric'
                        })}
                      </p>
                    </div>
                  </div>
                </m.div>
              ))
            ) : (
              <m.div
                variants={fadeUp}
                className="col-span-1 md:col-span-2 text-center py-12 bg-white/30 border border-silk/50 border-dashed"
              >
                <p className="text-sm font-sans italic text-dark-red/60">
                  No reviews yet. Be the first to share your thoughts!
                </p>
              </m.div>
            )}
          </div>

          <m.div variants={fadeUp} className="max-w-2xl mx-auto flex flex-col items-center">
            {!showReviewForm && (
              <button
                onClick={() => setShowReviewForm(true)}
                className="bg-white border border-dark-red text-dark-red px-8 py-4 uppercase font-sans text-xs tracking-widest hover:bg-dark-red hover:text-white transition-all shadow-sm hover:shadow-md"
              >
                Write a Review
              </button>
            )}

            <AnimatePresence>
              {showReviewForm && (
                <m.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.3 }}
                  className="w-full max-w-2xl mx-auto mt-8 bg-white/80 backdrop-blur-md p-8 sm:p-12 border border-ruby-red/20 shadow-lg relative overflow-hidden"
                >
                  {/* Decorative elements */}
                  <div className="absolute top-0 right-0 w-32 h-32 bg-ruby-red/5 rounded-bl-full pointer-events-none" />
                  <div className="absolute bottom-0 left-0 w-24 h-24 bg-dark-red/5 rounded-tr-full pointer-events-none" />

                  <h3 className="font-serif text-dark-red text-2xl mb-2">Write a Review</h3>
                  <button
                    type="button"
                    onClick={() => setShowReviewForm(false)}
                    className="text-grey-beige hover:text-dark-red transition-colors text-xs uppercase tracking-widest font-sans"
                  >
                    Cancel
                  </button>

                  {authStatus === 'authenticated' ? (
                    <form onSubmit={submitReview} className="flex flex-col gap-6 relative z-10">
                      <div>
                        <label className="block text-[10px] font-sans tracking-[0.2em] uppercase text-ruby-red mb-3">
                          Overall Rating
                        </label>

                        <div className="flex items-center gap-2 flex-wrap">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              type="button"
                              key={star}
                              onClick={() => setReviewRating(star)}
                              className={`transition-all duration-300 hover:scale-110 ${
                                reviewRating >= star
                                  ? 'text-indian-red'
                                  : 'text-silk drop-shadow-sm'
                              }`}
                            >
                              <Star
                                size={24}
                                fill={reviewRating >= star ? 'currentColor' : 'currentColor'}
                              />
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10px] font-sans tracking-[0.2em] uppercase text-ruby-red mb-3">
                          Share your experience
                        </label>

                        <textarea
                          value={reviewComment}
                          onChange={(e) => setReviewComment(e.target.value)}
                          placeholder="What do you love about this product?"
                          autoComplete="off"
                          required
                          rows={4}
                          className="w-full bg-[#FDFBF7]/50 border border-silk/60 p-4 font-sans text-sm text-dark-red placeholder:text-grey-beige/50 focus:outline-none focus:border-ruby-red transition-colors resize-none shadow-inner"
                        />
                      </div>

                      {reviewFeedback && (
                        <div
                          className={`p-4 text-xs tracking-widest uppercase font-sans ${
                            reviewFeedback.type === 'error'
                              ? 'bg-indian-red/10 text-indian-red border border-indian-red/20'
                              : 'bg-green-50 text-green-700 border border-green-200'
                          }`}
                        >
                          {reviewFeedback.msg}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={isSubmittingReview}
                        className="bg-dark-red text-[#FDFBF7] py-4 uppercase font-sans text-xs tracking-widest hover:bg-ruby-red hover:shadow-lg transition-all disabled:opacity-50 mt-4 flex items-center justify-center gap-2"
                      >
                        {isSubmittingReview ? <Loader2 size={16} className="animate-spin" /> : null}
                        Submit Review
                      </button>
                    </form>
                  ) : (
                    <div className="text-center py-10 bg-[#FDFBF7]/50 border border-silk/30 relative z-10">
                      <p className="text-sm font-sans text-dark-red mb-5 italic">
                        Please sign in to share your thoughts about this product.
                      </p>

                      <button
                        onClick={() => navigateTo('signin')}
                        className="inline-flex items-center gap-2 text-xs uppercase font-sans tracking-widest text-dark-red border-b border-dark-red pb-1 hover:text-ruby-red hover:border-ruby-red transition-colors"
                      >
                        Sign In to Review <ChevronRight size={14} />
                      </button>
                    </div>
                  )}
                </m.div>
              )}
            </AnimatePresence>
          </m.div>
        </m.div>

        {/* Complete Ritual */}
        {(isRelatedLoading || relatedProducts.length > 0) && (
          <m.div
            className="mt-28 sm:mt-32 lg:mt-40 mb-10"
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, amount: 0.2 }}
            variants={stagger}
          >
            <m.div variants={fadeUp} className="flex items-end justify-between gap-4 mb-10 sm:mb-12 border-b border-silk/60 pb-6">
              <div>
                <p className="text-[10px] font-sans tracking-[0.3em] uppercase text-ruby-red mb-2">
                  Complete your ritual
                </p>
                <h2 className="font-serif text-dark-red text-3xl md:text-4xl">You May Also Like</h2>
              </div>

              <button
                onClick={() => navigateTo('shop')}
                className="hidden md:flex items-center gap-1.5 text-xs font-sans tracking-widest uppercase text-grey-beige hover:text-dark-red transition-colors group"
              >
                View all <ChevronRight size={14} className="group-hover:translate-x-1 transition-transform" />
              </button>
            </m.div>

            <div className="flex gap-4 md:gap-6 overflow-x-auto pb-8 snap-x snap-mandatory scrollbar-hide">
              {isRelatedLoading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="min-w-[78%] sm:min-w-[48%] md:min-w-[280px] lg:min-w-[300px] aspect-[4/5] bg-silk/10 animate-pulse rounded-lg" />
                ))
              ) : (
                relatedProducts.map((p) => (
                  <m.div
                    key={p.pid}
                    variants={fadeUp}
                    className="min-w-[78%] sm:min-w-[48%] md:min-w-[280px] lg:min-w-[300px] snap-start"
                  >
                    <ProductCard product={p} />
                  </m.div>
                ))
              )}
            </div>

            <div className="mt-4 text-center md:hidden">
              <button
                onClick={() => navigateTo('shop')}
                className="inline-flex items-center gap-1.5 text-xs font-sans tracking-widest uppercase text-dark-red border-b border-dark-red pb-1"
              >
                View all <ChevronRight size={14} />
              </button>
            </div>
          </m.div>
        )}
      </main>

      {/* Sticky mobile Add to Bag bar — surfaces the CTA again once the user
          has scrolled past it, since this page runs long with FAQ/benefit content. */}
      <AnimatePresence>
        {showStickyBar && (
          <m.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="fixed bottom-0 inset-x-0 z-40 lg:hidden bg-[#FDFBF7]/95 backdrop-blur-md border-t border-silk/60 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
          >
            <div className="flex items-center gap-3 max-w-xl mx-auto">
              <img
                src={productImage(activeOption?.image || product.images[0], 'thumb')}
                alt=""
                aria-hidden="true"
                className="w-11 h-11 rounded-md object-cover bg-white shrink-0 border border-silk/40"
              />
              <div className="min-w-0 flex-1">
                <p className="font-sans text-xs font-semibold text-dark-red truncate">
                  {product.name}{selectedVariant ? ` — ${selectedVariant}` : ''}
                </p>
                <div className="flex items-baseline gap-2">
                  <p className="font-sans text-sm font-bold text-dark-red tabular-nums">
                    {structuredOptions && !selectedVariant && priceRange.hasRange
                      ? `${formatPrice(priceRange.minPrice)} – ${formatPrice(priceRange.maxPrice)}`
                      : formatPrice(activePricing.price)}
                  </p>
                  {Boolean((!structuredOptions || selectedVariant) && activePricing.original_price && activePricing.original_price > activePricing.price) && (
                    <p className="font-sans text-xs text-stone-500 line-through tabular-nums">
                      {formatPrice(activePricing.original_price!)}
                    </p>
                  )}
                </div>
              </div>
              <button
                onClick={handleAddToCart}
                disabled={effectiveStock <= 0}
                className="shrink-0 bg-ruby-red text-white px-5 h-11 font-sans text-[11px] tracking-[0.18em] uppercase hover:bg-dark-red transition-colors flex items-center justify-center gap-2 rounded-sm shadow-md disabled:opacity-50"
              >
                <ShoppingBag size={15} />
                {hasAnyOptions && !selectedVariant ? 'Options' : 'Add'}
              </button>
            </div>
          </m.div>
        )}
      </AnimatePresence>

      <Footer />
    </div>
  );
}