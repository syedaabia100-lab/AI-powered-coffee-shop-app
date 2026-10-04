/*
  Clean raw product list text and seed Firestore.

  Steps:
    1) Reads raw text from data/rawProducts.txt (paste your item list there)
    2) Cleans into strict JSON (array of objects with double quotes, no comments)
    3) Fixes malformed image URLs (e.g., '??' -> '?', '?q?w=' -> '?w=')
    4) Writes cleaned JSON to data/products.json
    5) Invokes scripts/seedProducts.js to upsert into Firestore

  Usage:
    npm run seed:from-raw
*/

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const RAW_PATH = path.resolve(__dirname, '..', 'data', 'rawProducts.txt');
const OUT_PATH = path.resolve(__dirname, '..', 'data', 'products.json');

function readRaw() {
  if (!fs.existsSync(RAW_PATH)) {
    throw new Error(`Missing raw input file at ${RAW_PATH}`);
  }
  return fs.readFileSync(RAW_PATH, 'utf8');
}

function stripComments(str) {
  // Remove // line comments
  let s = str.replace(/(^|\s)\/\/.*$/gm, '$1');
  // Remove /* block comments */
  s = s.replace(/\/\*[\s\S]*?\*\//g, '');
  return s;
}

function quoteUnquotedKeys(str) {
  // Quote keys like: id: 1 -> "id": 1
  return str.replace(/(?<=\{|,)\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/g, ' "$1": ');
}

function fixTrailingCommas(str) {
  // Remove trailing commas before } or ]
  return str.replace(/,\s*(\}|\])/g, '$1');
}

function normalizeQuotes(str) {
  // Replace single-quoted JSON-like values/keys with double quotes
  // Cautious replacement: only replace single quotes that wrap a token (key or value)
  // 'foo': 'bar' -> "foo": "bar"
  let s = str.replace(/'([^'\\]*)'\s*:/g, '"$1":');
  s = s.replace(/:\s*'([^'\\]*)'/g, ': "$1"');
  return s;
}

function wrapArrayIfNeeded(str) {
  const trimmed = str.trim();
  if (trimmed.startsWith('[')) return str;
  // Ensure it's comma-separated items: wrap with []
  return `[\n${str}\n]`;
}

function fixMalformedUrls(objArray) {
  for (const o of objArray) {
    if (o && typeof o.image === 'string') {
      let u = o.image;
      u = u.replace(/\?\?/g, '?');
      u = u.replace(/\?q\?w=/g, '?w=');
      // Collapse repeated & or ? if any accidental doubles happened
      u = u.replace(/&&+/g, '&').replace(/\?&/g, '?');
      o.image = u;
    }
  }
  return objArray;
}

function coerceTypes(objArray) {
  return objArray.map((p, idx) => ({
    id: p.id !== undefined && p.id !== null ? String(p.id) : String(idx + 1),
    name: String(p.name || ''),
    type: String(p.type || ''),
    price: Number(p.price || 0),
    rating: Number(p.rating || 0),
    reviews: Number(p.reviews || 0),
    category: String(p.category || ''),
    image: String(p.image || ''),
  }));
}

function cleanToJson(raw) {
  let s = raw;
  s = stripComments(s);
  s = normalizeQuotes(s);
  s = quoteUnquotedKeys(s);
  // First pass cleanup before wrapping
  s = fixTrailingCommas(s);
  s = wrapArrayIfNeeded(s);
  // Second pass cleanup after wrapping to remove a trailing comma before the closing ]
  s = fixTrailingCommas(s);
  // Also remove any trailing comma at end-of-file
  s = s.replace(/,\s*\]$/, ']');
  let arr;
  try {
    arr = JSON.parse(s);
  } catch (e) {
    // Try one more pass: remove stray semicolons then parse again
    const s2 = s.replace(/;\s*\]$/, ']');
    arr = JSON.parse(s2);
  }
  if (!Array.isArray(arr)) throw new Error('Cleaned data is not an array');
  arr = fixMalformedUrls(arr);
  arr = coerceTypes(arr);
  return arr;
}

async function writeProductsJson(arr) {
  const pretty = JSON.stringify(arr, null, 2);
  fs.writeFileSync(OUT_PATH, pretty, 'utf8');
  console.log(`Wrote ${arr.length} products to ${OUT_PATH}`);
}

function runSeeder() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.resolve(__dirname, 'seedProducts.js')], {
      stdio: 'inherit',
      env: process.env,
    });
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`seedProducts.js exited with code ${code}`));
    });
  });
}

(async function main() {
  try {
    const raw = readRaw();
    const arr = cleanToJson(raw);
    await writeProductsJson(arr);
    await runSeeder();
    console.log('Clean + Seed complete.');
  } catch (err) {
    console.error('Clean + Seed failed:', err);
    process.exit(1);
  }
})();
