const fs = require("fs");
const path = require("path");

const DB_PATH = path.join(__dirname, "../data/store.json");
const DEFAULT_STORE = {
  users: [],
  jobs: [],
  exchangeOffers: [],
  notifications: [],
  otpRequests: [],
  signupOtpRequests: [],
  messages: [],
  reports: [],
  reviews: []
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function readStore() {
  if (!fs.existsSync(DB_PATH)) {
    writeStore(DEFAULT_STORE);
  }
  const raw = fs.readFileSync(DB_PATH, "utf8");
  return { ...clone(DEFAULT_STORE), ...JSON.parse(raw) };
}

function writeStore(store) {
  fs.writeFileSync(DB_PATH, `${JSON.stringify(store, null, 2)}\n`);
}

function withStore(mutator) {
  const store = readStore();
  const result = mutator(store);
  writeStore(store);
  return result;
}

function makeId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function toTagList(value) {
  const source = Array.isArray(value) ? value : String(value || "").split(",");
  const seen = new Set();
  const tags = [];

  for (const item of source) {
    const clean = String(item).trim().replace(/\s+/g, " ");
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    tags.push(clean);
  }

  return tags.slice(0, 12);
}

function publicUser(user, options = {}) {
  if (!user) return null;
  const copy = clone(user);
  delete copy.password;
  delete copy.passwordHash;
  if (!options.includePrivate) {
    delete copy.email;
    delete copy.phone;
  }
  return copy;
}

module.exports = {
  readStore,
  writeStore,
  withStore,
  makeId,
  toTagList,
  publicUser
};
