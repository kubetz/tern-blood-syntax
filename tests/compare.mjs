// Checks that Blood.sublime-syntax gives the same scopes as the TextMate grammar it was converted from,
// on edge.blood and on every .blood file of the Blood commit named in the README. The original runs in
// VS Code's TextMate engine, ours in syntect, the parser Tern uses. Exits 1 on any difference that the
// grammar's header does not list.
//
//   npm ci --prefix tests && node tests/compare.mjs [BLOOD_CHECKOUT]
//
// Needs cargo. Without BLOOD_CHECKOUT it downloads the commit to a temporary folder.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import onig from "vscode-oniguruma";
import textmate from "vscode-textmate";

const tests = path.dirname(fileURLToPath(import.meta.url));
const repo = path.dirname(tests);
const GRAMMAR = "editors/textmate/blood.tmLanguage.json";
const MAX_REPORTED = 10;

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "blood-syntax-"));
process.on("exit", () => fs.rmSync(temp, { recursive: true, force: true }));

function download() {
	const readme = fs.readFileSync(path.join(repo, "README.md"), "utf8");
	const commit = readme.match(/^Converted from commit `([0-9a-f]{40})`/m)?.[1];
	if (!commit) throw new Error("README.md names no source commit");
	console.log(`downloading anomalyco/blood at ${commit}`);
	const archive = path.join(temp, "blood.tar.gz");
	const url = `https://codeload.github.com/anomalyco/blood/tar.gz/${commit}`;
	execFileSync("curl", ["-fsSL", "--retry", "3", "-o", archive, url]);
	const out = path.join(temp, "blood");
	fs.mkdirSync(out);
	execFileSync("tar", ["-xzf", archive, "--strip-components", "1", "-C", out]);
	return out;
}

const blood = process.argv[2] ? path.resolve(process.argv[2]) : download();
const corpus = fs
	.readdirSync(blood, { recursive: true, withFileTypes: true })
	.filter(entry => entry.isFile() && entry.name.endsWith(".blood"))
	.map(entry => path.join(entry.parentPath, entry.name))
	.sort();
if (corpus.length === 0) throw new Error(`no .blood files in ${blood}`);
const files = [path.join(tests, "edge.blood"), ...corpus];

// The two differences the header lists: code in a string's `${...}` drops the string scope, and
// attribute names carry an extra scope for their color.
const normalized = new Map();
function normalize(scopes) {
	let result = normalized.get(scopes);
	if (result === undefined) {
		result = scopes
			.split(" ")
			.filter((scope, i, all) => scope !== "variable.annotation.blood"
				&& !(scope.startsWith("string.") && all[i + 1] === "meta.embedded.line.blood"))
			.join(" ");
		normalized.set(scopes, result);
	}
	return result;
}

// Joins [start, end, scopes] runs that are equal once normalized.
function join(runs) {
	const out = [];
	for (const [start, end, scopes] of runs) {
		const key = normalize(scopes);
		const last = out.at(-1);
		if (last && last[2] === key && last[1] === start) last[1] = end;
		else out.push([start, end, key]);
	}
	return out.map(run => run.join(":")).join("|");
}

const wasm = fs.readFileSync(path.join(tests, "node_modules/vscode-oniguruma/release/onig.wasm"));
await onig.loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));
const registry = new textmate.Registry({
	onigLib: Promise.resolve({
		createOnigScanner: patterns => new onig.OnigScanner(patterns),
		createOnigString: text => new onig.OnigString(text),
	}),
	loadGrammar: async () => textmate.parseRawGrammar(fs.readFileSync(path.join(blood, GRAMMAR), "utf8"), "blood.json"),
});
const original = await registry.loadGrammar("source.blood");

function linesOf(file) {
	const lines = fs.readFileSync(file, "utf8").split("\n");
	if (lines.at(-1) === "") lines.pop();
	return lines;
}

function* originalLines(lines) {
	let state = textmate.INITIAL;
	for (const line of lines) {
		const { tokens, ruleStack } = original.tokenizeLine(line, state);
		state = ruleStack;
		const ascii = /^[\x00-\x7f]*$/.test(line);
		const at = ascii ? i => i : i => Buffer.byteLength(line.slice(0, i));
		yield join(tokens
			.map(token => [at(token.startIndex), at(Math.min(token.endIndex, line.length)), token.scopes.join(" ")])
			.filter(([start, end]) => end > start));
	}
}

execFileSync("cargo", ["build", "--quiet", "--release", "--locked", "--manifest-path", path.join(tests, "tokenize/Cargo.toml")], { stdio: "inherit" });
const ours = spawn(path.join(tests, "tokenize/target/release/tokenize"), [path.join(repo, "Blood.sublime-syntax")], { stdio: ["pipe", "pipe", "inherit"] });
const exited = new Promise(resolve => ours.on("close", resolve));
ours.stdin.on("error", () => {}); // reported by its exit status
ours.stdin.end(files.join("\n"));
const output = readline.createInterface({ input: ours.stdout })[Symbol.asyncIterator]();

let lineCount = 0;
let different = 0;
for (const file of files) {
	const lines = linesOf(file);
	let number = 0;
	for (const expected of originalLines(lines)) {
		number++;
		lineCount++;
		const { value, done } = await output.next();
		if (done) throw new Error(`the tokenizer stopped at ${file}:${number} (exit status ${await exited})`);
		const actual = join(value === "" ? [] : value.split("|").map(run => {
			const [start, end, scopes] = run.split(":");
			return [+start, +end, scopes];
		}));
		if (actual === expected) continue;
		if (++different > MAX_REPORTED) continue;
		console.log(`${path.relative(blood, file)}:${number}: ${lines[number - 1].trim().slice(0, 100)}`);
		console.log(`  original ${expected}\n  ours     ${actual}`);
	}
}
if (!(await output.next()).done) throw new Error("the tokenizer printed more lines than the files have");
const status = await exited;
if (status !== 0) throw new Error(`the tokenizer failed with exit status ${status}`);
console.log(`${files.length} files, ${lineCount} lines, ${different} different`);
process.exitCode = different === 0 ? 0 : 1;
