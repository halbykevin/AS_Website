import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useDispatch, useSelector } from 'react-redux';
import { selectCartItems, selectCartTotal, selectExclusiveOnly, selectHasExclusive, clearCart, formatQty } from '@/src/store/cartSlice';
import { useAccount, accountApi } from '@/src/lib/account';
import { usePaymentMethods, useStoreSettings } from '@/src/lib/queries';
import { PAYMENT_COD, PAYMENT_WHISH, openWhishCheckout, paymentReturnUrl } from '@/src/lib/payments';
import { money, isValidMobile } from '@/src/lib/format';
import { deliveryFeeFor, vatAmountFor, shownPrice, withVat } from '@/src/lib/delivery';
import { useVouchers, rewardWorth } from '@/src/lib/spin';
import { useWallet, spendableOn } from '@/src/lib/wallet';
import { useTheme } from '@/src/theme';
import { Screen, Text, Header, Button, Card, Icon, EmptyState } from '@/src/ui';
import { Field, Input } from '@/src/ui/Input';
import RemoteImage from '@/src/components/RemoteImage';
import WalletEarn from '@/src/components/WalletEarn';

// Contain a crash in this screen: expo-router renders this instead of letting
// the error reach the root boundary, so navigation stays alive around it.
export { ScreenBoundary as ErrorBoundary } from '@/src/components/Boundary';

const WHISH_LOGO = require('../assets/whish.png');

