import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import type { Order } from '../types';
import { CheckCircle2, XCircle, PackageX, ChevronRight, FileText, Check, AlertTriangle } from 'lucide-react';
import Footer from '../components/Footer';
import { formatCurrency } from '../utils/currencies';
import { useSEO } from '../hooks/useSEO';
import { productImage } from '../utils/productImage';
import { trackMetaPurchase } from '../utils/metaPixel';
import { getVariantDisplayImage, getVariantFieldLabel } from '../utils/productVariants';

const CONFIRMATION_STATE_KEY = 'bodilicious_confirmation_state';

type ConfirmationState = { orderId: string; status: 'success' | 'failed' | 'cancelled' };

export default function ConfirmationPage() {
    useSEO({
        title: 'Order Confirmation',
        description: 'Your order confirmation details.',
        noIndex: true
    });

    const location = useLocation();
    const navigate = useNavigate();
    const { orders, refreshProfile, getAuthHeaders } = useApp();

    // ── Recover state from router OR sessionStorage (survives page refresh) ──
    const routerState = location.state as ConfirmationState | undefined;

    const [resolvedState] = useState<ConfirmationState | null>(() => {
        if (routerState?.orderId) {
            // Persist to sessionStorage so we can survive a refresh
            sessionStorage.setItem(CONFIRMATION_STATE_KEY, JSON.stringify(routerState));
            return routerState;
        }
        // Try recovering from sessionStorage (user refreshed)
        try {
            const saved = sessionStorage.getItem(CONFIRMATION_STATE_KEY);
            if (saved) return JSON.parse(saved) as ConfirmationState;
        } catch { /* ignore */ }
        return null;
    });

    // ── The order ────────────────────────────────────────────────────────────
    // Fetched from GET /orders/:id, which only answers once the order is finalised
    // (paid + invoiced, or COD). The page used to read the account's order list: after
    // a refresh that list has no shippingDetails, so rendering crashed, and polling
    // stopped as soon as the order merely existed — before it was finalised and listed —
    // leaving the spinner up forever. The checkout's own copy is used only when it is
    // already complete, for an instant render.
    const [fetchedOrder, setFetchedOrder] = useState<Order | null>(null);
    const contextOrder = resolvedState ? orders.find(o => o._id === resolvedState.orderId) : undefined;
    const order = fetchedOrder || (contextOrder?.shippingDetails ? contextOrder : undefined);
    const orderLoaded = !!order;

    // ── beforeunload guard while the order hasn't appeared yet ──────────────
    useEffect(() => {
        if (orderLoaded) return; // once loaded, remove the guard

        const handler = (e: BeforeUnloadEvent) => {
            e.preventDefault();
            e.returnValue = 'Your invoice is still loading. Are you sure you want to leave?';
            return e.returnValue;
        };

        window.addEventListener('beforeunload', handler);
        return () => window.removeEventListener('beforeunload', handler);
    }, [orderLoaded]);

    // ── Auto-poll: re-fetch profile until the order appears ─────────────────
    const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const [pollCount, setPollCount] = useState(0);
    const MAX_POLLS = 12; // try up to 12 times (every 5s = ~60s max)

    useEffect(() => {
        if (orderLoaded || !resolvedState) return; // already have it, or no state

        let stopped = false;
        const run = async () => {
            if (stopped || document.visibilityState === 'hidden') return;
            try {
                const headers = await getAuthHeaders();
                const res = await fetch(`${import.meta.env.VITE_API_URL}/api/v1/orders/${resolvedState.orderId}`, { headers });
                const json = await res.json().catch(() => ({}));

                if (res.ok && json.success && json.data) {
                    stopped = true;
                    if (pollRef.current) {
                        clearInterval(pollRef.current);
                        pollRef.current = null;
                    }
                    setFetchedOrder(json.data as Order);
                    // Keep the account's order list in sync too
                    refreshProfile().catch(() => { /* non-critical */ });
                    return;
                }
            } catch (err) {
                console.error("Failed to poll order status", err);
            }
            setPollCount(c => c + 1);
        };

        // kick off immediately
        run();

        pollRef.current = setInterval(run, 5000);

        return () => {
            stopped = true;
            if (pollRef.current) clearInterval(pollRef.current);
        };
        // run only once on mount / when resolvedState changes
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [resolvedState?.orderId]);

    // Stop polling once loaded or after max attempts
    useEffect(() => {
        if (orderLoaded || pollCount >= MAX_POLLS) {
            if (pollRef.current) {
                clearInterval(pollRef.current);
                pollRef.current = null;
            }
        }
    }, [orderLoaded, pollCount]);

    // Block back-button while order is loading (prevents losing confirmation state)
    useEffect(() => {
        if (orderLoaded || !resolvedState) return;

        const handlePopState = () => {
            window.history.pushState(null, '', window.location.href);
        };
        window.history.pushState(null, '', window.location.href);
        window.addEventListener('popstate', handlePopState);
        return () => window.removeEventListener('popstate', handlePopState);
    }, [orderLoaded, resolvedState]);

    // ── Conversion Tracking ──────────────────────────────────────────────────
    const conversionTrackedRef = useRef(false);
    useEffect(() => {
        if (!orderLoaded || !order || conversionTrackedRef.current) return;
        
        const isSuccess = resolvedState?.status === 'success' || order.paymentStatus === 'paid' || order.paymentMethod === 'cod';
        if (!isSuccess) return;
        
        const trackedKey = `tracked_conv_${order._id}`;
        if (sessionStorage.getItem(trackedKey)) return;
        
        conversionTrackedRef.current = true;
        sessionStorage.setItem(trackedKey, '1');

        // Fallback Meta Pixel Purchase (deduplicated per orderId via sessionStorage;
        // catches async 202 webhook-created orders that bypassed verifyPayment)
        trackMetaPurchase({
            orderId: String(order._id),
            items: (order.items || []).map((item: any) => ({
                id: String(item.product?.pid || item.product || ''),
                quantity: Number(item.quantity || 1),
                item_price: typeof item.priceAtPurchase === 'number' ? item.priceAtPurchase : undefined,
            })),
            value: Number(order.totalAmount || 0),
            currency: order.currency || 'INR',
        });

        if (typeof window !== 'undefined' && (window as any).gtag) {
            const hasPeptide = order.items.some((item: any) => item.product?.pid === 'BD-MOIST-PEP');
            const hasLiquidSunscreen = order.items.some((item: any) => item.product?.pid === 'BD-SUN-LIQ');

            if (hasPeptide) {
                (window as any).gtag('event', 'conversion', {
                    'send_to': 'AW-306323373/FIH7CMaFyeQcEK2_iJIB',
                    'value': 1.0,
                    'currency': 'INR',
                    'transaction_id': order._id
                });
            }

            if (hasLiquidSunscreen) {
                (window as any).gtag('event', 'conversion', {
                    'send_to': 'AW-306323373/SFjACMmFyeQcEK2_iJIB',
                    'value': 1.0,
                    'currency': 'INR',
                    'transaction_id': order._id
                });
            }
        }
    }, [orderLoaded, order, resolvedState?.status]);

    // ── Redirect if no state at all ──────────────────────────────────────────
    useEffect(() => {
        window.scrollTo(0, 0);
        if (!resolvedState) {
            navigate('/account');
        }
    }, [resolvedState, navigate]);

    // ── Clear sessionStorage once the invoice is displayed ───────────────────
    useEffect(() => {
        if (orderLoaded) sessionStorage.removeItem(CONFIRMATION_STATE_KEY);
    }, [orderLoaded]);

    if (!resolvedState) return null;

    // ── Loading state while we wait for the order ───────────────────────────
    if (!orderLoaded) {
        const timedOut = pollCount >= MAX_POLLS;
        return (
            <div className="fixed inset-0 z-[9999] bg-white/95 backdrop-blur-md flex flex-col items-center justify-center gap-6 px-4">
                {timedOut ? (
                    <div className="text-center space-y-4 max-w-sm">
                        <AlertTriangle size={40} className="text-amber-500 mx-auto" />
                        <h2 className="font-serif text-2xl text-dark-red">Still Loading…</h2>
                        <p className="font-sans text-sm text-gray-600">
                            Your order was placed successfully but we're having trouble fetching the details.
                            Please visit <strong>My Account → Orders</strong> to view your invoice.
                        </p>
                        <button
                            onClick={() => { sessionStorage.removeItem(CONFIRMATION_STATE_KEY); navigate('/account'); }}
                            className="px-6 py-3 bg-dark-red text-white font-sans text-xs tracking-widest uppercase hover:bg-ruby-red transition-colors"
                        >
                            Go to My Account
                        </button>
                    </div>
                ) : (
                    <div className="text-center space-y-4">
                        <div className="animate-spin rounded-full h-14 w-14 border-b-2 border-dark-red mx-auto" />
                        <p className="font-sans text-sm text-gray-600 tracking-wide">
                            Fetching your invoice — please don't close or refresh this page…
                        </p>
                    </div>
                )}
            </div>
        );
    }

    const StepIndicator = ({ step, title, active, complete }: { step: number, title: string, active: boolean, complete: boolean }) => (
        <div className={`flex items-center gap-2 ${active ? 'text-dark-red' : complete ? 'text-green-700' : 'text-gray-300'}`}>
            <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold border-2 ${active ? 'border-dark-red text-dark-red' :
                complete ? 'bg-green-700 border-green-700 text-white' :
                    'border-gray-300 text-gray-300'
                }`}>
                {complete ? <Check size={12} strokeWidth={3} /> : step}
            </div>
            <span className={`font-sans text-xs tracking-widest uppercase hidden sm:block ${active ? 'font-bold' : ''}`}>
                {title}
            </span>
        </div>
    );

    return (
        <div className="min-h-screen bg-neutral-50 flex flex-col pt-28">
            <div className="flex-1 max-w-4xl mx-auto w-full px-6 pb-16">

                {/* Step Indicator */}
                <div className="flex items-center justify-center mb-12 sm:mb-16">
                    <div className="flex items-center gap-2 sm:gap-4">
                        <StepIndicator step={1} title="Bag" active={false} complete={true} />
                        <div className="w-8 sm:w-16 h-[1px] bg-gray-300"></div>
                        <StepIndicator step={2} title="Shipping" active={false} complete={true} />
                        <div className="w-8 sm:w-16 h-[1px] bg-gray-300"></div>
                        <StepIndicator step={3} title="Payment" active={false} complete={true} />
                        <div className="w-8 sm:w-16 h-[1px] bg-gray-300"></div>
                        <StepIndicator step={4} title="Confirmation" active={false} complete={true} />
                    </div>
                </div>

                {/* Status Hero */}
                <div className="bg-white p-8 sm:p-12 mb-8 border border-silk shadow-sm text-center">
                    {resolvedState.status === 'success' || order.paymentStatus === 'paid' || order.paymentMethod === 'cod' ? (
                        <>
                            <div className="w-20 h-20 bg-green-50 rounded-full flex items-center justify-center mx-auto mb-6">
                                <CheckCircle2 size={40} className="text-green-600" />
                            </div>
                            <h1 className="font-serif text-3xl sm:text-4xl text-dark-red mb-3">Order Confirmed!</h1>
                            <p className="font-sans text-gray-600 max-w-md mx-auto">
                                Thank you for your purchase. We have received your order and will begin processing it shortly.
                            </p>
                        </>
                    ) : resolvedState.status === 'failed' || order.paymentStatus === 'failed' ? (
                        <>
                            <div className="w-20 h-20 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-6">
                                <XCircle size={40} className="text-red-600" />
                            </div>
                            <h1 className="font-serif text-3xl sm:text-4xl text-dark-red mb-3">Payment Failed</h1>
                            <p className="font-sans text-gray-600 max-w-md mx-auto">
                                Unfortunately, we could not process your payment. Your order has been marked as failed.
                            </p>
                        </>
                    ) : (
                        <>
                            <div className="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-6">
                                <PackageX size={40} className="text-gray-600" />
                            </div>
                            <h1 className="font-serif text-3xl sm:text-4xl text-dark-red mb-3">Order Cancelled</h1>
                            <p className="font-sans text-gray-600 max-w-md mx-auto">
                                You cancelled the payment process. This pending order has been cancelled in our system.
                            </p>
                        </>
                    )}
                </div>

                {/* Details Section */}
                <div className="bg-white p-6 sm:p-10 border border-silk shadow-sm">
                    <div className="flex items-center gap-3 mb-8 border-b border-silk pb-6">
                        <FileText size={24} className="text-dark-red" />
                        <h2 className="font-serif text-2xl text-dark-red">Invoice Summary</h2>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-10 mb-10">
                        {/* Left Info */}
                        <div className="space-y-6">
                            <div>
                                <h3 className="font-sans text-xs tracking-widest uppercase text-gray-400 mb-2">Order Information</h3>
                                <p className="font-sans text-sm text-gray-800"><span className="font-semibold">Order ID:</span> {order._id}</p>
                                <p className="font-sans text-sm text-gray-800"><span className="font-semibold">Date:</span> {new Date(order.createdAt).toLocaleDateString('en-IN', { year: 'numeric', month: 'long', day: 'numeric' })}</p>
                                <p className="font-sans text-sm text-gray-800"><span className="font-semibold">Payment Method:</span> {order.paymentMethod === 'cod' ? 'Cash on Delivery' : 'Online Payment'}</p>
                                {order.razorpayPaymentId && (
                                    <p className="font-sans text-sm text-gray-800"><span className="font-semibold">Transaction ID:</span> {order.razorpayPaymentId}</p>
                                )}
                            </div>

                            <div>
                                <h3 className="font-sans text-xs tracking-widest uppercase text-gray-400 mb-2">Shipping Details</h3>
                                <p className="font-sans text-sm text-gray-800 font-semibold">{order.shippingDetails.name}</p>
                                <p className="font-sans text-sm text-gray-800 max-w-[250px] leading-relaxed mt-1">
                                    {order.shippingDetails.address}<br />
                                    {order.shippingDetails.city}, {order.shippingDetails.state} {order.shippingDetails.pincode}
                                    {order.shippingDetails.country && !['india', 'in', 'bharat', 'ind'].includes(order.shippingDetails.country.toLowerCase().trim()) && (
                                        <><br />{order.shippingDetails.country}</>
                                    )}
                                </p>
                                <p className="font-sans text-sm text-gray-800 mt-2">Phone: {order.shippingDetails.phone}</p>
                            </div>
                        </div>

                        {/* Right Summary */}
                        <div className="bg-neutral-50 p-6 border border-silk/50 rounded-sm">
                            <h3 className="font-sans text-xs tracking-widest uppercase text-gray-400 mb-4">Items Ordered</h3>

                            <div className="space-y-4 max-h-60 overflow-y-auto pr-2 mb-6">
                                {order.items.map((item, idx) => {
                                    const itemImage = getVariantDisplayImage(item.product, item.variant);
                                    return (
                                    <div key={idx} className="flex justify-between items-center bg-white p-3 border border-silk/30 shadow-sm">
                                        <div className="flex items-center gap-3">
                                            <div className="w-10 h-10 bg-silk-light shrink-0">
                                                {itemImage && (
                                                    <img
                                                      loading="lazy"
                                                      src={productImage(itemImage, 'thumb')}
                                                      alt=""
                                                      className="w-full h-full object-contain p-1 mix-blend-multiply"
                                                    />
                                                )}
                                            </div>
                                            <div>
                                                <p className="font-serif text-sm text-dark-red line-clamp-1">{item.product?.name || 'Product'}</p>
                                                {item.variant && (
                                                    <p className="font-sans text-[10px] text-dark-red/70 uppercase tracking-wider">{getVariantFieldLabel(item.product)}: {item.variant}</p>
                                                )}
                                                <p className="font-sans text-xs text-gray-500">Qty: {item.quantity}</p>
                                            </div>
                                        </div>
                                        <p className="font-sans text-sm font-semibold tabular-nums">{formatCurrency(item.priceAtPurchase * item.quantity * ((order.currency && order.currency !== 'INR' && order.exchangeRate) ? order.exchangeRate : 1), order.currency)}</p>
                                    </div>
                                    );
                                })}
                            </div>

                            <div className="border-t border-silk pt-4 space-y-2">
                                {(() => {
                                    const rawShippingCost = order.shippingCost ?? 0;
                                    const rawCodCharge = order.codCharge ?? 0;
                                    const rawDiscountAmount = order.discountAmount ?? 0;
                                    const rawTaxAmount = order.taxAmount ?? 0;
                                    const rawTotalAmount = order.totalAmount ?? 0;
                                    // From the line items — originalAmount − shippingCost over-stated it
                                    // when a free-shipping coupon zeroed shippingCost.
                                    const itemFx = (order.currency && order.currency !== 'INR' && order.exchangeRate) ? order.exchangeRate : 1;
                                    const itemsSubtotal = order.items.reduce((sum, i) => sum + (i.priceAtPurchase || 0) * (i.quantity || 0), 0) * itemFx;
                                    const rawSubtotal = itemsSubtotal > 0
                                      ? itemsSubtotal
                                      : (order.originalAmount ?? rawTotalAmount) - rawShippingCost - rawCodCharge;
                                    
                                    const _fmt = (amt: number) => formatCurrency(amt, order.currency);

                                    return (
                                        <>
                                            <div className="flex justify-between font-sans text-sm text-gray-600">
                                                <span>Subtotal</span>
                                                <span>{_fmt(rawSubtotal)}</span>
                                            </div>
                                            <div className="flex justify-between items-center py-2">
                                                <span className="text-gray-500 text-sm font-sans">Shipping</span>
                                                <span className="text-sm font-sans text-gray-600">
                                                    {rawShippingCost <= 0 ? 'Free' : _fmt(rawShippingCost)}
                                                </span>
                                            </div>
                                            {rawCodCharge > 0 && (
                                                <div className="flex justify-between items-center py-1">
                                                    <span className="text-gray-500 text-sm font-sans">Cash on Delivery fee</span>
                                                    <span className="text-sm font-sans text-gray-600">{_fmt(rawCodCharge)}</span>
                                                </div>
                                            )}
                                            {rawDiscountAmount > 0 && (
                                                <div className="flex justify-between items-center py-1">
                                                    <span className="text-gray-500 text-sm font-sans">Discount {order.isWelcomeOfferApplied ? '(Welcome Offer)' : order.couponCode ? `(${order.couponCode})` : ''}</span>
                                                    <span className="text-sm font-sans text-green-700">-{_fmt(rawDiscountAmount)}</span>
                                                </div>
                                            )}
                                            <div className="flex justify-between items-center py-4 border-t border-silk mt-2 text-base font-serif text-dark-red">
                                                <span>Total</span>
                                                <div className="text-right flex flex-col">
                                                    <span className="font-bold">{_fmt(rawTotalAmount)}</span>
                                                    {/* Only shown when tax was actually charged. Previously
                                                        unconditional, so every order read "Includes INR 0 Taxes"
                                                        — and it must stay hidden for zero-rated exports. */}
                                                    {rawTaxAmount > 0 && (
                                                        <span className="text-[10px] text-gray-400 font-sans tracking-widest uppercase mt-0.5">Includes {order.currency || 'INR'} {_fmt(rawTaxAmount)} Taxes</span>
                                                    )}
                                                </div>
                                            </div>
                                        </>
                                    );
                                })()}
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-4 justify-center mt-10">
                        <button
                            onClick={() => navigate('/account')}
                            className="px-8 py-3 border border-silk text-dark-red font-sans text-xs tracking-widest uppercase hover:bg-neutral-50 transition-colors"
                        >
                            Back to Account
                        </button>
                        <button
                            onClick={() => navigate('/shop')}
                            className="flex items-center justify-center gap-2 px-8 py-3 bg-dark-red text-silk font-sans text-xs tracking-widest uppercase hover:bg-ruby-red transition-colors shadow-md hover:shadow-lg"
                        >
                            Continue Shopping <ChevronRight size={16} />
                        </button>
                    </div>

                </div>
            </div>
            <Footer />
        </div>
    );
}
