// Hourly price histories of five real depegs, with their sources (see each
// file's `source` and `url`). Used by the replay CLI and the web app.

import djed202611 from "./incidents/djed-2026-11.json" with { type: "json" };
import usda202601 from "./incidents/usda-2026-01.json" with { type: "json" };
import usda202612 from "./incidents/usda-2026-12.json" with { type: "json" };
import usdc2023 from "./incidents/usdc-2023.json" with { type: "json" };
import ust2022 from "./incidents/ust-2022.json" with { type: "json" };
import type { Series } from "./replay.js";

/** Oldest first. */
export const INCIDENTS: Series[] = [ust2022, usdc2023, usda202601, djed202611, usda202612] as Series[];