export default function CheckoutScreen() {
  const theme = useTheme();
  const { customer, setCustomer } = useAccount();
  const items = useSelector(selectCartItems);
  const total = useSelector(selectCartTotal);
  const dispatch = useDispatch();
  const qc = useQueryClient();
  const { data: settings } = useStoreSettings();

  // An exclusive bag is priced on its own terms (as_store/db/exclusive.sql):
  // no VAT, no delivery, no wallet, no vouchers, Whish only. Read once and
  // threaded through every figure below, so what this screen shows is what the
  // server independently arrives at.
  const exclusiveOnly = useSelector(selectExclusiveOnly);
  const hasExclusive = useSelector(selectHasExclusive);
  // Mixed bags are refused by the API. Caught here so the shopper is told
  // before filling the form in, not after pressing the button.
  const mixedBag = hasExclusive && !exclusiveOnly;

  const deliveryFee = exclusiveOnly ? 0 : deliveryFeeFor(total, settings?.delivery);

  // Daily Spin rewards. The server decides what each one is worth against this
  // exact cart (`eligible` + `discount` come back with the list), so the summary
  // below only has to render its answer — and the order it later places is
  // re-priced server-side anyway.
  const [voucherCode, setVoucherCode] = useState('');
  const { data: vouchers } = useVouchers(total, Boolean(customer) && items.length > 0 && !exclusiveOnly);
  const usable = (Array.isArray(vouchers) ? vouchers : []).filter(v => v.eligible);
  const applied = usable.find(v => v.code === voucherCode) || null;

  // A free-delivery reward waives the fee; everything else comes off the items.
  // VAT follows what is actually payable, matching the API's own arithmetic.
  const deliveryWaived = applied?.type === 'free_delivery' ? deliveryFee : 0;
  const itemsDiscount = applied ? applied.discount - deliveryWaived : 0;
  const discount = applied?.discount || 0;
  const vatAmount = exclusiveOnly ? 0 : vatAmountFor(total - itemsDiscount + (deliveryFee - deliveryWaived), settings?.vat);
  // What is owed before the wallet. Store credit is a payment, not a discount,
  // so it comes off after VAT — the tax is on the goods whoever's money buys
  // them, and the server prices it exactly this way.
  const payable = total + deliveryFee + vatAmount - discount;

  // The summary shows every figure WITH VAT, like the rest of the app and the
  // website (shownPrice in lib/delivery.js). The money above stays the
  // server's arithmetic, untouched; these rows are derived from it so they add
  // up to exactly what is charged: the subtotal is the bag with delivery and
  // VAT minus the delivery row, and a reward is whatever it takes off that
  // (its own VAT included). Mirrors the web checkout.
  const r2 = n => Math.round(n * 100) / 100;
  const lineShown = i => r2(shownPrice(i.price, i, settings?.vat) * i.qty);
  const deliveryShown = exclusiveOnly ? 0 : withVat(deliveryFee, settings?.vat);
  const grossShown = exclusiveOnly ? total : r2(total + deliveryFee + vatAmountFor(total + deliveryFee, settings?.vat));
  const subtotalShown = r2(grossShown - deliveryShown);
  const discountShown = discount > 0 ? r2(grossShown - payable) : 0;

  // AS Wallet. `spendable` is the server's own answer for this order; the
  // mirrored helper only covers the moment before that answer arrives, and the
  // server re-decides on submit either way.
  const [useCredit, setUseCredit] = useState(false);
  const { data: wallet } = useWallet(Boolean(customer), payable);
  const walletBalance = Number(wallet?.balance || 0);
  const walletSpendable = exclusiveOnly ? 0 : Number(wallet?.spendable ?? spendableOn(payable, walletBalance, wallet));
  const walletApplied = useCredit ? walletSpendable : 0;
  const grandTotal = Math.round((payable - walletApplied) * 100) / 100;

  // A balance that stops applying — the bag shrank below the minimum, or it was
  // spent on another device — must not ride along on the order looking like it
  // still counts.
  useEffect(() => {
    if (useCredit && walletSpendable <= 0) setUseCredit(false);
  }, [useCredit, walletSpendable]);

  // 'cod' is the default and its card isn't shown for an exclusive bag, so
  // without this the screen would sit on a payment method nothing on it offers
  // and the button would read "Place order" for an order about to open a
  // payment page. The API forces Whish too; this keeps the button honest.
  useEffect(() => {
    if (exclusiveOnly) setPay(PAYMENT_WHISH);
  }, [exclusiveOnly]);

  // A reward that stops applying (the bag shrank below its minimum, or it was
  // spent on another device) must not silently ride along on the order. Keyed on
  // the codes themselves, since `usable` is a fresh array on every render.
  const usableCodes = usable.map(v => v.code).join(',');
  useEffect(() => {
    if (voucherCode && !usableCodes.split(',').includes(voucherCode)) setVoucherCode('');
  }, [usableCodes, voucherCode]);

  const [form, setForm] = useState({ fullName: '', phone: '', email: '', address: '', city: '', notes: '', saveAddress: true });
  const [addrId, setAddrId] = useState(null);
  const [pay, setPay] = useState(PAYMENT_COD); // 'cod' | 'whish'
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const seeded = useRef(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  // Online payment is only offered when the server actually has Whish configured.
  const { data: methods } = usePaymentMethods();
  const whishAvailable = Boolean(methods?.whish);
  const payingOnline = pay === PAYMENT_WHISH && whishAvailable;

  const savedAddresses = Array.isArray(customer?.addresses) ? customer.addresses : [];

  const applyAddress = a => {
    setAddrId(a.id);
    setForm(f => ({ ...f, fullName: a.fullName || f.fullName, phone: a.phone || f.phone, address: a.address || '', city: a.city || '' }));
  };

  // Prefill once when a session exists.
  useEffect(() => {
    if (customer && !seeded.current) {
      seeded.current = true;
      const addrs = Array.isArray(customer.addresses) ? customer.addresses : [];
      const def = addrs.find(a => a.isDefault) || addrs[0];
      if (def) {
        setAddrId(def.id);
        setForm(f => ({ ...f, fullName: def.fullName || customer.name || '', phone: def.phone || customer.phone || customer.mobile || '', email: customer.email || '', address: def.address || '', city: def.city || '' }));
      } else {
        setForm(f => ({ ...f, fullName: customer.name || '', phone: customer.phone || customer.mobile || '', email: customer.email || '', address: customer.address || '' }));
      }
    }
  }, [customer]);

  if (items.length === 0) {
    return (
      <Screen edges={['top']} contentStyle={{ paddingHorizontal: 0 }}>
        <Header title="Checkout" onBack={() => router.back()} />
        <View style={{ paddingHorizontal: theme.layout.screenPadding }}>
          <EmptyState icon="bag" title="Your bag is empty" message="Add a few things before checking out." actionLabel="Continue shopping" onAction={() => router.replace('/')} />
        </View>
      </Screen>
    );
  }

  const placeOrder = async () => {
    if (!form.fullName.trim() || !form.phone.trim() || (!exclusiveOnly && !form.address.trim())) {
      setError(exclusiveOnly ? 'Name and mobile number are required.' : 'Name, mobile number and address are required.');
      return;
    }
    // The API refuses this outright; saying so here saves a round trip and an
    // error that would land after the whole form was filled in.
    if (mixedBag) {
      setError('One of these items is bought on its own. Please remove the rest of your bag and order it separately.');
      return;
    }
    // A number we can actually call, on every order. Signing in with Google or
    // an email code brings no mobile with it, so for those customers this field
    // starts empty and is the only thing between the order and nobody being
    // able to arrange the delivery. The server enforces the same rule.
    if (!isValidMobile(form.phone)) {
      setError('Enter a valid mobile number so we can reach you about the delivery.');
      return;
    }
    setBusy(true);
    setError('');
    const online = payingOnline;
    try {
      const order = await accountApi.createOrder({
        items: items.map(i => ({ productId: i.id, qty: i.qty })),
        fullName: form.fullName,
        phone: form.phone,
        email: form.email,
        address: form.address,
        city: form.city,
        notes: form.notes,
        saveAddress: form.saveAddress,
        ...(applied ? { voucherCode: applied.code } : null),
        // Ask for the wallet, never for an amount: the server decides what the
        // rules allow and prices the order from its own figure.
        ...(walletApplied > 0 ? { useWallet: true } : null),
        paymentMethod: online ? PAYMENT_WHISH : PAYMENT_COD,
        // Tells the API this payment comes from the app: Whish returns the browser
        // to the API, which deep-links back here with the order id appended.
        ...(online ? { returnUrl: paymentReturnUrl() } : null)
      });
      // The order just moved money: credit was spent, credit is on the way, and
      // a reward may have been consumed. Drop the cached answers rather than
      // letting the account screen show a balance that is 30 seconds out of date
      // and a dollar wrong.
      qc.invalidateQueries({ queryKey: ['wallet'] });
      qc.invalidateQueries({ queryKey: ['vouchers'] });
      if (form.saveAddress && customer) {
        setCustomer(c => (c ? { ...c, name: form.fullName, phone: form.phone, email: form.email, address: form.address } : c));
      }
      const track = encodeURIComponent(order.trackToken || '');

      if (online) {
        if (!order.collectUrl) throw new Error('Could not start the online payment. Please try again.');
        // Blocks until the customer is handed back (deep link) or closes the tab.
        // Either way the order screen is where the payment gets confirmed — the
        // server's status check is the only source of truth.
        await openWhishCheckout(order.collectUrl);
        router.replace(`/orders/${order.id}?paying=1&t=${track}`);
        return;
      }

      dispatch(clearCart());
      router.replace(`/orders/${order.id}?placed=1&t=${track}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Screen
      edges={['top']}
      keyboardAware
      contentStyle={{ paddingHorizontal: 0 }}
      footer={
        <View style={{ padding: theme.layout.screenPadding, borderTopWidth: 1, borderTopColor: theme.colors.border, backgroundColor: theme.colors.background, gap: theme.spacing.sm }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text variant="caption" muted>Subtotal</Text>
            <Text variant="caption" muted>{money(subtotalShown)}</Text>
          </View>
          {/* "Delivery — Free" on a licence invites the question of what is
              being delivered. There is no delivery leg here at all. */}
          {!exclusiveOnly && (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text variant="caption" muted>Delivery</Text>
              <Text variant="caption" muted>{deliveryShown > 0 ? money(deliveryShown) : 'Free'}</Text>
            </View>
          )}
          {discountShown > 0 && (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text variant="caption" color="primary">Reward ({applied.code})</Text>
              <Text variant="caption" color="primary">-{money(discountShown)}</Text>
            </View>
          )}
          {walletApplied > 0 && (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text variant="caption" color="primary">{wallet?.title || 'AS Wallet'}</Text>
              <Text variant="caption" color="primary">-{money(walletApplied)}</Text>
            </View>
          )}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Text variant="body" muted>
              Total
            </Text>
            <Text variant="h2">{money(grandTotal)}</Text>
          </View>
          {/* Already inside every figure above — stated, not added. */}
          {vatAmount > 0 && (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text variant="caption" faint>Includes VAT ({Number(settings.vat.percent)}%)</Text>
              <Text variant="caption" faint>{money(vatAmount)}</Text>
            </View>
          )}
          <Button label={busy ? 'Please wait…' : payingOnline ? 'Continue to payment' : 'Place order'} loading={busy} disabled={mixedBag} onPress={placeOrder} size="lg" fullWidth />
          <Text variant="caption" faint center>
            {exclusiveOnly
              ? 'Paid securely with Whish Pay · no VAT, no delivery charge'
              : Number(settings?.delivery?.fee) > 0 && Number(settings?.delivery?.freeOver) > 0
                ? `Free delivery on orders of ${money(withVat(settings.delivery.freeOver, settings?.vat))} or more · 12 months warranty`
                : '12 months warranty'}
          </Text>
        </View>
      }
    >
      <Header title="Checkout" onBack={() => router.back()} />

      <View style={{ paddingHorizontal: theme.layout.screenPadding, gap: theme.spacing.xl, paddingTop: theme.spacing.sm }}>
        {/* Order summary */}
        <Card style={{ gap: theme.spacing.md }}>
          <Text variant="h3">Order summary</Text>
          {items.map(i => (
            <View key={i.id} style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
              <View style={{ width: 44, height: 44, borderRadius: theme.radii.md, overflow: 'hidden', backgroundColor: theme.colors.surfaceAlt }}>
                <RemoteImage uri={i.image} style={{ width: '100%', height: '100%' }} fallbackIcon="box" />
              </View>
              <Text variant="callout" style={{ flex: 1 }} numberOfLines={1}>
                {i.title} × {formatQty(i.qty)}
              </Text>
              <Text variant="callout" weight="semibold">
                {money(lineShown(i))}
              </Text>
            </View>
          ))}
        </Card>

        {mixedBag ? (
          <Card style={{ flexDirection: 'row', gap: theme.spacing.md, alignItems: 'flex-start', borderColor: theme.colors.primary, borderWidth: 1 }}>
            <Icon name="alert" size={20} color={theme.colors.primary} />
            <Text variant="caption" color="primary" style={{ flex: 1 }}>
              {items.find(i => i.exclusive)?.title} is bought on its own. Remove the other items from your bag and order them separately.
            </Text>
          </Card>
        ) : null}

        {/* What this order earns. Deliberately here rather than in the sticky
            total bar: it is not a charge, and that stack reads like one. The
            basis is the items after any discount — the same one the server
            credits on. An exclusive order is outside the programme, so there
            is nothing to promise. */}
        {exclusiveOnly ? null : (
          <WalletEarn amount={total - itemsDiscount - walletApplied} signedIn={Boolean(customer)} verb="You'll get" />
        )}

        {/* AS Wallet. Only shown when there is a balance to spend — an empty
            wallet on the checkout screen is just a reminder of what you don't
            have. The switch is deliberate: credit is money, and money is never
            spent for someone. */}
        {walletBalance > 0 && !exclusiveOnly ? (
          <View style={{ gap: theme.spacing.sm }}>
            <Text variant="h3">{wallet?.title || 'AS Wallet'}</Text>
            <Card
              onPress={walletSpendable > 0 ? () => setUseCredit(v => !v) : undefined}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: useCredit, disabled: walletSpendable <= 0 }}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: theme.spacing.md,
                borderColor: useCredit ? theme.colors.primary : theme.colors.border,
                borderWidth: useCredit ? 2 : 1,
                opacity: walletSpendable > 0 ? 1 : 0.6
              }}
            >
              <Icon name={useCredit ? 'checkCircle' : 'star'} size={22} color={useCredit ? theme.colors.primary : theme.colors.textFaint} />
              <View style={{ flex: 1 }}>
                <Text variant="title">
                  {walletSpendable > 0 ? `Use ${money(walletSpendable)} of your balance` : 'Not usable on this order'}
                </Text>
                <Text variant="caption" muted style={{ marginTop: 2 }}>
                  {money(walletBalance)} in your wallet
                  {walletSpendable > 0 && walletSpendable < walletBalance ? ' · capped for this order' : ''}
                  {walletSpendable <= 0 && Number(wallet?.minOrder) > 0
                    ? ` · orders of ${money(wallet.minOrder)} or more`
                    : ''}
                </Text>
              </View>
            </Card>
          </View>
        ) : null}

        {/* Rewards — Daily Spin wins, redeemed AS Points, staff grants. Only
            shown when at least one applies to this bag; an empty picker would
            just raise questions about rewards they don't have. */}
        {usable.length > 0 ? (
          <View style={{ gap: theme.spacing.sm }}>
            <Text variant="h3">Your rewards</Text>
            {usable.map(v => {
              const on = applied?.code === v.code;
              return (
                <Card
                  key={v.id}
                  onPress={() => setVoucherCode(on ? '' : v.code)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: theme.spacing.md,
                    borderColor: on ? theme.colors.primary : theme.colors.border,
                    borderWidth: on ? 2 : 1
                  }}
                >
                  <Icon name={on ? 'checkCircle' : 'ticket'} size={22} color={on ? theme.colors.primary : theme.colors.textFaint} />
                  <View style={{ flex: 1 }}>
                    <Text variant="title">{v.label || rewardWorth(v)}</Text>
                    <Text variant="caption" muted style={{ marginTop: 2 }}>
                      {rewardWorth(v)} · saves {money(withVat(v.discount, settings?.vat))}
                      {v.source === 'points' ? ' · from AS Points' : ''}
                    </Text>
                  </View>
                </Card>
              );
            })}
            <Text variant="caption" faint>
              One reward per order.
            </Text>
          </View>
        ) : null}

        {/* Saved addresses */}
        {savedAddresses.length > 0 ? (
          <View style={{ gap: theme.spacing.sm }}>
            <Text variant="callout" muted>
              Deliver to
            </Text>
            {savedAddresses.map(a => (
              <Card key={a.id} onPress={() => applyAddress(a)} style={{ borderColor: addrId === a.id ? theme.colors.primary : theme.colors.border, borderWidth: addrId === a.id ? 2 : 1 }}>
                <Text variant="title">
                  {a.title || 'Address'}
                  {a.isDefault ? ' · Default' : ''}
                </Text>
                <Text variant="caption" muted numberOfLines={1} style={{ marginTop: 2 }}>
                  {[a.address, a.city].filter(Boolean).join(', ')}
                </Text>
              </Card>
            ))}
          </View>
        ) : null}

        {/* Delivery form */}
        <View style={{ gap: theme.spacing.md }}>
          <Text variant="h3">{exclusiveOnly ? 'Your details' : 'Delivery details'}</Text>
          {error ? (
            <Card style={{ backgroundColor: theme.colors.dangerBg }}>
              <Text variant="callout" color="danger">
                {error}
              </Text>
            </Card>
          ) : null}
          <Field label="Full name">
            <Input value={form.fullName} onChangeText={v => set('fullName', v)} autoCapitalize="words" />
          </Field>
          <Field label="Mobile number" hint="Required — we call this number to confirm delivery.">
            <Input value={form.phone} onChangeText={v => set('phone', v)} keyboardType="phone-pad" placeholder="70 123 456" />
          </Field>
          <Field label="Email (optional)" hint="For your order confirmation.">
            <Input value={form.email} onChangeText={v => set('email', v)} keyboardType="email-address" autoCapitalize="none" />
          </Field>
          <Field label="City / area">
            <Input value={form.city} onChangeText={v => set('city', v)} />
          </Field>
          {/* Nothing is delivered on an exclusive order, so an address is a
              detail with nowhere to go. The API drops the requirement for
              exactly these orders. */}
          <Field label={exclusiveOnly ? 'Address (optional)' : 'Address'}>
            <Input value={form.address} onChangeText={v => set('address', v)} placeholder="Street, building, floor…" />
          </Field>
          <Field label="Notes (optional)">
            <Input value={form.notes} onChangeText={v => set('notes', v)} placeholder="Delivery instructions…" />
          </Field>

          <Card onPress={() => set('saveAddress', !form.saveAddress)} style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
            <Icon name={form.saveAddress ? 'checkCircle' : 'starOutline'} size={22} color={form.saveAddress ? theme.colors.primary : theme.colors.textFaint} />
            <Text variant="body" style={{ flex: 1 }}>
              Save these details for next time
            </Text>
          </Card>
        </View>

        {/* Payment. An exclusive order is Whish only — there is no parcel to
            pay for at a door — so the choice collapses to a single statement
            rather than a picker with one disabled half. */}
        {exclusiveOnly ? (
          <View style={{ gap: theme.spacing.sm }}>
            <Text variant="h3">Payment</Text>
            <Card style={{ flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.md, backgroundColor: theme.colors.surfaceAlt }}>
              <Icon name="shield" size={22} color={theme.colors.primary} />
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
                  <Text variant="title">Pay now with</Text>
                  <Image source={WHISH_LOGO} style={{ width: 62, height: 24 }} contentFit="contain" />
                </View>
                <Text variant="caption" muted style={{ marginTop: 2 }}>
                  This order is paid online — there is nothing to pay on delivery. You'll finish in the Whish page, then come straight back here.
                </Text>
              </View>
            </Card>
          </View>
        ) : whishAvailable ? (
          <View style={{ gap: theme.spacing.sm }}>
            <Text variant="h3">Payment</Text>

            <Card
              onPress={() => setPay(PAYMENT_COD)}
              accessibilityRole="radio"
              accessibilityState={{ checked: pay === PAYMENT_COD }}
              style={{
                flexDirection: 'row',
                alignItems: 'flex-start',
                gap: theme.spacing.md,
                borderColor: pay === PAYMENT_COD ? theme.colors.primary : theme.colors.border,
                borderWidth: pay === PAYMENT_COD ? 2 : 1
              }}
            >
              <Icon name="truck" size={22} color={pay === PAYMENT_COD ? theme.colors.primary : theme.colors.textFaint} />
              <View style={{ flex: 1 }}>
                <Text variant="title">Cash on delivery</Text>
                <Text variant="caption" muted style={{ marginTop: 2 }}>
                  Pay in cash when your order arrives. We'll confirm it shortly after you place it.
                </Text>
              </View>
            </Card>

            <Card
              onPress={() => setPay(PAYMENT_WHISH)}
              accessibilityRole="radio"
              accessibilityState={{ checked: pay === PAYMENT_WHISH }}
              style={{
                flexDirection: 'row',
                alignItems: 'flex-start',
                gap: theme.spacing.md,
                borderColor: pay === PAYMENT_WHISH ? theme.colors.primary : theme.colors.border,
                borderWidth: pay === PAYMENT_WHISH ? 2 : 1
              }}
            >
              <Icon name="shield" size={22} color={pay === PAYMENT_WHISH ? theme.colors.primary : theme.colors.textFaint} />
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
                  <Text variant="title">Pay now with</Text>
                  <Image source={WHISH_LOGO} style={{ width: 62, height: 24 }} contentFit="contain" />
                </View>
                <Text variant="caption" muted style={{ marginTop: 2 }}>
                  Secure payment through Whish. You'll finish in the Whish page, then come straight back here.
                </Text>
              </View>
            </Card>
          </View>
        ) : (
          <Card style={{ backgroundColor: theme.colors.surfaceAlt }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
              <Icon name="truck" size={22} color={theme.colors.primary} />
              <View style={{ flex: 1 }}>
                <Text variant="title">Cash on delivery</Text>
                <Text variant="caption" muted style={{ marginTop: 2 }}>
                  Pay in cash when your order arrives. We'll confirm it shortly after you place it.
                </Text>
              </View>
            </View>
          </Card>
        )}

        {!customer ? (
          <Text variant="caption" faint>
            Your order is saved under your mobile number — sign in with it anytime to track your orders.
          </Text>
        ) : null}
      </View>
    </Screen>
  );
}
