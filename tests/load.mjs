// Loads the app's browser scripts into one Node VM context, the way <script> tags share
// globals on the page, so the pure model code can be tested without a browser.
// Run all tests from the repo root with:  npm test   (or: node --test "tests/*.test.mjs")
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// In-memory stand-in for the browser's localStorage
function memoryStorage() {
    const data = new Map();
    return {
        getItem: k => (data.has(k) ? data.get(k) : null),
        setItem: (k, v) => data.set(k, String(v)),
        removeItem: k => data.delete(k),
        clear: () => data.clear(),
    };
}

// fetch() for relative paths reads the file from the repo instead of a server
async function fileFetch(url) {
    try {
        const bytes = readFileSync(join(ROOT, String(url)));
        const text = bytes.toString('utf8');
        return {
            ok: true, status: 200,
            json: async () => JSON.parse(text),
            text: async () => text,
            arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
        };
    } catch (e) {
        return { ok: false, status: 404, json: async () => { throw e; }, text: async () => '', arrayBuffer: async () => { throw e; } };
    }
}

/** Load js/<name>.js files in order; returns the context, whose globals are the modules. */
export function load(...names) {
    const context = vm.createContext({
        console, Intl, Date, Math, JSON, setTimeout, clearTimeout, TextDecoder, URLSearchParams,
        fetch: fileFetch,
        localStorage: memoryStorage(),
    });
    for (const name of names) {
        const file = join(ROOT, 'js', `${name}.js`);
        vm.runInContext(readFileSync(file, 'utf8'), context, { filename: file });
    }
    // Top-level const declarations aren't properties of the context; read them by name.
    // Setting a property replaces that global inside the context (e.g. a stub fetch, which
    // globalThis.fetch would not reach: the scripts see the context's own fetch).
    return new Proxy({}, {
        get: (_, key) => vm.runInContext(String(key), context),
        set: (_, key, value) => { context[key] = value; return true; },
    });
}
