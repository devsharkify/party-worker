import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { PAYMENT_PROVIDER, type PaymentProvider } from "../providers/payment.provider";
import { APP_ENV, paymentsEnabled, type Env } from "../config/env";

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(PAYMENT_PROVIDER) private readonly payment: PaymentProvider,
    @Inject(APP_ENV) private readonly env: Env,
  ) {}

  async startMembership(userId: string, amountInr?: number) {
    this.assertEnabled();
    // The fee is ours to set; a client-supplied amount may only confirm it.
    const amount = this.env.MEMBERSHIP_FEE_INR;
    if (amountInr !== undefined && amountInr !== amount) {
      throw new BadRequestException(`The membership fee is ₹${amount}.`);
    }
    const order = await this.payment.createOrder({ userId, amountInr: amount });
    await this.prisma.payment.create({
      data: {
        userId,
        amountInr: amount,
        status: "created",
        provider: this.env.PAYMENT_PROVIDER,
        providerRef: order.orderId,
      },
    });
    return {
      orderId: order.orderId,
      amountInr: amount,
      status: "created" as const,
      provider: this.env.PAYMENT_PROVIDER,
      /** Public key id the browser checkout needs; never the secret. */
      keyId: this.env.PAYMENT_PROVIDER === "razorpay" ? (this.env.RAZORPAY_KEY_ID ?? null) : null,
    };
  }

  private assertEnabled(): void {
    if (!paymentsEnabled(this.env)) {
      throw new ServiceUnavailableException("Membership payments are not available yet.");
    }
  }

  async verifyMembership(userId: string, orderId: string, signature?: string) {
    this.assertEnabled();
    const pay = await this.prisma.payment.findFirst({ where: { userId, providerRef: orderId } });
    if (!pay) throw new NotFoundException("Payment order not found");

    // A paid order stays paid, whatever a later (or replayed) verify says.
    if (pay.status === "success") {
      return { success: true, membershipActive: true, ref: orderId };
    }

    const result = await this.payment.verify({ orderId, signature });
    if (result.success) {
      await this.prisma.$transaction([
        this.prisma.payment.update({
          where: { id: pay.id },
          data: { status: "success", paidAt: new Date() },
        }),
        this.prisma.user.update({ where: { id: userId }, data: { membershipActive: true } }),
      ]);
    } else {
      await this.prisma.payment.updateMany({
        where: { id: pay.id, status: { not: "success" } },
        data: { status: "failed" },
      });
    }
    return { success: result.success, membershipActive: result.success, ref: result.ref };
  }
}
