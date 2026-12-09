/* Every worker of X-ray reports its own network requests to the page (research R4): a worker's requests are not in the
   page's resource timeline, so without this the counter could not see them. Imported first by each worker. */
import { startRelay } from "./net-relay-core";
export type { RawEntry } from "./net-relay-core";

startRelay((self as unknown as { name?: string }).name || "worker", (m) => (self as unknown as Worker).postMessage(m));
