// Run: node --experimental-strip-types src/lib/pressure.check.ts
import assert from "node:assert/strict";
import { networkPressure } from "./pressure.ts";

const dev = (online: boolean, total: number, avail: number) => ({ online, resources: { mem_total_mb: total, mem_available_mb: avail } });

assert.equal(networkPressure([]), 0, "no devices: calm, not NaN");
assert.equal(networkPressure([dev(false, 8000, 0)]), 0, "offline devices don't count");
assert.equal(networkPressure([dev(true, 0, 0)]), 0, "a device reporting no memory yet doesn't divide by zero");
assert.equal(networkPressure([dev(true, 1000, 250), dev(true, 3000, 750)]), 0.75, "used over total across online devices");
assert.equal(networkPressure([dev(true, 1000, 1500)]), 0, "never below 0");
assert.equal(networkPressure([dev(true, 1000, -10)]), 1, "never above 1");
console.log("pressure: ok");
