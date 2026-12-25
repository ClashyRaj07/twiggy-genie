import { orderIdSchema, placeOrderRequestSchema } from "@twiggy/shared";
import { Router } from "express";
import type { AppDependencies } from "../../create-app.js";
import { currentUser } from "../../middleware/require-user.js";
import { placeOrder, previewOrder } from "./checkout.service.js";
import { cancelOrder, getOrder, listOrders } from "./orders.service.js";

export function ordersRoutes({ db }: AppDependencies): Router {
  const router = Router();

  router.post("/orders/preview", async (_req, res) => {
    res.status(201).json(await previewOrder(db, currentUser(res)));
  });

  router.post("/orders", async (req, res) => {
    const { order, created } = await placeOrder(db, currentUser(res), placeOrderRequestSchema.parse(req.body));
    // 200 rather than 201 tells the caller this confirmation id had already placed the order.
    res.status(created ? 201 : 200).json(order);
  });

  router.get("/orders", async (_req, res) => {
    res.json(await listOrders(db, currentUser(res)));
  });

  router.get("/orders/:id", async (req, res) => {
    res.json(await getOrder(db, currentUser(res), orderIdSchema.parse(req.params.id)));
  });

  router.post("/orders/:id/cancel", async (req, res) => {
    res.json(await cancelOrder(db, currentUser(res), orderIdSchema.parse(req.params.id)));
  });

  return router;
}
