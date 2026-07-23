import { assertEquals } from "@std/assert";

import { FixedWindowRateLimiter } from "./capabilities.ts";

Deno.test("FixedWindowRateLimiter enforces the configured request budget per identity", async () => {
	const limiter = new FixedWindowRateLimiter({
		requests: 2,
		windowMs: 1_000,
		now: () => 5_000,
	});

	assertEquals(await limiter.check("identity-a"), { allowed: true });
	assertEquals(await limiter.check("identity-a"), { allowed: true });
	assertEquals(await limiter.check("identity-a"), {
		allowed: false,
		retryAfterSeconds: 1,
	});
	assertEquals(await limiter.check("identity-b"), { allowed: true });
});

Deno.test("FixedWindowRateLimiter resets after the configured window", async () => {
	let currentTime = 10_000;
	const limiter = new FixedWindowRateLimiter({
		requests: 1,
		windowMs: 1_000,
		now: () => currentTime,
	});

	assertEquals(await limiter.check("identity-a"), { allowed: true });
	assertEquals((await limiter.check("identity-a")).allowed, false);
	currentTime = 11_000;
	assertEquals(await limiter.check("identity-a"), { allowed: true });
});
