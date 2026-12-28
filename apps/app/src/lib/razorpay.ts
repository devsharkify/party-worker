/**
 * Razorpay Checkout (web only). Native builds have no checkout SDK.
 */

const CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

export interface RazorpaySignature {
  paymentId: string;
  razorpaySignature: string;
}

interface CheckoutResponse {
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface CheckoutOptions {
  key: string;
  order_id: string;
  name: string;
  handler: (res: CheckoutResponse) => void;
  modal: { ondismiss: () => void };
}

type CheckoutConstructor = new (options: CheckoutOptions) => { open: () => void };

const getCheckout = () => (window as unknown as { Razorpay?: CheckoutConstructor }).Razorpay;

function loadCheckout(): Promise<CheckoutConstructor> {
  const loaded = getCheckout();
  if (loaded) return Promise.resolve(loaded);
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = CHECKOUT_SRC;
    const fail = () => {
      script.remove();
      reject(new Error("Could not load the payment page. Check your connection and try again."));
    };
    script.onload = () => {
      const checkout = getCheckout();
      if (checkout) resolve(checkout);
      else fail();
    };
    script.onerror = fail;
    document.body.appendChild(script);
  });
}

/** Resolves with the signature after payment, or null if the worker closed the window. */
export async function openRazorpayCheckout(
  keyId: string,
  orderId: string,
): Promise<RazorpaySignature | null> {
  const Checkout = await loadCheckout();
  return new Promise((resolve) => {
    new Checkout({
      key: keyId,
      order_id: orderId,
      name: "myTRS",
      handler: (res) =>
        resolve({
          paymentId: res.razorpay_payment_id,
          razorpaySignature: res.razorpay_signature,
        }),
      modal: { ondismiss: () => resolve(null) },
    }).open();
  });
}
