"use strict";

// Puzzle delivery for the native app (mobile app, Phase 3).
//
// The web build ships its puzzles inside the .pck and is re-exported for every
// puzzle drop. An app-store build can't be, so the app downloads new puzzles here:
//
//   GET /.netlify/functions/puzzles                       manifest of released puzzles
//   GET /.netlify/functions/puzzles?file=puzzle_291.json  that puzzle's JSON, verbatim
//
// Only puzzles with show_date on or before tomorrow (UTC) exist as far as this
// endpoint is concerned. Tomorrow, because UTC+14 is already a day ahead of UTC,
// and so a device can fetch the next day's puzzle ahead of time and still have it
// offline. A puzzle past that line gets the same 404 as one that doesn't exist.
// The manifest carries no themes; those only appear inside each puzzle file,
// which the game reveals on completion (the same exposure as the web .pck, which
// ships ~30 days of upcoming puzzles).
//
// The data is generated at export time (scripts/emit_puzzle_api_data.js) into
// _data/puzzles.json, which is never committed. netlify.toml 404s /netlify/* so
// the generated file can't be fetched as a static asset.

const MAX_DAYS_AHEAD = 1;
const FILE_RE = /^puzzle_\d{1,6}\.json$/;

let dataOverride = null;
let clock = () => new Date();

function json(statusCode, body, headers = {}) {
	return {
		statusCode,
		headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
		body: JSON.stringify(body),
	};
}

const NO_STORE = { "Cache-Control": "no-store" };

function loadData() {
	if (dataOverride) {
		return dataOverride;
	}
	// A literal path, so the function bundler includes the file.
	return require("./_data/puzzles.json");
}

// Last show_date (YYYY-MM-DD) that may be served at instant `now`.
function availableThrough(now) {
	const day = new Date(
		Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + MAX_DAYS_AHEAD),
	);
	return day.toISOString().slice(0, 10);
}

function isAvailable(entry, through) {
	return Boolean(entry) && typeof entry.show_date === "string" && entry.show_date <= through;
}

function buildManifest(data, through) {
	const byDate = {};
	const byId = {};
	const byFile = {};
	for (const [file, entry] of Object.entries(data.puzzles || {})) {
		if (!isAvailable(entry, through)) {
			continue;
		}
		byDate[entry.show_date] = file;
		if (entry.id) {
			byId[entry.id] = file;
		}
		byFile[file] = {
			id: entry.id,
			show_date: entry.show_date,
			editor: entry.editor,
			submitted_by: entry.submitted_by,
			sha256: entry.sha256,
		};
	}
	return {
		ok: true,
		available_through: through,
		generated_on: data.generated_on || "",
		by_date: byDate,
		by_id: byId,
		by_file: byFile,
	};
}

exports.handler = async (event) => {
	if (event.httpMethod !== "GET") {
		return json(405, { ok: false, error: "Method Not Allowed" }, { Allow: "GET" });
	}

	let data;
	try {
		data = loadData();
	} catch (err) {
		console.error("puzzle data not deployed", err);
		return json(503, { ok: false, error: "Puzzle data unavailable" }, NO_STORE);
	}

	const through = availableThrough(clock());
	const params = event.queryStringParameters || {};

	if (params.file === undefined) {
		return json(200, buildManifest(data, through), { "Cache-Control": "public, max-age=300" });
	}

	const file = String(params.file);
	if (!FILE_RE.test(file)) {
		return json(400, { ok: false, error: "Invalid file" }, NO_STORE);
	}
	const entry = (data.puzzles || {})[file];
	if (!isAvailable(entry, through)) {
		return json(404, { ok: false, error: "Not found" }, NO_STORE);
	}
	return {
		statusCode: 200,
		headers: {
			"Content-Type": "application/json; charset=utf-8",
			"Cache-Control": "public, max-age=3600",
			"X-Content-SHA256": entry.sha256,
		},
		body: entry.body,
	};
};

// Test seams, same pattern as setPoolForTests in _lib/db.js.
exports.availableThrough = availableThrough;
exports.buildManifest = buildManifest;
exports.setDataForTests = (data) => {
	dataOverride = data;
};
exports.setClockForTests = (fn) => {
	clock = fn;
};
exports.resetForTests = () => {
	dataOverride = null;
	clock = () => new Date();
};
