/**
 * Database side of settlement, shared by the Deno adapters (payment-webhook, payment-verify):
 * service_role RPCs to fn_confirm_payment / fn_fail_payment, which are idempotent (INV-04).
 */
export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<unknown>;

export function settleDb(rpc: Rpc) {
  return {
    confirm: async (order: string, transId: string, amount: number, net: number) =>
      String(
        await rpc('fn_confirm_payment', {
          p_order: order,
          p_provider_ref: transId,
          p_amount_xaf: amount,
          p_net_xaf: net,
        }),
      ),
    fail: async (order: string, transId: string) =>
      String(await rpc('fn_fail_payment', { p_order: order, p_provider_ref: transId })),
  };
}
