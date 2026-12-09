import { describe, expect, it } from "vitest";

import { parseScutilProxy, proxyEnvironment } from "./_proxy.ts";

const SCUTIL_OUTPUT = `<dictionary> {
  ExceptionsList : <array> {
    0 : 192.168.0.0/16
    1 : localhost
  }
  ExcludeSimpleHostnames : 0
  HTTPEnable : 1
  HTTPPort : 1092
  HTTPProxy : 127.0.0.1
  HTTPSEnable : 1
  HTTPSPort : 2092
  HTTPSProxy : proxy.internal
  ProxyAutoConfigEnable : 0
  SOCKSEnable : 1
  SOCKSPort : 3092
  SOCKSProxy : 127.0.0.1
}`;

describe("parseScutilProxy", () => {
	it("reads the http, https, and socks endpoints", () => {
		expect(parseScutilProxy(SCUTIL_OUTPUT)).toEqual({
			httpProxy: "http://127.0.0.1:1092",
			httpsProxy: "http://proxy.internal:2092",
			socksProxy: "socks5://127.0.0.1:3092",
		});
	});

	it("ignores a disabled protocol", () => {
		const disabled = SCUTIL_OUTPUT.replace("HTTPEnable : 1", "HTTPEnable : 0");
		expect(parseScutilProxy(disabled).httpProxy).toBeNull();
	});

	it("falls back to the protocol default port when the port is missing or invalid", () => {
		const invalid = SCUTIL_OUTPUT.replace("HTTPPort : 1092", "HTTPPort : nonsense").replace(
			"HTTPSPort : 2092",
			"HTTPSPort : 0",
		);
		const parsed = parseScutilProxy(invalid);
		expect(parsed.httpProxy).toBe("http://127.0.0.1:80");
		expect(parsed.httpsProxy).toBe("http://proxy.internal:443");
	});

	it("ignores an empty proxy host", () => {
		const emptyHost = SCUTIL_OUTPUT.replace("HTTPProxy : 127.0.0.1", "HTTPProxy :   ");
		expect(parseScutilProxy(emptyHost).httpProxy).toBeNull();
	});

	it("returns no endpoints for empty or unrelated output", () => {
		const empty = { httpProxy: null, httpsProxy: null, socksProxy: null };
		expect(parseScutilProxy("")).toEqual(empty);
		expect(parseScutilProxy("no-colon-here\nUnrelated : value")).toEqual(empty);
	});

	it("treats an out-of-range port as missing", () => {
		const outOfRange = SCUTIL_OUTPUT.replace("HTTPPort : 1092", "HTTPPort : 70000");
		expect(parseScutilProxy(outOfRange).httpProxy).toBe("http://127.0.0.1:80");
	});
});

describe("proxyEnvironment", () => {
	it("derives http, https, and all_proxy when the environment has none", () => {
		const settings = parseScutilProxy(SCUTIL_OUTPUT);
		expect(proxyEnvironment({}, settings)).toEqual({
			http_proxy: "http://127.0.0.1:1092",
			https_proxy: "http://proxy.internal:2092",
			all_proxy: "socks5://127.0.0.1:3092",
		});
	});

	it("never overrides an existing proxy variable", () => {
		const settings = parseScutilProxy(SCUTIL_OUTPUT);
		const environment = {
			http_proxy: "http://existing:8080",
			https_proxy: "http://existing:8443",
			all_proxy: "socks5://existing:1080",
		};
		expect(proxyEnvironment(environment, settings)).toEqual({});
	});

	it("treats an empty proxy variable as unset", () => {
		const settings = parseScutilProxy(SCUTIL_OUTPUT);
		expect(proxyEnvironment({ http_proxy: "" }, settings).http_proxy).toBe("http://127.0.0.1:1092");
	});

	it("derives nothing when the host exposes no system proxy", () => {
		expect(proxyEnvironment({}, null)).toEqual({});
	});

	it("falls back to the http endpoint for https when only http is configured", () => {
		const settings = parseScutilProxy(
			SCUTIL_OUTPUT.replace("HTTPSEnable : 1", "HTTPSEnable : 0").replace("SOCKSEnable : 1", "SOCKSEnable : 0"),
		);
		expect(proxyEnvironment({}, settings)).toEqual({
			http_proxy: "http://127.0.0.1:1092",
			https_proxy: "http://127.0.0.1:1092",
		});
	});
});
