import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "../validation";

const router: IRouter = Router();

router.get("/healthz", (_req, res) => {
  res.setHeader("X-MaxNet-Service", "companion");
  const data = HealthCheckResponse.parse({ status: "ok" });
  res.json(data);
});

export default router;
