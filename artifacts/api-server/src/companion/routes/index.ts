import { Router, type IRouter } from "express";
import healthRouter from "./health";
import desktopRouter from "./desktop";
import phoneRouter from "./phone";
import voiceRouter from "./voice";
import activityRouter from "./activity";

const router: IRouter = Router();

router.use(healthRouter);
router.use(desktopRouter);
router.use(phoneRouter);
router.use(voiceRouter);
router.use(activityRouter);

export default router;
