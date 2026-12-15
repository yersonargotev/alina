import { protectedProcedure, publicProcedure, router } from "../index";
import { cashShiftsRouter } from "./cash-shifts";
import { categoriesRouter } from "./categories";
import { connectedAppsRouter } from "./connected-apps";
import { encargosRouter } from "./encargos";
import { inventoryRouter } from "./inventory";
import { notificationConfigRouter } from "./notification-config";
import { notificationsRouter } from "./notifications";
import { ordersRouter } from "./orders";
import { productsRouter } from "./products";
import { settingsRouter } from "./settings";
import { tablesRouter } from "./tables";
import { usersRouter } from "./users";

export const appRouter = router({
  healthCheck: publicProcedure.query(() => "OK"),
  privateData: protectedProcedure.query(({ ctx }) => ({
    message: "This is private",
    user: ctx.session.user,
  })),
  inventory: inventoryRouter,
  encargos: encargosRouter,
  orders: ordersRouter,
  cashShifts: cashShiftsRouter,
  products: productsRouter,
  categories: categoriesRouter,
  tables: tablesRouter,
  users: usersRouter,
  connectedApps: connectedAppsRouter,
  notificationConfig: notificationConfigRouter,
  notifications: notificationsRouter,
  settings: settingsRouter,
});
export type AppRouter = typeof appRouter;
