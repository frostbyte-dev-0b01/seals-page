// Serves pre-compressed .pck and .wasm variants based on the client's
// Accept-Encoding. The build pipeline emits <name>.pck.br, <name>.pck.gz and
// <name>.wasm.br alongside the originals. Netlify compresses .wasm by itself,
// but on the fly at a low setting: our copy is about 1 MB smaller. When no
// variant fits (or the sidecar is missing), we return undefined and let Netlify
// serve the original file.

const ASSET_TYPES = [
	{
		extension: ".pck",
		contentType: "application/octet-stream",
		variants: { br: ".br", gzip: ".gz" },
	},
	// WebAssembly.instantiateStreaming rejects any other content type.
	{ extension: ".wasm", contentType: "application/wasm", variants: { br: ".br" } },
];

export default async function handler(request) {
	const url = new URL(request.url);
	const method = (request.method || "GET").toUpperCase();
	const accept = (request.headers.get("accept-encoding") || "").toLowerCase();
	const userAgent = (request.headers.get("user-agent") || "").toLowerCase();
	const rangeHeader = request.headers.get("range");
	const asset = ASSET_TYPES.find((type) => url.pathname.endsWith(type.extension));

	// Keep the static/original path for requests that need normal file semantics
	// and for Firefox, which has shown startup regressions with the compressed
	// edge-served bundle in production.
	if (
		!asset ||
		method !== "GET" ||
		rangeHeader ||
		userAgent.includes("firefox") ||
		userAgent.includes("fxios")
	) {
		return;
	}

	const encoding = ["br", "gzip"].find((name) => accept.includes(name) && asset.variants[name]);
	if (!encoding) {
		return;
	}

	const compressedUrl = new URL(url.pathname + asset.variants[encoding], url.origin);
	const upstream = await fetch(compressedUrl.toString());

	if (!upstream.ok) {
		return;
	}

	const headers = new Headers();
	headers.set("Content-Type", asset.contentType);
	headers.set("Content-Encoding", encoding);
	headers.set("Vary", "Accept-Encoding");
	headers.set("Cache-Control", "public, max-age=31536000, immutable");

	const contentLength = upstream.headers.get("content-length");
	if (contentLength) {
		headers.set("Content-Length", contentLength);
	}

	return new Response(upstream.body, {
		status: 200,
		headers,
	});
}

export const config = {
	path: ["/index-*.pck", "/index-*.wasm"],
};
