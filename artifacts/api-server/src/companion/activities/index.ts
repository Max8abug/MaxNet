import { whiteboard } from "./board";
import { cards } from "./cards";
import { doodle } from "./doodle";
import { eights } from "./eights";
import type { Activity } from "./engine";
import { gifs } from "./gifs";

export const ACTIVITIES: Record<string, Activity<any>> = { whiteboard, gifs, cards, eights, doodle }; // eslint-disable-line @typescript-eslint/no-explicit-any
