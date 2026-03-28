import { router } from "../index";
import { ordersMutations } from "./orders/mutations";
import { ordersQueries } from "./orders/queries";

export const ordersRouter = router({
  // ─── Queries ─────────────────────────────────────────────────
  ...ordersQueries,

  // ─── Mutations ───────────────────────────────────────────────
  ...ordersMutations,
});
