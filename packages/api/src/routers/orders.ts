import { router } from "../index";
import { ordersMutations } from "./orders/mutations";
import { ordersQueries } from "./orders/queries";
import { reportQueries } from "./orders/report-queries";

export const ordersRouter = router({
  // ─── Queries ─────────────────────────────────────────────────
  ...ordersQueries,
  ...reportQueries,

  // ─── Mutations ───────────────────────────────────────────────
  ...ordersMutations,
});
