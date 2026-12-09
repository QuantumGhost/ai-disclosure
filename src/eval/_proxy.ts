/**
 * The proxy endpoints macOS reports for the active network service.
 *
 * A null endpoint means the protocol is disabled or incomplete, so no environment entry is derived from it.
 */
export interface SystemProxySettings {
	readonly httpProxy: string | null;
	readonly httpsProxy: string | null;
	readonly socksProxy: string | null;
}

const HTTP_PROXY_KEY = "http_proxy";

const HTTPS_PROXY_KEY = "https_proxy";

const ALL_PROXY_KEY = "all_proxy";

const ENABLED_FLAG = "1";

const DEFAULT_PORTS: Readonly<Record<string, number>> = {
	http: 80,
	https: 443,
};

const PROXY_SCHEMES: Readonly<Record<string, string>> = {
	http: "http",
	https: "http",
	socks: "socks5",
};

interface ProxyFields {
	enabled: boolean | null;
	host: string | null;
}

function emptyFields(): ProxyFields {
	return { enabled: null, host: null };
}

function parsePort(value: string): number | null {
	const parsed = Number.parseInt(value, 10);
	if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65535) {
		return null;
	}
	return parsed;
}

function formatProxyUrl(protocol: string, host: string, port: number | null): string | null {
	if (host.trim() === "") {
		return null;
	}
	const scheme = PROXY_SCHEMES[protocol] ?? "http";
	const fallbackPort = DEFAULT_PORTS[protocol];
	const resolvedPort = port ?? fallbackPort;
	if (resolvedPort === undefined) {
		return scheme === "socks5" ? `socks5://${host}` : `${scheme}://${host}`;
	}
	return `${scheme}://${host}:${String(resolvedPort)}`;
}

/**
 * Parses `scutil --proxy` output into the proxy endpoints the runners export.
 *
 * The parser is pure and total: unrecognized lines, nested braces, the exception list, and a truncated dictionary all
 * produce an empty endpoint instead of an error, because a missing system proxy is a normal state.
 */
export function parseScutilProxy(output: string): SystemProxySettings {
	const http = emptyFields();
	const https = emptyFields();
	const socks = emptyFields();
	let httpPort: number | null = null;
	let httpsPort: number | null = null;
	let socksPort: number | null = null;

	for (const rawLine of output.split("\n")) {
		const separator = rawLine.indexOf(":");
		if (separator < 0) {
			continue;
		}
		const key = rawLine.slice(0, separator).trim();
		const value = rawLine.slice(separator + 1).trim();
		switch (key) {
			case "HTTPEnable":
				http.enabled = value === ENABLED_FLAG;
				break;
			case "HTTPProxy":
				http.host = value;
				break;
			case "HTTPPort":
				httpPort = parsePort(value);
				break;
			case "HTTPSEnable":
				https.enabled = value === ENABLED_FLAG;
				break;
			case "HTTPSProxy":
				https.host = value;
				break;
			case "HTTPSPort":
				httpsPort = parsePort(value);
				break;
			case "SOCKSEnable":
				socks.enabled = value === ENABLED_FLAG;
				break;
			case "SOCKSProxy":
				socks.host = value;
				break;
			case "SOCKSPort":
				socksPort = parsePort(value);
				break;
			default:
				break;
		}
	}

	return {
		httpProxy: endpointFor(http, httpPort, "http"),
		httpsProxy: endpointFor(https, httpsPort, "https"),
		socksProxy: endpointFor(socks, socksPort, "socks"),
	};
}

function endpointFor(fields: ProxyFields, port: number | null, protocol: string): string | null {
	if (fields.enabled !== true) {
		return null;
	}
	const host = fields.host;
	if (host === null) {
		return null;
	}
	return formatProxyUrl(protocol, host, port);
}

function alreadySet(environment: Readonly<Record<string, string | undefined>>, key: string): boolean {
	return environment[key] !== undefined && environment[key] !== "";
}

/**
 * Derives proxy environment entries without overriding anything the caller already configured.
 *
 * The returned record is meant to be merged into a child process environment. It never contains the surrounding
 * environment, so no unrelated variable or credential can leak into a runner's subprocess.
 */
export function proxyEnvironment(
	environment: Readonly<Record<string, string | undefined>>,
	settings: SystemProxySettings | null,
): Readonly<Record<string, string>> {
	if (settings === null) {
		return {};
	}
	const resolved: Record<string, string> = {};
	const assignments: readonly (readonly [string, string | null])[] = [
		[HTTP_PROXY_KEY, settings.httpProxy],
		[HTTPS_PROXY_KEY, settings.httpsProxy ?? settings.httpProxy],
		[ALL_PROXY_KEY, settings.socksProxy],
	];
	for (const [key, value] of assignments) {
		if (value === null || alreadySet(environment, key)) {
			continue;
		}
		resolved[key] = value;
	}
	return resolved;
}
