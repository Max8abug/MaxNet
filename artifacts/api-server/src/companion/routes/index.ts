import { Router, type IRouter } from "express";
import healthRouter from "./health";
import desktopRouter from "./desktop";
import voiceRouter from "./voice";

const router: IRouter = Router();

router.use(healthRouter);
router.use(desktopRouter);
router.use(voiceRouter);

export default router;
