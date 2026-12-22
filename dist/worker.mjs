var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// adapter/server.ts
import { realpath as realpath4 } from "node:fs/promises";
import { relative as relative3, resolve as resolve7 } from "node:path";

// server/paths.ts
import { existsSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
function outside(inside) {
  return inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside);
}
function inGitFolder(inside) {
  return inside.split(/[\\/]/).some((name) => name.toLowerCase() === ".git");
}
function hasGitEntry(directory) {
  return existsSync(join(directory, ".git"));
}
function findRoot(cwd) {
  let directory = resolve(cwd);
  while (true) {
    if (hasGitEntry(directory)) return directory;
    const parent = dirname(directory);
    if (parent === directory) return resolve(cwd);
    directory = parent;
  }
}
function paseoStateRoot(home = homedir()) {
  return join(home, ".local", "state", "paseo-progress");
}
function caseFolded(path) {
  return process.platform === "darwin" || process.platform === "win32" ? path.toLowerCase() : path;
}
function isInside(root, path) {
  return !outside(relative(caseFolded(root), caseFolded(path)));
}
var canonicalPaths = /* @__PURE__ */ new Map();
function canonicalForCompare(path) {
  const trimmed = path.replace(/[\\/]+$/, "") || path;
  const cached2 = canonicalPaths.get(trimmed);
  if (cached2 !== void 0) return cached2;
  let resolved = trimmed;
  let real = false;
  try {
    resolved = realpathSync(trimmed);
    real = true;
  } catch {
  }
  const compared = caseFolded(resolved.replace(/[\\/]+$/, "") || resolved);
  if (real) {
    if (canonicalPaths.size >= 512) canonicalPaths.clear();
    canonicalPaths.set(trimmed, compared);
  }
  return compared;
}
function expandHome(target, home = homedir()) {
  return target.replace(/^~(?=$|\/)/, () => home);
}
function rootedPath(root, cwd, target) {
  const canonicalRoot = realpathSync(root);
  const absolute = resolve(cwd, target);
  let lexicalRoot = resolve(cwd);
  while (canonicalForCompare(lexicalRoot) !== caseFolded(canonicalRoot)) {
    const parent = dirname(lexicalRoot);
    if (parent === lexicalRoot) return resolve(realpathSync(cwd), target);
    lexicalRoot = parent;
  }
  const fromRoot = relative(lexicalRoot, absolute);
  return outside(fromRoot) ? resolve(realpathSync(cwd), target) : resolve(canonicalRoot, fromRoot);
}
function dashboardRoot(cwd, dashboard) {
  const target = dashboard?.trim();
  if (!target) return void 0;
  const wanted = resolve(cwd, expandHome(target));
  let real;
  try {
    real = realpathSync(wanted);
  } catch {
    throw new Error(`No dashboard at "${wanted}": that path does not exist. Give the coordinator's worktree path.`);
  }
  if (!statSync(real).isDirectory()) throw new Error(`No dashboard at "${wanted}": it is not a folder. Give the coordinator's worktree path.`);
  const paseo = paseoStateRoot();
  if (isInside(paseo, real)) {
    throw new Error(`Refusing dashboard "${wanted}": it is inside Paseo's state (${paseo}), which this plugin never touches. Give the coordinator's Orca worktree path.`);
  }
  return findRoot(real);
}
function subagentCheckoutOf(cwd) {
  const root = findRoot(cwd);
  const folder = dirname(root);
  return basename(folder) === "worktrees" && basename(dirname(folder)) === ".claude" ? root : void 0;
}
function progressRoot(cwd, agentCwd) {
  return agentCwd && subagentCheckoutOf(cwd) ? findRoot(agentCwd) : findRoot(cwd);
}

// server/progress-file.ts
import { access, chmod as chmod2, readFile as readFile2, stat as stat2 } from "node:fs/promises";
import { basename as basename2, dirname as dirname3, join as join4 } from "node:path";

// node_modules/zod/v4/core/util.js
var util_exports = {};
__export(util_exports, {
  BIGINT_FORMAT_RANGES: () => BIGINT_FORMAT_RANGES,
  CONSTANT_CATCH: () => CONSTANT_CATCH,
  Class: () => Class,
  NUMBER_FORMAT_RANGES: () => NUMBER_FORMAT_RANGES,
  aborted: () => aborted,
  allowsEval: () => allowsEval,
  assert: () => assert,
  assertEqual: () => assertEqual,
  assertIs: () => assertIs,
  assertNever: () => assertNever,
  assertNotEqual: () => assertNotEqual,
  assignProp: () => assignProp,
  attachSchema: () => attachSchema,
  base64ToUint8Array: () => base64ToUint8Array,
  base64urlToUint8Array: () => base64urlToUint8Array,
  cached: () => cached,
  captureStackTrace: () => captureStackTrace,
  cleanEnum: () => cleanEnum,
  cleanRegex: () => cleanRegex,
  clone: () => clone,
  cloneDef: () => cloneDef,
  codePointLength: () => codePointLength,
  constantCatch: () => constantCatch,
  createTransparentProxy: () => createTransparentProxy,
  defineLazy: () => defineLazy,
  defineLazyInternal: () => defineLazyInternal,
  derived: () => derived,
  esc: () => esc,
  escapeRegex: () => escapeRegex,
  explicitlyAborted: () => explicitlyAborted,
  extend: () => extend,
  finalizeIssue: () => finalizeIssue,
  floatSafeRemainder: () => floatSafeRemainder,
  getElementAtPath: () => getElementAtPath,
  getEnumValues: () => getEnumValues,
  getLengthableOrigin: () => getLengthableOrigin,
  getParsedType: () => getParsedType,
  getSizableOrigin: () => getSizableOrigin,
  hexToUint8Array: () => hexToUint8Array,
  hide: () => hide,
  installLazyProp: () => installLazyProp,
  isObject: () => isObject,
  isPlainObject: () => isPlainObject,
  issue: () => issue,
  joinValues: () => joinValues,
  jsonStringifyReplacer: () => jsonStringifyReplacer,
  members: () => members,
  merge: () => merge,
  mergeDefs: () => mergeDefs,
  normalizeParams: () => normalizeParams,
  nullish: () => nullish,
  numKeys: () => numKeys,
  objectClone: () => objectClone,
  omit: () => omit,
  optionalKeys: () => optionalKeys,
  own: () => own,
  parsedType: () => parsedType,
  partial: () => partial,
  pick: () => pick,
  prefixIssues: () => prefixIssues,
  primitiveTypes: () => primitiveTypes,
  promiseAllObject: () => promiseAllObject,
  propertyKeyTypes: () => propertyKeyTypes,
  randomString: () => randomString,
  rawShape: () => rawShape,
  required: () => required,
  safeExtend: () => safeExtend,
  shallowClone: () => shallowClone,
  sizeCaps: () => sizeCaps,
  slugify: () => slugify,
  stringifyPrimitive: () => stringifyPrimitive,
  toZod: () => toZod,
  uint8ArrayToBase64: () => uint8ArrayToBase64,
  uint8ArrayToBase64url: () => uint8ArrayToBase64url,
  uint8ArrayToHex: () => uint8ArrayToHex,
  unwrapMessage: () => unwrapMessage
});
function assertEqual(val) {
  return val;
}
function assertNotEqual(val) {
  return val;
}
function toZod() {
  return (schema) => schema;
}
function assertIs(_arg) {
}
function assertNever(_x) {
  throw new Error("Unexpected value in exhaustive check");
}
function assert(_) {
}
function getEnumValues(entries) {
  const numericValues = Object.values(entries).filter((v) => typeof v === "number");
  const values = Object.entries(entries).filter(([k, _]) => numericValues.indexOf(+k) === -1).map(([_, v]) => v);
  return values;
}
function joinValues(array2, separator = "|") {
  return array2.map((val) => stringifyPrimitive(val)).join(separator);
}
function jsonStringifyReplacer(_, value) {
  if (typeof value === "bigint")
    return value.toString();
  return value;
}
var Cached = class {
  constructor(getter) {
    this._getter = getter;
    this._value = void 0;
  }
  get value() {
    const getter = this._getter;
    if (getter !== void 0) {
      this._value = getter();
      this._getter = void 0;
    }
    return this._value;
  }
};
function cached(getter) {
  return new Cached(getter);
}
function nullish(input) {
  return input === null || input === void 0;
}
function cleanRegex(source) {
  const start = source.startsWith("^") ? 1 : 0;
  const end = source.endsWith("$") ? source.length - 1 : source.length;
  return source.slice(start, end);
}
function floatSafeRemainder(val, step) {
  const ratio = val / step;
  const roundedRatio = Math.round(ratio);
  const tolerance = 4 * Number.EPSILON * Math.max(Math.abs(ratio), 1);
  if (Math.abs(ratio - roundedRatio) < tolerance)
    return 0;
  return ratio - roundedRatio;
}
var EVALUATING = /* @__PURE__ */ Symbol("evaluating");
function defineLazy(object2, key, getter) {
  let value = void 0;
  Object.defineProperty(object2, key, {
    get() {
      if (value === EVALUATING) {
        return void 0;
      }
      if (value === void 0) {
        value = EVALUATING;
        value = getter();
      }
      return value;
    },
    set(v) {
      Object.defineProperty(object2, key, {
        value: v
        // configurable: true,
      });
    },
    configurable: true
  });
}
function objectClone(obj) {
  return Object.create(Object.getPrototypeOf(obj), Object.getOwnPropertyDescriptors(obj));
}
function assignProp(target, prop, value) {
  Object.defineProperty(target, prop, {
    value,
    writable: true,
    enumerable: true,
    configurable: true
  });
}
function rawShape(def) {
  const desc = Object.getOwnPropertyDescriptor(def, "shape");
  return desc?.get ? desc.get.raw : desc?.value;
}
function sourceShape(schema) {
  return rawShape(schema._zod.def) ?? schema._zod.def.shape;
}
function deferProp(target, key, getter) {
  Object.defineProperty(target, key, {
    get() {
      const value = getter();
      assignProp(this, key, value);
      return value;
    },
    enumerable: true,
    configurable: true
  });
}
function putProp(target, key, value) {
  if (key in target)
    assignProp(target, key, value);
  else
    target[key] = value;
}
function mirrorShape(target, source, keys, wrap) {
  const raw = sourceShape(source);
  for (const key of keys) {
    const desc = Object.getOwnPropertyDescriptor(raw, key);
    if (!desc.enumerable)
      continue;
    if (desc.get) {
      deferProp(target, key, () => {
        const value = source._zod.def.shape[key];
        return wrap ? wrap(value, key) : value;
      });
    } else
      putProp(target, key, wrap ? wrap(desc.value, key) : desc.value);
  }
}
function mirrorProps(target, source) {
  for (const key of Reflect.ownKeys(source)) {
    const desc = Object.getOwnPropertyDescriptor(source, key);
    if (!desc.enumerable)
      continue;
    if (desc.get)
      deferProp(target, key, () => source[key]);
    else
      putProp(target, key, desc.value);
  }
}
function mergeDefs(...defs) {
  const mergedDescriptors = {};
  for (const def of defs) {
    const descriptors = Object.getOwnPropertyDescriptors(def);
    Object.assign(mergedDescriptors, descriptors);
  }
  return Object.defineProperties({}, mergedDescriptors);
}
function cloneDef(schema) {
  return mergeDefs(schema._zod.def);
}
function getElementAtPath(obj, path) {
  if (!path)
    return obj;
  return path.reduce((acc, key) => acc?.[key], obj);
}
function promiseAllObject(promisesObj) {
  const keys = Object.keys(promisesObj);
  const promises = keys.map((key) => promisesObj[key]);
  return Promise.all(promises).then((results) => {
    const resolvedObj = {};
    for (let i = 0; i < keys.length; i++) {
      resolvedObj[keys[i]] = results[i];
    }
    return resolvedObj;
  });
}
function randomString(length = 10) {
  const chars = "abcdefghijklmnopqrstuvwxyz";
  let str = "";
  for (let i = 0; i < length; i++) {
    str += chars[Math.floor(Math.random() * chars.length)];
  }
  return str;
}
function esc(str) {
  return JSON.stringify(str);
}
function slugify(input) {
  return input.toLowerCase().trim().replace(/[^\w\s-]/g, "").replace(/[\s_-]+/g, "-").replace(/^-+|-+$/g, "");
}
var captureStackTrace = "captureStackTrace" in Error ? Error.captureStackTrace : (..._args) => {
};
function isObject(data) {
  return typeof data === "object" && data !== null && !Array.isArray(data);
}
var allowsEval = /* @__PURE__ */ cached(() => {
  if (globalConfig.jitless) {
    return false;
  }
  if (typeof navigator !== "undefined" && navigator?.userAgent?.includes("Cloudflare")) {
    return false;
  }
  try {
    const F = Function;
    new F("");
    return true;
  } catch (_) {
    return false;
  }
});
function isPlainObject(o) {
  if (isObject(o) === false)
    return false;
  const ctor = o.constructor;
  if (ctor === void 0)
    return true;
  if (typeof ctor !== "function")
    return true;
  const prot = ctor.prototype;
  if (isObject(prot) === false)
    return false;
  if (Object.prototype.hasOwnProperty.call(prot, "isPrototypeOf") === false) {
    return false;
  }
  return true;
}
function shallowClone(o) {
  if (isPlainObject(o))
    return { ...o };
  if (Array.isArray(o))
    return [...o];
  if (o instanceof Map)
    return new Map(o);
  if (o instanceof Set)
    return new Set(o);
  return o;
}
function numKeys(data) {
  let keyCount = 0;
  for (const key in data) {
    if (Object.prototype.hasOwnProperty.call(data, key)) {
      keyCount++;
    }
  }
  return keyCount;
}
var getParsedType = (data) => {
  const t = typeof data;
  switch (t) {
    case "undefined":
      return "undefined";
    case "string":
      return "string";
    case "number":
      return Number.isNaN(data) ? "nan" : "number";
    case "boolean":
      return "boolean";
    case "function":
      return "function";
    case "bigint":
      return "bigint";
    case "symbol":
      return "symbol";
    case "object":
      if (Array.isArray(data)) {
        return "array";
      }
      if (data === null) {
        return "null";
      }
      if (data.then && typeof data.then === "function" && data.catch && typeof data.catch === "function") {
        return "promise";
      }
      if (typeof Map !== "undefined" && data instanceof Map) {
        return "map";
      }
      if (typeof Set !== "undefined" && data instanceof Set) {
        return "set";
      }
      if (typeof Date !== "undefined" && data instanceof Date) {
        return "date";
      }
      if (typeof File !== "undefined" && data instanceof File) {
        return "file";
      }
      return "object";
    default:
      throw new Error(`Unknown data type: ${t}`);
  }
};
var propertyKeyTypes = /* @__PURE__ */ new Set(["string", "number", "symbol"]);
var primitiveTypes = /* @__PURE__ */ new Set([
  "string",
  "number",
  "bigint",
  "boolean",
  "symbol",
  "undefined"
]);
function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function clone(inst, def, params) {
  const cl = new inst._zod.constr(def ?? inst._zod.def);
  if (!def || params?.parent)
    cl._zod.parent = inst;
  return cl;
}
function normalizeParams(_params) {
  const params = _params;
  if (!params)
    return {};
  if (typeof params === "string")
    return { error: () => params };
  if (params?.message !== void 0) {
    if (params?.error !== void 0)
      throw new Error("Cannot specify both `message` and `error` params");
    params.error = params.message;
  }
  delete params.message;
  if (typeof params.error === "string")
    return { ...params, error: () => params.error };
  return params;
}
function createTransparentProxy(getter) {
  let target;
  return new Proxy({}, {
    get(_, prop, receiver) {
      target ?? (target = getter());
      return Reflect.get(target, prop, receiver);
    },
    set(_, prop, value, receiver) {
      target ?? (target = getter());
      return Reflect.set(target, prop, value, receiver);
    },
    has(_, prop) {
      target ?? (target = getter());
      return Reflect.has(target, prop);
    },
    deleteProperty(_, prop) {
      target ?? (target = getter());
      return Reflect.deleteProperty(target, prop);
    },
    ownKeys(_) {
      target ?? (target = getter());
      return Reflect.ownKeys(target);
    },
    getOwnPropertyDescriptor(_, prop) {
      target ?? (target = getter());
      return Reflect.getOwnPropertyDescriptor(target, prop);
    },
    defineProperty(_, prop, descriptor) {
      target ?? (target = getter());
      return Reflect.defineProperty(target, prop, descriptor);
    }
  });
}
function stringifyPrimitive(value) {
  if (typeof value === "bigint")
    return value.toString() + "n";
  if (typeof value === "string")
    return `"${value}"`;
  return `${value}`;
}
function optionalKeys(shape) {
  return Object.keys(shape).filter((k) => {
    return shape[k]._zod.optin !== void 0 && shape[k]._zod.optout === "optional";
  });
}
var NUMBER_FORMAT_RANGES = /* @__PURE__ */ (() => ({
  safeint: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
  int32: [-2147483648, 2147483647],
  uint32: [0, 4294967295],
  float32: [-34028234663852886e22, 34028234663852886e22],
  float64: [-Number.MAX_VALUE, Number.MAX_VALUE]
}))();
var BIGINT_FORMAT_RANGES = {
  int64: [/* @__PURE__ */ BigInt("-9223372036854775808"), /* @__PURE__ */ BigInt("9223372036854775807")],
  uint64: [/* @__PURE__ */ BigInt(0), /* @__PURE__ */ BigInt("18446744073709551615")]
};
function pick(schema, mask) {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(".pick() cannot be used on object schemas containing refinements");
  }
  const newShape = {};
  mirrorShape(newShape, schema, maskedKeys(schema, mask));
  return clone(schema, mergeDefs(currDef, { shape: newShape, checks: [] }));
}
function maskedKeys(schema, mask) {
  const raw = sourceShape(schema);
  const keys = [];
  for (const key of Reflect.ownKeys(mask)) {
    if (!Object.getOwnPropertyDescriptor(raw, key)?.enumerable) {
      throw new Error(`Unrecognized key: "${String(key)}"`);
    }
    if (mask[key])
      keys.push(key);
  }
  return keys;
}
function omit(schema, mask) {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(".omit() cannot be used on object schemas containing refinements");
  }
  const omitted = new Set(maskedKeys(schema, mask));
  const newShape = {};
  mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)).filter((key) => !omitted.has(key)));
  return clone(schema, mergeDefs(currDef, { shape: newShape, checks: [] }));
}
function extend(schema, shape) {
  if (!isPlainObject(shape)) {
    throw new Error("Invalid input to extend: expected a plain object");
  }
  const checks = schema._zod.def.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    const existingShape = sourceShape(schema);
    for (const key of Reflect.ownKeys(shape)) {
      if (Object.getOwnPropertyDescriptor(existingShape, key) !== void 0) {
        throw new Error("Cannot overwrite keys on object schemas containing refinements. Use `.safeExtend()` instead.");
      }
    }
  }
  return clone(schema, mergeDefs(schema._zod.def, { shape: extended(schema, shape) }));
}
function extended(schema, shape) {
  const newShape = {};
  mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)));
  mirrorProps(newShape, shape);
  return newShape;
}
function safeExtend(schema, shape) {
  if (!isPlainObject(shape)) {
    throw new Error("Invalid input to safeExtend: expected a plain object");
  }
  return clone(schema, mergeDefs(schema._zod.def, { shape: extended(schema, shape) }));
}
function merge(a, b) {
  if (!b?._zod?.def) {
    throw new Error("Invalid input to merge: expected an object schema. To merge a plain shape, use `.extend()`.");
  }
  if (a._zod.def.checks?.length) {
    throw new Error(".merge() cannot be used on object schemas containing refinements. Use .safeExtend() instead.");
  }
  const newShape = {};
  mirrorShape(newShape, a, Reflect.ownKeys(sourceShape(a)));
  mirrorShape(newShape, b, Reflect.ownKeys(sourceShape(b)));
  const def = mergeDefs(a._zod.def, {
    shape: newShape,
    get catchall() {
      return b._zod.def.catchall;
    },
    checks: b._zod.def.checks ?? []
  });
  return clone(a, def);
}
function partial(Class2, schema, mask, name = "partial") {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(`.${name}() cannot be used on object schemas containing refinements`);
  }
  const selected = mask ? new Set(maskedKeys(schema, mask)) : void 0;
  const newShape = {};
  mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)), Class2 && ((value, key) => selected && !selected.has(key) ? value : new Class2({ type: "optional", innerType: value })));
  return clone(schema, mergeDefs(schema._zod.def, { shape: newShape, checks: [] }));
}
function required(Class2, schema, mask) {
  const selected = mask ? new Set(maskedKeys(schema, mask)) : void 0;
  const newShape = {};
  mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)), (value, key) => (
    // overwrite with non-optional
    selected && !selected.has(key) ? value : new Class2({ type: "nonoptional", innerType: value })
  ));
  return clone(schema, mergeDefs(schema._zod.def, { shape: newShape }));
}
function aborted(x, startIndex = 0) {
  if (x.aborted === true)
    return true;
  for (let i = startIndex; i < x.issues.length; i++) {
    if (x.issues[i]?.continue !== true) {
      return true;
    }
  }
  return false;
}
function explicitlyAborted(x, startIndex = 0) {
  if (x.aborted === true)
    return true;
  for (let i = startIndex; i < x.issues.length; i++) {
    if (x.issues[i]?.continue === false) {
      return true;
    }
  }
  return false;
}
function prefixIssues(path, issues) {
  return issues.map((iss) => {
    var _a3;
    (_a3 = iss).path ?? (_a3.path = []);
    iss.path.unshift(path);
    return iss;
  });
}
function unwrapMessage(message) {
  return typeof message === "string" ? message : message?.message;
}
function sizeCaps(defChecks) {
  const caps = [];
  for (const ch of defChecks ?? []) {
    const d = ch._zod.def;
    if (!/_(length|size)$|_equals$/.test(d.check))
      break;
    const max = d.maximum ?? d.length ?? d.size;
    if (max >= 0)
      caps.push([max, ch]);
  }
  return caps;
}
function attachSchema(issues, start, inst) {
  var _a3;
  for (let i = start; i < issues.length; i++) {
    (_a3 = issues[i]).schema ?? (_a3.schema = inst);
  }
}
function finalizeIssue(iss, ctx, config2) {
  var _a3;
  const traits = iss.inst?._zod?.traits;
  if (traits?.has("$ZodType")) {
    if (traits.has("$ZodCheck"))
      (_a3 = iss).schema ?? (_a3.schema = iss.inst);
    else
      iss.schema = iss.inst;
  }
  const schemaError = iss.schema !== iss.inst ? iss.schema?._zod.def?.error : void 0;
  const message = iss.message ? iss.message : unwrapMessage(iss.inst?._zod.def?.error?.(iss)) ?? unwrapMessage(schemaError?.(iss)) ?? unwrapMessage(ctx?.error?.(iss)) ?? unwrapMessage(config2.customError?.(iss)) ?? unwrapMessage(config2.localeError?.(iss)) ?? "Invalid input";
  const full = {};
  for (const k of Object.keys(iss)) {
    if (k === "inst" || k === "schema" || k === "continue" || k === "input" || k === "__proto__")
      continue;
    full[k] = iss[k];
  }
  full.path ?? (full.path = []);
  full.message = message;
  if (ctx?.reportInput) {
    full.input = iss.input;
  }
  return full;
}
function getSizableOrigin(input) {
  if (input instanceof Set)
    return "set";
  if (input instanceof Map)
    return "map";
  if (input instanceof File)
    return "file";
  return "unknown";
}
var highSurrogate = /[\uD800-\uDBFF]/;
function codePointLength(str) {
  const units = str.length;
  if (!highSurrogate.test(str))
    return units;
  let count = units;
  for (let i = 0; i < units - 1; i++) {
    if ((str.charCodeAt(i) & 64512) === 55296 && (str.charCodeAt(i + 1) & 64512) === 56320) {
      count--;
      i++;
    }
  }
  return count;
}
function getLengthableOrigin(input) {
  if (Array.isArray(input))
    return "array";
  if (typeof input === "string")
    return "string";
  return "unknown";
}
function parsedType(data) {
  const t = typeof data;
  switch (t) {
    case "number": {
      return Number.isNaN(data) ? "nan" : "number";
    }
    case "object": {
      if (data === null) {
        return "null";
      }
      if (Array.isArray(data)) {
        return "array";
      }
      const obj = data;
      if (obj && Object.getPrototypeOf(obj) !== Object.prototype && "constructor" in obj && obj.constructor) {
        return obj.constructor.name;
      }
    }
  }
  return t;
}
function issue(...args) {
  const [iss, input, inst] = args;
  if (typeof iss === "string") {
    return {
      message: iss,
      code: "custom",
      input,
      inst
    };
  }
  return { ...iss };
}
function cleanEnum(obj) {
  return Object.entries(obj).filter(([k, _]) => {
    return Number.isNaN(Number.parseInt(k, 10));
  }).map((el) => el[1]);
}
function base64ToUint8Array(base642) {
  const binaryString = atob(base642);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}
function uint8ArrayToBase64(bytes) {
  let binaryString = "";
  for (let i = 0; i < bytes.length; i++) {
    binaryString += String.fromCharCode(bytes[i]);
  }
  return btoa(binaryString);
}
function base64urlToUint8Array(base64url2) {
  const base642 = base64url2.replace(/-/g, "+").replace(/_/g, "/");
  const padding = "=".repeat((4 - base642.length % 4) % 4);
  return base64ToUint8Array(base642 + padding);
}
function uint8ArrayToBase64url(bytes) {
  return uint8ArrayToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}
function hexToUint8Array(hex) {
  const cleanHex = hex.replace(/^0x/, "");
  if (cleanHex.length % 2 !== 0) {
    throw new Error("Invalid hex string length");
  }
  const bytes = new Uint8Array(cleanHex.length / 2);
  for (let i = 0; i < cleanHex.length; i += 2) {
    bytes[i / 2] = Number.parseInt(cleanHex.slice(i, i + 2), 16);
  }
  return bytes;
}
function uint8ArrayToHex(bytes) {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}
var Class = class {
  constructor(..._args) {
  }
};
function members(proto, table) {
  for (const key in table) {
    const desc = Object.getOwnPropertyDescriptor(table, key);
    if (desc.get)
      Object.defineProperty(proto, key, { ...desc, enumerable: false });
    else
      defineBound(proto, key, desc.value);
  }
}
function own(inst, key, value, enumerable = true) {
  Object.defineProperty(inst, key, { configurable: true, writable: true, enumerable, value });
  return value;
}
function hide(inst, key, value) {
  return own(inst, key, value, false);
}
// @__NO_SIDE_EFFECTS__
function derived(computes, table) {
  for (const key in computes) {
    const compute = computes[key];
    Object.defineProperty(table, key, {
      configurable: true,
      enumerable: true,
      get() {
        return own(this, key, compute(this));
      },
      set(value) {
        own(this, key, value);
      }
    });
  }
  return table;
}
function defineBound(proto, key, fn) {
  Object.defineProperty(proto, key, {
    configurable: true,
    get() {
      return this == null ? fn : own(this, key, fn.bind(this));
    },
    set(value) {
      own(this, key, value);
    }
  });
}
function claim(inst, sentinel) {
  const proto = Object.getPrototypeOf(inst);
  return sentinel in proto ? void 0 : proto;
}
var installing;
var broke = false;
var breaker = {
  configurable: true,
  get() {
    broke = true;
    return void 0;
  }
};
function defineLazyInternal(inst, key, compute) {
  const proto = Object.getPrototypeOf(inst._zod);
  if (key in proto && installing !== inst._zod) {
    installing = void 0;
    return;
  }
  installing = inst._zod;
  Object.defineProperty(proto, key, {
    configurable: true,
    get() {
      Object.defineProperty(this, key, breaker);
      const outer = broke;
      broke = false;
      try {
        const value = compute(this);
        if (broke)
          delete this[key];
        else
          Object.defineProperty(this, key, { configurable: true, writable: true, value });
        broke = broke || outer;
        return value;
      } catch (err) {
        delete this[key];
        broke = broke || outer;
        throw err;
      }
    },
    set(value) {
      Object.defineProperty(this, key, { configurable: true, writable: true, value });
    }
  });
}
function installLazyProp(inst, key, make, enumerable) {
  const proto = claim(inst, key);
  if (!proto)
    return;
  Object.defineProperty(proto, key, {
    configurable: true,
    get() {
      const desc = { configurable: true, writable: true, enumerable, value: void 0 };
      Object.defineProperty(this, key, desc);
      desc.value = make(this);
      Object.defineProperty(this, key, desc);
      return desc.value;
    },
    set(value) {
      Object.defineProperty(this, key, { configurable: true, writable: true, enumerable, value });
    }
  });
}
var CONSTANT_CATCH = "~constantCatch";
function constantCatch(value) {
  const fn = () => value;
  fn[CONSTANT_CATCH] = true;
  return fn;
}

// node_modules/zod/v4/core/core.js
var _a;
var _zodDesc = { value: void 0, enumerable: false };
var _E = "captureStackTrace" in Error ? Error : null;
function newError(Definition) {
  const E = _E;
  if (E) {
    const saved = E.stackTraceLimit;
    if (typeof saved === "number") {
      try {
        E.stackTraceLimit = 0;
      } catch {
        _E = null;
        return new Definition();
      }
      try {
        return new Definition();
      } finally {
        E.stackTraceLimit = saved;
      }
    }
  }
  return new Definition();
}
// @__NO_SIDE_EFFECTS__
function $constructor(name, initializer3, proto, params) {
  const zodProto = {};
  function Internals(def) {
    this.def = def;
    this.constr = _;
    this.traits = /* @__PURE__ */ new Set();
  }
  Internals.prototype = zodProto;
  const protoMembers = proto;
  const initialized = protoMembers && /* @__PURE__ */ new WeakSet();
  function init(inst, def) {
    if (!inst._zod) {
      _zodDesc.value = new Internals(def);
      try {
        Object.defineProperty(inst, "_zod", _zodDesc);
      } finally {
        _zodDesc.value = void 0;
      }
    } else if (inst._zod.traits.has(name)) {
      return;
    }
    inst._zod.traits.add(name);
    initializer3(inst, def);
    if (initialized) {
      const own2 = Object.getPrototypeOf(inst);
      const ctorProto = inst._zod.constr.prototype;
      let up = own2;
      while (up && up !== ctorProto)
        up = Object.getPrototypeOf(up);
      const target = up ?? own2;
      if (!initialized.has(target)) {
        initialized.add(target);
        members(target, protoMembers);
      }
    }
    const proto2 = _.prototype;
    for (const k in proto2) {
      if (!Object.prototype.hasOwnProperty.call(proto2, k))
        continue;
      if (!(k in inst)) {
        inst[k] = proto2[k].bind(inst);
      }
    }
  }
  const Parent = params?.Parent ?? Object;
  class Definition extends Parent {
  }
  Object.defineProperty(Definition, "name", { value: name });
  function _(def) {
    const inst = params?.Parent ? newError(Definition) : this;
    init(inst, def);
    const deferred = inst._zod.deferred;
    if (deferred) {
      for (const fn of deferred) {
        fn();
      }
      inst._zod.deferred = void 0;
    }
    const pp = globalThis.__zod_globalConfig?.postProcessor;
    if (pp)
      pp(inst);
    return inst;
  }
  Object.defineProperty(_, "init", { value: init });
  Object.defineProperty(_, Symbol.hasInstance, {
    value: (inst) => {
      if (params?.Parent && inst instanceof params.Parent)
        return true;
      return inst?._zod?.traits?.has(name);
    }
  });
  Object.defineProperty(_, "name", { value: name });
  return _;
}
var $ZodAsyncError = class extends Error {
  constructor() {
    super(`Encountered Promise during synchronous parse. Use .parseAsync() instead.`);
  }
};
var $ZodEncodeError = class extends Error {
  constructor(name) {
    super(`Encountered unidirectional transform during encode: ${name}`);
    this.name = "ZodEncodeError";
  }
};
(_a = globalThis).__zod_globalConfig ?? (_a.__zod_globalConfig = {});
var globalConfig = globalThis.__zod_globalConfig;
function config(newConfig) {
  if (newConfig)
    Object.assign(globalConfig, newConfig);
  return globalConfig;
}

// node_modules/zod/v4/core/errors.js
function _getMessage() {
  const internals = this._zod;
  internals.message ?? (internals.message = JSON.stringify(internals.def, jsonStringifyReplacer, 2));
  return internals.message;
}
function _setMessage(value) {
  this._zod.message = value;
}
var _messageDesc = {
  get: _getMessage,
  set: _setMessage,
  enumerable: true,
  configurable: true
};
var _issuesDesc = { value: void 0, enumerable: false };
var _installedToString = /* @__PURE__ */ new WeakSet([Object.prototype, Error.prototype]);
var initializer = (inst, def) => {
  inst.name = "$ZodError";
  _issuesDesc.value = def;
  Object.defineProperty(inst, "issues", _issuesDesc);
  _issuesDesc.value = void 0;
  Object.defineProperty(inst, "message", _messageDesc);
  const proto = Object.getPrototypeOf(inst);
  if (!_installedToString.has(proto)) {
    _installedToString.add(proto);
    Object.defineProperty(proto, "toString", {
      configurable: true,
      enumerable: false,
      get() {
        const value = () => this.message;
        Object.defineProperty(this, "toString", { value, configurable: true, writable: true });
        return value;
      },
      set(value) {
        Object.defineProperty(this, "toString", { value, configurable: true, writable: true });
      }
    });
  }
};
var $ZodError = $constructor("$ZodError", initializer);
var $ZodRealError = $constructor("$ZodError", initializer, void 0, {
  Parent: Error
});
function node(obj, key, make) {
  if (!Object.prototype.hasOwnProperty.call(obj, key)) {
    if (key === "__proto__") {
      Object.defineProperty(obj, key, { value: make(), writable: true, enumerable: true, configurable: true });
    } else {
      obj[key] = make();
    }
  }
  return obj[key];
}
function flattenError(error2, mapper = (issue2) => issue2.message) {
  const fieldErrors = {};
  const formErrors = [];
  for (const sub of error2.issues) {
    if (sub.path.length > 0) {
      node(fieldErrors, sub.path[0], () => []).push(mapper(sub));
    } else {
      formErrors.push(mapper(sub));
    }
  }
  return { formErrors, fieldErrors };
}
function formatError(error2, mapper = (issue2) => issue2.message) {
  const fieldErrors = { _errors: [] };
  const processError = (error3, path = []) => {
    for (const issue2 of error3.issues) {
      if (issue2.code === "invalid_union" && issue2.errors.length) {
        issue2.errors.map((issues) => processError({ issues }, [...path, ...issue2.path]));
      } else if (issue2.code === "invalid_key") {
        processError({ issues: issue2.issues }, [...path, ...issue2.path]);
      } else if (issue2.code === "invalid_element") {
        processError({ issues: issue2.issues }, [...path, ...issue2.path]);
      } else {
        const fullpath = [...path, ...issue2.path];
        if (fullpath.length === 0) {
          fieldErrors._errors.push(mapper(issue2));
        } else {
          let curr = fieldErrors;
          let i = 0;
          while (i < fullpath.length) {
            const el = fullpath[i];
            const terminal = i === fullpath.length - 1;
            if (el === "_errors") {
              if (terminal)
                curr._errors.push(mapper(issue2));
              i++;
              continue;
            }
            if (!Object.prototype.hasOwnProperty.call(curr, el)) {
              Object.defineProperty(curr, el, {
                value: { _errors: [] },
                enumerable: true,
                writable: true,
                configurable: true
              });
            }
            const node2 = curr[el];
            if (terminal) {
              node2._errors.push(mapper(issue2));
            }
            curr = node2;
            i++;
          }
        }
      }
    }
  };
  processError(error2);
  return fieldErrors;
}

// node_modules/zod/v4/core/parse.js
function finalizeParams(callee, params) {
  return { callee: params?.callee ?? callee, Err: params?.Err };
}
var _parse = (_Err) => {
  const fn = (schema, value, _ctx, _params) => {
    const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
    const result = schema._zod.run({ value, issues: [] }, ctx);
    if (result instanceof Promise) {
      throw new $ZodAsyncError();
    }
    if (result.issues.length) {
      const e = new (_params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
      captureStackTrace(e, _params?.callee ?? fn);
      throw e;
    }
    return result.value;
  };
  return fn;
};
var _parseAsync = (_Err) => {
  const fn = async (schema, value, _ctx, params) => {
    const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
    let result = schema._zod.run({ value, issues: [] }, ctx);
    if (result instanceof Promise)
      result = await result;
    if (result.issues.length) {
      const e = new (params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
      captureStackTrace(e, params?.callee ?? fn);
      throw e;
    }
    return result.value;
  };
  return fn;
};
var _safeParse = (_Err) => (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
  const result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise) {
    throw new $ZodAsyncError();
  }
  return result.issues.length ? failure(_Err, result.issues, ctx) : { success: true, data: result.value };
};
function failure(Err, issues, ctx) {
  let error2;
  return {
    success: false,
    get error() {
      if (!error2) {
        error2 = new Err(issues.map((iss) => finalizeIssue(iss, ctx, config())));
        issues = void 0;
        ctx = void 0;
      }
      return error2;
    },
    set error(e) {
      error2 = e;
      issues = void 0;
      ctx = void 0;
    }
  };
}
var _safeParseAsync = (_Err) => async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
  let result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise)
    result = await result;
  return result.issues.length ? failure(_Err, result.issues, ctx) : { success: true, data: result.value };
};
var COMPILE_INVALID = /* @__PURE__ */ Symbol.for("zod.compile.invalid");
var COMPILE_FALLBACK = /* @__PURE__ */ Symbol.for("zod.compile.fallback");
var validate = ((schema, value, _ctx) => {
  const validator = schema._zod.bag.validator;
  if (validator !== void 0) {
    if (validator(value) !== COMPILE_INVALID)
      return true;
    if (validator.definite === true && _ctx === void 0)
      return false;
  }
  return validateFallback(schema, value, _ctx);
});
function validateFallback(schema, value, _ctx) {
  const ctx = _ctx ? { ..._ctx, async: false, abortEarly: true } : { async: false, abortEarly: true };
  const fallbackRun = schema._zod.bag.fallbackRun;
  let result;
  if (fallbackRun) {
    ctx[COMPILE_FALLBACK] = true;
    result = fallbackRun({ value, issues: [] }, ctx);
  } else {
    result = schema._zod.run({ value, issues: [] }, ctx);
  }
  if (result instanceof Promise) {
    throw new $ZodAsyncError();
  }
  return result.issues.length === 0;
}
var validateAsync = async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: true, abortEarly: true } : { async: true, abortEarly: true };
  let result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise)
    result = await result;
  return result.issues.length === 0;
};
var _encode = (_Err) => {
  const parse2 = _parse(_Err);
  const fn = (schema, value, _ctx, _params) => {
    const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
    return parse2(schema, value, ctx, finalizeParams(fn, _params));
  };
  return fn;
};
var _decode = (_Err) => {
  const parse2 = _parse(_Err);
  const fn = (schema, value, _ctx, _params) => {
    return parse2(schema, value, _ctx, finalizeParams(fn, _params));
  };
  return fn;
};
var _encodeAsync = (_Err) => {
  const parseAsync2 = _parseAsync(_Err);
  const fn = async (schema, value, _ctx, _params) => {
    const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
    return await parseAsync2(schema, value, ctx, finalizeParams(fn, _params));
  };
  return fn;
};
var _decodeAsync = (_Err) => {
  const parseAsync2 = _parseAsync(_Err);
  const fn = async (schema, value, _ctx, _params) => {
    return await parseAsync2(schema, value, _ctx, finalizeParams(fn, _params));
  };
  return fn;
};
var _safeEncode = (_Err) => (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
  return _safeParse(_Err)(schema, value, ctx);
};
var _safeDecode = (_Err) => (schema, value, _ctx) => {
  return _safeParse(_Err)(schema, value, _ctx);
};
var _safeEncodeAsync = (_Err) => async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
  return _safeParseAsync(_Err)(schema, value, ctx);
};
var _safeDecodeAsync = (_Err) => async (schema, value, _ctx) => {
  return _safeParseAsync(_Err)(schema, value, _ctx);
};

// node_modules/zod/v4/core/regexes.js
var cuid = /^[cC][0-9a-z]{6,}$/;
var cuid2 = /^[0-9a-z]+$/;
var ulid = /^[0-7][0-9A-HJKMNP-TV-Za-hjkmnp-tv-z]{25}$/;
var xid = /^[0-9a-vA-V]{20}$/;
var ksuid = /^[A-Za-z0-9]{27}$/;
var nanoid = /^[a-zA-Z0-9_-]{21}$/;
function nanoidOfLength(length) {
  return new RegExp(`^[a-zA-Z0-9_-]{${length}}$`);
}
var duration = /^P(?:(\d+W)|(?!.*W)(?=\d|T\d)(\d+Y)?(\d+M)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+([.,]\d+)?S)?)?)$/;
var guid = /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/;
var uuid = (version2) => {
  if (!version2)
    return /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/;
  return new RegExp(`^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-${version2}[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12})$`);
};
var email = /^(?:[A-Za-z0-9_'+\-]+\.)*[A-Za-z0-9_'+\-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/;
var _emoji = `^(?=[\\s\\S]*[\\p{Extended_Pictographic}\\p{Regional_Indicator}\\u20E3])[\\p{Extended_Pictographic}\\p{Emoji_Component}]+$`;
function emoji() {
  return new RegExp(_emoji, "u");
}
var ipv4 = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])$/;
var ipv6 = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:))$/;
var cidrv4 = /^((25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\/([0-9]|[1-2][0-9]|3[0-2])$/;
var cidrv6 = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:))\/(12[0-8]|1[01][0-9]|[1-9]?[0-9])$/;
var base64 = /^$|^(?:[0-9a-zA-Z+/]{4})*(?:(?:[0-9a-zA-Z+/]{2}==)|(?:[0-9a-zA-Z+/]{3}=))?$/;
var base64url = /^(?:[A-Za-z0-9_-]{4})*(?:[A-Za-z0-9_-]{2,3})?$/;
var httpProtocol = /^https?$/;
var e164 = /^\+[1-9]\d{6,14}$/;
var dateSource = `(?:(?:\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)|(?:02)-(?:0[1-9]|1\\d|2[0-8])))`;
function anchor(source) {
  return new RegExp(`^${source}$`);
}
var date = /* @__PURE__ */ anchor(dateSource);
function timeSource(args) {
  const hhmm = `(?:[01]\\d|2[0-3]):[0-5]\\d`;
  const regex = typeof args.precision === "number" ? args.precision === -1 ? `${hhmm}` : args.precision === 0 ? `${hhmm}:[0-5]\\d` : `${hhmm}:[0-5]\\d\\.\\d{${args.precision}}` : args.seconds ? `${hhmm}:[0-5]\\d(?:\\.\\d+)?` : `${hhmm}(?::[0-5]\\d(?:\\.\\d+)?)?`;
  return regex;
}
function time(args) {
  return new RegExp(`^${timeSource(args)}$`);
}
function datetime(args) {
  const opts = ["Z"];
  if (args.offset)
    opts.push(`([+-](?:[01]\\d|2[0-3]):[0-5]\\d)`);
  const qualified = `${timeSource({ precision: args.precision, seconds: true })}(?:${opts.join("|")})`;
  const timeRegex = args.local ? `${qualified}|${timeSource({ precision: args.precision })}` : qualified;
  return new RegExp(`^${dateSource}T(?:${timeRegex})$`);
}
var anyString = /^[\s\S]{0,}$/;
var number = /^-?\d+(?:\.\d+)?$/;
var boolean = /^(?:true|false)$/i;
var lowercase = /^[^A-Z]*$/;
var uppercase = /^[^a-z]*$/;

// node_modules/zod/v4/core/checks.js
var $ZodCheck = /* @__PURE__ */ $constructor("$ZodCheck", (inst, def) => {
  var _a3;
  inst._zod ?? (inst._zod = {});
  inst._zod.def = def;
  (_a3 = inst._zod).onattach ?? (_a3.onattach = []);
});
var _whenHasLength = (payload) => {
  const val = payload.value;
  return !nullish(val) && val.length !== void 0;
};
var numericOriginMap = {
  number: "number",
  bigint: "bigint",
  object: "date"
};
var $ZodCheckLessThan = /* @__PURE__ */ $constructor("$ZodCheckLessThan", (inst, def) => {
  $ZodCheck.init(inst, def);
  const origin = numericOriginMap[typeof def.value];
  inst._zod.check = (payload) => {
    if (def.inclusive ? payload.value <= def.value : payload.value < def.value) {
      return;
    }
    payload.issues.push({
      origin: numericOriginMap[typeof payload.value] ?? origin,
      code: "too_big",
      maximum: typeof def.value === "object" ? def.value.getTime() : def.value,
      input: payload.value,
      inclusive: def.inclusive,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckGreaterThan = /* @__PURE__ */ $constructor("$ZodCheckGreaterThan", (inst, def) => {
  $ZodCheck.init(inst, def);
  const origin = numericOriginMap[typeof def.value];
  inst._zod.check = (payload) => {
    if (def.inclusive ? payload.value >= def.value : payload.value > def.value) {
      return;
    }
    payload.issues.push({
      origin: numericOriginMap[typeof payload.value] ?? origin,
      code: "too_small",
      minimum: typeof def.value === "object" ? def.value.getTime() : def.value,
      input: payload.value,
      inclusive: def.inclusive,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckMultipleOf = /* @__PURE__ */ $constructor("$ZodCheckMultipleOf", (inst, def) => {
  $ZodCheck.init(inst, def);
  inst._zod.check = (payload) => {
    if (typeof payload.value !== typeof def.value)
      throw new Error("Cannot mix number and bigint in multiple_of check.");
    const isMultiple = typeof payload.value === "bigint" ? (
      // `value % 0n` throws, and nothing is a multiple of zero — the number branch already fails this way via NaN
      def.value !== BigInt(0) && payload.value % def.value === BigInt(0)
    ) : floatSafeRemainder(payload.value, def.value) === 0;
    if (isMultiple)
      return;
    payload.issues.push({
      origin: typeof payload.value,
      code: "not_multiple_of",
      divisor: def.value,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckNumberFormat = /* @__PURE__ */ $constructor("$ZodCheckNumberFormat", (inst, def) => {
  $ZodCheck.init(inst, def);
  def.format = def.format || "float64";
  const isInt = def.format?.includes("int");
  const origin = isInt ? "int" : "number";
  const [minimum, maximum] = NUMBER_FORMAT_RANGES[def.format];
  inst._zod.check = (payload) => {
    const input = payload.value;
    if (isInt) {
      if (!Number.isInteger(input)) {
        payload.issues.push({
          expected: origin,
          format: def.format,
          code: "invalid_type",
          continue: false,
          input,
          inst
        });
        return;
      }
      if (!Number.isSafeInteger(input)) {
        if (input > 0) {
          payload.issues.push({
            input,
            code: "too_big",
            maximum: Number.MAX_SAFE_INTEGER,
            note: "Integers must be within the safe integer range.",
            inst,
            origin,
            inclusive: true,
            continue: !def.abort
          });
        } else {
          payload.issues.push({
            input,
            code: "too_small",
            minimum: Number.MIN_SAFE_INTEGER,
            note: "Integers must be within the safe integer range.",
            inst,
            origin,
            inclusive: true,
            continue: !def.abort
          });
        }
        return;
      }
    }
    if (input < minimum) {
      payload.issues.push({
        origin: "number",
        input,
        code: "too_small",
        minimum,
        inclusive: true,
        inst,
        continue: !def.abort
      });
    }
    if (input > maximum) {
      payload.issues.push({
        origin: "number",
        input,
        code: "too_big",
        maximum,
        inclusive: true,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodCheckMaxLength = /* @__PURE__ */ $constructor("$ZodCheckMaxLength", (inst, def) => {
  var _a3;
  $ZodCheck.init(inst, def);
  (_a3 = inst._zod.def).when ?? (_a3.when = _whenHasLength);
  inst._zod.check = (payload) => {
    const input = payload.value;
    const units = input.length;
    const length = typeof input === "string" && units > def.maximum ? codePointLength(input) : units;
    if (length <= def.maximum)
      return;
    const origin = getLengthableOrigin(input);
    payload.issues.push({
      origin,
      code: "too_big",
      maximum: def.maximum,
      inclusive: true,
      input,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckMinLength = /* @__PURE__ */ $constructor("$ZodCheckMinLength", (inst, def) => {
  var _a3;
  $ZodCheck.init(inst, def);
  (_a3 = inst._zod.def).when ?? (_a3.when = _whenHasLength);
  inst._zod.check = (payload) => {
    const input = payload.value;
    const units = input.length;
    const length = typeof input === "string" && units >= def.minimum && units < def.minimum * 2 ? codePointLength(input) : units;
    if (length >= def.minimum)
      return;
    const origin = getLengthableOrigin(input);
    payload.issues.push({
      origin,
      code: "too_small",
      minimum: def.minimum,
      inclusive: true,
      input,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckLengthEquals = /* @__PURE__ */ $constructor("$ZodCheckLengthEquals", (inst, def) => {
  var _a3;
  $ZodCheck.init(inst, def);
  (_a3 = inst._zod.def).when ?? (_a3.when = _whenHasLength);
  inst._zod.check = (payload) => {
    const input = payload.value;
    const units = input.length;
    const length = typeof input === "string" && units >= def.length && units <= def.length * 2 ? codePointLength(input) : units;
    if (length === def.length)
      return;
    const origin = getLengthableOrigin(input);
    const tooBig = length > def.length;
    payload.issues.push({
      origin,
      ...tooBig ? { code: "too_big", maximum: def.length } : { code: "too_small", minimum: def.length },
      inclusive: true,
      exact: true,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckStringFormat = /* @__PURE__ */ $constructor("$ZodCheckStringFormat", (inst, def) => {
  var _a3, _b;
  $ZodCheck.init(inst, def);
  if (def.pattern)
    (_a3 = inst._zod).check ?? (_a3.check = (payload) => {
      def.pattern.lastIndex = 0;
      if (def.pattern.test(payload.value))
        return;
      payload.issues.push({
        origin: "string",
        code: "invalid_format",
        format: def.format,
        input: payload.value,
        ...def.pattern ? { pattern: def.pattern.toString() } : {},
        inst,
        continue: !def.abort
      });
    });
  else
    (_b = inst._zod).check ?? (_b.check = () => {
    });
});
var $ZodCheckRegex = /* @__PURE__ */ $constructor("$ZodCheckRegex", (inst, def) => {
  $ZodCheckStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    def.pattern.lastIndex = 0;
    if (def.pattern.test(payload.value))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "regex",
      input: payload.value,
      pattern: def.pattern.toString(),
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckLowerCase = /* @__PURE__ */ $constructor("$ZodCheckLowerCase", (inst, def) => {
  def.pattern ?? (def.pattern = lowercase);
  $ZodCheckStringFormat.init(inst, def);
});
var $ZodCheckUpperCase = /* @__PURE__ */ $constructor("$ZodCheckUpperCase", (inst, def) => {
  def.pattern ?? (def.pattern = uppercase);
  $ZodCheckStringFormat.init(inst, def);
});
var $ZodCheckIncludes = /* @__PURE__ */ $constructor("$ZodCheckIncludes", (inst, def) => {
  $ZodCheck.init(inst, def);
  const escapedRegex = escapeRegex(def.includes);
  const pattern = new RegExp(typeof def.position === "number" ? `^.{${def.position},}${escapedRegex}` : escapedRegex);
  def.pattern = pattern;
  inst._zod.check = (payload) => {
    if (payload.value.includes(def.includes, def.position))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "includes",
      includes: def.includes,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckStartsWith = /* @__PURE__ */ $constructor("$ZodCheckStartsWith", (inst, def) => {
  $ZodCheck.init(inst, def);
  const pattern = new RegExp(`^${escapeRegex(def.prefix)}.*`);
  def.pattern ?? (def.pattern = pattern);
  inst._zod.check = (payload) => {
    if (payload.value.startsWith(def.prefix))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "starts_with",
      prefix: def.prefix,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckEndsWith = /* @__PURE__ */ $constructor("$ZodCheckEndsWith", (inst, def) => {
  $ZodCheck.init(inst, def);
  const pattern = new RegExp(`.*${escapeRegex(def.suffix)}$`);
  def.pattern ?? (def.pattern = pattern);
  inst._zod.check = (payload) => {
    if (payload.value.endsWith(def.suffix))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "ends_with",
      suffix: def.suffix,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckOverwrite = /* @__PURE__ */ $constructor("$ZodCheckOverwrite", (inst, def) => {
  $ZodCheck.init(inst, def);
  inst._zod.check = (payload) => {
    payload.value = def.tx(payload.value);
  };
});

// node_modules/zod/v4/core/doc.js
var Doc = class {
  constructor(args = [], closed = {}) {
    this.content = [];
    this.indent = 0;
    this.args = args;
    this.closed = closed;
  }
  // the compiler catches a child's throw and keeps writing into this doc, so the indent has to unwind with it
  indented(fn) {
    this.indent += 1;
    try {
      fn(this);
    } finally {
      this.indent -= 1;
    }
  }
  write(arg) {
    if (typeof arg === "function") {
      arg(this, { execution: "sync" });
      arg(this, { execution: "async" });
      return;
    }
    const content = arg;
    const lines = content.split("\n").filter((x) => x);
    const minIndent = Math.min(...lines.map((x) => x.length - x.trimStart().length));
    const dedented = lines.map((x) => x.slice(minIndent)).map((x) => " ".repeat(this.indent * 2) + x);
    for (const line of dedented) {
      this.content.push(line);
    }
  }
  compile() {
    const F = Function;
    const content = this?.content ?? [``];
    const factory = new F(...Object.keys(this.closed), `return function (${this.args.join(", ")}) {
${content.join("\n")}
};`);
    return factory(...Object.values(this.closed));
  }
};

// node_modules/zod/v4/core/versions.js
var version = {
  major: 4,
  minor: 6,
  patch: 7
};

// node_modules/zod/v4/core/schemas.js
var $ZodType = /* @__PURE__ */ $constructor("$ZodType", (inst, def) => {
  var _a3;
  inst ?? (inst = {});
  inst._zod.def = def;
  inst._zod.bag = inst._zod.bag || {};
  inst._zod.version = version;
  const defChecks = inst._zod.def.checks;
  const checks = inst._zod.traits.has("$ZodCheck") ? [inst, ...defChecks ?? []] : defChecks?.length ? [...defChecks] : [];
  for (const ch of checks) {
    for (const fn of ch._zod.onattach) {
      fn(inst);
    }
  }
  if (checks.length === 0) {
    (_a3 = inst._zod).deferred ?? (_a3.deferred = []);
    inst._zod.deferred?.push(() => {
      inst._zod.run = inst._zod.parse;
    });
  } else {
    const runChecks = (payload, checks2, ctx) => {
      if (payload.memo)
        return payload;
      let isAborted = aborted(payload);
      let asyncResult;
      for (const ch of checks2) {
        if (ch._zod.def.when) {
          if (explicitlyAborted(payload))
            continue;
          const shouldRun = ch._zod.def.when(payload);
          if (!shouldRun)
            continue;
        } else if (isAborted) {
          continue;
        }
        const currLen = payload.issues.length;
        const _ = ch._zod.check(payload);
        if (_ instanceof Promise && ctx?.async === false) {
          throw new $ZodAsyncError();
        }
        if (asyncResult || _ instanceof Promise) {
          asyncResult = (asyncResult ?? Promise.resolve()).then(async () => {
            await _;
            const nextLen = payload.issues.length;
            if (nextLen === currLen)
              return;
            attachSchema(payload.issues, currLen, inst);
            if (!isAborted)
              isAborted = aborted(payload, currLen);
          });
        } else {
          const nextLen = payload.issues.length;
          if (nextLen === currLen)
            continue;
          attachSchema(payload.issues, currLen, inst);
          if (!isAborted)
            isAborted = aborted(payload, currLen);
        }
      }
      if (asyncResult) {
        return asyncResult.then(() => {
          return payload;
        });
      }
      return payload;
    };
    const handleCanaryResult = (canary, payload, ctx) => {
      if (aborted(canary)) {
        canary.aborted = true;
        return canary;
      }
      const checkResult = runChecks(payload, checks, ctx);
      if (checkResult instanceof Promise) {
        if (ctx.async === false)
          throw new $ZodAsyncError();
        return checkResult.then((checkResult2) => inst._zod.parse(checkResult2, ctx));
      }
      return inst._zod.parse(checkResult, ctx);
    };
    inst._zod.run = (payload, ctx) => {
      if (ctx.skipChecks) {
        return inst._zod.parse(payload, ctx);
      }
      if (ctx.direction === "backward") {
        const canary = inst._zod.parse({ value: payload.value, issues: [] }, { ...ctx, skipChecks: true });
        if (canary instanceof Promise) {
          return canary.then((canary2) => {
            return handleCanaryResult(canary2, payload, ctx);
          });
        }
        return handleCanaryResult(canary, payload, ctx);
      }
      const result = inst._zod.parse(payload, ctx);
      if (result instanceof Promise) {
        if (ctx.async === false)
          throw new $ZodAsyncError();
        return result.then((result2) => runChecks(result2, checks, ctx));
      }
      return runChecks(result, checks, ctx);
    };
  }
}, {
  // Wrappers extend this by installing a richer factory over it; reading it eagerly would defeat the laziness.
  get "~standard"() {
    return hide(this, "~standard", standardProps(this));
  },
  set "~standard"(value) {
    own(this, "~standard", value);
  }
});
var toStandardResult = (r, ctx) => r.issues.length ? { issues: r.issues.map((iss) => finalizeIssue(iss, ctx, config())) } : { value: r.value };
async function validateAsync2(inst, value) {
  const ctx = { async: true };
  return toStandardResult(await inst._zod.run({ value, issues: [] }, ctx), ctx);
}
function standardProps(inst) {
  return {
    validate: (value) => {
      const ctx = { async: false };
      try {
        const r = inst._zod.run({ value, issues: [] }, ctx);
        if (!(r instanceof Promise))
          return toStandardResult(r, ctx);
      } catch (_) {
      }
      return validateAsync2(inst, value);
    },
    vendor: "zod",
    version: 1
  };
}
var $ZodString = /* @__PURE__ */ $constructor("$ZodString", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = def.pattern ?? anyString;
  inst._zod.parse = (payload, _) => {
    if (def.coerce)
      try {
        payload.value = String(payload.value);
      } catch (_2) {
      }
    if (typeof payload.value === "string")
      return payload;
    payload.issues.push({
      expected: "string",
      code: "invalid_type",
      input: payload.value,
      inst
    });
    return payload;
  };
});
var $ZodStringFormat = /* @__PURE__ */ $constructor("$ZodStringFormat", (inst, def) => {
  $ZodCheckStringFormat.init(inst, def);
  $ZodString.init(inst, def);
});
var $ZodGUID = /* @__PURE__ */ $constructor("$ZodGUID", (inst, def) => {
  def.pattern ?? (def.pattern = guid);
  $ZodStringFormat.init(inst, def);
});
var $ZodUUID = /* @__PURE__ */ $constructor("$ZodUUID", (inst, def) => {
  if (def.version) {
    const versionMap = {
      v1: 1,
      v2: 2,
      v3: 3,
      v4: 4,
      v5: 5,
      v6: 6,
      v7: 7,
      v8: 8
    };
    const v = versionMap[def.version];
    if (v === void 0)
      throw new Error(`Invalid UUID version: "${def.version}"`);
    def.pattern ?? (def.pattern = uuid(v));
  } else
    def.pattern ?? (def.pattern = uuid());
  $ZodStringFormat.init(inst, def);
});
var $ZodEmail = /* @__PURE__ */ $constructor("$ZodEmail", (inst, def) => {
  def.pattern ?? (def.pattern = email);
  $ZodStringFormat.init(inst, def);
});
var URL_BAD_FORMAT = 1;
var URL_UNPARSEABLE = 2;
function canParseURL(input) {
  try {
    if (typeof URL !== "undefined" && typeof URL.canParse === "function")
      return URL.canParse(input);
    new URL(input);
    return true;
  } catch {
    return false;
  }
}
function validateURL(trimmed, def) {
  if (!("normalize" in def) && !("hostname" in def) && !("protocol" in def)) {
    return canParseURL(trimmed) || URL_UNPARSEABLE;
  }
  return parseURLObject(trimmed, def);
}
function parseURLObject(trimmed, def) {
  if (!def.normalize && def.protocol?.source === httpProtocol.source && !/^https?:\/\//i.test(trimmed)) {
    return URL_BAD_FORMAT;
  }
  try {
    if (typeof URL !== "undefined") {
      const URLStatic = URL;
      if (typeof URLStatic.parse === "function")
        return URLStatic.parse(trimmed) ?? URL_UNPARSEABLE;
    }
    return new URL(trimmed);
  } catch {
    return URL_UNPARSEABLE;
  }
}
var asciiTabOrNewline = /[\t\n\r]/g;
function stripTabAndNewline(value) {
  return value.replace(asciiTabOrNewline, "");
}
function urlHostnameOk(url2, hostname2) {
  hostname2.lastIndex = 0;
  return hostname2.test(url2.hostname);
}
function urlProtocolOk(url2, protocol) {
  protocol.lastIndex = 0;
  return protocol.test(url2.protocol.endsWith(":") ? url2.protocol.slice(0, -1) : url2.protocol);
}
var $ZodURL = /* @__PURE__ */ $constructor("$ZodURL", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    try {
      const trimmed = payload.value.trim();
      const url2 = validateURL(trimmed, def);
      if (url2 === URL_BAD_FORMAT) {
        payload.issues.push({
          code: "invalid_format",
          format: "url",
          note: "Invalid URL format",
          input: payload.value,
          inst,
          continue: !def.abort
        });
        return;
      }
      if (url2 === URL_UNPARSEABLE) {
        payload.issues.push({
          code: "invalid_format",
          format: "url",
          input: payload.value,
          inst,
          continue: !def.abort
        });
        return;
      }
      if (url2 === true) {
        payload.value = stripTabAndNewline(trimmed);
        return;
      }
      if (def.hostname && !urlHostnameOk(url2, def.hostname)) {
        payload.issues.push({
          code: "invalid_format",
          format: "url",
          note: "Invalid hostname",
          pattern: def.hostname.source,
          input: payload.value,
          inst,
          continue: !def.abort
        });
      }
      if (def.protocol && !urlProtocolOk(url2, def.protocol)) {
        payload.issues.push({
          code: "invalid_format",
          format: "url",
          note: "Invalid protocol",
          pattern: def.protocol.source,
          input: payload.value,
          inst,
          continue: !def.abort
        });
      }
      payload.value = def.normalize ? url2.href : stripTabAndNewline(trimmed);
      return;
    } catch (_) {
      payload.issues.push({
        code: "invalid_format",
        format: "url",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodEmoji = /* @__PURE__ */ $constructor("$ZodEmoji", (inst, def) => {
  def.pattern ?? (def.pattern = emoji());
  $ZodStringFormat.init(inst, def);
});
var $ZodNanoID = /* @__PURE__ */ $constructor("$ZodNanoID", (inst, def) => {
  if (def.length !== void 0 && (!Number.isInteger(def.length) || def.length < 1))
    throw new Error(`Invalid nanoid length: ${def.length}`);
  def.pattern ?? (def.pattern = def.length === void 0 ? nanoid : nanoidOfLength(def.length));
  $ZodStringFormat.init(inst, def);
});
var $ZodCUID = /* @__PURE__ */ $constructor("$ZodCUID", (inst, def) => {
  def.pattern ?? (def.pattern = cuid);
  $ZodStringFormat.init(inst, def);
});
var $ZodCUID2 = /* @__PURE__ */ $constructor("$ZodCUID2", (inst, def) => {
  def.pattern ?? (def.pattern = cuid2);
  $ZodStringFormat.init(inst, def);
});
var $ZodULID = /* @__PURE__ */ $constructor("$ZodULID", (inst, def) => {
  def.pattern ?? (def.pattern = ulid);
  $ZodStringFormat.init(inst, def);
});
var $ZodXID = /* @__PURE__ */ $constructor("$ZodXID", (inst, def) => {
  def.pattern ?? (def.pattern = xid);
  $ZodStringFormat.init(inst, def);
});
var $ZodKSUID = /* @__PURE__ */ $constructor("$ZodKSUID", (inst, def) => {
  def.pattern ?? (def.pattern = ksuid);
  $ZodStringFormat.init(inst, def);
});
var $ZodISODateTime = /* @__PURE__ */ $constructor("$ZodISODateTime", (inst, def) => {
  def.pattern ?? (def.pattern = datetime(def));
  $ZodStringFormat.init(inst, def);
});
var $ZodISODate = /* @__PURE__ */ $constructor("$ZodISODate", (inst, def) => {
  def.pattern ?? (def.pattern = date);
  $ZodStringFormat.init(inst, def);
});
var $ZodISOTime = /* @__PURE__ */ $constructor("$ZodISOTime", (inst, def) => {
  def.pattern ?? (def.pattern = time(def));
  $ZodStringFormat.init(inst, def);
});
var $ZodISODuration = /* @__PURE__ */ $constructor("$ZodISODuration", (inst, def) => {
  def.pattern ?? (def.pattern = duration);
  $ZodStringFormat.init(inst, def);
});
var $ZodIPv4 = /* @__PURE__ */ $constructor("$ZodIPv4", (inst, def) => {
  def.pattern ?? (def.pattern = ipv4);
  $ZodStringFormat.init(inst, def);
});
var ipv6Alphabet = /^[0-9a-fA-F:.]+$/;
function isValidIPv6(value) {
  if (!ipv6Alphabet.test(value))
    return false;
  return canParseURL(`http://[${value}]`);
}
var $ZodIPv6 = /* @__PURE__ */ $constructor("$ZodIPv6", (inst, def) => {
  def.pattern ?? (def.pattern = ipv6);
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (!isValidIPv6(payload.value)) {
      payload.issues.push({
        code: "invalid_format",
        format: "ipv6",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodCIDRv4 = /* @__PURE__ */ $constructor("$ZodCIDRv4", (inst, def) => {
  def.pattern ?? (def.pattern = cidrv4);
  $ZodStringFormat.init(inst, def);
});
function isValidCIDRv6(value) {
  const parts = value.split("/");
  if (parts.length !== 2)
    return false;
  const [address, prefix] = parts;
  if (!prefix)
    return false;
  const prefixNum = Number(prefix);
  if (`${prefixNum}` !== prefix)
    return false;
  if (prefixNum < 0 || prefixNum > 128)
    return false;
  return isValidIPv6(address);
}
var $ZodCIDRv6 = /* @__PURE__ */ $constructor("$ZodCIDRv6", (inst, def) => {
  def.pattern ?? (def.pattern = cidrv6);
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (!isValidCIDRv6(payload.value)) {
      payload.issues.push({
        code: "invalid_format",
        format: "cidrv6",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
function isValidBase64(data) {
  if (data === "")
    return true;
  if (/\s/.test(data))
    return false;
  if (data.length % 4 !== 0)
    return false;
  try {
    atob(data);
    return true;
  } catch {
    return false;
  }
}
var base64Charset = /^[0-9a-zA-Z+/]*={0,2}$/;
var $ZodBase64 = /* @__PURE__ */ $constructor("$ZodBase64", (inst, def) => {
  def.pattern ?? (def.pattern = base64Charset);
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (isValidBase64(payload.value))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "base64",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var base64urlCharset = /^[A-Za-z0-9_-]*$/;
function isValidBase64URL(data) {
  if (!base64urlCharset.test(data))
    return false;
  const base642 = data.replace(/[-_]/g, (c) => c === "-" ? "+" : "/");
  const padded = base642.padEnd(Math.ceil(base642.length / 4) * 4, "=");
  return isValidBase64(padded);
}
var $ZodBase64URL = /* @__PURE__ */ $constructor("$ZodBase64URL", (inst, def) => {
  def.pattern ?? (def.pattern = base64urlCharset);
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (isValidBase64URL(payload.value))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "base64url",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodE164 = /* @__PURE__ */ $constructor("$ZodE164", (inst, def) => {
  def.pattern ?? (def.pattern = e164);
  $ZodStringFormat.init(inst, def);
});
function isValidJWT(token, algorithm = null) {
  try {
    const tokensParts = token.split(".");
    if (tokensParts.length !== 3)
      return false;
    const [header] = tokensParts;
    if (!header)
      return false;
    const parsedHeader = JSON.parse(atob(header));
    if ("typ" in parsedHeader && parsedHeader?.typ !== "JWT")
      return false;
    if (!parsedHeader.alg)
      return false;
    if (algorithm && (!("alg" in parsedHeader) || parsedHeader.alg !== algorithm))
      return false;
    return true;
  } catch {
    return false;
  }
}
var $ZodJWT = /* @__PURE__ */ $constructor("$ZodJWT", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (isValidJWT(payload.value, def.alg))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "jwt",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodNumber = /* @__PURE__ */ $constructor("$ZodNumber", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = number;
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce)
      try {
        payload.value = Number(payload.value);
      } catch (_) {
      }
    const input = payload.value;
    if (typeof input === "number" && !Number.isNaN(input) && Number.isFinite(input)) {
      return payload;
    }
    const received = typeof input === "number" ? Number.isNaN(input) ? "NaN" : !Number.isFinite(input) ? String(input) : void 0 : void 0;
    payload.issues.push({
      expected: "number",
      code: "invalid_type",
      input,
      inst,
      ...received ? { received } : {}
    });
    return payload;
  };
});
var $ZodNumberFormat = /* @__PURE__ */ $constructor("$ZodNumberFormat", (inst, def) => {
  $ZodCheckNumberFormat.init(inst, def);
  $ZodNumber.init(inst, def);
});
var $ZodBoolean = /* @__PURE__ */ $constructor("$ZodBoolean", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = boolean;
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce)
      try {
        payload.value = Boolean(payload.value);
      } catch (_) {
      }
    const input = payload.value;
    if (typeof input === "boolean")
      return payload;
    payload.issues.push({
      expected: "boolean",
      code: "invalid_type",
      input,
      inst
    });
    return payload;
  };
});
var $ZodUnknown = /* @__PURE__ */ $constructor("$ZodUnknown", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload) => payload;
});
var $ZodNever = /* @__PURE__ */ $constructor("$ZodNever", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, _ctx) => {
    payload.issues.push({
      expected: "never",
      code: "invalid_type",
      input: payload.value,
      inst
    });
    return payload;
  };
});
function capSize(inst, size) {
  const caps = sizeCaps(inst._zod.def.checks);
  if (!caps.length)
    return;
  const cap = Math.min(...caps.map((c) => c[0]));
  const parse2 = inst._zod.parse;
  inst._zod.parse = (payload, ctx) => {
    const n = size(payload.value);
    if (n > cap && !ctx?.skipChecks && ctx?.direction !== "backward") {
      for (const [max, ch] of sizeCaps(inst._zod.def.checks)) {
        if (n > max && ch._zod.def.when(payload)) {
          const start = payload.issues.length;
          ch._zod.check(payload);
          payload.issues[start].continue = false;
          attachSchema(payload.issues, start, inst);
          return payload;
        }
      }
    }
    return parse2(payload, ctx);
  };
}
var arraySize = (input) => Array.isArray(input) ? input.length : -1;
function handleArrayResult(result, final, index) {
  if (result.issues.length) {
    final.issues.push(...prefixIssues(index, result.issues));
  }
  final.value[index] = result.value;
}
var $ZodArray = /* @__PURE__ */ $constructor("$ZodArray", (inst, def) => {
  $ZodType.init(inst, def);
  const memo2 = globalConfig.memoizer;
  memo2?.attach(inst);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!Array.isArray(input)) {
      payload.issues.push({
        expected: "array",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    payload.value = memo2 ? memo2.alloc(inst, payload, Array(input.length), ctx) : Array(input.length);
    const proms = [];
    const abortEarly = ctx?.abortEarly;
    for (let i = 0; i < input.length; i++) {
      const item = input[i];
      const result = def.element._zod.run({
        value: item,
        issues: []
      }, ctx);
      if (result instanceof Promise) {
        proms.push(result.then((result2) => handleArrayResult(result2, payload, i)));
      } else {
        handleArrayResult(result, payload, i);
        if (abortEarly && result.issues.length !== 0 && aborted(result))
          break;
      }
    }
    if (proms.length) {
      return Promise.all(proms).then(() => payload);
    }
    return payload;
  };
  capSize(inst, arraySize);
});
function handlePropertyResult(result, final, key, input, optin, optout) {
  const isPresent = key in input;
  const isOptionalOut = optout === "optional";
  if (!isPresent && isOptionalOut && optin === "optional") {
    return;
  }
  if (result.issues.length) {
    if (optin !== void 0 && isOptionalOut && !isPresent) {
      return;
    }
    final.issues.push(...prefixIssues(key, result.issues));
  }
  if (!isPresent && optin === void 0) {
    if (!result.issues.length) {
      final.issues.push({
        code: "invalid_type",
        expected: "nonoptional",
        input: void 0,
        path: [key]
      });
    }
    return;
  }
  if (result.value === void 0) {
    if (isPresent || optin === "defaulted" && !isOptionalOut) {
      final.value[key] = void 0;
    }
  } else {
    final.value[key] = result.value;
  }
}
var NO_SYMBOL_KEYS = [];
function normalizeDef(def) {
  const keys = Object.keys(def.shape);
  const ownSymbols = Object.getOwnPropertySymbols(def.shape);
  const symbolKeys = ownSymbols.length ? ownSymbols : NO_SYMBOL_KEYS;
  const allKeys = symbolKeys.length ? [...keys, ...symbolKeys] : keys;
  for (const k of allKeys) {
    if (!def.shape?.[k]?._zod?.traits?.has("$ZodType")) {
      throw new Error(`Invalid element at key "${String(k)}": expected a Zod schema`);
    }
  }
  const okeys = optionalKeys(def.shape);
  return {
    ...def,
    allKeys,
    symbolKeys,
    // string-only: handleCatchall matches it against `for...in`, which never yields a symbol
    keySet: new Set(keys),
    numKeys: keys.length,
    optionalKeys: new Set(okeys)
  };
}
function handleCatchall(proms, input, payload, ctx, def, inst, abortEarly) {
  const unrecognized = [];
  const keySet = def.keySet;
  const _catchall = def.catchall._zod;
  const t = _catchall.def.type;
  const optin = _catchall.optin;
  const optout = _catchall.optout;
  let seen = 0;
  for (const key in input) {
    if (abortEarly && payload.issues.length !== seen) {
      if (aborted(payload, seen))
        break;
      seen = payload.issues.length;
    }
    if (keySet.has(key))
      continue;
    if (key === "__proto__") {
      if (t === "never")
        unrecognized.push(key);
      continue;
    }
    if (t === "never") {
      unrecognized.push(key);
      continue;
    }
    const r = _catchall.run({ value: input[key], issues: [] }, ctx);
    if (r instanceof Promise) {
      proms.push(r.then((r2) => handlePropertyResult(r2, payload, key, input, optin, optout)));
    } else {
      handlePropertyResult(r, payload, key, input, optin, optout);
    }
  }
  if (unrecognized.length) {
    payload.issues.push({
      code: "unrecognized_keys",
      keys: unrecognized,
      input,
      inst,
      // Describes the shape of the input, not the validity of the parsed value, so it never aborts. The parse still fails; the schema's own checks just get to run first, and an enclosing intersection can reconcile the key against a sibling operand.
      continue: true
    });
  }
  if (!proms.length)
    return payload;
  return Promise.all(proms).then(() => {
    return payload;
  });
}
var $ZodObject = /* @__PURE__ */ $constructor("$ZodObject", (inst, def) => {
  $ZodType.init(inst, def);
  const desc = Object.getOwnPropertyDescriptor(def, "shape");
  const sh = desc?.get ? desc.get.raw : def.shape ?? {};
  if (sh) {
    const get = () => {
      const newSh = { ...sh };
      Object.defineProperty(def, "shape", { value: newSh });
      get.raw = newSh;
      return newSh;
    };
    get.raw = sh;
    Object.defineProperty(def, "shape", { get });
  }
  const _normalized = cached(() => normalizeDef(def));
  defineLazyInternal(inst, "propValues", (zod) => {
    const shape = zod.def.shape;
    const propValues = {};
    for (const key in shape) {
      const field = shape[key]._zod;
      if (field.values) {
        if (!Object.prototype.hasOwnProperty.call(propValues, key)) {
          assignProp(propValues, key, /* @__PURE__ */ new Set());
        }
        for (const v of field.values)
          propValues[key].add(v);
        if (field.optin !== void 0)
          propValues[key].add(void 0);
      }
    }
    return propValues;
  });
  const isObject2 = isObject;
  const catchall = def.catchall;
  let value;
  const memo2 = globalConfig.memoizer;
  memo2?.attach(inst);
  inst._zod.parse = (payload, ctx) => {
    value ?? (value = _normalized.value);
    const input = payload.value;
    if (!isObject2(input)) {
      payload.issues.push({
        expected: "object",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    payload.value = memo2 ? memo2.alloc(inst, payload, {}, ctx) : {};
    const proms = [];
    const shape = value.shape;
    const abortEarly = ctx?.abortEarly;
    let seen = payload.issues.length;
    for (const key of value.allKeys) {
      if (abortEarly && payload.issues.length !== seen) {
        if (aborted(payload, seen))
          break;
        seen = payload.issues.length;
      }
      if (key === "__proto__")
        continue;
      const el = shape[key];
      const optin = el._zod.optin;
      const optout = el._zod.optout;
      const r = el._zod.run({ value: input[key], issues: [] }, ctx);
      if (r instanceof Promise) {
        proms.push(r.then((r2) => handlePropertyResult(r2, payload, key, input, optin, optout)));
      } else {
        handlePropertyResult(r, payload, key, input, optin, optout);
      }
    }
    if (!catchall) {
      return proms.length ? Promise.all(proms).then(() => payload) : payload;
    }
    return handleCatchall(proms, input, payload, ctx, _normalized.value, inst, abortEarly === true);
  };
});
var $ZodObjectJIT = /* @__PURE__ */ $constructor("$ZodObjectJIT", (inst, def) => {
  $ZodObject.init(inst, def);
  const superParse = inst._zod.parse;
  const _normalized = cached(() => normalizeDef(def));
  const memo2 = globalConfig.memoizer;
  const generateFastpass = (shape) => {
    const normalized = _normalized.value;
    const syms = normalized.symbolKeys;
    const doc = new Doc(["payload", "ctx"], { shape, inst, memo: memo2, syms });
    const parseStr = (k) => `shape[${k}]._zod.run({ value: input[${k}], issues: [] }, ctx)`;
    const prefixStr = (id, k) => `
          let ${id}_ab = false;
          for (let i = 0; i < ${id}.issues.length; i++) {
            const iss = ${id}.issues[i];
            iss.path = iss.path ? [${k}, ...iss.path] : [${k}];
            payload.issues.push(iss);
            if (iss.continue !== true) ${id}_ab = true;
          }
          if (${id}_ab && ctx && ctx.abortEarly) {
            payload.value = newResult;
            return payload;
          }`;
    doc.write(`const input = payload.value;`);
    const ids = /* @__PURE__ */ Object.create(null);
    let counter = 0;
    for (const key of normalized.allKeys) {
      ids[key] = `key_${counter++}`;
    }
    doc.write(memo2 ? `const newResult = memo.alloc(inst, payload, {}, ctx);` : `const newResult = {};`);
    for (const key of normalized.allKeys) {
      if (key === "__proto__")
        continue;
      const id = ids[key];
      const k = typeof key === "symbol" ? `syms[${syms.indexOf(key)}]` : esc(key);
      const isPresent = `${k} in input`;
      const schema = shape[key];
      const optin = schema?._zod?.optin;
      const isOptionalIn = optin !== void 0;
      const isOptionalOut = schema?._zod?.optout === "optional";
      doc.write(`const ${id} = ${parseStr(k)};`);
      if (isOptionalIn && isOptionalOut) {
        const assign = optin === "optional" ? `${id}_present` : `${id}.value !== undefined || ${id}_present`;
        doc.write(`
        const ${id}_present = ${isPresent};
        if (!${id}.issues.length || ${id}_present) {
          if (${id}.issues.length) {${prefixStr(id, k)}
          }

          if (${assign}) {
            newResult[${k}] = ${id}.value;
          }
        }

      `);
      } else if (!isOptionalIn) {
        doc.write(`
        const ${id}_present = ${isPresent};
        if (${id}.issues.length) {${prefixStr(id, k)}
        }
        if (!${id}_present && !${id}.issues.length) {
          payload.issues.push({
            code: "invalid_type",
            expected: "nonoptional",
            input: undefined,
            path: [${k}]
          });
          if (ctx && ctx.abortEarly) {
            payload.value = newResult;
            return payload;
          }
        }

        if (${id}_present) {
          newResult[${k}] = ${id}.value;
        }

      `);
      } else {
        doc.write(`
        if (${id}.issues.length) {${prefixStr(id, k)}
        }
      `);
        if (optin === "defaulted") {
          doc.write(`newResult[${k}] = ${id}.value;`);
        } else {
          doc.write(`
        if (${id}.value !== undefined || ${isPresent}) {
          newResult[${k}] = ${id}.value;
        }
      `);
        }
      }
    }
    doc.write(`payload.value = newResult;`);
    doc.write(`return payload;`);
    return doc.compile();
  };
  let fastpass;
  const isObject2 = isObject;
  const jit = !globalConfig.jitless;
  const allowsEval2 = allowsEval;
  const fastEnabled = jit && allowsEval2.value;
  const catchall = def.catchall;
  let value;
  inst._zod.parse = (payload, ctx) => {
    value ?? (value = _normalized.value);
    const input = payload.value;
    if (!isObject2(input)) {
      payload.issues.push({
        expected: "object",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    if (jit && fastEnabled && ctx?.async === false && ctx.jitless !== true) {
      if (!fastpass)
        fastpass = generateFastpass(def.shape);
      payload = fastpass(payload, ctx);
      if (!catchall)
        return payload;
      return handleCatchall([], input, payload, ctx, value, inst, ctx?.abortEarly === true);
    }
    return superParse(payload, ctx);
  };
});
function handleUnionResults(results, final, inst, ctx) {
  for (const result of results) {
    if (result.issues.length === 0) {
      final.value = result.value;
      return final;
    }
  }
  const nonaborted = results.filter((r) => !aborted(r));
  if (nonaborted.length === 1) {
    final.value = nonaborted[0].value;
    return nonaborted[0];
  }
  final.issues.push({
    code: "invalid_union",
    input: final.value,
    inst,
    errors: results.map((result) => result.issues.map((iss) => finalizeIssue(iss, ctx, config())))
  });
  return final;
}
var $ZodUnion = /* @__PURE__ */ $constructor("$ZodUnion", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.options.some((o) => o._zod.optin === "defaulted") ? "defaulted" : zod.def.options.some((o) => o._zod.optin !== void 0) ? "optional" : void 0);
  defineLazyInternal(inst, "optout", (zod) => zod.def.options.some((o) => o._zod.optout === "optional") ? "optional" : void 0);
  defineLazyInternal(inst, "values", (zod) => {
    if (zod.def.options.every((o) => o._zod.values)) {
      return new Set(zod.def.options.flatMap((option) => Array.from(option._zod.values)));
    }
    return void 0;
  });
  defineLazyInternal(inst, "pattern", (zod) => {
    if (zod.def.options.every((o) => o._zod.pattern)) {
      const patterns = zod.def.options.map((o) => o._zod.pattern);
      return new RegExp(`^(${patterns.map((p) => cleanRegex(p.source)).join("|")})$`);
    }
    return void 0;
  });
  const first = def.options.length === 1 ? def.options[0]._zod.run : null;
  inst._zod.parse = (payload, ctx) => {
    if (first) {
      return first(payload, ctx);
    }
    let async = false;
    const results = [];
    for (const option of def.options) {
      const result = option._zod.run({
        value: payload.value,
        issues: []
      }, ctx);
      if (result instanceof Promise) {
        results.push(result);
        async = true;
      } else {
        if (result.issues.length === 0)
          return result;
        results.push(result);
      }
    }
    if (!async)
      return handleUnionResults(results, payload, inst, ctx);
    return Promise.all(results).then((results2) => {
      return handleUnionResults(results2, payload, inst, ctx);
    });
  };
});
function discriminatorMap(def) {
  const map = /* @__PURE__ */ new Map();
  for (const option of def.options) {
    const values = option._zod.propValues?.[def.discriminator];
    if (!values || values.size === 0)
      throw new Error(`Invalid discriminated union option at index "${def.options.indexOf(option)}"`);
    for (const value of values) {
      if (map.has(value)) {
        if (value !== void 0)
          throw new Error(`Duplicate discriminator value "${String(value)}"`);
        map.set(value, null);
      } else {
        map.set(value, option);
      }
    }
  }
  return map;
}
var $ZodDiscriminatedUnion = /* @__PURE__ */ $constructor("$ZodDiscriminatedUnion", (inst, def) => {
  def.inclusive = false;
  $ZodUnion.init(inst, def);
  const _super = inst._zod.parse;
  defineLazyInternal(inst, "propValues", (zod) => {
    const propValues = {};
    let undefinedCount = 0;
    for (const option of zod.def.options) {
      const pv = option._zod.propValues;
      if (!pv || Object.keys(pv).length === 0)
        throw new Error(`Invalid discriminated union option at index "${zod.def.options.indexOf(option)}"`);
      if (pv[zod.def.discriminator]?.has(void 0))
        undefinedCount++;
      for (const [k, v] of Object.entries(pv)) {
        if (!Object.prototype.hasOwnProperty.call(propValues, k)) {
          assignProp(propValues, k, /* @__PURE__ */ new Set());
        }
        for (const val of v) {
          propValues[k].add(val);
        }
      }
    }
    if (!zod.def.unionFallback && undefinedCount > 1)
      propValues[zod.def.discriminator]?.delete(void 0);
    return propValues;
  });
  def.options.forEach((option, i) => {
    const propShape = rawShape(option._zod.def);
    if (propShape && !Object.prototype.hasOwnProperty.call(propShape, def.discriminator)) {
      throw new Error(`Invalid discriminated union option at index "${i}"`);
    }
  });
  const disc = cached(() => discriminatorMap(def));
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!isObject(input)) {
      payload.issues.push({
        code: "invalid_type",
        expected: "object",
        input,
        inst
      });
      return payload;
    }
    const value = input?.[def.discriminator];
    const opt = disc.value.get(value);
    if (opt && (value !== void 0 || ctx.direction !== "backward")) {
      return opt._zod.run(payload, ctx);
    }
    if (def.unionFallback || ctx.direction === "backward") {
      return _super(payload, ctx);
    }
    payload.issues.push({
      code: "invalid_union",
      errors: [],
      note: "No matching discriminator",
      discriminator: def.discriminator,
      options: Array.from(disc.value.keys()).filter((value2) => disc.value.get(value2) !== null),
      input,
      path: [def.discriminator],
      inst
    });
    return payload;
  };
});
var $ZodIntersection = /* @__PURE__ */ $constructor("$ZodIntersection", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    const left = def.left._zod.run({ value: input, issues: [] }, ctx);
    const right = def.right._zod.run({ value: input, issues: [] }, ctx);
    const async = left instanceof Promise || right instanceof Promise;
    if (async) {
      return Promise.all([left, right]).then(([left2, right2]) => {
        return handleIntersectionResults(payload, left2, right2);
      });
    }
    return handleIntersectionResults(payload, left, right);
  };
});
function mergeValues(a, b) {
  if (a === b) {
    return { valid: true, data: a };
  }
  if (a instanceof Date && b instanceof Date && +a === +b) {
    return { valid: true, data: a };
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const bKeys = Object.keys(b);
    const sharedKeys = Object.keys(a).filter((key) => bKeys.indexOf(key) !== -1);
    const newObj = { ...a, ...b };
    if (Object.prototype.hasOwnProperty.call(newObj, "__proto__"))
      delete newObj.__proto__;
    for (const key of sharedKeys) {
      if (key === "__proto__")
        continue;
      const sharedValue = mergeValues(a[key], b[key]);
      if (!sharedValue.valid) {
        return {
          valid: false,
          mergeErrorPath: [key, ...sharedValue.mergeErrorPath]
        };
      }
      newObj[key] = sharedValue.data;
    }
    return { valid: true, data: newObj };
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      return { valid: false, mergeErrorPath: [] };
    }
    const newArray = [];
    for (let index = 0; index < a.length; index++) {
      const itemA = a[index];
      const itemB = b[index];
      const sharedValue = mergeValues(itemA, itemB);
      if (!sharedValue.valid) {
        return {
          valid: false,
          mergeErrorPath: [index, ...sharedValue.mergeErrorPath]
        };
      }
      newArray.push(sharedValue.data);
    }
    return { valid: true, data: newArray };
  }
  return { valid: false, mergeErrorPath: [] };
}
function handleIntersectionResults(result, left, right) {
  const unrecKeys = /* @__PURE__ */ new Map();
  let unrecIssue;
  const keyIssues = /* @__PURE__ */ new Map();
  const collect = (iss, side) => {
    let keys;
    if (iss.code === "unrecognized_keys" && !iss.path?.length) {
      unrecIssue ?? (unrecIssue = iss);
      keys = iss.keys;
    } else if (iss.code === "invalid_key" && iss.origin === "record" && iss.path?.length === 1) {
      const k = String(iss.path[0]);
      if (!keyIssues.has(k))
        keyIssues.set(k, iss);
      keys = [k];
    } else {
      return false;
    }
    for (const k of keys) {
      if (!unrecKeys.has(k))
        unrecKeys.set(k, {});
      unrecKeys.get(k)[side] = true;
    }
    return true;
  };
  for (const iss of left.issues) {
    if (!collect(iss, "l"))
      result.issues.push(iss);
  }
  for (const iss of right.issues) {
    if (!collect(iss, "r"))
      result.issues.push(iss);
  }
  const bothKeys = [...unrecKeys].filter(([, f]) => f.l && f.r).map(([k]) => k);
  if (bothKeys.length) {
    const aggregated = unrecIssue ? bothKeys.filter((k) => unrecIssue.keys.includes(k)) : [];
    if (aggregated.length)
      result.issues.push({ ...unrecIssue, keys: aggregated });
    for (const k of bothKeys) {
      if (!aggregated.includes(k) && keyIssues.has(k))
        result.issues.push(keyIssues.get(k));
    }
  }
  const merged = mergeValues(left.value, right.value);
  if (!merged.valid) {
    if (aborted(result))
      return result;
    throw new Error(`Unmergable intersection. Error path: ${JSON.stringify(merged.mergeErrorPath)}`);
  }
  result.value = merged.data;
  return result;
}
var $ZodEnum = /* @__PURE__ */ $constructor("$ZodEnum", (inst, def) => {
  $ZodType.init(inst, def);
  const values = getEnumValues(def.entries);
  const valuesSet = new Set(values);
  inst._zod.values = valuesSet;
  defineLazyInternal(inst, "pattern", (zod) => {
    const patternValues = getEnumValues(zod.def.entries).filter((k) => propertyKeyTypes.has(typeof k));
    return new RegExp(patternValues.length ? `^(${patternValues.map((o) => escapeRegex(o.toString())).join("|")})$` : "^[^\\s\\S]$");
  });
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (valuesSet.has(input)) {
      return payload;
    }
    payload.issues.push({
      code: "invalid_value",
      values,
      input,
      inst
    });
    return payload;
  };
});
var $ZodLiteral = /* @__PURE__ */ $constructor("$ZodLiteral", (inst, def) => {
  $ZodType.init(inst, def);
  const values = new Set(def.values);
  inst._zod.values = values;
  defineLazyInternal(inst, "pattern", (zod) => {
    const vals = zod.def.values;
    return new RegExp(vals.length ? `^(${vals.map((o) => typeof o === "string" ? escapeRegex(o) : o ? escapeRegex(o.toString()) : String(o)).join("|")})$` : "^[^\\s\\S]$");
  });
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (values.has(input)) {
      return payload;
    }
    payload.issues.push({
      code: "invalid_value",
      values: def.values,
      input,
      inst
    });
    return payload;
  };
});
var $ZodTransform = /* @__PURE__ */ $constructor("$ZodTransform", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "optional";
  globalConfig.memoizer?.guard(inst);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      throw new $ZodEncodeError(inst.constructor.name);
    }
    const _out = def.transform(payload.value, payload);
    if (ctx.async) {
      const output = _out instanceof Promise ? _out : Promise.resolve(_out);
      return output.then((output2) => {
        payload.value = output2;
        return payload;
      });
    }
    if (_out instanceof Promise) {
      throw new $ZodAsyncError();
    }
    payload.value = _out;
    return payload;
  };
});
function handleOptionalResult(payload, result) {
  payload.value = result.issues.length ? void 0 : result.value;
  return payload;
}
var $ZodOptional = /* @__PURE__ */ $constructor("$ZodOptional", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin === "defaulted" ? "defaulted" : "optional");
  inst._zod.optout = "optional";
  defineLazyInternal(inst, "values", (zod) => {
    const values = zod.def.innerType._zod.values;
    return values ? /* @__PURE__ */ new Set([...values, void 0]) : void 0;
  });
  defineLazyInternal(inst, "pattern", (zod) => {
    const pattern = zod.def.innerType._zod.pattern;
    return pattern ? new RegExp(`^(${cleanRegex(pattern.source)})?$`) : void 0;
  });
  inst._zod.parse = (payload, ctx) => {
    if (payload.value === void 0) {
      if (def.innerType._zod.optin !== "defaulted")
        return payload;
      const result = def.innerType._zod.run({ value: payload.value, issues: [] }, ctx);
      if (result instanceof Promise)
        return result.then((result2) => handleOptionalResult(payload, result2));
      return handleOptionalResult(payload, result);
    }
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodExactOptional = /* @__PURE__ */ $constructor("$ZodExactOptional", (inst, def) => {
  $ZodOptional.init(inst, def);
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  defineLazyInternal(inst, "pattern", (zod) => zod.def.innerType._zod.pattern);
  inst._zod.parse = (payload, ctx) => {
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodNullable = /* @__PURE__ */ $constructor("$ZodNullable", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin);
  defineLazyInternal(inst, "optout", (zod) => zod.def.innerType._zod.optout);
  defineLazyInternal(inst, "pattern", (zod) => {
    const pattern = zod.def.innerType._zod.pattern;
    return pattern ? new RegExp(`^(${cleanRegex(pattern.source)}|null)$`) : void 0;
  });
  defineLazyInternal(inst, "values", (zod) => {
    return zod.def.innerType._zod.values ? /* @__PURE__ */ new Set([...zod.def.innerType._zod.values, null]) : void 0;
  });
  inst._zod.parse = (payload, ctx) => {
    if (payload.value === null)
      return payload;
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodDefault = /* @__PURE__ */ $constructor("$ZodDefault", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "defaulted";
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    if (payload.value === void 0) {
      payload.value = def.defaultValue;
      return payload;
    }
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then((result2) => handleDefaultResult(result2, def));
    }
    return handleDefaultResult(result, def);
  };
});
function handleDefaultResult(payload, def) {
  if (payload.value === void 0) {
    payload.value = def.defaultValue;
  }
  return payload;
}
var $ZodPrefault = /* @__PURE__ */ $constructor("$ZodPrefault", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "defaulted";
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    if (payload.value === void 0) {
      payload.value = def.defaultValue;
    }
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodNonOptional = /* @__PURE__ */ $constructor("$ZodNonOptional", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "values", (zod) => {
    const v = zod.def.innerType._zod.values;
    return v ? new Set([...v].filter((x) => x !== void 0)) : void 0;
  });
  inst._zod.parse = (payload, ctx) => {
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then((result2) => handleNonOptionalResult(result2, inst));
    }
    return handleNonOptionalResult(result, inst);
  };
});
function handleNonOptionalResult(payload, inst) {
  if (!payload.issues.length && payload.value === void 0) {
    payload.issues.push({
      code: "invalid_type",
      expected: "nonoptional",
      input: payload.value,
      inst
    });
  }
  return payload;
}
function handleCatchResult(payload, result, def, ctx) {
  if (!result.issues.length) {
    payload.value = result.value;
    if (result.memo)
      payload.memo = true;
    return payload;
  }
  payload.value = def.catchValue({
    ...result,
    value: payload.value,
    error: {
      issues: result.issues.map((iss) => finalizeIssue(iss, ctx, config()))
    },
    input: payload.value
  });
  return payload;
}
var $ZodCatch = /* @__PURE__ */ $constructor("$ZodCatch", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin === "defaulted" ? "defaulted" : "optional");
  defineLazyInternal(inst, "optout", (zod) => zod.def.innerType._zod.optout);
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    const result = def.innerType._zod.run({ value: payload.value, issues: [] }, ctx);
    if (result instanceof Promise) {
      return result.then((result2) => handleCatchResult(payload, result2, def, ctx));
    }
    return handleCatchResult(payload, result, def, ctx);
  };
});
var $ZodPipe = /* @__PURE__ */ $constructor("$ZodPipe", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "values", (zod) => zod.def.in._zod.values);
  defineLazyInternal(inst, "optin", (zod) => zod.def.in._zod.optin);
  defineLazyInternal(inst, "optout", (zod) => zod.def.out._zod.optout);
  defineLazyInternal(inst, "propValues", (zod) => zod.def.in._zod.propValues);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      const right = def.out._zod.run(payload, ctx);
      if (right instanceof Promise) {
        return right.then((right2) => handlePipeResult(right2, def.in, ctx));
      }
      return handlePipeResult(right, def.in, ctx);
    }
    const left = def.in._zod.run(payload, ctx);
    if (left instanceof Promise) {
      return left.then((left2) => handlePipeResult(left2, def.out, ctx));
    }
    return handlePipeResult(left, def.out, ctx);
  };
});
function handlePipeResult(left, next, ctx) {
  if (left.issues.some((iss) => iss.code !== "unrecognized_keys")) {
    left.aborted = true;
    return left;
  }
  return next._zod.run({ value: left.value, issues: left.issues }, ctx);
}
var $ZodReadonly = /* @__PURE__ */ $constructor("$ZodReadonly", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "propValues", (zod) => zod.def.innerType._zod.propValues);
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType?._zod?.optin);
  defineLazyInternal(inst, "optout", (zod) => zod.def.innerType?._zod?.optout);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then(handleReadonlyResult);
    }
    return handleReadonlyResult(result);
  };
});
function handleReadonlyResult(payload) {
  if (!payload.memo)
    payload.value = Object.freeze(payload.value);
  return payload;
}
var $ZodCustom = /* @__PURE__ */ $constructor("$ZodCustom", (inst, def) => {
  $ZodCheck.init(inst, def);
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, _) => {
    return payload;
  };
  inst._zod.check = (payload) => {
    const input = payload.value;
    const r = def.fn(input);
    if (r instanceof Promise) {
      return r.then((r2) => handleRefineResult(r2, payload, input, inst));
    }
    handleRefineResult(r, payload, input, inst);
    return;
  };
});
function handleRefineResult(result, payload, input, inst) {
  if (!result) {
    const _iss = {
      code: "custom",
      input,
      inst,
      // incorporates params.error into issue reporting
      path: [...inst._zod.def.path ?? []],
      // incorporates params.error into issue reporting
      continue: !inst._zod.def.abort
      // params: inst._zod.def.params,
    };
    if (inst._zod.def.params)
      _iss.params = inst._zod.def.params;
    payload.issues.push(issue(_iss));
  }
}

// node_modules/zod/v4/core/memoizer.js
var $ZodCyclicError = class extends Error {
  constructor() {
    super(`Cannot parse a reference cycle that closes through a transform`);
    this.name = "ZodCyclicError";
  }
};
var STATE = "~memo";
var NO_ISSUES = [];
function isRef(value) {
  return value !== null && typeof value === "object";
}
function cloneIssues(issues) {
  return issues.map((iss) => iss.path ? { ...iss, path: iss.path.slice() } : { ...iss });
}
var recursive = /* @__PURE__ */ new WeakMap();
var NONE = 0;
var ASSUMED = 1;
var PROVEN = 2;
function isRecursive(inst, stack, resolve8) {
  const cached2 = recursive.get(inst);
  if (cached2 !== void 0)
    return cached2 ? PROVEN : NONE;
  if (stack.has(inst))
    return PROVEN;
  stack.add(inst);
  let result = NONE;
  const check = (child) => {
    if (result !== PROVEN && child?._zod) {
      const answer = isRecursive(child, stack, resolve8);
      if (answer > result)
        result = answer;
    }
  };
  const shape = (sh, spread) => {
    let answer = NONE;
    for (const key of Reflect.ownKeys(sh)) {
      const desc = Object.getOwnPropertyDescriptor(sh, key);
      if (spread && !desc.enumerable)
        continue;
      const child = desc.get ? ASSUMED : desc.value?._zod ? isRecursive(desc.value, stack, resolve8) : NONE;
      if (child > answer)
        answer = child;
    }
    return answer;
  };
  const merge2 = (answer) => {
    if (answer > result)
      result = answer;
  };
  const def = inst._zod.def;
  const kind = def.type;
  switch (kind) {
    case "object": {
      const raw = rawShape(def);
      merge2(raw ? shape(raw, true) : ASSUMED);
      check(def.catchall);
      break;
    }
    case "array":
      check(def.element);
      break;
    case "tuple":
      for (const el of def.items)
        check(el);
      check(def.rest);
      break;
    case "record":
    case "map":
      check(def.keyType);
      check(def.valueType);
      break;
    case "set":
      check(def.valueType);
      break;
    case "union":
      for (const el of def.options)
        check(el);
      break;
    case "intersection":
      check(def.left);
      check(def.right);
      break;
    case "optional":
    case "nullable":
    case "default":
    case "prefault":
    case "catch":
    case "readonly":
    case "nonoptional":
    case "promise":
    case "success":
      check(def.innerType);
      break;
    case "pipe":
      check(def.in);
      check(def.out);
      break;
    case "function":
      check(def.input);
      check(def.output);
      break;
    // `$ZodLazy` caches its inner on the def, so a resolved edge is followed exactly
    case "lazy": {
      const inner = def._cachedInner ?? (resolve8 ? inst._zod.innerType : void 0);
      merge2(inner ? isRecursive(inner, stack, false) : ASSUMED);
      break;
    }
    // a leaf by choice: `parts` are regex fragments, not data positions
    case "template_literal":
    // leaves
    case "string":
    case "number":
    case "int":
    case "boolean":
    case "bigint":
    case "symbol":
    case "undefined":
    case "null":
    case "void":
    case "never":
    case "any":
    case "unknown":
    case "date":
    case "nan":
    case "enum":
    case "literal":
    case "file":
    case "transform":
    case "custom":
      break;
    default: {
      kind;
      for (const key in def) {
        const desc = Object.getOwnPropertyDescriptor(def, key);
        if (!desc || desc.get)
          continue;
        const value = desc.value;
        if (!value || typeof value !== "object")
          continue;
        if (value._zod)
          check(value);
        else if (Array.isArray(value))
          for (const el of value)
            check(el);
      }
    }
  }
  stack.delete(inst);
  return settle(inst, result);
}
function settle(inst, answer) {
  if (answer !== ASSUMED)
    recursive.set(inst, answer === PROVEN);
  return answer;
}
function bucketFor(state, inst) {
  let bucket = state.buckets.get(inst);
  if (!bucket) {
    bucket = /* @__PURE__ */ new WeakMap();
    state.buckets.set(inst, bucket);
  }
  return bucket;
}
var handoff;
var open = [];
var memo = {
  alloc(_inst, payload, empty) {
    const bucket = handoff;
    if (!bucket)
      return empty;
    handoff = void 0;
    const entry = { value: empty, issues: null };
    bucket.set(payload.value, entry);
    open.push(entry);
    return empty;
  },
  guard(inst) {
    var _a3;
    (_a3 = inst._zod).deferred ?? (_a3.deferred = []);
    inst._zod.deferred.push(() => {
      const base2 = inst._zod.parse;
      const wrapped = (payload, ctx) => {
        if (ctx.direction !== "backward" && isBackEdge(ctx, payload.value))
          throw new $ZodCyclicError();
        return base2(payload, ctx);
      };
      inst._zod.parse = wrapped;
      if (inst._zod.run === base2)
        inst._zod.run = wrapped;
    });
  },
  attach(inst) {
    var _a3;
    let isRecursiveInst;
    let rechecked = false;
    let lastCtx;
    let lastBucket;
    (_a3 = inst._zod).deferred ?? (_a3.deferred = []);
    inst._zod.deferred.push(() => {
      const base2 = inst._zod.parse;
      const wrapped = (payload, ctx) => {
        if (isRecursiveInst === void 0) {
          const walked = isRecursive(inst, /* @__PURE__ */ new Set(), false);
          if (walked === NONE) {
            inst._zod.parse = base2;
            if (inst._zod.run === wrapped)
              inst._zod.run = base2;
            return base2(payload, ctx);
          }
          if (walked === PROVEN || rechecked)
            isRecursiveInst = true;
          else
            rechecked = true;
        }
        const input = payload.value;
        if (!isRef(input))
          return base2(payload, ctx);
        let state = ctx[STATE];
        if (!state) {
          state = { buckets: /* @__PURE__ */ new WeakMap(), backEdges: void 0 };
          ctx[STATE] = state;
        }
        let bucket;
        if (lastCtx === ctx) {
          bucket = lastBucket;
        } else {
          bucket = bucketFor(state, inst);
          lastCtx = ctx;
          lastBucket = bucket;
        }
        const hit = bucket.get(input);
        if (hit) {
          payload.value = hit.value;
          if (hit.issues) {
            if (hit.issues.length)
              payload.issues.push(...cloneIssues(hit.issues));
          } else {
            payload.memo = true;
            state.backEdges ?? (state.backEdges = /* @__PURE__ */ new WeakSet());
            state.backEdges.add(hit.value);
          }
          return payload;
        }
        handoff = bucket;
        const depth = open.length;
        const result = base2(payload, ctx);
        handoff = void 0;
        const entry = open.length > depth ? open.pop() : void 0;
        if (result instanceof Promise) {
          return result.then((r) => {
            if (entry)
              entry.issues = r.issues.length ? cloneIssues(r.issues) : NO_ISSUES;
            return r;
          });
        }
        if (entry)
          entry.issues = result.issues.length ? cloneIssues(result.issues) : NO_ISSUES;
        return result;
      };
      inst._zod.parse = wrapped;
      if (inst._zod.run === base2)
        inst._zod.run = wrapped;
    });
  }
};
function memoizer() {
  return memo;
}
function isBackEdge(ctx, value) {
  const backEdges = ctx[STATE]?.backEdges;
  return backEdges !== void 0 && isRef(value) && backEdges.has(value);
}

// node_modules/zod/v4/locales/en.js
var error = () => {
  const Sizable = {
    string: { unit: "characters", verb: "to have" },
    file: { unit: "bytes", verb: "to have" },
    array: { unit: "items", verb: "to have" },
    set: { unit: "items", verb: "to have" },
    map: { unit: "entries", verb: "to have" }
  };
  function getSizing(origin) {
    return Sizable[origin] ?? null;
  }
  const FormatDictionary = {
    regex: "input",
    email: "email address",
    url: "URL",
    emoji: "emoji",
    uuid: "UUID",
    uuidv4: "UUIDv4",
    uuidv6: "UUIDv6",
    nanoid: "nanoid",
    guid: "GUID",
    cuid: "cuid",
    cuid2: "cuid2",
    ulid: "ULID",
    xid: "XID",
    ksuid: "KSUID",
    datetime: "ISO datetime",
    date: "ISO date",
    time: "ISO time",
    duration: "ISO duration",
    ipv4: "IPv4 address",
    ipv6: "IPv6 address",
    mac: "MAC address",
    cidrv4: "IPv4 range",
    cidrv6: "IPv6 range",
    base64: "base64-encoded string",
    base64url: "base64url-encoded string",
    json_string: "JSON string",
    e164: "E.164 number",
    currency_code: "currency code",
    credit_card: "credit card number",
    iban: "IBAN",
    jwt: "JWT",
    template_literal: "input"
  };
  const TypeDictionary = {
    // Compatibility: "nan" -> "NaN" for display
    nan: "NaN"
    // All other type names omitted - they fall back to raw values via ?? operator
  };
  function getTypeName(type, input) {
    if (type === "number" && typeof input === "number" && !Number.isFinite(input)) {
      return String(input);
    }
    return TypeDictionary[type] ?? type;
  }
  return (issue2) => {
    switch (issue2.code) {
      case "invalid_type": {
        const expected = getTypeName(issue2.expected);
        const receivedType = parsedType(issue2.input);
        const received = getTypeName(receivedType, issue2.input);
        return `Invalid input: expected ${expected}, received ${received}`;
      }
      case "invalid_value":
        if (issue2.values.length === 1)
          return `Invalid input: expected ${stringifyPrimitive(issue2.values[0])}`;
        return `Invalid option: expected one of ${joinValues(issue2.values, "|")}`;
      case "too_big": {
        const adj = issue2.exact ? "exactly " : issue2.inclusive ? "<=" : "<";
        const sizing = getSizing(issue2.origin);
        if (sizing)
          return `Too big: expected ${issue2.origin ?? "value"} to have ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "elements"}`;
        return `Too big: expected ${issue2.origin ?? "value"} to be ${adj}${issue2.maximum.toString()}`;
      }
      case "too_small": {
        const adj = issue2.exact ? "exactly " : issue2.inclusive ? ">=" : ">";
        const sizing = getSizing(issue2.origin);
        if (sizing) {
          return `Too small: expected ${issue2.origin} to have ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
        }
        return `Too small: expected ${issue2.origin} to be ${adj}${issue2.minimum.toString()}`;
      }
      case "invalid_format": {
        const _issue = issue2;
        if (_issue.format === "starts_with") {
          return `Invalid string: must start with "${_issue.prefix}"`;
        }
        if (_issue.format === "ends_with")
          return `Invalid string: must end with "${_issue.suffix}"`;
        if (_issue.format === "includes")
          return `Invalid string: must include "${_issue.includes}"`;
        if (_issue.format === "regex")
          return `Invalid string: must match pattern ${_issue.pattern}`;
        return `Invalid ${FormatDictionary[_issue.format] ?? issue2.format}`;
      }
      case "not_multiple_of":
        return `Invalid number: must be a multiple of ${issue2.divisor}`;
      case "unrecognized_keys":
        return `Unrecognized key${issue2.keys.length > 1 ? "s" : ""}: ${joinValues(issue2.keys, ", ")}`;
      case "invalid_key":
        return `Invalid key in ${issue2.origin}`;
      case "invalid_union":
        if (issue2.options && Array.isArray(issue2.options) && issue2.options.length > 0) {
          const opts = issue2.options.map((o) => `'${o}'`).join(" | ");
          return `Invalid discriminator value. Expected ${opts}`;
        }
        if (issue2.inclusive === false) {
          return "Invalid input: more than one option matched";
        }
        return "Invalid input";
      case "invalid_element":
        return `Invalid value in ${issue2.origin}`;
      default:
        return `Invalid input`;
    }
  };
};
function en_default() {
  return {
    localeError: error()
  };
}

// node_modules/zod/v4/core/registries.js
var _a2;
var $ZodRegistry = class {
  constructor() {
    this._map = /* @__PURE__ */ new WeakMap();
    this._idmap = /* @__PURE__ */ new Map();
  }
  add(schema, ..._meta) {
    const meta2 = _meta[0];
    this._map.set(schema, meta2);
    if (meta2 && typeof meta2 === "object" && "id" in meta2) {
      this._idmap.set(meta2.id, schema);
    }
    return this;
  }
  clear() {
    this._map = /* @__PURE__ */ new WeakMap();
    this._idmap = /* @__PURE__ */ new Map();
    return this;
  }
  remove(schema) {
    const meta2 = this._map.get(schema);
    if (meta2 && typeof meta2 === "object" && "id" in meta2) {
      this._idmap.delete(meta2.id);
    }
    this._map.delete(schema);
    return this;
  }
  get(schema) {
    const p = schema._zod.parent;
    if (p) {
      const pm = { ...this.get(p) ?? {} };
      delete pm.id;
      const f = { ...pm, ...this._map.get(schema) };
      return Object.keys(f).length ? f : void 0;
    }
    return this._map.get(schema);
  }
  has(schema) {
    return this._map.has(schema);
  }
};
function registry() {
  return new $ZodRegistry();
}
(_a2 = globalThis).__zod_globalRegistry ?? (_a2.__zod_globalRegistry = registry());
var globalRegistry = globalThis.__zod_globalRegistry;

// node_modules/zod/v4/core/api.js
function snapshotChecks(def) {
  if (def.checks)
    def.checks = [...def.checks];
  return def;
}
// @__NO_SIDE_EFFECTS__
function _string(Class2, params) {
  return new Class2(snapshotChecks({ type: "string", ...normalizeParams(params) }));
}
// @__NO_SIDE_EFFECTS__
function _email(Class2, params) {
  return new Class2({
    type: "string",
    format: "email",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _guid(Class2, params) {
  return new Class2({
    type: "string",
    format: "guid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uuid(Class2, params) {
  return new Class2({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uuidv4(Class2, params) {
  return new Class2({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v4",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uuidv6(Class2, params) {
  return new Class2({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v6",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uuidv7(Class2, params) {
  return new Class2({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v7",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _url(Class2, params) {
  return new Class2({
    type: "string",
    format: "url",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _emoji2(Class2, params) {
  return new Class2({
    type: "string",
    format: "emoji",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _nanoid(Class2, params) {
  return new Class2({
    type: "string",
    format: "nanoid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _cuid(Class2, params) {
  return new Class2({
    type: "string",
    format: "cuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _cuid2(Class2, params) {
  return new Class2({
    type: "string",
    format: "cuid2",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _ulid(Class2, params) {
  return new Class2({
    type: "string",
    format: "ulid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _xid(Class2, params) {
  return new Class2({
    type: "string",
    format: "xid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _ksuid(Class2, params) {
  return new Class2({
    type: "string",
    format: "ksuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _ipv4(Class2, params) {
  return new Class2({
    type: "string",
    format: "ipv4",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _ipv6(Class2, params) {
  return new Class2({
    type: "string",
    format: "ipv6",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _cidrv4(Class2, params) {
  return new Class2({
    type: "string",
    format: "cidrv4",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _cidrv6(Class2, params) {
  return new Class2({
    type: "string",
    format: "cidrv6",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _base64(Class2, params) {
  return new Class2({
    type: "string",
    format: "base64",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _base64url(Class2, params) {
  return new Class2({
    type: "string",
    format: "base64url",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _e164(Class2, params) {
  return new Class2({
    type: "string",
    format: "e164",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _jwt(Class2, params) {
  return new Class2({
    type: "string",
    format: "jwt",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _isoDateTime(Class2, params) {
  return new Class2({
    type: "string",
    format: "datetime",
    check: "string_format",
    offset: false,
    local: false,
    precision: null,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _isoDate(Class2, params) {
  return new Class2({
    type: "string",
    format: "date",
    check: "string_format",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _isoTime(Class2, params) {
  return new Class2({
    type: "string",
    format: "time",
    check: "string_format",
    precision: null,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _isoDuration(Class2, params) {
  return new Class2({
    type: "string",
    format: "duration",
    check: "string_format",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _number(Class2, params) {
  return new Class2(snapshotChecks({ type: "number", checks: [], ...normalizeParams(params) }));
}
// @__NO_SIDE_EFFECTS__
function _int(Class2, params) {
  return new Class2({
    type: "number",
    check: "number_format",
    abort: false,
    format: "safeint",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _boolean(Class2, params) {
  return new Class2({
    type: "boolean",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _unknown(Class2) {
  return new Class2({
    type: "unknown"
  });
}
// @__NO_SIDE_EFFECTS__
function _never(Class2, params) {
  return new Class2({
    type: "never",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _lt(value, params) {
  return new $ZodCheckLessThan({
    check: "less_than",
    ...normalizeParams(params),
    value,
    inclusive: false
  });
}
// @__NO_SIDE_EFFECTS__
function _lte(value, params) {
  return new $ZodCheckLessThan({
    check: "less_than",
    ...normalizeParams(params),
    value,
    inclusive: true
  });
}
// @__NO_SIDE_EFFECTS__
function _gt(value, params) {
  return new $ZodCheckGreaterThan({
    check: "greater_than",
    ...normalizeParams(params),
    value,
    inclusive: false
  });
}
// @__NO_SIDE_EFFECTS__
function _gte(value, params) {
  return new $ZodCheckGreaterThan({
    check: "greater_than",
    ...normalizeParams(params),
    value,
    inclusive: true
  });
}
// @__NO_SIDE_EFFECTS__
function _multipleOf(value, params) {
  return new $ZodCheckMultipleOf({
    check: "multiple_of",
    ...normalizeParams(params),
    value
  });
}
// @__NO_SIDE_EFFECTS__
function _maxLength(maximum, params) {
  const ch = new $ZodCheckMaxLength({
    check: "max_length",
    ...normalizeParams(params),
    maximum
  });
  return ch;
}
// @__NO_SIDE_EFFECTS__
function _minLength(minimum, params) {
  return new $ZodCheckMinLength({
    check: "min_length",
    ...normalizeParams(params),
    minimum
  });
}
// @__NO_SIDE_EFFECTS__
function _length(length, params) {
  return new $ZodCheckLengthEquals({
    check: "length_equals",
    ...normalizeParams(params),
    length
  });
}
// @__NO_SIDE_EFFECTS__
function _regex(pattern, params) {
  return new $ZodCheckRegex({
    check: "string_format",
    format: "regex",
    ...normalizeParams(params),
    pattern
  });
}
// @__NO_SIDE_EFFECTS__
function _lowercase(params) {
  return new $ZodCheckLowerCase({
    check: "string_format",
    format: "lowercase",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uppercase(params) {
  return new $ZodCheckUpperCase({
    check: "string_format",
    format: "uppercase",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _includes(includes, params) {
  return new $ZodCheckIncludes({
    check: "string_format",
    format: "includes",
    ...normalizeParams(params),
    includes
  });
}
// @__NO_SIDE_EFFECTS__
function _startsWith(prefix, params) {
  return new $ZodCheckStartsWith({
    check: "string_format",
    format: "starts_with",
    ...normalizeParams(params),
    prefix
  });
}
// @__NO_SIDE_EFFECTS__
function _endsWith(suffix, params) {
  return new $ZodCheckEndsWith({
    check: "string_format",
    format: "ends_with",
    ...normalizeParams(params),
    suffix
  });
}
// @__NO_SIDE_EFFECTS__
function _overwrite(tx) {
  return new $ZodCheckOverwrite({
    check: "overwrite",
    tx
  });
}
// @__NO_SIDE_EFFECTS__
function _normalize(form) {
  return /* @__PURE__ */ _overwrite((input) => input.normalize(form));
}
// @__NO_SIDE_EFFECTS__
function _trim() {
  return /* @__PURE__ */ _overwrite((input) => input.trim());
}
// @__NO_SIDE_EFFECTS__
function _toLowerCase() {
  return /* @__PURE__ */ _overwrite((input) => input.toLowerCase());
}
// @__NO_SIDE_EFFECTS__
function _toUpperCase() {
  return /* @__PURE__ */ _overwrite((input) => input.toUpperCase());
}
// @__NO_SIDE_EFFECTS__
function _slugify() {
  return /* @__PURE__ */ _overwrite((input) => slugify(input));
}
// @__NO_SIDE_EFFECTS__
function _array(Class2, element, params) {
  return new Class2({
    type: "array",
    element,
    // get element() {
    //   return element;
    // },
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _custom(Class2, fn, _params) {
  const norm = normalizeParams(_params);
  norm.abort ?? (norm.abort = true);
  const schema = new Class2({
    type: "custom",
    check: "custom",
    fn,
    ...norm
  });
  return schema;
}
// @__NO_SIDE_EFFECTS__
function _refine(Class2, fn, _params) {
  const schema = new Class2({
    type: "custom",
    check: "custom",
    fn,
    ...normalizeParams(_params)
  });
  return schema;
}
// @__NO_SIDE_EFFECTS__
function _superRefine(fn, params) {
  const ch = /* @__PURE__ */ _check((payload) => {
    payload.addIssue = (issue2) => {
      if (typeof issue2 === "string") {
        payload.issues.push(issue(issue2, payload.value, ch._zod.def));
      } else {
        const _issue = issue2;
        if (_issue.fatal)
          _issue.continue = false;
        _issue.code ?? (_issue.code = "custom");
        if (!("input" in _issue))
          _issue.input = payload.value;
        _issue.inst ?? (_issue.inst = ch);
        _issue.continue ?? (_issue.continue = !ch._zod.def.abort);
        payload.issues.push(issue(_issue));
      }
    };
    return fn(payload.value, payload);
  }, params);
  return ch;
}
// @__NO_SIDE_EFFECTS__
function _check(fn, params) {
  const ch = new $ZodCheck({
    check: "custom",
    ...normalizeParams(params)
  });
  ch._zod.check = fn;
  return ch;
}

// node_modules/zod/v4/core/to-json-schema.js
function assignProps(target, ...sources) {
  for (const source of sources) {
    for (const key of Reflect.ownKeys(source)) {
      if (Object.prototype.propertyIsEnumerable.call(source, key)) {
        assignProp(target, key, source[key]);
      }
    }
  }
  return target;
}
function initializeContext(params) {
  let target = params?.target ?? "draft-2020-12";
  if (target === "draft-4")
    target = "draft-04";
  if (target === "draft-7")
    target = "draft-07";
  return {
    processors: params.processors ?? {},
    metadataRegistry: params?.metadata ?? globalRegistry,
    target,
    unrepresentable: params?.unrepresentable ?? "throw",
    override: params?.override ?? (() => {
    }),
    io: params?.io ?? "output",
    counter: 0,
    seen: /* @__PURE__ */ new Map(),
    sharedDefsExtractedFor: void 0,
    sharedEmitDoneFor: void 0,
    cycles: params?.cycles ?? "ref",
    reused: params?.reused ?? "inline",
    intersections: [],
    deferred: [],
    external: params?.external ?? void 0
  };
}
function handleUnrepresentable(schema, ctx, json2, params, message) {
  const result = typeof ctx.unrepresentable === "function" ? ctx.unrepresentable({ zodSchema: schema, path: params.path, message }) : ctx.unrepresentable;
  if (result === "any")
    return false;
  if (result === void 0 || result === "throw")
    throw new Error(message);
  Object.assign(json2, result);
  return true;
}
function processSchema(schema, ctx, _params = { path: [], schemaPath: [] }) {
  var _a3;
  const def = schema._zod.def;
  const seen = ctx.seen.get(schema);
  if (seen) {
    seen.count++;
    const isCycle = _params.schemaPath.includes(schema);
    if (isCycle) {
      seen.cycle = _params.path;
    }
    return seen.schema;
  }
  const result = { schema: {}, count: 1, cycle: void 0, path: _params.path };
  ctx.seen.set(schema, result);
  ctx.sharedDefsExtractedFor = void 0;
  ctx.sharedEmitDoneFor = void 0;
  const overrideSchema = schema._zod.toJSONSchema?.();
  if (overrideSchema) {
    result.schema = overrideSchema;
  } else {
    const params = {
      ..._params,
      schemaPath: [..._params.schemaPath, schema],
      path: _params.path
    };
    if (schema._zod.processJSONSchema) {
      schema._zod.processJSONSchema(ctx, result.schema, params);
    } else {
      const _json = result.schema;
      const processor = ctx.processors[def.type];
      if (!processor) {
        throw new Error(`[toJSONSchema]: Non-representable type encountered: ${def.type}`);
      }
      processor(schema, ctx, _json, params);
    }
    const parent = schema._zod.parent;
    if (parent) {
      if (!result.ref)
        result.ref = parent;
      processSchema(parent, ctx, params);
      ctx.seen.get(parent).isParent = true;
    }
  }
  const meta2 = ctx.metadataRegistry.get(schema);
  if (meta2)
    assignProps(result.schema, meta2);
  if (ctx.io === "input" && isTransforming(schema)) {
    delete result.schema.examples;
    delete result.schema.default;
  }
  if (ctx.io === "input" && "_prefault" in result.schema)
    (_a3 = result.schema).default ?? (_a3.default = result.schema._prefault);
  delete result.schema._prefault;
  const _result = ctx.seen.get(schema);
  return _result.schema;
}
function encodeJSONPointerSegment(segment) {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}
function extractDefs(ctx, schema) {
  const root = ctx.seen.get(schema);
  if (!root)
    throw new Error("Unprocessed schema. This is a bug in Zod.");
  if (ctx.external && ctx.sharedDefsExtractedFor === ctx.external)
    return;
  const idToSchema = /* @__PURE__ */ new Map();
  for (const entry of ctx.seen.entries()) {
    const id = ctx.metadataRegistry.get(entry[0])?.id;
    if (id) {
      const existing = idToSchema.get(id);
      if (existing && existing !== entry[0]) {
        throw new Error(`Duplicate schema id "${id}" detected during JSON Schema conversion. Two different schemas cannot share the same id when converted together.`);
      }
      idToSchema.set(id, entry[0]);
    }
  }
  const makeURI = (entry) => {
    const defsSegment = ctx.target === "draft-2020-12" ? "$defs" : "definitions";
    if (ctx.external) {
      const externalId = ctx.external.registry.get(entry[0])?.id;
      const uriGenerator = ctx.external.uri ?? ((id2) => id2);
      if (externalId) {
        return { ref: uriGenerator(externalId) };
      }
      const id = entry[1].defId ?? entry[1].schema.id ?? `schema${ctx.counter++}`;
      entry[1].defId = id;
      return { defId: id, ref: `${uriGenerator("__shared")}#/${defsSegment}/${encodeJSONPointerSegment(id)}` };
    }
    const uriPrefix = `#`;
    const defUriPrefix = `${uriPrefix}/${defsSegment}/`;
    if (entry[1] === root && !entry[1].schema.id) {
      return { ref: uriPrefix };
    }
    const defId = entry[1].schema.id ?? `__schema${ctx.counter++}`;
    return { defId, ref: defUriPrefix + encodeJSONPointerSegment(defId) };
  };
  const extractToDef = (entry) => {
    if (entry[1].schema.$ref) {
      return;
    }
    const seen = entry[1];
    const { ref, defId } = makeURI(entry);
    seen.def = { ...seen.schema };
    if (defId)
      seen.defId = defId;
    const schema2 = seen.schema;
    for (const key in schema2) {
      delete schema2[key];
    }
    schema2.$ref = ref;
  };
  if (ctx.cycles === "throw") {
    for (const entry of ctx.seen.entries()) {
      const seen = entry[1];
      if (seen.cycle) {
        throw new Error(`Cycle detected: #/${seen.cycle?.join("/")}/<root>

Set the \`cycles\` parameter to \`"ref"\` to resolve cyclical schemas with defs.`);
      }
    }
  }
  for (const entry of ctx.seen.entries()) {
    const seen = entry[1];
    if (schema === entry[0]) {
      extractToDef(entry);
      continue;
    }
    if (ctx.external) {
      const ext = ctx.external.registry.get(entry[0])?.id;
      if (schema !== entry[0] && ext) {
        extractToDef(entry);
        continue;
      }
    }
    const id = ctx.metadataRegistry.get(entry[0])?.id;
    if (id) {
      extractToDef(entry);
      continue;
    }
    if (seen.cycle) {
      extractToDef(entry);
      continue;
    }
    if (seen.count > 1) {
      if (ctx.reused === "ref") {
        extractToDef(entry);
      }
    }
  }
  if (ctx.external)
    ctx.sharedDefsExtractedFor = ctx.external;
}
function compactTypeUnion(schema) {
  const options = schema.anyOf;
  if (!Array.isArray(options) || options.length === 0 || schema.type !== void 0)
    return;
  const types = [];
  for (const option of options) {
    if (!option || typeof option !== "object")
      return;
    compactTypeUnion(option);
    const keys = Object.keys(option);
    if (keys.length !== 1 || keys[0] !== "type")
      return;
    const type = option.type;
    for (const member of Array.isArray(type) ? type : [type]) {
      if (typeof member !== "string")
        return;
      if (!types.includes(member))
        types.push(member);
    }
  }
  delete schema.anyOf;
  schema.type = types.length === 1 ? types[0] : types;
}
var FOLDABLE_KEYS = /* @__PURE__ */ new Set(["type", "properties", "required", "additionalProperties"]);
var UNION_KEYS = ["oneOf", "anyOf"];
function undeclaredConstraint(member) {
  const extra = member.additionalProperties;
  if (extra === void 0 || extra === false || typeof extra !== "object" || extra === null)
    return null;
  return Object.keys(extra).length ? extra : null;
}
function foldObjects(members2) {
  const objects = [];
  for (const member of members2) {
    if (typeof member !== "object" || member.type !== "object")
      return null;
    for (const key in member) {
      if (!FOLDABLE_KEYS.has(key))
        return null;
    }
    objects.push(member);
  }
  const properties = {};
  const required3 = /* @__PURE__ */ new Set();
  for (const object2 of objects) {
    for (const key in object2.properties) {
      if (Object.prototype.hasOwnProperty.call(properties, key))
        continue;
      const parts = [];
      for (const other of objects) {
        const part = other.properties?.[key] ?? undeclaredConstraint(other);
        if (part === null || part === void 0)
          continue;
        if (!parts.some((seen) => JSON.stringify(seen) === JSON.stringify(part)))
          parts.push(part);
      }
      const merged = parts.length === 1 ? parts[0] : foldObjects(parts) ?? { allOf: parts };
      assignProp(properties, key, merged);
    }
    for (const key of object2.required ?? [])
      required3.add(key);
  }
  const folded = { type: "object", properties };
  if (required3.size)
    folded.required = [...required3];
  if (objects.every((object2) => object2.additionalProperties === false)) {
    folded.additionalProperties = false;
  } else {
    const constraints = [];
    for (const object2 of objects) {
      const constraint = undeclaredConstraint(object2);
      if (constraint && !constraints.some((seen) => JSON.stringify(seen) === JSON.stringify(constraint)))
        constraints.push(constraint);
    }
    if (constraints.length === 1)
      folded.additionalProperties = constraints[0];
    else if (constraints.length > 1)
      folded.additionalProperties = { allOf: constraints };
  }
  return folded;
}
function foldIntersection(json2) {
  const allOf = json2.allOf;
  if (!Array.isArray(allOf) || allOf.length < 2)
    return;
  for (const key of FOLDABLE_KEYS)
    if (key in json2)
      return;
  const unions = allOf.filter((m) => UNION_KEYS.some((k) => Array.isArray(m[k])));
  let folded = null;
  if (!unions.length) {
    folded = foldObjects(allOf);
  } else {
    const union2 = unions[0];
    const keyword = UNION_KEYS.find((k) => Array.isArray(union2[k]));
    if (Object.keys(union2).length !== 1)
      return;
    const rest = allOf.filter((m) => m !== union2);
    const branches = union2[keyword].map((branch) => foldObjects([...rest, branch]));
    if (branches.some((b) => !b))
      return;
    folded = { [keyword]: branches };
  }
  if (!folded)
    return;
  delete json2.allOf;
  assignProps(json2, folded);
}
function finalize(ctx, schema) {
  const root = ctx.seen.get(schema);
  if (!root)
    throw new Error("Unprocessed schema. This is a bug in Zod.");
  const flattenRef = (zodSchema) => {
    const seen = ctx.seen.get(zodSchema);
    if (seen.ref === null)
      return;
    const schema2 = seen.def ?? seen.schema;
    const _cached = { ...schema2 };
    const ref = seen.ref;
    seen.ref = null;
    if (ref) {
      flattenRef(ref);
      const refSeen = ctx.seen.get(ref);
      const refSchema = refSeen.schema;
      if (refSchema.$ref && (ctx.target === "draft-07" || ctx.target === "draft-04" || ctx.target === "openapi-3.0")) {
        schema2.allOf = schema2.allOf ?? [];
        schema2.allOf.push(refSchema);
      } else {
        assignProps(schema2, refSchema);
      }
      assignProps(schema2, _cached);
      const isParentRef = zodSchema._zod.parent === ref;
      if (isParentRef) {
        for (const key in schema2) {
          if (key === "$ref" || key === "allOf")
            continue;
          if (!(key in _cached)) {
            delete schema2[key];
          }
        }
      }
      if (refSchema.$ref && refSeen.def) {
        for (const key in schema2) {
          if (key === "$ref" || key === "allOf")
            continue;
          if (key in refSeen.def && JSON.stringify(schema2[key]) === JSON.stringify(refSeen.def[key])) {
            delete schema2[key];
          }
        }
      }
    }
    const parent = zodSchema._zod.parent;
    if (parent && parent !== ref) {
      flattenRef(parent);
      const parentSeen = ctx.seen.get(parent);
      if (parentSeen?.schema.$ref) {
        schema2.$ref = parentSeen.schema.$ref;
        if (parentSeen.def) {
          for (const key in schema2) {
            if (key === "$ref" || key === "allOf")
              continue;
            if (key in parentSeen.def && JSON.stringify(schema2[key]) === JSON.stringify(parentSeen.def[key])) {
              delete schema2[key];
            }
          }
        }
      }
    }
    ctx.override({
      zodSchema,
      jsonSchema: schema2,
      path: seen.path ?? []
    });
  };
  if (!ctx.external || ctx.sharedEmitDoneFor !== ctx.external) {
    for (const entry of [...ctx.seen.entries()].reverse()) {
      flattenRef(entry[0]);
    }
    if (ctx.target !== "openapi-3.0") {
      for (const entry of ctx.seen.entries()) {
        compactTypeUnion(entry[1].def ?? entry[1].schema);
      }
    }
    for (const rewrite of ctx.deferred)
      rewrite();
    if (ctx.intersections.length) {
      const carriers = /* @__PURE__ */ new Map();
      for (const seen of ctx.seen.values()) {
        for (const json2 of [seen.schema, seen.def]) {
          const allOf = json2?.allOf;
          if (!Array.isArray(allOf))
            continue;
          const existing = carriers.get(allOf);
          if (existing)
            existing.push(json2);
          else
            carriers.set(allOf, [json2]);
        }
      }
      for (const allOf of ctx.intersections) {
        for (const json2 of carriers.get(allOf) ?? [])
          foldIntersection(json2);
      }
    }
  }
  const result = {};
  if (ctx.target === "draft-2020-12") {
    result.$schema = "https://json-schema.org/draft/2020-12/schema";
  } else if (ctx.target === "draft-07") {
    result.$schema = "http://json-schema.org/draft-07/schema#";
  } else if (ctx.target === "draft-04") {
    result.$schema = "http://json-schema.org/draft-04/schema#";
  } else if (ctx.target === "openapi-3.0") {
  } else {
  }
  if (ctx.external?.uri) {
    const id = ctx.external.registry.get(schema)?.id;
    if (!id)
      throw new Error("Schema is missing an `id` property");
    result.$id = ctx.external.uri(id);
  }
  assignProps(result, root.defId ? root.schema : root.def ?? root.schema);
  const rootMetaId = ctx.metadataRegistry.get(schema)?.id;
  if (rootMetaId !== void 0 && result.id === rootMetaId)
    delete result.id;
  const defs = ctx.external?.defs ?? {};
  if (!ctx.external || ctx.sharedEmitDoneFor !== ctx.external) {
    for (const entry of ctx.seen.entries()) {
      const seen = entry[1];
      if (seen.def && seen.defId) {
        if (seen.def.id === seen.defId)
          delete seen.def.id;
        assignProp(defs, seen.defId, seen.def);
      }
    }
  }
  if (ctx.external)
    ctx.sharedEmitDoneFor = ctx.external;
  if (ctx.external) {
  } else {
    if (Object.keys(defs).length > 0) {
      if (ctx.target === "draft-2020-12") {
        result.$defs = defs;
      } else {
        result.definitions = defs;
      }
    }
  }
  try {
    const finalized = JSON.parse(JSON.stringify(result));
    Object.defineProperty(finalized, "~standard", {
      value: {
        ...schema["~standard"],
        jsonSchema: {
          input: createStandardJSONSchemaMethod(schema, "input", ctx.processors),
          output: createStandardJSONSchemaMethod(schema, "output", ctx.processors)
        }
      },
      enumerable: false,
      writable: false
    });
    return finalized;
  } catch (_err) {
    throw new Error("Error converting schema to JSON.");
  }
}
function isTransforming(_schema, _ctx) {
  const ctx = _ctx ?? { seen: /* @__PURE__ */ new Set() };
  if (ctx.seen.has(_schema))
    return false;
  ctx.seen.add(_schema);
  const def = _schema._zod.def;
  if (def.type === "transform")
    return true;
  if (def.type === "array")
    return isTransforming(def.element, ctx);
  if (def.type === "set")
    return isTransforming(def.valueType, ctx);
  if (def.type === "lazy")
    return isTransforming(def.getter(), ctx);
  if (def.type === "promise" || def.type === "optional" || def.type === "nonoptional" || def.type === "nullable" || def.type === "readonly" || def.type === "default" || def.type === "prefault" || def.type === "catch") {
    return isTransforming(def.innerType, ctx);
  }
  if (def.type === "intersection") {
    return isTransforming(def.left, ctx) || isTransforming(def.right, ctx);
  }
  if (def.type === "record" || def.type === "map") {
    return isTransforming(def.keyType, ctx) || isTransforming(def.valueType, ctx);
  }
  if (def.type === "pipe") {
    if (_schema._zod.traits.has("$ZodCodec"))
      return true;
    return isTransforming(def.in, ctx) || isTransforming(def.out, ctx);
  }
  if (def.type === "object") {
    for (const key in def.shape) {
      if (isTransforming(def.shape[key], ctx))
        return true;
    }
    return false;
  }
  if (def.type === "union") {
    for (const option of def.options) {
      if (isTransforming(option, ctx))
        return true;
    }
    return false;
  }
  if (def.type === "tuple") {
    for (const item of def.items) {
      if (isTransforming(item, ctx))
        return true;
    }
    if (def.rest && isTransforming(def.rest, ctx))
      return true;
    return false;
  }
  return false;
}
var createToJSONSchemaMethod = (schema, processors = {}) => (params) => {
  const ctx = initializeContext({ ...params, processors });
  processSchema(schema, ctx);
  extractDefs(ctx, schema);
  return finalize(ctx, schema);
};
var createStandardJSONSchemaMethod = (schema, io, processors = {}) => (params) => {
  const { libraryOptions, target } = params ?? {};
  const ctx = initializeContext({ ...libraryOptions ?? {}, target, io, processors });
  processSchema(schema, ctx);
  extractDefs(ctx, schema);
  return finalize(ctx, schema);
};

// node_modules/zod/v4/core/json-schema-processors.js
var narrowMin = (agg, key, value) => {
  if (agg[key] === void 0 || value > agg[key])
    agg[key] = value;
};
var narrowMax = (agg, key, value) => {
  if (agg[key] === void 0 || value < agg[key])
    agg[key] = value;
};
var narrowBoth = (agg, value) => {
  narrowMin(agg, "minimum", value);
  narrowMax(agg, "maximum", value);
};
var addDivisor = (agg, value) => {
  agg.multipleOf ?? (agg.multipleOf = []);
  if (!agg.multipleOf.includes(value))
    agg.multipleOf.push(value);
};
var addPattern = (agg, pattern) => {
  agg.patterns ?? (agg.patterns = /* @__PURE__ */ new Set());
  agg.patterns.add(pattern);
};
var intersectMime = (agg, mime) => {
  agg.mime = agg.mime ? agg.mime.filter((m) => mime.includes(m)) : [...mime];
};
var setFormat = (agg, format) => {
  agg.format = format;
  if (format.includes("int"))
    agg.isInt = true;
};
var minContributor = (agg, def) => narrowMin(agg, "minimum", def.minimum);
var maxContributor = (agg, def) => narrowMax(agg, "maximum", def.maximum);
var formatContributor = (ranges) => (agg, def) => {
  setFormat(agg, def.format);
  const [minimum, maximum] = ranges[def.format];
  narrowMin(agg, "minimum", minimum);
  narrowMax(agg, "maximum", maximum);
};
var contributors = {
  greater_than: (agg, def) => narrowMin(agg, def.inclusive ? "minimum" : "exclusiveMinimum", def.value),
  less_than: (agg, def) => narrowMax(agg, def.inclusive ? "maximum" : "exclusiveMaximum", def.value),
  multiple_of: (agg, def) => addDivisor(agg, def.value),
  number_format: formatContributor(NUMBER_FORMAT_RANGES),
  bigint_format: formatContributor(BIGINT_FORMAT_RANGES),
  min_length: minContributor,
  max_length: maxContributor,
  length_equals: (agg, def) => narrowBoth(agg, def.length),
  min_size: minContributor,
  max_size: maxContributor,
  size_equals: (agg, def) => narrowBoth(agg, def.size),
  string_format: (agg, def) => {
    setFormat(agg, def.format);
    if (def.pattern)
      addPattern(agg, def.pattern);
    if (def.format === "base64" || def.format === "base64url")
      agg.contentEncoding = def.format;
    if (def.local || def.precision === -1)
      agg.laxFormat = true;
  },
  mime_type: (agg, def) => intersectMime(agg, def.mime)
};
function aggregateChecks(schema) {
  const agg = {};
  const def = schema._zod.def;
  const list = schema._zod.traits.has("$ZodCheck") ? [schema, ...def.checks ?? []] : def.checks ?? [];
  for (const ch of list)
    contributors[ch._zod.def.check]?.(agg, ch._zod.def);
  const bag = schema._zod.bag;
  if (bag.minimum !== void 0)
    narrowMin(agg, "minimum", bag.minimum);
  if (bag.exclusiveMinimum !== void 0)
    narrowMin(agg, "exclusiveMinimum", bag.exclusiveMinimum);
  if (bag.maximum !== void 0)
    narrowMax(agg, "maximum", bag.maximum);
  if (bag.exclusiveMaximum !== void 0)
    narrowMax(agg, "exclusiveMaximum", bag.exclusiveMaximum);
  if (bag.multipleOf !== void 0)
    addDivisor(agg, bag.multipleOf);
  if (bag.format !== void 0) {
    agg.format ?? (agg.format = bag.format);
    if (bag.format.includes("int"))
      agg.isInt = true;
  }
  if (bag.mime)
    intersectMime(agg, bag.mime);
  for (const pattern of bag.patterns ?? [])
    addPattern(agg, pattern);
  return agg;
}
var formatMap = {
  guid: "uuid",
  url: "uri",
  datetime: "date-time",
  json_string: "json-string",
  regex: ""
  // do not set
};
var exactPatterns = /* @__PURE__ */ new Map([
  [base64Charset, base64],
  [base64urlCharset, base64url]
]);
var exactPattern = (p) => exactPatterns.get(p) ?? p;
var stringProcessor = (schema, ctx, _json, _params) => {
  const json2 = _json;
  json2.type = "string";
  const { minimum, maximum, format, patterns, contentEncoding, laxFormat } = aggregateChecks(schema);
  if (typeof minimum === "number")
    json2.minLength = minimum;
  if (typeof maximum === "number")
    json2.maxLength = maximum;
  if (format) {
    json2.format = formatMap[format] ?? format;
    if (json2.format === "")
      delete json2.format;
    if (format === "time" || laxFormat) {
      delete json2.format;
    }
  }
  if (contentEncoding)
    json2.contentEncoding = contentEncoding;
  if (patterns && patterns.size > 0) {
    const patternList = [...patterns].map(exactPattern);
    if (patternList.length === 1)
      json2.pattern = patternList[0].source;
    else if (patternList.length > 1) {
      json2.allOf = [
        ...patternList.map((regex) => ({
          ...ctx.target === "draft-07" || ctx.target === "draft-04" || ctx.target === "openapi-3.0" ? { type: "string" } : {},
          pattern: regex.source
        }))
      ];
    }
  }
};
var numberProcessor = (schema, ctx, _json, params) => {
  const json2 = _json;
  const { minimum, maximum, multipleOf, exclusiveMaximum, exclusiveMinimum, isInt } = aggregateChecks(schema);
  json2.type = isInt ? "integer" : "number";
  const exMin = typeof exclusiveMinimum === "number" && exclusiveMinimum >= (minimum ?? Number.NEGATIVE_INFINITY);
  const exMax = typeof exclusiveMaximum === "number" && exclusiveMaximum <= (maximum ?? Number.POSITIVE_INFINITY);
  const legacy = ctx.target === "draft-04" || ctx.target === "openapi-3.0";
  if (exMin) {
    if (legacy) {
      json2.minimum = exclusiveMinimum;
      json2.exclusiveMinimum = true;
    } else {
      json2.exclusiveMinimum = exclusiveMinimum;
    }
  } else if (typeof minimum === "number") {
    json2.minimum = minimum;
  }
  if (exMax) {
    if (legacy) {
      json2.maximum = exclusiveMaximum;
      json2.exclusiveMaximum = true;
    } else {
      json2.exclusiveMaximum = exclusiveMaximum;
    }
  } else if (typeof maximum === "number") {
    json2.maximum = maximum;
  }
  if (multipleOf) {
    const divisors = /* @__PURE__ */ new Set();
    for (const divisor of multipleOf) {
      if (Number.isFinite(divisor) && divisor !== 0)
        divisors.add(Math.abs(divisor));
      else
        handleUnrepresentable(schema, ctx, json2, params, `A multipleOf divisor of ${divisor} cannot be represented in JSON Schema`);
    }
    const [first, ...rest] = divisors;
    if (first !== void 0)
      json2.multipleOf = first;
    if (rest.length)
      json2.allOf = [...json2.allOf ?? [], ...rest.map((m) => ({ multipleOf: m }))];
  }
};
var booleanProcessor = (_schema, _ctx, json2, _params) => {
  json2.type = "boolean";
};
var neverProcessor = (_schema, _ctx, json2, _params) => {
  json2.not = {};
};
var unknownProcessor = (_schema, _ctx, _json, _params) => {
};
var enumProcessor = (schema, _ctx, json2, _params) => {
  const def = schema._zod.def;
  const values = getEnumValues(def.entries);
  if (values.length === 0) {
    json2.not = {};
    return;
  }
  if (values.every((v) => typeof v === "number"))
    json2.type = "number";
  if (values.every((v) => typeof v === "string"))
    json2.type = "string";
  json2.enum = values;
};
var literalProcessor = (schema, ctx, json2, params) => {
  const def = schema._zod.def;
  if (def.values.length === 0) {
    json2.not = {};
    return;
  }
  const vals = [];
  for (const val of def.values) {
    if (val === void 0) {
      if (handleUnrepresentable(schema, ctx, json2, params, "Literal `undefined` cannot be represented in JSON Schema"))
        return;
    } else if (typeof val === "bigint") {
      if (handleUnrepresentable(schema, ctx, json2, params, "BigInt literals cannot be represented in JSON Schema"))
        return;
      vals.push(Number(val));
    } else {
      vals.push(val);
    }
  }
  if (vals.length === 0) {
  } else if (vals.length === 1) {
    const val = vals[0];
    json2.type = val === null ? "null" : typeof val;
    if (ctx.target === "draft-04" || ctx.target === "openapi-3.0") {
      json2.enum = [val];
    } else {
      json2.const = val;
    }
  } else {
    if (vals.every((v) => typeof v === "number"))
      json2.type = "number";
    if (vals.every((v) => typeof v === "string"))
      json2.type = "string";
    if (vals.every((v) => typeof v === "boolean"))
      json2.type = "boolean";
    if (vals.every((v) => v === null))
      json2.type = "null";
    json2.enum = vals;
  }
};
var customProcessor = (schema, ctx, json2, params) => {
  handleUnrepresentable(schema, ctx, json2, params, "Custom types cannot be represented in JSON Schema");
};
var transformProcessor = (schema, ctx, json2, params) => {
  handleUnrepresentable(schema, ctx, json2, params, "Transforms cannot be represented in JSON Schema");
};
var arrayProcessor = (schema, ctx, _json, params) => {
  const json2 = _json;
  const def = schema._zod.def;
  const { minimum, maximum } = aggregateChecks(schema);
  if (typeof minimum === "number")
    json2.minItems = minimum;
  if (typeof maximum === "number")
    json2.maxItems = maximum;
  json2.type = "array";
  json2.items = processSchema(def.element, ctx, {
    ...params,
    path: [...params.path, "items"]
  });
};
function inputOptin(schema) {
  const def = schema._zod.def;
  if (def.type === "pipe" && def.in._zod.traits.has("$ZodTransform")) {
    return inputOptin(def.out);
  }
  if (def.type === "catch") {
    return inputOptin(def.innerType);
  }
  return schema._zod.optin;
}
var objectProcessor = (schema, ctx, _json, params) => {
  const json2 = _json;
  const def = schema._zod.def;
  const shape = def.shape;
  const symbolKeys = Object.getOwnPropertySymbols(shape);
  if (symbolKeys.length && handleUnrepresentable(schema, ctx, json2, params, "Symbol keys cannot be represented in JSON Schema")) {
    return;
  }
  json2.type = "object";
  json2.properties = {};
  for (const key in shape) {
    assignProp(json2.properties, key, processSchema(shape[key], ctx, {
      ...params,
      path: [...params.path, "properties", key]
    }));
  }
  const requiredKeys = [];
  for (const key of Object.keys(shape)) {
    const field = def.shape[key];
    if (ctx.io === "input" ? inputOptin(field) === void 0 : field._zod.optout === void 0) {
      requiredKeys.push(key);
    }
  }
  if (requiredKeys.length > 0) {
    json2.required = requiredKeys;
  }
  if (def.catchall?._zod.def.type === "never") {
    json2.additionalProperties = false;
  } else if (!def.catchall) {
    if (ctx.io === "output")
      json2.additionalProperties = false;
  } else if (def.catchall) {
    json2.additionalProperties = processSchema(def.catchall, ctx, {
      ...params,
      path: [...params.path, "additionalProperties"]
    });
  }
};
var unionProcessor = (schema, ctx, json2, params) => {
  const def = schema._zod.def;
  const isExclusive = def.inclusive === false;
  const options = def.options.map((x, i) => processSchema(x, ctx, {
    ...params,
    path: [...params.path, isExclusive ? "oneOf" : "anyOf", i]
  }));
  if (isExclusive) {
    json2.oneOf = options;
  } else {
    json2.anyOf = options;
  }
};
var intersectionProcessor = (schema, ctx, json2, params) => {
  const def = schema._zod.def;
  const a = processSchema(def.left, ctx, {
    ...params,
    path: [...params.path, "allOf", 0]
  });
  const b = processSchema(def.right, ctx, {
    ...params,
    path: [...params.path, "allOf", 1]
  });
  const isSimpleIntersection = (val) => "allOf" in val && Object.keys(val).length === 1;
  const allOf = [
    ...isSimpleIntersection(a) ? a.allOf : [a],
    ...isSimpleIntersection(b) ? b.allOf : [b]
  ];
  json2.allOf = allOf;
  ctx.intersections.push(allOf);
};
var nullableProcessor = (schema, ctx, json2, params) => {
  const def = schema._zod.def;
  const inner = processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  if (ctx.target === "openapi-3.0") {
    seen.ref = def.innerType;
    json2.nullable = true;
  } else {
    json2.anyOf = [inner, { type: "null" }];
  }
};
var nonoptionalProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
};
var UNREPRESENTABLE_DEFAULT = Symbol();
function serializeDefaultValue(value, schema, ctx, json2, params) {
  let unrepresentable = false;
  const serialized = JSON.stringify(value, (_, val) => {
    if (typeof val !== "bigint")
      return val;
    unrepresentable = true;
    return null;
  });
  if (!unrepresentable)
    return JSON.parse(serialized);
  handleUnrepresentable(schema, ctx, json2, params, "BigInt defaults cannot be represented in JSON Schema");
  return UNREPRESENTABLE_DEFAULT;
}
var defaultProcessor = (schema, ctx, json2, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  const value = serializeDefaultValue(def.defaultValue, schema, ctx, json2, params);
  if (value !== UNREPRESENTABLE_DEFAULT)
    json2.default = value;
};
var prefaultProcessor = (schema, ctx, json2, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  if (ctx.io !== "input")
    return;
  const value = serializeDefaultValue(def.defaultValue, schema, ctx, json2, params);
  if (value !== UNREPRESENTABLE_DEFAULT)
    json2._prefault = value;
};
var catchProcessor = (schema, ctx, json2, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  let catchValue;
  try {
    catchValue = def.catchValue(void 0);
  } catch {
    handleUnrepresentable(schema, ctx, json2, params, "Dynamic catch values are not supported in JSON Schema");
    return;
  }
  json2.default = catchValue;
};
var pipeProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  const inIsTransform = def.in._zod.traits.has("$ZodTransform");
  const innerType = ctx.io === "input" ? inIsTransform ? def.out : def.in : def.out;
  processSchema(innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = innerType;
};
var readonlyProcessor = (schema, ctx, json2, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  json2.readOnly = true;
};
var optionalProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
};

// node_modules/zod/v4/classic/errors.js
var _installedErrorProtos = /* @__PURE__ */ new WeakSet([Object.prototype, Error.prototype]);
function _lazyMethod(proto, key, make) {
  Object.defineProperty(proto, key, {
    configurable: true,
    enumerable: false,
    get() {
      const value = make(this);
      Object.defineProperty(this, key, { value, configurable: true, writable: true });
      return value;
    },
    set(value) {
      Object.defineProperty(this, key, { value, configurable: true, writable: true });
    }
  });
}
var initializer2 = (inst, issues) => {
  $ZodError.init(inst, issues);
  inst.name = "ZodError";
  const proto = Object.getPrototypeOf(inst);
  if (_installedErrorProtos.has(proto))
    return;
  _installedErrorProtos.add(proto);
  _lazyMethod(proto, "format", (self) => (mapper) => formatError(self, mapper));
  _lazyMethod(proto, "flatten", (self) => (mapper) => flattenError(self, mapper));
  _lazyMethod(proto, "addIssue", (self) => (issue2) => {
    self.issues.push(issue2);
    self.message = JSON.stringify(self.issues, jsonStringifyReplacer, 2);
  });
  _lazyMethod(proto, "addIssues", (self) => (issues2) => {
    self.issues.push(...issues2);
    self.message = JSON.stringify(self.issues, jsonStringifyReplacer, 2);
  });
  Object.defineProperty(proto, "isEmpty", {
    configurable: true,
    enumerable: false,
    get() {
      return this.issues.length === 0;
    }
  });
};
var ZodRealError = /* @__PURE__ */ $constructor("ZodError", initializer2, void 0, {
  Parent: Error
});

// node_modules/zod/v4/classic/parse.js
var parse = /* @__PURE__ */ _parse(ZodRealError);
var parseAsync = /* @__PURE__ */ _parseAsync(ZodRealError);
var safeParse = /* @__PURE__ */ _safeParse(ZodRealError);
var safeParseAsync = /* @__PURE__ */ _safeParseAsync(ZodRealError);
var encode = /* @__PURE__ */ _encode(ZodRealError);
var decode = /* @__PURE__ */ _decode(ZodRealError);
var encodeAsync = /* @__PURE__ */ _encodeAsync(ZodRealError);
var decodeAsync = /* @__PURE__ */ _decodeAsync(ZodRealError);
var safeEncode = /* @__PURE__ */ _safeEncode(ZodRealError);
var safeDecode = /* @__PURE__ */ _safeDecode(ZodRealError);
var safeEncodeAsync = /* @__PURE__ */ _safeEncodeAsync(ZodRealError);
var safeDecodeAsync = /* @__PURE__ */ _safeDecodeAsync(ZodRealError);

// node_modules/zod/v4/classic/schemas.js
function _ensureDefaultLocale() {
  if (!globalConfig.localeError)
    config(en_default());
}
function _ensureDefaultMemoizer() {
  if (!globalConfig.memoizer)
    config({ memoizer: memoizer() });
}
var ZodType = /* @__PURE__ */ $constructor("ZodType", (inst, def) => {
  _ensureDefaultLocale();
  $ZodType.init(inst, def);
  inst.def = def;
  inst.type = def.type;
  return inst;
}, {
  check(...chks) {
    const def = this.def;
    return this.clone(util_exports.mergeDefs(def, {
      checks: [
        ...def.checks ?? [],
        ...chks.map((ch) => typeof ch === "function" ? { _zod: { check: ch, def: { check: "custom" }, onattach: [] } } : ch)
      ]
    }), { parent: true });
  },
  with(...chks) {
    return this.check(...chks);
  },
  clone(def, params) {
    return clone(this, def, params);
  },
  brand() {
    return this;
  },
  register(reg, meta2) {
    reg.add(this, meta2);
    return this;
  },
  refine(check, params) {
    return this.check(refine(check, params));
  },
  superRefine(refinement, params) {
    return this.check(superRefine(refinement, params));
  },
  overwrite(fn) {
    return this.check(_overwrite(fn));
  },
  optional() {
    return optional(this);
  },
  exactOptional() {
    return exactOptional(this);
  },
  nullable() {
    return nullable(this);
  },
  nullish() {
    return optional(nullable(this));
  },
  nonoptional(params) {
    return nonoptional(this, params);
  },
  array() {
    return array(this);
  },
  or(arg) {
    return union([this, arg]);
  },
  and(arg) {
    return intersection(this, arg);
  },
  transform(tx) {
    return pipe(this, transform(tx));
  },
  default(d) {
    return _default(this, d);
  },
  prefault(d) {
    return prefault(this, d);
  },
  catch(params) {
    return _catch(this, params);
  },
  pipe(target) {
    return pipe(this, target);
  },
  readonly() {
    return readonly(this);
  },
  describe(description) {
    const cl = this.clone();
    globalRegistry.add(cl, { description });
    return cl;
  },
  meta(...args) {
    if (args.length === 0)
      return globalRegistry.get(this);
    const cl = this.clone();
    globalRegistry.add(cl, args[0]);
    return cl;
  },
  isOptional() {
    return this.safeParse(void 0).success;
  },
  isNullable() {
    return this.safeParse(null).success;
  },
  apply(fn, ...args) {
    return args.length === 0 ? fn(this) : fn(this, ...args);
  },
  // Overrides core's `~standard` to add `jsonSchema`. Must stay a prototype entry: redefining it per instance demotes instances to dictionary mode.
  get "~standard"() {
    return util_exports.hide(this, "~standard", {
      ...standardProps(this),
      jsonSchema: {
        input: createStandardJSONSchemaMethod(this, "input"),
        output: createStandardJSONSchemaMethod(this, "output")
      }
    });
  },
  set "~standard"(value) {
    util_exports.own(this, "~standard", value);
  },
  parse: function _parse2(data, params) {
    return parse(this, data, params, { callee: _parse2 });
  },
  parseAsync: async function _parseAsync2(data, params) {
    return await parseAsync(this, data, params, { callee: _parseAsync2 });
  },
  safeParse(data, params) {
    return safeParse(this, data, params);
  },
  async safeParseAsync(data, params) {
    return safeParseAsync(this, data, params);
  },
  // `spa` is an alias: same function object as `safeParseAsync`, as before.
  get spa() {
    return this?.safeParseAsync;
  },
  set spa(value) {
    util_exports.own(this, "spa", value);
  },
  validate(data, params) {
    return validate(this, data, params);
  },
  validateAsync(data, params) {
    return validateAsync(this, data, params);
  },
  encode: function _encode2(data, params) {
    return encode(this, data, params, { callee: _encode2 });
  },
  decode: function _decode2(data, params) {
    return decode(this, data, params, { callee: _decode2 });
  },
  encodeAsync: async function _encodeAsync2(data, params) {
    return await encodeAsync(this, data, params, { callee: _encodeAsync2 });
  },
  decodeAsync: async function _decodeAsync2(data, params) {
    return await decodeAsync(this, data, params, { callee: _decodeAsync2 });
  },
  safeEncode(data, params) {
    return safeEncode(this, data, params);
  },
  safeDecode(data, params) {
    return safeDecode(this, data, params);
  },
  async safeEncodeAsync(data, params) {
    return safeEncodeAsync(this, data, params);
  },
  async safeDecodeAsync(data, params) {
    return safeDecodeAsync(this, data, params);
  },
  toJSONSchema(params) {
    return createToJSONSchemaMethod(this, {})(params);
  },
  // Reads through to the registry on every access, so it must not cache.
  get description() {
    return globalRegistry.get(this)?.description;
  },
  // No setter: `schema._def = x` throws, as it did when `_def` was a non-writable own property.
  get _def() {
    return this._zod.def;
  }
});
var _ZodString = /* @__PURE__ */ $constructor(
  "_ZodString",
  (inst, def) => {
    $ZodString.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json2, params) => stringProcessor(inst, ctx, json2, params);
  },
  /* @__PURE__ */ util_exports.derived({
    format: (inst) => aggregateChecks(inst).format ?? null,
    minLength: (inst) => aggregateChecks(inst).minimum ?? null,
    maxLength: (inst) => aggregateChecks(inst).maximum ?? null
  }, {
    regex(...args) {
      return this.check(_regex(...args));
    },
    includes(...args) {
      return this.check(_includes(...args));
    },
    startsWith(...args) {
      return this.check(_startsWith(...args));
    },
    endsWith(...args) {
      return this.check(_endsWith(...args));
    },
    min(...args) {
      return this.check(_minLength(...args));
    },
    max(...args) {
      return this.check(_maxLength(...args));
    },
    length(...args) {
      return this.check(_length(...args));
    },
    nonempty(...args) {
      return this.check(_minLength(1, ...args));
    },
    lowercase(params) {
      return this.check(_lowercase(params));
    },
    uppercase(params) {
      return this.check(_uppercase(params));
    },
    trim() {
      return this.check(_trim());
    },
    normalize(...args) {
      return this.check(_normalize(...args));
    },
    toLowerCase() {
      return this.check(_toLowerCase());
    },
    toUpperCase() {
      return this.check(_toUpperCase());
    },
    slugify() {
      return this.check(_slugify());
    }
  })
);
var ZodString = /* @__PURE__ */ $constructor("ZodString", (inst, def) => {
  $ZodString.init(inst, def);
  _ZodString.init(inst, def);
}, {
  email(params) {
    return this.check(_email(ZodEmail, params));
  },
  url(params) {
    return this.check(_url(ZodURL, params));
  },
  jwt(params) {
    return this.check(_jwt(ZodJWT, params));
  },
  emoji(params) {
    return this.check(_emoji2(ZodEmoji, params));
  },
  guid(params) {
    return this.check(_guid(ZodGUID, params));
  },
  uuid(params) {
    return this.check(_uuid(ZodUUID, params));
  },
  uuidv4(params) {
    return this.check(_uuidv4(ZodUUID, params));
  },
  uuidv6(params) {
    return this.check(_uuidv6(ZodUUID, params));
  },
  uuidv7(params) {
    return this.check(_uuidv7(ZodUUID, params));
  },
  nanoid(params) {
    return this.check(_nanoid(ZodNanoID, params));
  },
  cuid(params) {
    return this.check(_cuid(ZodCUID, params));
  },
  cuid2(params) {
    return this.check(_cuid2(ZodCUID2, params));
  },
  ulid(params) {
    return this.check(_ulid(ZodULID, params));
  },
  base64(params) {
    return this.check(_base64(ZodBase64, params));
  },
  base64url(params) {
    return this.check(_base64url(ZodBase64URL, params));
  },
  xid(params) {
    return this.check(_xid(ZodXID, params));
  },
  ksuid(params) {
    return this.check(_ksuid(ZodKSUID, params));
  },
  ipv4(params) {
    return this.check(_ipv4(ZodIPv4, params));
  },
  ipv6(params) {
    return this.check(_ipv6(ZodIPv6, params));
  },
  cidrv4(params) {
    return this.check(_cidrv4(ZodCIDRv4, params));
  },
  cidrv6(params) {
    return this.check(_cidrv6(ZodCIDRv6, params));
  },
  e164(params) {
    return this.check(_e164(ZodE164, params));
  },
  datetime(params) {
    return this.check(_isoDateTime(ZodISODateTime, params));
  },
  date(params) {
    return this.check(_isoDate(ZodISODate, params));
  },
  time(params) {
    return this.check(_isoTime(ZodISOTime, params));
  },
  duration(params) {
    return this.check(_isoDuration(ZodISODuration, params));
  }
});
function string2(params) {
  return _string(ZodString, params);
}
var ZodStringFormat = /* @__PURE__ */ $constructor("ZodStringFormat", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  _ZodString.init(inst, def);
});
var ZodISODateTime = /* @__PURE__ */ $constructor("ZodISODateTime", (inst, def) => {
  $ZodISODateTime.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodISODate = /* @__PURE__ */ $constructor("ZodISODate", (inst, def) => {
  $ZodISODate.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodISOTime = /* @__PURE__ */ $constructor("ZodISOTime", (inst, def) => {
  $ZodISOTime.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodISODuration = /* @__PURE__ */ $constructor("ZodISODuration", (inst, def) => {
  $ZodISODuration.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodEmail = /* @__PURE__ */ $constructor("ZodEmail", (inst, def) => {
  $ZodEmail.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodGUID = /* @__PURE__ */ $constructor("ZodGUID", (inst, def) => {
  $ZodGUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodUUID = /* @__PURE__ */ $constructor("ZodUUID", (inst, def) => {
  $ZodUUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodURL = /* @__PURE__ */ $constructor("ZodURL", (inst, def) => {
  $ZodURL.init(inst, def);
  ZodStringFormat.init(inst, def);
});
function url(params) {
  return _url(ZodURL, params);
}
var ZodEmoji = /* @__PURE__ */ $constructor("ZodEmoji", (inst, def) => {
  $ZodEmoji.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodNanoID = /* @__PURE__ */ $constructor("ZodNanoID", (inst, def) => {
  $ZodNanoID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCUID = /* @__PURE__ */ $constructor("ZodCUID", (inst, def) => {
  $ZodCUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCUID2 = /* @__PURE__ */ $constructor("ZodCUID2", (inst, def) => {
  $ZodCUID2.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodULID = /* @__PURE__ */ $constructor("ZodULID", (inst, def) => {
  $ZodULID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodXID = /* @__PURE__ */ $constructor("ZodXID", (inst, def) => {
  $ZodXID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodKSUID = /* @__PURE__ */ $constructor("ZodKSUID", (inst, def) => {
  $ZodKSUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodIPv4 = /* @__PURE__ */ $constructor("ZodIPv4", (inst, def) => {
  $ZodIPv4.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodIPv6 = /* @__PURE__ */ $constructor("ZodIPv6", (inst, def) => {
  $ZodIPv6.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCIDRv4 = /* @__PURE__ */ $constructor("ZodCIDRv4", (inst, def) => {
  $ZodCIDRv4.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCIDRv6 = /* @__PURE__ */ $constructor("ZodCIDRv6", (inst, def) => {
  $ZodCIDRv6.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodBase64 = /* @__PURE__ */ $constructor("ZodBase64", (inst, def) => {
  $ZodBase64.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodBase64URL = /* @__PURE__ */ $constructor("ZodBase64URL", (inst, def) => {
  $ZodBase64URL.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodE164 = /* @__PURE__ */ $constructor("ZodE164", (inst, def) => {
  $ZodE164.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodJWT = /* @__PURE__ */ $constructor("ZodJWT", (inst, def) => {
  $ZodJWT.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodNumber = /* @__PURE__ */ $constructor(
  "ZodNumber",
  (inst, def) => {
    $ZodNumber.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json2, params) => numberProcessor(inst, ctx, json2, params);
    inst.isFinite = true;
  },
  /* @__PURE__ */ util_exports.derived({
    minValue: (inst) => {
      const { minimum, exclusiveMinimum } = aggregateChecks(inst);
      return Math.max(minimum ?? Number.NEGATIVE_INFINITY, exclusiveMinimum ?? Number.NEGATIVE_INFINITY);
    },
    maxValue: (inst) => {
      const { maximum, exclusiveMaximum } = aggregateChecks(inst);
      return Math.min(maximum ?? Number.POSITIVE_INFINITY, exclusiveMaximum ?? Number.POSITIVE_INFINITY);
    },
    isInt: (inst) => {
      const { isInt, multipleOf } = aggregateChecks(inst);
      return !!isInt || !!multipleOf?.some(Number.isSafeInteger);
    },
    format: (inst) => aggregateChecks(inst).format ?? null
  }, {
    gt(value, params) {
      return this.check(_gt(value, params));
    },
    gte(value, params) {
      return this.check(_gte(value, params));
    },
    min(value, params) {
      return this.check(_gte(value, params));
    },
    lt(value, params) {
      return this.check(_lt(value, params));
    },
    lte(value, params) {
      return this.check(_lte(value, params));
    },
    max(value, params) {
      return this.check(_lte(value, params));
    },
    int(params) {
      return this.check(int(params));
    },
    safe(params) {
      return this.check(int(params));
    },
    positive(params) {
      return this.check(_gt(0, params));
    },
    nonnegative(params) {
      return this.check(_gte(0, params));
    },
    negative(params) {
      return this.check(_lt(0, params));
    },
    nonpositive(params) {
      return this.check(_lte(0, params));
    },
    multipleOf(value, params) {
      return this.check(_multipleOf(value, params));
    },
    step(value, params) {
      return this.check(_multipleOf(value, params));
    },
    finite() {
      return this;
    }
  })
);
function number2(params) {
  return _number(ZodNumber, params);
}
var ZodNumberFormat = /* @__PURE__ */ $constructor("ZodNumberFormat", (inst, def) => {
  $ZodNumberFormat.init(inst, def);
  ZodNumber.init(inst, def);
});
function int(params) {
  return _int(ZodNumberFormat, params);
}
var ZodBoolean = /* @__PURE__ */ $constructor("ZodBoolean", (inst, def) => {
  $ZodBoolean.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json2, params) => booleanProcessor(inst, ctx, json2, params);
});
function boolean2(params) {
  return _boolean(ZodBoolean, params);
}
var ZodUnknown = /* @__PURE__ */ $constructor("ZodUnknown", (inst, def) => {
  $ZodUnknown.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json2, params) => unknownProcessor(inst, ctx, json2, params);
});
function unknown() {
  return _unknown(ZodUnknown);
}
var ZodNever = /* @__PURE__ */ $constructor("ZodNever", (inst, def) => {
  $ZodNever.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json2, params) => neverProcessor(inst, ctx, json2, params);
});
function never(params) {
  return _never(ZodNever, params);
}
var ZodArray = /* @__PURE__ */ $constructor("ZodArray", (inst, def) => {
  _ensureDefaultMemoizer();
  $ZodArray.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json2, params) => arrayProcessor(inst, ctx, json2, params);
  inst.element = def.element;
}, {
  min(n, params) {
    return this.check(_minLength(n, params));
  },
  nonempty(params) {
    return this.check(_minLength(1, params));
  },
  max(n, params) {
    return this.check(_maxLength(n, params));
  },
  length(n, params) {
    return this.check(_length(n, params));
  },
  unwrap() {
    return this.element;
  }
});
function array(element, params) {
  return _array(ZodArray, element, params);
}
var ZodObject = /* @__PURE__ */ $constructor("ZodObject", (inst, def) => {
  _ensureDefaultMemoizer();
  $ZodObjectJIT.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json2, params) => objectProcessor(inst, ctx, json2, params);
  util_exports.installLazyProp(inst, "shape", (self) => self._zod.def.shape, false);
}, {
  keyof() {
    return _enum(Object.keys(this._zod.def.shape));
  },
  catchall(catchall) {
    return this.clone(util_exports.mergeDefs(this._zod.def, { catchall }));
  },
  passthrough() {
    return this.clone(util_exports.mergeDefs(this._zod.def, { catchall: unknown() }));
  },
  loose() {
    return this.clone(util_exports.mergeDefs(this._zod.def, { catchall: unknown() }));
  },
  strict() {
    return this.clone(util_exports.mergeDefs(this._zod.def, { catchall: never() }));
  },
  strip() {
    return this.clone(util_exports.mergeDefs(this._zod.def, { catchall: void 0 }));
  },
  extend(incoming) {
    return util_exports.extend(this, incoming);
  },
  safeExtend(incoming) {
    return util_exports.safeExtend(this, incoming);
  },
  merge(other) {
    return util_exports.merge(this, other);
  },
  pick(mask) {
    return util_exports.pick(this, mask);
  },
  omit(mask) {
    return util_exports.omit(this, mask);
  },
  partial(...args) {
    return util_exports.partial(ZodOptional, this, args[0]);
  },
  exactPartial(...args) {
    return util_exports.partial(ZodExactOptional, this, args[0], "exactPartial");
  },
  required(...args) {
    return util_exports.required(ZodNonOptional, this, args[0]);
  }
});
function object(shape, params) {
  const def = {
    type: "object",
    shape: shape ?? {},
    ...util_exports.normalizeParams(params)
  };
  return new ZodObject(def);
}
var ZodUnion = /* @__PURE__ */ $constructor("ZodUnion", (inst, def) => {
  $ZodUnion.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json2, params) => unionProcessor(inst, ctx, json2, params);
  inst.options = def.options;
});
function union(options, params) {
  return new ZodUnion({
    type: "union",
    options,
    ...util_exports.normalizeParams(params)
  });
}
var ZodDiscriminatedUnion = /* @__PURE__ */ $constructor("ZodDiscriminatedUnion", (inst, def) => {
  ZodUnion.init(inst, def);
  $ZodDiscriminatedUnion.init(inst, def);
});
function discriminatedUnion(discriminator, options, params) {
  return new ZodDiscriminatedUnion({
    type: "union",
    options,
    discriminator,
    ...util_exports.normalizeParams(params)
  });
}
var ZodIntersection = /* @__PURE__ */ $constructor("ZodIntersection", (inst, def) => {
  $ZodIntersection.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json2, params) => intersectionProcessor(inst, ctx, json2, params);
});
function intersection(left, right) {
  return new ZodIntersection({
    type: "intersection",
    left,
    right
  });
}
var ZodEnum = /* @__PURE__ */ $constructor("ZodEnum", (inst, def) => {
  $ZodEnum.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json2, params) => enumProcessor(inst, ctx, json2, params);
  inst.enum = def.entries;
  inst.options = [...inst._zod.values];
  const keys = new Set(Object.keys(def.entries));
  inst.extract = (values, params) => {
    const newEntries = {};
    for (const value of values) {
      if (keys.has(value)) {
        newEntries[value] = def.entries[value];
      } else
        throw new Error(`Key ${value} not found in enum`);
    }
    return new ZodEnum({
      ...def,
      checks: [],
      ...util_exports.normalizeParams(params),
      entries: newEntries
    });
  };
  inst.exclude = (values, params) => {
    const newEntries = { ...def.entries };
    for (const value of values) {
      if (keys.has(value)) {
        delete newEntries[value];
      } else
        throw new Error(`Key ${value} not found in enum`);
    }
    return new ZodEnum({
      ...def,
      checks: [],
      ...util_exports.normalizeParams(params),
      entries: newEntries
    });
  };
});
function _enum(values, params) {
  const entries = Array.isArray(values) ? Object.fromEntries(values.map((v) => [v, v])) : values;
  return new ZodEnum({
    type: "enum",
    entries,
    ...util_exports.normalizeParams(params)
  });
}
var ZodLiteral = /* @__PURE__ */ $constructor("ZodLiteral", (inst, def) => {
  $ZodLiteral.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json2, params) => literalProcessor(inst, ctx, json2, params);
  inst.values = new Set(def.values);
  Object.defineProperty(inst, "value", {
    get() {
      if (def.values.length > 1) {
        throw new Error("This schema contains multiple valid literal values. Use `.values` instead.");
      }
      return def.values[0];
    }
  });
});
function literal(value, params) {
  return new ZodLiteral({
    type: "literal",
    values: Array.isArray(value) ? value : [value],
    ...util_exports.normalizeParams(params)
  });
}
var ZodTransform = /* @__PURE__ */ $constructor("ZodTransform", (inst, def) => {
  _ensureDefaultMemoizer();
  $ZodTransform.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json2, params) => transformProcessor(inst, ctx, json2, params);
  inst._zod.parse = (payload, _ctx) => {
    if (_ctx.direction === "backward") {
      throw new $ZodEncodeError(inst.constructor.name);
    }
    payload.addIssue = (issue2) => {
      if (typeof issue2 === "string") {
        payload.issues.push(util_exports.issue(issue2, payload.value, def));
      } else {
        const _issue = issue2;
        if (_issue.fatal)
          _issue.continue = false;
        _issue.code ?? (_issue.code = "custom");
        if (!("input" in _issue))
          _issue.input = payload.value;
        _issue.inst ?? (_issue.inst = inst);
        payload.issues.push(util_exports.issue(_issue));
      }
    };
    const output = def.transform(payload.value, payload);
    if (output instanceof Promise) {
      return output.then((output2) => {
        payload.value = output2;
        return payload;
      });
    }
    payload.value = output;
    return payload;
  };
});
function transform(fn) {
  return new ZodTransform({
    type: "transform",
    transform: fn
  });
}
var ZodOptional = /* @__PURE__ */ $constructor("ZodOptional", (inst, def) => {
  $ZodOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json2, params) => optionalProcessor(inst, ctx, json2, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function optional(innerType) {
  return new ZodOptional({
    type: "optional",
    innerType
  });
}
var ZodExactOptional = /* @__PURE__ */ $constructor("ZodExactOptional", (inst, def) => {
  $ZodExactOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json2, params) => optionalProcessor(inst, ctx, json2, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function exactOptional(innerType) {
  return new ZodExactOptional({
    type: "optional",
    innerType
  });
}
var ZodNullable = /* @__PURE__ */ $constructor("ZodNullable", (inst, def) => {
  $ZodNullable.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json2, params) => nullableProcessor(inst, ctx, json2, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function nullable(innerType) {
  return new ZodNullable({
    type: "nullable",
    innerType
  });
}
var ZodDefault = /* @__PURE__ */ $constructor("ZodDefault", (inst, def) => {
  $ZodDefault.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json2, params) => defaultProcessor(inst, ctx, json2, params);
  inst.unwrap = () => inst._zod.def.innerType;
  inst.removeDefault = inst.unwrap;
});
function _default(innerType, defaultValue) {
  return new ZodDefault({
    type: "default",
    innerType,
    get defaultValue() {
      return typeof defaultValue === "function" ? defaultValue() : util_exports.shallowClone(defaultValue);
    }
  });
}
var ZodPrefault = /* @__PURE__ */ $constructor("ZodPrefault", (inst, def) => {
  $ZodPrefault.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json2, params) => prefaultProcessor(inst, ctx, json2, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function prefault(innerType, defaultValue) {
  return new ZodPrefault({
    type: "prefault",
    innerType,
    get defaultValue() {
      return typeof defaultValue === "function" ? defaultValue() : util_exports.shallowClone(defaultValue);
    }
  });
}
var ZodNonOptional = /* @__PURE__ */ $constructor("ZodNonOptional", (inst, def) => {
  $ZodNonOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json2, params) => nonoptionalProcessor(inst, ctx, json2, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function nonoptional(innerType, params) {
  return new ZodNonOptional({
    type: "nonoptional",
    innerType,
    ...util_exports.normalizeParams(params)
  });
}
var ZodCatch = /* @__PURE__ */ $constructor("ZodCatch", (inst, def) => {
  $ZodCatch.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json2, params) => catchProcessor(inst, ctx, json2, params);
  inst.unwrap = () => inst._zod.def.innerType;
  inst.removeCatch = inst.unwrap;
});
function _catch(innerType, catchValue) {
  return new ZodCatch({
    type: "catch",
    innerType,
    catchValue: typeof catchValue === "function" ? catchValue : util_exports.constantCatch(catchValue)
  });
}
var ZodPipe = /* @__PURE__ */ $constructor("ZodPipe", (inst, def) => {
  $ZodPipe.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json2, params) => pipeProcessor(inst, ctx, json2, params);
  inst.in = def.in;
  inst.out = def.out;
});
function pipe(in_, out) {
  return new ZodPipe({
    type: "pipe",
    in: in_,
    out
    // ...util.normalizeParams(params),
  });
}
var ZodReadonly = /* @__PURE__ */ $constructor("ZodReadonly", (inst, def) => {
  $ZodReadonly.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json2, params) => readonlyProcessor(inst, ctx, json2, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function readonly(innerType) {
  return new ZodReadonly({
    type: "readonly",
    innerType
  });
}
var ZodCustom = /* @__PURE__ */ $constructor("ZodCustom", (inst, def) => {
  $ZodCustom.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json2, params) => customProcessor(inst, ctx, json2, params);
});
function custom(fn, _params) {
  return _custom(ZodCustom, fn ?? (() => true), _params);
}
function refine(fn, _params = {}) {
  return _refine(ZodCustom, fn, _params);
}
function superRefine(fn, params) {
  return _superRefine(fn, params);
}

// node_modules/zod/v4/classic/iso.js
var iso_exports = {};
__export(iso_exports, {
  ZodISODate: () => ZodISODate,
  ZodISODateTime: () => ZodISODateTime,
  ZodISODuration: () => ZodISODuration,
  ZodISOTime: () => ZodISOTime,
  date: () => date2,
  datetime: () => datetime2,
  duration: () => duration2,
  time: () => time2
});
function datetime2(params) {
  return _isoDateTime(ZodISODateTime, params);
}
function date2(params) {
  return _isoDate(ZodISODate, params);
}
function time2(params) {
  return _isoTime(ZodISOTime, params);
}
function duration2(params) {
  return _isoDuration(ZodISODuration, params);
}

// shared/question-modes.ts
var QUESTION_MODES = ["stop", "work-around", "keep-building"];
var DEFAULT_QUESTION_MODE = "work-around";
var HOLD = "Build no option before the answer, not even your recommendation. Work on everything the question doesn't affect. If nothing else is left, end your turn, tell the user in chat which questions you're waiting on, and leave the run open.";
var QUESTION_MODE_RULES = {
  stop: {
    label: "Stop",
    hint: "Agents stop all work when they ask, until you answer.",
    askRule: () => "Ask any other questions you already have, then stop all work and resume only after an answer. End your turn now, tell the user in chat which questions you're waiting on, and leave the run open.",
    state: () => "stopped"
  },
  "work-around": {
    label: "Work around",
    hint: "Agents hold what your answer affects and keep working on the rest.",
    askRule: () => HOLD,
    state: () => "waiting"
  },
  "keep-building": {
    label: "Keep building",
    hint: "Agents build their recommended option while you decide, and change course if you pick another. Big questions still wait.",
    askRule: ({ recommend, big }) => big ? `This question is big, so hold it like Work around. ${HOLD}` : `Build ${recommend} now and keep working. If the user picks another option, undo the work built on ${recommend} and build their choice first. If the rest of the work is done while it's still open, leave it open and tell the user in chat; don't withdraw it.`,
    state: (big) => big ? "waiting" : "building"
  }
};

// shared/events.ts
var PROGRESS_FILE_NAME = "progress.jsonl";
var PANEL_OPENED_NAME = "progress-panel-opened";
var EVENT_VERSION = 1;
var MAX_ANSWER_CHARS = 500;
var MAX_REVIEW_COMMENT_CHARS = 500;
var REVIEW_STATES = ["reviewed", "changes_requested"];
var reviewStateSchema = _enum(REVIEW_STATES);
var TICKET_STATUSES = ["not_started", "working", "blocked", "done", "skipped"];
var ticketStatusSchema = _enum(TICKET_STATUSES);
var text = string2().trim().min(1);
var minutes = number2().int().positive().max(1e5);
var POINT_SIZES = [1, 2, 3, 5, 8];
var points = literal(POINT_SIZES);
var DEFAULT_POINTS = 2;
function pointsForMinutes(minutes2) {
  if (minutes2 <= 15) return 1;
  if (minutes2 <= 45) return 2;
  if (minutes2 <= 90) return 3;
  if (minutes2 <= 180) return 5;
  return 8;
}
var base = { v: literal(EVENT_VERSION), ts: iso_exports.datetime(), by: text.optional() };
var questionOptionSchema = object({
  letter: string2().regex(/^[A-Z]$/),
  label: text,
  consequence: text.optional()
});
var httpUrl = url().refine((value) => /^https?:\/\//i.test(value), "Use an HTTP or HTTPS URL");
var fileLinkSchema = object({ path: text.optional(), url: httpUrl.optional(), label: text.optional() }).refine((file) => Boolean(file.path) !== Boolean(file.url), "Give a path or a URL");
var DELIVERABLE_KINDS = ["file", "folder", "report", "screenshot", "link"];
var eventSchema = discriminatedUnion("type", [
  object({
    ...base,
    type: literal("run.start"),
    title: text,
    subtitle: text.optional(),
    itemLabel: text.optional()
  }),
  // Fixes a run's title or subtitle without replacing the run (#90). Additive:
  // an older log has none, and a reader older than this reports one line it
  // can't use while loading the rest. An empty subtitle clears it.
  object({
    ...base,
    type: literal("run.update"),
    title: text.optional(),
    subtitle: string2().trim().optional()
  }),
  // Closes the run. Nothing more is recorded on it; new work needs `run.start`.
  object({ ...base, type: literal("run.finish"), outcome: text }),
  object({
    ...base,
    type: literal("ticket.add"),
    id: text,
    title: text,
    // Story points (#230). `estimateMin` is what older logs say and stays valid.
    points: points.optional(),
    estimateMin: minutes.optional(),
    status: ticketStatusSchema.optional(),
    stage: text.optional(),
    // Another ticket in the run this one can't start until it's done.
    waitsFor: text.optional(),
    // Where the ticket is written up: a spec file or an issue link.
    source: fileLinkSchema.optional()
  }),
  object({
    ...base,
    type: literal("ticket.update"),
    id: text,
    title: text.optional(),
    points: points.optional(),
    estimateMin: minutes.optional(),
    status: ticketStatusSchema.optional(),
    // The step inside the ticket, like "Build" or "Fixes". Empty clears it.
    stage: string2().trim().optional(),
    note: string2().trim().optional(),
    // Empty clears it.
    waitsFor: string2().trim().optional(),
    // Empty clears it.
    source: union([fileLinkSchema, literal("")]).optional()
  }),
  // The session working on the ticket, recorded by that session itself (#74).
  // `workspaceId` is the Orca workspace it works in; `path` is its worktree,
  // for a session outside Orca or a workspace Orca no longer lists. Later
  // updates never move it; only another claim does.
  //
  // `agentKind` and `nativeAgentId` are the additive answer to #96: Orca's
  // plugin API reports a live agent by the id its own harness uses (Claude's
  // CLAUDE_CODE_SESSION_ID, Pi's session file), never by the Orca session id
  // `by` carries. A reader older than #96 drops the two fields and still reads
  // the claim, which is why they are fields and not a new event.
  object({
    ...base,
    type: literal("ticket.claim"),
    id: text,
    workspaceId: text.optional(),
    path: text.optional(),
    // Which agent works it: Orca's kind (`claude`, `codex`, `pi`, ...).
    agentKind: text.optional(),
    // The agent's own resumable session id, when its environment has one.
    nativeAgentId: text.optional(),
    // #168: Orca's terminal handle, for a claim made with no session id: a terminal
    // agent is started with its handle, but its session id only once it reports.
    // Additive and optional, so an older reader keeps the claim's other fields.
    terminalId: text.optional()
  }),
  // #285: the owner fields a claim recorded without, filled in by the same session
  // through its next command when Orca answers late. It fills only what the claim
  // lacks, and moves nothing else: no status, stage, time or history. A reader
  // older than this one reports the line and keeps the rest of the log.
  object({
    ...base,
    type: literal("ticket.owner"),
    id: text,
    workspaceId: text.optional(),
    path: text.optional(),
    agentKind: text.optional(),
    nativeAgentId: text.optional()
  }),
  object({ ...base, type: literal("ticket.remove"), id: text }),
  // A blocker that is not a ticket status, like a failing external service.
  object({ ...base, type: literal("stuck.set"), id: text, reason: text, ticket: text.optional() }),
  object({ ...base, type: literal("stuck.clear"), id: text }),
  // The agent asks and recommends an option. `mode` is the question mode when
  // asked; without it (0.3.0 to 1.3.x) the agent built nothing before the
  // answer, like "work-around". `big` says why the question holds even in
  // "keep-building" mode. Questions from before 0.3.0 carry `default`, the
  // option the agent carried on with unless it `waits`.
  object({
    ...base,
    type: literal("question.ask"),
    id: text,
    title: text,
    question: text,
    options: array(questionOptionSchema).max(26).optional(),
    // The agent's pick: an option letter, or a word such as "Looks right" when there are no options.
    recommend: text.optional(),
    mode: _enum(QUESTION_MODES).optional(),
    big: text.optional(),
    default: text.optional(),
    waits: boolean2().optional(),
    background: text.optional(),
    files: array(fileLinkSchema).optional(),
    raisedBy: text.optional(),
    // The ticket this question came up on.
    ticket: text.optional(),
    // #54 fix 2: who asked, recorded the way `ticket claim` records an owner
    // (#96) — Orca's workspace id and its path, the agent kind, and the agent's
    // own resumable session id when its environment publishes one. `by` alone is
    // Orca's session id, which `agents.list` never reports, so a question written
    // before these fields has no way to find its asker. Additive and optional:
    // an older Progress loads a newer log, and the panel reads a question without
    // them as one it can't place rather than guessing another agent.
    byWorkspaceId: text.optional(),
    byPath: text.optional(),
    byAgentKind: text.optional(),
    byNativeAgentId: text.optional(),
    // Orca's terminal handle, for an asker that has no session id of its own: a
    // terminal agent is given its session id only once it reports, which is after
    // the process started, so ORCA_AGENT_SESSION_ID is not in its environment
    // (#155). The handle is set there from the start, and `agents.list` reports it
    // as the row's terminal, which is the id an answer is typed into.
    byTerminalId: text.optional()
  }),
  object({
    ...base,
    type: literal("question.answer"),
    id: text,
    choice: text,
    // The user's own words, quoted under the answer.
    words: text.optional(),
    // True when the agent had to undo work built on another option.
    changedCourse: boolean2().optional(),
    // Who recorded it: "panel" is the user's own click in Orca (#47). The
    // agent's command, and every log written before #47, leaves it out; the
    // reader takes that as the agent. An optional field, not a new event, so
    // a 1.0.0 reader keeps loading the file instead of reporting a bad line.
    source: _enum(["panel", "agent"]).optional()
  }),
  object({
    ...base,
    type: literal("question.update"),
    id: text,
    question: text.optional(),
    background: text.optional(),
    files: array(fileLinkSchema).optional(),
    recommend: text.optional(),
    // How typing the recorded answer into the asking agent's terminal went
    // (#47). "accepted" is Orca taking the text, never the agent acting on it.
    // An optional field, not a new event, so older readers ignore it.
    delivery: object({ state: _enum(["accepted", "failed"]), reason: text.optional() }).optional()
  }),
  object({ ...base, type: literal("question.remove"), id: text }),
  // `path` is relative to the worktree root, or absolute: a file recorded from
  // outside that worktree is copied into the dashboard's own attachments and
  // recorded by the copy's path.
  object({
    ...base,
    type: literal("deliverable.add"),
    id: text,
    title: text,
    path: text.optional(),
    url: httpUrl.optional(),
    ticket: text.optional(),
    kind: _enum(DELIVERABLE_KINDS).optional()
  }).refine((event) => Boolean(event.path) !== Boolean(event.url), "A deliverable has a path or a URL"),
  // The owner's review of a deliverable (#53). Additive: an older log has none,
  // and a reader older than this reports one line it can't use while loading the
  // rest. `by` is left out when the panel records it, which is the owner's own
  // review; a session names itself only if it writes the line itself.
  object({
    ...base,
    type: literal("deliverable.review"),
    id: text,
    state: reviewStateSchema,
    // What should change, from a changes request. The field is optional so the
    // saved format stays tolerant, but the panel only ever writes one with
    // Changes requested (#53 fix round 1, F5).
    comment: string2().trim().min(1).max(MAX_REVIEW_COMMENT_CHARS).optional()
  }),
  // Where a recorded deliverable lives now: a report recorded from
  // another worktree is copied into the dashboard's own attachments, and a log
  // written before that keeps its own path until `deliverable import` copies
  // it. Additive: an older reader reports one line it can't use while loading
  // the rest, and nothing else in the run changes.
  object({ ...base, type: literal("deliverable.update"), id: text, path: text.optional(), title: text.optional() }).refine((event) => event.path !== void 0 || event.title !== void 0, "A deliverable update changes its path or title"),
  object({ ...base, type: literal("deliverable.remove"), id: text }),
  object({ ...base, type: literal("activity.add"), id: text, text, ticket: text.optional() }),
  object({ ...base, type: literal("activity.update"), id: text, text }),
  object({ ...base, type: literal("activity.remove"), id: text }),
  // One line at the top saying what the agent is doing right now.
  object({ ...base, type: literal("ticker.set"), text }),
  object({ ...base, type: literal("ticker.clear") })
]);

// shared/task.ts
var ITEM_LABEL = "Task";
function taskLabel(id) {
  const match = /^T(\d+)$/i.exec(id);
  return match ? `${ITEM_LABEL} ${match[1].padStart(2, "0")}` : id;
}
var SELF_NUMBER = /^\s*(?:task|ticket|t)\s*#?\s*\d+\s*[:\-–—.]\s+(?=\D)/i;
function stripSelfNumber(title) {
  const rest = title.replace(SELF_NUMBER, "");
  if (rest === title) return title;
  return rest.trim() || title;
}
function taskTitle(ticket) {
  return `${taskLabel(ticket.id)}: ${stripSelfNumber(ticket.title)}`;
}

// shared/dashboard.ts
var QUIET_AFTER_MIN = 30;
function parseProgress(text2) {
  const events = [];
  const issues = [];
  text2.split("\n").slice(0, -1).forEach((raw, index) => {
    const line = index + 1;
    if (!raw.trim()) return;
    let json2;
    try {
      json2 = JSON.parse(raw);
    } catch {
      issues.push({ line, reason: "not valid JSON" });
      return;
    }
    const parsed = eventSchema.safeParse(json2);
    if (parsed.success) events.push({ line, event: parsed.data });
    else issues.push({ line, reason: describeInvalid(json2) });
  });
  return { events, issues };
}
function describeInvalid(json2) {
  const version2 = typeof json2 === "object" && json2 !== null && "v" in json2 ? json2.v : void 0;
  if (typeof version2 === "number" && version2 !== EVENT_VERSION) return `written by a newer version of the plugin (v${version2})`;
  const type = typeof json2 === "object" && json2 !== null && "type" in json2 ? String(json2.type) : null;
  return type ? `invalid ${type} event` : "not a progress event";
}
var STALE_AFTER_MIN = 15;
var QUIET_GAP_MIN = 60;
function ticketTime(ticket, nowMs) {
  let elapsed = 0;
  for (const span of workingSpans(ticket, nowMs)) elapsed += span.to - span.from - quietOverlap(ticket, span, nowMs);
  const minutes2 = elapsed / 6e4;
  return { activeMin: ticket.status === "done" ? Math.max(1, minutes2) : minutes2 };
}
function workedMinutes(tickets, nowMs) {
  return tickets.filter((ticket) => ticket.status !== "skipped").reduce((sum, ticket) => sum + Math.floor(ticketTime(ticket, nowMs).activeMin), 0);
}
function quietOverlap(ticket, span, nowMs) {
  let quiet = 0;
  for (const [start, end] of ticket.quietGaps ?? []) quiet += overlapMs(span.from, span.to, Date.parse(start), Date.parse(end));
  if (ticket.runLastEventAt !== void 0) {
    const last = Date.parse(ticket.runLastEventAt);
    if (nowMs - last > QUIET_GAP_MIN * 6e4) quiet += overlapMs(span.from, span.to, last, nowMs);
  }
  return quiet;
}
function overlapMs(from, to, otherFrom, otherTo) {
  return Math.max(0, Math.min(to, otherTo) - Math.max(from, otherFrom));
}
function quietGapsOf(events) {
  const times = events.map(({ event }) => Date.parse(event.ts)).filter(Number.isFinite).sort((a, b) => a - b);
  const gaps = [];
  for (let index = 1; index < times.length; index++) {
    if (times[index] - times[index - 1] > QUIET_GAP_MIN * 6e4) gaps.push([new Date(times[index - 1]).toISOString(), new Date(times[index]).toISOString()]);
  }
  return gaps;
}
function workingSpans(ticket, nowMs) {
  const spans2 = [];
  let open4 = null;
  let status = "not_started";
  for (const change of ticket.history) {
    const at = Date.parse(change.at);
    if (change.status !== void 0) status = change.status;
    if (status === "working") {
      if (open4 === null) open4 = at;
    } else if (open4 !== null) {
      spans2.push({ from: open4, to: Math.max(open4, at), open: false });
      open4 = null;
    }
  }
  if (open4 !== null) {
    const end = ticket.status === "working" ? nowMs : Date.parse(ticket.statusSince);
    spans2.push({ from: open4, to: Math.max(open4, end), open: ticket.status === "working" });
  }
  if (!spans2.length && ticket.workingSince) {
    const from = Date.parse(ticket.workingSince);
    const end = ticket.status === "working" ? nowMs : Date.parse(ticket.statusSince);
    spans2.push({ from, to: Math.max(from, end), open: ticket.status === "working" });
  }
  return spans2;
}
var FORECAST_MIN_DONE = 3;
function forecastLeftMin(tickets, nowMs) {
  const done = tickets.filter((ticket) => ticket.status === "done");
  if (done.length < FORECAST_MIN_DONE) return null;
  const perPoint = done.map((ticket) => ticketTime(ticket, nowMs).activeMin / ticket.points).sort((a, b) => a - b);
  const middle = Math.floor(perPoint.length / 2);
  const median = perPoint.length % 2 ? perPoint[middle] : (perPoint[middle - 1] + perPoint[middle]) / 2;
  const remaining = tickets.filter((ticket) => !isSettled(ticket)).reduce((sum, ticket) => sum + ticket.points, 0);
  return Math.round(remaining * median);
}
function clock(now) {
  let validUntil = Infinity;
  return {
    reached(at) {
      if (now.getTime() >= at) return true;
      validUntil = Math.min(validUntil, at);
      return false;
    },
    get validUntil() {
      return validUntil;
    }
  };
}
function isSettled(ticket) {
  return ticket.status === "done" || ticket.status === "skipped";
}
function hasTicketsAndAllSettled(tickets) {
  return tickets.length > 0 && tickets.every(isSettled);
}
function latestRun(events) {
  const start = events.findLastIndex(({ event }) => event.type === "run.start");
  return events.slice(Math.max(start, 0));
}
function reduceProgress(parsed, now) {
  const time3 = clock(now);
  const events = latestRun(parsed.events);
  const issues = [...parsed.issues];
  let run = null;
  const tickets = /* @__PURE__ */ new Map();
  const pointed = /* @__PURE__ */ new Set();
  const questions = /* @__PURE__ */ new Map();
  const deliverables = /* @__PURE__ */ new Map();
  const activity = /* @__PURE__ */ new Map();
  let ticker = null;
  const movedOn = (at) => {
    if (ticker && at > ticker.since) ticker = null;
  };
  const manualStuck = /* @__PURE__ */ new Map();
  const claims = /* @__PURE__ */ new Map();
  const workingBy = /* @__PURE__ */ new Map();
  let updatedAt = null;
  for (const { line, event } of events) {
    if (event.type !== "ticket.owner") updatedAt = event.ts;
    switch (event.type) {
      case "run.start":
        run = { title: event.title, subtitle: event.subtitle, itemLabel: ITEM_LABEL, startedAt: event.ts };
        break;
      case "run.update":
        if (run) {
          if (event.title !== void 0) run.title = event.title;
          if (event.subtitle !== void 0) run.subtitle = event.subtitle || void 0;
        }
        break;
      case "run.finish":
        if (run) run.finished = { at: event.ts, outcome: event.outcome };
        ticker = null;
        break;
      case "ticket.add":
        movedOn(event.ts);
        if (event.points !== void 0) pointed.add(event.id);
        tickets.set(event.id, {
          id: event.id,
          title: event.title,
          points: sizeOf(event.points, event.estimateMin),
          status: event.status ?? "not_started",
          statusSince: event.ts,
          workingSince: event.status === "working" ? event.ts : void 0,
          stage: event.stage,
          stageSince: event.stage ? event.ts : void 0,
          lastUpdateAt: event.ts,
          history: [{ at: event.ts, status: event.status ?? "not_started", ...event.stage ? { stage: event.stage } : {} }],
          waitsFor: event.waitsFor,
          source: event.source,
          agentId: event.by
        });
        if (event.by && (event.status ?? "not_started") === "working") workingBy.set(event.id, event.by);
        break;
      case "ticket.update": {
        const ticket = tickets.get(event.id);
        if (!ticket) {
          issues.push({ line, reason: `unknown ticket ${event.id}` });
          break;
        }
        movedOn(event.ts);
        ticket.lastUpdateAt = event.ts;
        if (event.title !== void 0) ticket.title = event.title;
        if (event.points !== void 0) {
          ticket.points = event.points;
          pointed.add(ticket.id);
        } else if (event.estimateMin !== void 0 && !pointed.has(ticket.id)) {
          ticket.points = pointsForMinutes(event.estimateMin);
        }
        const change = { at: event.ts };
        if (event.status !== void 0 && event.status !== ticket.status) change.status = event.status;
        if (event.stage !== void 0 && event.stage !== (ticket.stage ?? "")) change.stage = event.stage;
        if (event.note) change.note = event.note;
        if (Object.keys(change).length > 1) ticket.history.push(change);
        if (event.status !== void 0 && event.status !== ticket.status) {
          ticket.status = event.status;
          ticket.statusSince = event.ts;
          if (event.status === "working") {
            ticket.workingSince = event.ts;
            if (event.by) workingBy.set(ticket.id, event.by);
          }
        }
        if (event.stage !== void 0 && event.stage !== (ticket.stage ?? "")) {
          ticket.stage = event.stage || void 0;
          ticket.stageSince = event.stage ? event.ts : void 0;
        }
        if (event.note !== void 0) ticket.note = event.note || void 0;
        if (event.waitsFor !== void 0) ticket.waitsFor = event.waitsFor || void 0;
        if (event.source !== void 0) ticket.source = event.source || void 0;
        if (event.by) ticket.agentId = event.by;
        break;
      }
      // Only the session that works the ticket claims it, and its claim stands
      // until someone claims it again (#74).
      case "ticket.claim": {
        const ticket = tickets.get(event.id);
        if (!ticket) {
          issues.push({ line, reason: `unknown ticket ${event.id}` });
          break;
        }
        if (!event.by && !event.terminalId) {
          issues.push({ line, reason: `ticket ${event.id} was claimed without an agent session or terminal` });
          break;
        }
        claims.set(ticket.id, {
          ...event.by ? { agentId: event.by } : {},
          ...event.terminalId ? { terminalId: event.terminalId } : {},
          workspaceId: event.workspaceId,
          path: event.path,
          // Only a claim that recorded them carries these, so an older log's
          // owner keeps exactly the shape it had (#96).
          ...event.agentKind ? { agentKind: event.agentKind } : {},
          ...event.nativeAgentId ? { nativeAgentId: event.nativeAgentId } : {}
        });
        ticket.lastUpdateAt = event.ts;
        break;
      }
      // #285: fills the owner fields a claim recorded without, and only for the
      // session that made that claim. Nothing else moves: not the status, stage,
      // time or history, so the ticket is exactly as it was apart from its owner.
      case "ticket.owner": {
        const claim2 = claims.get(event.id);
        if (!claim2 || !event.by || claim2.agentId !== event.by) break;
        claims.set(event.id, {
          ...claim2,
          ...claim2.workspaceId === void 0 && event.workspaceId ? { workspaceId: event.workspaceId } : {},
          ...claim2.path === void 0 && event.path ? { path: event.path } : {},
          ...claim2.agentKind === void 0 && event.agentKind ? { agentKind: event.agentKind } : {},
          ...claim2.nativeAgentId === void 0 && event.nativeAgentId ? { nativeAgentId: event.nativeAgentId } : {}
        });
        break;
      }
      case "ticket.remove":
        movedOn(event.ts);
        if (!tickets.delete(event.id)) issues.push({ line, reason: `unknown ticket ${event.id}` });
        claims.delete(event.id);
        workingBy.delete(event.id);
        break;
      case "question.ask":
        questions.set(event.id, {
          id: event.id,
          title: event.title,
          question: event.question,
          options: event.options ?? [],
          recommended: event.recommend ?? event.default ?? "",
          state: event.mode ? QUESTION_MODE_RULES[event.mode].state(Boolean(event.big)) : event.default !== void 0 && !event.waits ? "building" : "waiting",
          big: event.big,
          background: event.background,
          files: event.files ?? [],
          raisedBy: event.raisedBy,
          ticketId: event.ticket,
          askedAt: event.ts
        });
        break;
      case "question.answer": {
        const question = questions.get(event.id);
        if (!question) {
          issues.push({ line, reason: `unknown question ${event.id}` });
          break;
        }
        const source = event.source ?? "agent";
        const recorded = question.answer;
        if (!recorded) {
          question.answer = { choice: event.choice, words: event.words, changedCourse: event.changedCourse, at: event.ts, source };
          break;
        }
        if (recorded.choice.trim().toLowerCase() === event.choice.trim().toLowerCase()) {
          if (source === "agent" && recorded.source === "panel") recorded.acknowledgedAt = event.ts;
          break;
        }
        if (source === "panel" || recorded.source !== "panel") {
          question.answer = { choice: event.choice, words: event.words, changedCourse: event.changedCourse, at: event.ts, source };
          break;
        }
        issues.push({ line, reason: `question ${question.id} was answered ${recorded.choice} and then ${event.choice}; keeping ${recorded.choice}` });
        break;
      }
      case "question.update": {
        const question = questions.get(event.id);
        if (!question) {
          issues.push({ line, reason: `unknown question ${event.id}` });
          break;
        }
        if (event.question !== void 0) question.question = event.question;
        if (event.background !== void 0) question.background = event.background;
        if (event.files !== void 0) question.files = [...question.files, ...event.files];
        if (event.recommend !== void 0) question.recommended = event.recommend;
        if (event.delivery && question.answer) question.answer.delivery = { ...event.delivery, at: event.ts };
        break;
      }
      case "question.remove":
        if (!questions.delete(event.id)) issues.push({ line, reason: `unknown question ${event.id}` });
        break;
      case "deliverable.add":
        deliverables.set(event.id, {
          id: event.id,
          title: event.title,
          path: event.path,
          url: event.url,
          ticketId: event.ticket,
          kind: event.kind,
          addedAt: event.ts
        });
        break;
      case "deliverable.review": {
        const deliverable = deliverables.get(event.id);
        if (!deliverable) {
          issues.push({ line, reason: `unknown deliverable ${event.id}` });
          break;
        }
        deliverable.review = { state: event.state, ...event.comment ? { comment: event.comment } : {}, at: event.ts, ...event.by ? { by: event.by } : {} };
        break;
      }
      case "deliverable.update": {
        const deliverable = deliverables.get(event.id);
        if (!deliverable) {
          issues.push({ line, reason: `unknown deliverable ${event.id}` });
          break;
        }
        if (event.path !== void 0) deliverable.path = event.path;
        if (event.title !== void 0) deliverable.title = event.title;
        break;
      }
      case "deliverable.remove":
        if (!deliverables.delete(event.id)) issues.push({ line, reason: `unknown deliverable ${event.id}` });
        break;
      case "activity.add":
        movedOn(event.ts);
        activity.set(event.id, { id: event.id, text: event.text, ticketId: event.ticket, at: event.ts });
        if (event.ticket) {
          const ticket = tickets.get(event.ticket);
          if (ticket) {
            ticket.lastUpdateAt = event.ts;
          }
        }
        break;
      case "activity.update": {
        movedOn(event.ts);
        const entry = activity.get(event.id);
        if (!entry) issues.push({ line, reason: `unknown activity ${event.id}` });
        else Object.assign(entry, { text: event.text, editedAt: event.ts });
        break;
      }
      case "activity.remove":
        movedOn(event.ts);
        if (!activity.delete(event.id)) issues.push({ line, reason: `unknown activity ${event.id}` });
        break;
      case "ticker.set":
        ticker = { text: event.text, since: event.ts, ...event.by ? { by: event.by } : {} };
        break;
      case "ticker.clear":
        ticker = null;
        break;
      case "stuck.set":
        manualStuck.set(event.id, { id: event.id, reason: event.reason, ticket: event.ticket, since: event.ts });
        break;
      case "stuck.clear":
        if (!manualStuck.delete(event.id)) issues.push({ line, reason: `unknown stuck item ${event.id}` });
        break;
    }
  }
  const list = [...tickets.values()];
  for (const ticket of list) {
    const other = ticket.waitsFor ? tickets.get(ticket.waitsFor) : void 0;
    ticket.waitingFor = other && !isSettled(other) && !isSettled(ticket) ? { id: other.id, title: other.title } : void 0;
    if (isSettled(ticket)) continue;
    const claim2 = claims.get(ticket.id);
    const setWorking = workingBy.get(ticket.id);
    if (claim2) ticket.owner = { ...claim2, claimed: true };
    else if (setWorking) ticket.owner = { agentId: setWorking, claimed: false };
  }
  const itemLabel = ITEM_LABEL;
  const finished = Boolean(run?.finished) || hasTicketsAndAllSettled(list);
  const stuck = stuckItems(list, [...manualStuck.values()]);
  const timed = events.filter(({ event }) => event.type !== "ticket.owner");
  const quietGaps = quietGapsOf(timed);
  const lastEventAt = timed.map(({ event }) => Date.parse(event.ts)).filter(Number.isFinite).reduce((max, at) => max === void 0 || at > max ? at : max, void 0);
  for (const ticket of list) {
    if (quietGaps.length) ticket.quietGaps = quietGaps;
    if (!finished && lastEventAt !== void 0) ticket.runLastEventAt = new Date(lastEventAt).toISOString();
  }
  const reporting = finished ? [] : reportingGaps(list, time3.reached);
  const allQuestions = [...questions.values()];
  const open4 = allQuestions.filter((question) => !question.answer);
  const answered = allQuestions.filter((question) => question.answer).sort((a, b) => Date.parse(b.answer.at) - Date.parse(a.answer.at));
  const dashboard = {
    run,
    updatedAt,
    stale: !finished && updatedAt !== null && time3.reached(Date.parse(updatedAt) + STALE_AFTER_MIN * 6e4),
    headline: headline(list, itemLabel, open4.length, stuck.length),
    reporting,
    stuck,
    questions: { open: open4, answered },
    activity: [...activity.values()].reverse(),
    ticker,
    deliverables: [...deliverables.values()].reverse().map((deliverable) => {
      const ticket = deliverable.ticketId ? tickets.get(deliverable.ticketId) : void 0;
      return ticket ? { ...deliverable, ticketLabel: taskLabel(ticket.id) } : deliverable;
    }),
    progress: progress(list, now.getTime()),
    tickets: list,
    issues: issues.sort((a, b) => a.line - b.line)
  };
  return {
    dashboard,
    validUntil: time3.validUntil,
    nextIds: nextIds(
      parsed.events.map(({ event }) => event),
      events.map(({ event }) => event)
    )
  };
}
function idsOf(events, type) {
  return events.flatMap((event) => event.type === type && "id" in event ? [event.id] : []);
}
function nextIds(all, inRun) {
  return {
    ticket: nextId("T", idsOf(inRun, "ticket.add")),
    question: nextId("Q", idsOf(all, "question.ask"), 1),
    deliverable: nextId("D", idsOf(inRun, "deliverable.add"), 1),
    activity: nextId("A", idsOf(inRun, "activity.add"), 1),
    stuck: nextId("S", idsOf(inRun, "stuck.set"), 1)
  };
}
function sizeOf(points2, estimateMin) {
  if (points2 !== void 0) return points2;
  return estimateMin === void 0 ? DEFAULT_POINTS : pointsForMinutes(estimateMin);
}
function progress(tickets, nowMs) {
  const counted = tickets.filter((ticket) => ticket.status !== "skipped");
  const totalPoints = counted.reduce((sum, ticket) => sum + ticket.points, 0);
  const donePoints = counted.filter((ticket) => ticket.status === "done").reduce((sum, ticket) => sum + ticket.points, 0);
  const allDone = counted.length > 0 && counted.every((ticket) => ticket.status === "done") && tickets.every(isSettled);
  const endedAt = Math.max(...tickets.map((ticket) => Date.parse(ticket.statusSince)));
  return {
    percent: totalPoints ? Math.round(donePoints / totalPoints * 100) : 0,
    donePoints,
    totalPoints,
    // Done tickets' working periods are closed, so the clock they are read at does not matter.
    // Each ticket in the whole minutes its row says (rounded down), so the figure adds up what the rows read.
    tookMin: allDone ? workedMinutes(counted, endedAt) : void 0,
    forecastLeftMin: forecastLeftMin(tickets, nowMs),
    segments: counted.map(({ id, points: points2, status, waitingFor }) => ({ id, points: points2, status, waiting: Boolean(waitingFor) }))
  };
}
function stuckItems(tickets, manual) {
  const items = [];
  for (const ticket of tickets) {
    if (ticket.status === "blocked" && !ticket.waitingFor) {
      items.push({ kind: "blocked", key: `blocked:${ticket.id}`, ticketId: ticket.id, title: taskTitle(ticket), since: ticket.statusSince, note: ticket.note });
    }
  }
  for (const item of manual) {
    const ticket = item.ticket ? tickets.find((candidate) => candidate.id === item.ticket) : void 0;
    items.push({
      kind: "manual",
      key: `manual:${item.id}`,
      id: item.id,
      ticketId: item.ticket,
      title: ticket ? taskTitle(ticket) : item.reason,
      reason: item.reason,
      since: item.since
    });
  }
  return items;
}
function reportingGaps(tickets, reached) {
  const gaps = [];
  for (const ticket of tickets) {
    if (ticket.status !== "working") continue;
    const lastUpdate = Date.parse(ticket.lastUpdateAt ?? ticket.statusSince);
    if (reached(lastUpdate + QUIET_AFTER_MIN * 6e4 + 1)) {
      gaps.push({ ticketId: ticket.id, title: taskTitle(ticket), since: new Date(lastUpdate).toISOString() });
    }
  }
  return gaps;
}
function plural(count, noun) {
  return `${count} ${count === 1 ? noun : `${noun}s`}`;
}
function headline(tickets, itemLabel, waiting, stuck) {
  const counted = tickets.filter((ticket) => ticket.status !== "skipped");
  const done = counted.filter((ticket) => ticket.status === "done").length;
  const parts = [{ text: `${done} of ${plural(counted.length, itemLabel.toLowerCase())} done`, tone: "normal" }];
  if (waiting) parts.push({ text: `${plural(waiting, "question")} waiting for you`, tone: "normal" });
  if (stuck) parts.push({ text: `${stuck} stuck`, tone: "danger" });
  return parts;
}
function headlineText(dashboard) {
  return dashboard.headline.map((part) => part.text).join(", ");
}
function nextId(prefix, used, width = 2) {
  let max = 0;
  for (const id of used) {
    const match = new RegExp(`^${prefix}(\\d+)$`).exec(id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${prefix}${String(max + 1).padStart(width, "0")}`;
}
var EMPTY_DASHBOARD = {
  run: null,
  updatedAt: null,
  stale: false,
  headline: [],
  reporting: [],
  stuck: [],
  questions: { open: [], answered: [] },
  deliverables: [],
  activity: [],
  ticker: null,
  progress: { percent: 0, donePoints: 0, totalPoints: 0, forecastLeftMin: null, segments: [] },
  tickets: [],
  issues: []
};

// shared/page.ts
var ORCA_REPLY_LIMIT_BYTES = 1024 * 1024;
var REPLY_BUDGET_BYTES = 900 * 1024;
var MAX_PAGE_BYTES = REPLY_BUDGET_BYTES;
var encoder = new TextEncoder();
function replyBytes(value) {
  return encoder.encode(JSON.stringify({ output: value })).length;
}

// shared/plugin-id.ts
var PLUGIN_ID = "fishbone-progress";
var COMMAND_NAME = PLUGIN_ID;
var HASH_FOLDER_RE = /^[0-9a-f]{64}$/;
var PLUGIN_HASH_PATH_RE = /([\\/]plugins[\\/][^\\/]+)[\\/][0-9a-f]{64}$/;

// server/lock.ts
import { randomUUID as randomUUID2 } from "node:crypto";
import { readFile, stat, utimes } from "node:fs/promises";
import { join as join3 } from "node:path";

// server/system.ts
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFile, chmod, lstat, mkdir, rename, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { dirname as dirname2, isAbsolute as isAbsolute2, join as join2, sep as sep2 } from "node:path";
import { promisify } from "node:util";
var LAUNCH_FOLDER = dirname2(process.execPath);
var RUN_PROGRAM_TIMEOUT_MS = 3e4;
function runProgram(program, args, { cwd = LAUNCH_FOLDER, timeout = RUN_PROGRAM_TIMEOUT_MS, ...options } = {}) {
  return promisify(execFile)(program, args, { ...options, timeout, cwd, encoding: "utf8" });
}
async function runProgramResult(program, args, options = {}) {
  try {
    const { stdout, stderr } = await runProgram(program, args, options);
    return { code: 0, stdout, stderr };
  } catch (error2) {
    const failed = error2;
    return {
      code: typeof failed.code === "number" ? failed.code : -1,
      stdout: typeof failed.stdout === "string" ? failed.stdout : "",
      stderr: typeof failed.stderr === "string" && failed.stderr ? failed.stderr : typeof failed.message === "string" ? failed.message : ""
    };
  }
}
function stepsOf(folder, name) {
  if (isAbsolute2(name) || name.split(/[\\/]/).includes("..")) throw new Error(`${name} is not a name inside ${folder}.`);
  return name.split(sep2);
}
async function placeIn(folder, name, { rejectFinalLink = false } = {}) {
  const steps = stepsOf(folder, name);
  let step = folder;
  for (const part of steps.slice(0, -1)) {
    step = join2(step, part);
    if ((await lstat(step).catch(() => null))?.isSymbolicLink()) throw new Error(`${step} is a link, so nothing was written through it.`);
  }
  const path = join2(folder, name);
  if (rejectFinalLink && (await lstat(path).catch(() => null))?.isSymbolicLink())
    throw new Error(`${path} is a link, so nothing was written through it.`);
  return path;
}
async function writeFileIn(folder, name, text2, { atomic = false, executable = false, mode } = {}) {
  const path = await placeIn(folder, name, { rejectFinalLink: !atomic });
  await mkdir(dirname2(path), { recursive: true });
  const fileOptions = mode === void 0 ? void 0 : { mode };
  if (!atomic) {
    await writeFile(path, text2, fileOptions);
  } else {
    const temporary = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, text2, fileOptions);
      await rename(temporary, path);
    } finally {
      await rm(temporary, { force: true });
    }
  }
  if (mode !== void 0 && !executable) await chmod(path, mode).catch(() => {
  });
  if (executable) await chmod(path, 493);
}
async function appendFileIn(folder, name, text2, { mode } = {}) {
  const path = await placeIn(folder, name, { rejectFinalLink: true });
  await appendFile(path, text2, mode === void 0 ? void 0 : { mode });
  if (mode !== void 0) await chmod(path, mode).catch(() => {
  });
}
async function makeFolder(folder, { mode } = {}) {
  await mkdir(folder, { recursive: true, ...mode === void 0 ? {} : { mode } });
  if (mode !== void 0) await chmod(folder, mode).catch(() => {
  });
}
async function createFolderIn(folder, name) {
  await mkdir(await placeIn(folder, name));
}
async function makeFoldersIn(folder, name) {
  let directory = folder;
  for (const part of stepsOf(folder, name)) {
    directory = join2(directory, part);
    const info = await lstat(directory).catch(() => null);
    if (!info) await mkdir(directory);
    else if (!info.isDirectory()) return null;
  }
  return directory;
}
async function removeIn(folder, name, { recursive: recursive2 = false } = {}) {
  await rm(await placeIn(folder, name), { recursive: recursive2, force: true });
}
async function linkFolderIn(folder, name, target) {
  const path = await placeIn(folder, name);
  await mkdir(dirname2(path), { recursive: true });
  await symlink(target, path, "junction");
}
async function removeLinkIn(folder, name) {
  await unlink(await placeIn(folder, name));
}

// server/lock.ts
var RETRY_MS = 25;
var LOCK_WAIT_MS = 1e4;
var LOCK_STALE_MS = 2 * 6e4;
var OWNER_NAME = "owner";
async function withLock(folder, name, work, options = {}) {
  const staleMs = options.staleMs ?? LOCK_STALE_MS;
  const waitMs = options.waitMs ?? LOCK_WAIT_MS;
  const retryMs = options.retryMs ?? RETRY_MS;
  const heartbeatMs = options.heartbeatMs ?? Math.max(10, Math.floor(staleMs / 3));
  const lockPath = join3(folder, name);
  const ownerPath = join3(lockPath, OWNER_NAME);
  const started = Date.now();
  while (true) {
    try {
      await createFolderIn(folder, name);
      break;
    } catch (error2) {
      if (error2.code !== "EEXIST") throw error2;
      const held = await stat(lockPath).catch(() => null);
      if (!held) continue;
      if (Date.now() - held.mtimeMs > staleMs) {
        const tokenBefore = await readOwner(ownerPath);
        const again = await stat(lockPath).catch(() => null);
        const tokenAfter = again ? await readOwner(ownerPath) : void 0;
        if (again && again.dev === held.dev && again.ino === held.ino && again.mtimeMs === held.mtimeMs && tokenBefore === tokenAfter) {
          await removeIn(folder, name, { recursive: true }).catch(() => {
          });
        }
        continue;
      }
      if (Date.now() - started > waitMs)
        throw new Error(`Timed out waiting for ${lockPath}. If no other progress command is running, delete it.`, { cause: error2 });
      await new Promise((resolve8) => setTimeout(resolve8, retryMs + Math.random() * retryMs));
    }
  }
  const token = `${process.pid}:${randomUUID2()}`;
  try {
    await writeFileIn(folder, join3(name, OWNER_NAME), token, { mode: 384 });
  } catch (error2) {
    await removeIn(folder, name, { recursive: true }).catch(() => {
    });
    throw error2;
  }
  const acquired = await stat(lockPath).catch(() => null);
  const heartbeat = setInterval(() => {
    void (async () => {
      if (await readOwner(ownerPath) !== token) return;
      const now = /* @__PURE__ */ new Date();
      await utimes(lockPath, now, now).catch(() => {
      });
    })();
  }, heartbeatMs);
  heartbeat.unref?.();
  try {
    return await work();
  } finally {
    clearInterval(heartbeat);
    await release(folder, name, lockPath, ownerPath, token, acquired).catch(() => {
    });
  }
}
async function readOwner(ownerPath) {
  const text2 = await readFile(ownerPath, "utf8").catch(() => null);
  return text2?.trim() ?? null;
}
async function release(folder, name, lockPath, ownerPath, token, acquired) {
  if (await readOwner(ownerPath) !== token) return;
  if (acquired) {
    const current = await stat(lockPath).catch(() => null);
    if (!current || current.dev !== acquired.dev || current.ino !== acquired.ino) return;
  }
  await removeIn(folder, name, { recursive: true });
}

// server/progress-file.ts
var LOCK_NAME = `${PROGRESS_FILE_NAME}.lock`;
var MAX_RUNS = 50;
var RUN_ACTIVITY_LIMIT = 40;
var RUN_REPLY_BYTES = REPLY_BUDGET_BYTES;
var InvalidEvent = class extends Error {
};
var MAX_PARSED_FILES = 32;
var parsedFiles = /* @__PURE__ */ new Map();
var dashboards = /* @__PURE__ */ new WeakMap();
async function readProgress(directory, now = /* @__PURE__ */ new Date()) {
  const live = await readLive(directory, now);
  const panelOpened = await exists(join4(directory, PANEL_OPENED_NAME));
  return { ...live, panelOpened };
}
async function readLive(directory, now = /* @__PURE__ */ new Date(), trace) {
  const parsed = await readParsed(directory);
  trace?.afterParse?.();
  if (parsed === null) return { configured: false, dashboard: EMPTY_DASHBOARD, runId: null };
  const slices = runSlices(parsed);
  return { configured: true, dashboard: dashboardAt(parsed, now), runId: slices.length ? slices[slices.length - 1].id : null };
}
function dashboardAt(parsed, now) {
  let cached2 = dashboards.get(parsed);
  if (!cached2 || now.getTime() < cached2.from || now.getTime() >= cached2.until) {
    const { dashboard, validUntil } = reduceProgress(parsed, now);
    cached2 = { dashboard, from: now.getTime(), until: validUntil };
    dashboards.set(parsed, cached2);
  }
  return cached2.dashboard;
}
async function readLatestRun(directory) {
  return latestRun((await readParsed(directory))?.events ?? []).map(({ event }) => event);
}
function runSlices(parsed) {
  const starts = parsed.events.filter(({ event }) => event.type === "run.start");
  return starts.map((start, index) => {
    const until = starts[index + 1]?.line ?? Infinity;
    return {
      id: start.line,
      events: parsed.events.filter(({ line }) => line >= start.line && line < until),
      // A line the file couldn't use is the issue of the run it sits in. Lines
      // before the first start stay on the first run, exactly as the current
      // run's dashboard already shows them.
      issues: parsed.issues.filter(({ line }) => line >= (index === 0 ? 0 : start.line) && line < until)
    };
  });
}
function dashboardOf(slice, now) {
  return reduceProgress({ events: slice.events, issues: slice.issues }, now).dashboard;
}
function summarize(slice, dashboard) {
  const run = dashboard.run;
  return {
    id: slice.id,
    title: run.title,
    ...run.subtitle ? { subtitle: run.subtitle } : {},
    itemLabel: run.itemLabel,
    startedAt: run.startedAt,
    finishedAt: run.finished?.at ?? null,
    outcome: run.finished?.outcome ?? null,
    tickets: dashboard.tickets.length,
    unfinished: dashboard.tickets.filter((ticket) => !isSettled(ticket)).length,
    questions: dashboard.questions.open.length
  };
}
async function readRuns(directory, now = /* @__PURE__ */ new Date()) {
  const parsed = await readParsed(directory);
  if (parsed === null) return { configured: false, runs: [], truncated: false };
  const runs = runSlices(parsed).map((slice) => summarize(slice, dashboardOf(slice, now))).reverse();
  return { configured: true, runs: runs.slice(0, MAX_RUNS), truncated: runs.length > MAX_RUNS };
}
async function readRun(directory, id, now = /* @__PURE__ */ new Date()) {
  const parsed = await readParsed(directory);
  if (parsed === null) return null;
  const slice = runSlices(parsed).find((run) => run.id === id);
  if (!slice) return null;
  const dashboard = dashboardOf(slice, now);
  return { summary: summarize(slice, dashboard), dashboard };
}
async function appendProgress(directory, now, write, after) {
  await ensurePrivateStore(directory);
  const appended = await withLock(directory, LOCK_NAME, async () => {
    const text2 = await readText(directory) ?? "";
    const parsed = parseProgress(text2);
    const { dashboard, nextIds: nextIds2 } = reduceProgress(parsed, now());
    const { event, result } = await write({ dashboard, nextIds: nextIds2, events: latestRun(parsed.events).map((line2) => line2.event) });
    const drafts = event === null ? [] : Array.isArray(event) ? event : [event];
    if (!drafts.length) return { result, text: null };
    const at = now().toISOString();
    const lines = drafts.map((draft) => {
      assertBoundedText(draft);
      const checked = eventSchema.safeParse({ v: EVENT_VERSION, ts: at, ...withoutUndefined(draft) });
      if (!checked.success) {
        throw new InvalidEvent(checked.error.issues.map((issue2) => `${issue2.path.join(".") || "value"}: ${issue2.message}`).join("; "));
      }
      return JSON.stringify(checked.data);
    });
    const lead = text2 && !text2.endsWith("\n") ? "\n" : "";
    const line = `${lead}${lines.join("\n")}
`;
    await appendFileIn(directory, PROGRESS_FILE_NAME, line, { mode: 384 });
    return { result, text: text2 + line };
  });
  if (appended.text !== null) await after?.(appended.text);
  return appended.result;
}
async function ensurePrivateStore(directory) {
  await makeFolder(directory, { mode: 448 });
  const parent = dirname3(directory);
  if (basename2(parent) === PLUGIN_ID) await chmod2(parent, 448).catch(() => {
  });
}
var MAX_EVENT_TEXT_CHARS = 64e3;
function assertBoundedText(value, path = "event") {
  if (typeof value === "string") {
    if (value.length > MAX_EVENT_TEXT_CHARS) throw new InvalidEvent(`${path} is ${value.length} characters; a fishbone Progress field may hold at most ${MAX_EVENT_TEXT_CHARS}.`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertBoundedText(item, `${path}[${index}]`));
    return;
  }
  if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) assertBoundedText(item, `${path}.${key}`);
}
async function markPanelOpened(directory) {
  await ensurePrivateStore(directory);
  await writeFileIn(directory, PANEL_OPENED_NAME, "", { mode: 384 });
}
var REPAIR_UNAVAILABLE_NAME = "repair-unavailable.json";
var MAX_REPAIR_RECORDS = 64;
async function repairUnavailable(directory, session) {
  return (await repairRecords(directory)).includes(session);
}
async function recordRepairUnavailable(directory, session) {
  try {
    const records = await repairRecords(directory);
    if (records.includes(session)) return;
    await ensurePrivateStore(directory);
    const kept = [...records, session].slice(-MAX_REPAIR_RECORDS);
    await writeFileIn(directory, REPAIR_UNAVAILABLE_NAME, JSON.stringify(kept), { atomic: true, mode: 384 });
  } catch {
  }
}
async function repairRecords(directory) {
  try {
    const parsed = JSON.parse(await readFile2(join4(directory, REPAIR_UNAVAILABLE_NAME), "utf8"));
    return Array.isArray(parsed) ? parsed.filter((entry) => typeof entry === "string") : [];
  } catch {
    return [];
  }
}
async function readText(directory) {
  try {
    return await readFile2(join4(directory, PROGRESS_FILE_NAME), "utf8");
  } catch (error2) {
    if (error2.code === "ENOENT") return null;
    throw error2;
  }
}
async function readParsed(directory) {
  const info = await stat2(join4(directory, PROGRESS_FILE_NAME)).catch((error2) => {
    if (error2.code === "ENOENT") return null;
    throw error2;
  });
  if (!info) {
    parsedFiles.delete(directory);
    return null;
  }
  const cached2 = parsedFiles.get(directory);
  if (cached2 && cached2.size === info.size && cached2.mtimeMs === info.mtimeMs && cached2.ctimeMs === info.ctimeMs) {
    parsedFiles.delete(directory);
    parsedFiles.set(directory, cached2);
    return cached2.parsed;
  }
  const text2 = await readText(directory);
  if (text2 === null) {
    parsedFiles.delete(directory);
    return null;
  }
  const parsed = parseProgress(text2);
  parsedFiles.set(directory, { size: info.size, mtimeMs: info.mtimeMs, ctimeMs: info.ctimeMs, parsed });
  while (parsedFiles.size > MAX_PARSED_FILES) {
    const oldest = parsedFiles.keys().next().value;
    if (oldest === void 0) break;
    parsedFiles.delete(oldest);
  }
  return parsed;
}
async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
function withoutUndefined(value) {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== void 0));
}

// server/open.ts
import { mkdirSync as mkdirSync2, realpathSync as realpathSync4 } from "node:fs";
import { readdir as readdir2, rm as rm3, stat as statFile } from "node:fs/promises";
import { randomUUID as randomUUID4 } from "node:crypto";
import { homedir as homedir3, hostname } from "node:os";
import nodePath, { basename as basename5, dirname as dirname5, join as join7, resolve as resolve4 } from "node:path";

// shared/attachments.ts
function deliverableAttachment(deliverable) {
  return { ref: deliverable.id, title: deliverable.title, path: deliverable.path, url: deliverable.url, kind: deliverable.kind, addedAt: deliverable.addedAt };
}
function fileAttachment(ref, file) {
  return {
    ref,
    title: file.label ?? (file.path ?? file.url ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "",
    path: file.path,
    url: file.url
  };
}
function questionAttachments(question) {
  return question.files.map((file, index) => fileAttachment(`${question.id}.${index + 1}`, file));
}
function ticketSourceAttachment(ticket) {
  return ticket.source ? fileAttachment(`${ticket.id}.source`, ticket.source) : null;
}
function findAttachment(dashboard, ref) {
  const question = ref.match(/^(Q\d+)\./);
  if (question) {
    const found = [...dashboard.questions.open, ...dashboard.questions.answered].find((candidate) => candidate.id === question[1]);
    return (found && questionAttachments(found).find((attachment) => attachment.ref === ref)) ?? null;
  }
  const ticket = ref.match(/^(.+)\.source$/);
  if (ticket) {
    const found = dashboard.tickets.find((candidate) => candidate.id === ticket[1]);
    return found ? ticketSourceAttachment(found) : null;
  }
  const deliverable = dashboard.deliverables.find((candidate) => candidate.id === ref);
  return deliverable ? deliverableAttachment(deliverable) : null;
}
var IMAGE_TYPES = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml"
};
var VIDEO_TYPES = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm"
};
var TEXT_FORMATS = {
  ".md": "markdown",
  ".markdown": "markdown",
  ".mdx": "plain",
  ".txt": "plain",
  ".log": "plain",
  ".json": "plain",
  ".jsonl": "plain",
  ".yaml": "plain",
  ".yml": "plain",
  ".csv": "plain"
};
function extension(path) {
  return path.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? null;
}
function imageMimeType(path) {
  return IMAGE_TYPES[extension(path) ?? ""] ?? null;
}
function videoMimeType(path) {
  return VIDEO_TYPES[extension(path) ?? ""] ?? null;
}
function textFormat(path) {
  return TEXT_FORMATS[extension(path) ?? ""] ?? null;
}
function isPieced(kind) {
  return kind === "video" || kind === "pdf";
}
var DOCUMENT_KINDS = {
  ".pdf": "pdf",
  ".html": "html",
  ".htm": "html"
};
function previewKind(path) {
  if (imageMimeType(path)) return "image";
  if (videoMimeType(path)) return "video";
  return DOCUMENT_KINDS[extension(path) ?? ""] ?? (textFormat(path) ? "text" : null);
}
var AUDIO_EXTENSIONS = /* @__PURE__ */ new Set([".mp3", ".m4a", ".aac", ".wav", ".flac", ".ogg", ".opus"]);
function opensOnHost(path) {
  const kind = previewKind(path);
  if (kind === "html" || extension(path) === ".svg") return false;
  return kind !== null || AUDIO_EXTENSIONS.has(extension(path) ?? "");
}
function splitRef(ref) {
  const [base2 = "", ...rest] = ref.split("/");
  return { base: base2, inner: rest.join("/") };
}

// shared/format.ts
var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function oneLine(value) {
  return value.replace(/[\u0000-\u001f\u007f-\u009f]+/g, (run) => /[\r\n\t]/.test(run) ? " " : "").replace(/ +/g, " ").trim();
}
function splitMinutes(totalMin) {
  const whole = Math.max(0, Math.floor(totalMin));
  return { whole, hours: Math.floor(whole / 60), minutes: whole % 60 };
}
function isZeroSpent(totalMin) {
  return totalMin < 1;
}
function formatMinutes(totalMin) {
  const { hours, minutes: minutes2, whole } = splitMinutes(totalMin);
  if (whole < 1) return "<1m";
  if (!hours) return `${minutes2}m`;
  return minutes2 ? `${hours}h ${minutes2}m` : `${hours}h`;
}
function formatSpent(totalMin) {
  return isZeroSpent(totalMin) ? "0m" : formatMinutes(totalMin);
}
function formatPoints(points2) {
  return `${points2} ${points2 === 1 ? "point" : "points"}`;
}
function formatActual(actualMin, points2, done) {
  if (done) return `took ${formatSpent(actualMin)}, ${formatPoints(points2)}`;
  return actualMin >= 1 ? `${formatMinutes(actualMin)}, ${formatPoints(points2)}` : formatPoints(points2);
}
function formatWorkDone({ workedMin, leftMin, tookMin }) {
  if (tookMin !== void 0) return `took ${formatSpent(tookMin)}`;
  const worked = `worked ${formatSpent(workedMin)}`;
  return leftMin === null ? worked : `${worked}, about ${formatSpent(leftMin)} left`;
}
function formatBytes(size) {
  return size < 1024 * 1024 ? `${Math.ceil(size / 1024)} KiB` : `${(size / 1024 / 1024).toFixed(1)} MiB`;
}
function formatClock(iso) {
  const date3 = new Date(iso);
  const hours = date3.getHours();
  const minutes2 = String(date3.getMinutes()).padStart(2, "0");
  return `${MONTHS[date3.getMonth()]} ${date3.getDate()}, ${hours % 12 || 12}:${minutes2} ${hours < 12 ? "AM" : "PM"}`;
}
function formatAgo(iso, nowMs) {
  const minutes2 = (nowMs - Date.parse(iso)) / 6e4;
  return minutes2 < 1 ? "just now" : `${formatMinutes(minutes2)} ago`;
}
function minutesSince(iso, nowMs) {
  return Math.max(0, (nowMs - Date.parse(iso)) / 6e4);
}

// shared/markdown.ts
var LINE_SEARCH_BYTES = 8 * 1024;
function previewText(bytes, truncated) {
  return new TextDecoder().decode(truncated ? cleanCut(bytes) : bytes);
}
function cleanCut(bytes) {
  let end = wholeCharacters(bytes);
  const newline = end ? bytes.lastIndexOf(10, end - 1) : -1;
  if (newline >= 0 && end - (newline + 1) <= LINE_SEARCH_BYTES) end = newline + 1;
  return bytes.subarray(0, end);
}
function wholeCharacters(bytes) {
  const end = bytes.length;
  for (let back = 1; back <= Math.min(4, end); back++) {
    const byte = bytes[end - back];
    if (isContinuationByte(byte)) continue;
    return sequenceLength(byte) > back ? end - back : end;
  }
  return end;
}
function isContinuationByte(byte) {
  return (byte & 192) === 128;
}
function sequenceLength(leadByte) {
  return leadByte >= 240 ? 4 : leadByte >= 224 ? 3 : leadByte >= 192 ? 2 : 1;
}
function prepareMarkdown(bytes, truncated, where) {
  const text2 = previewText(bytes, truncated).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  return rewriteTargets(fenceFrontMatter(text2), where);
}
function fenceFrontMatter(text2) {
  const close = /^(?:---|\.\.\.)[ \t]*$/m;
  const open4 = /^---[ \t]*\n/.exec(text2);
  if (!open4) return text2;
  const end = close.exec(text2.slice(open4[0].length));
  if (!end) return text2;
  const body = text2.slice(open4[0].length, open4[0].length + end.index);
  const fence = "`".repeat(Math.max(3, ...Array.from(body.matchAll(/^[ \t]*(`+)/gm), (match) => match[1].length + 1)));
  return `${fence}yaml
${body}${fence}${text2.slice(open4[0].length + end.index + end[0].length)}`;
}
var QUOTES = /^(?:[ ]{0,3}>[ ]?)*/;
var FENCE = /^[ \t]*(`{3,}(?=[^`]*$)|~{3,})/;
var ITEM = /^[ \t]*(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;
var DEFINITION = /^ {0,3}\[(?!\^)(?:[^\\\]]|\\.)+\]:/;
function scanLines(source) {
  const lines = [];
  let fence = null;
  let comment = false;
  let list = false;
  let previous;
  for (let start = 0; start <= source.length; ) {
    const newline = source.indexOf("\n", start);
    const end = newline < 0 ? source.length : newline;
    const raw = source.slice(start, end);
    const quotePrefix = QUOTES.exec(raw)[0];
    const quotes = quotePrefix.split(">").length - 1;
    const rest = raw.slice(quotePrefix.length);
    const blank = !rest.trim();
    const indent = indentOf(rest);
    const line = { start, end, kind: "text", topLevelItem: false, definition: false, headingLevel: 0 };
    if (fence && (quotes < fence.quotes || !blank && indent < fence.indent)) fence = null;
    if (fence) {
      const close = FENCE.exec(rest);
      const closes = close !== null && rest.trim() === close[1] && close[1][0] === fence.run[0] && close[1].length >= fence.run.length;
      line.kind = closes ? "fence-close" : "fence-body";
      if (closes) fence = null;
    } else if (comment) {
      line.kind = "comment";
      comment = !raw.includes("-->") || codeAndCommentMask(raw.slice(raw.lastIndexOf("-->") + 3)).comment;
    } else if (blank) {
      line.kind = "blank";
    } else {
      const item = ITEM.test(rest);
      const heading = /^ {0,3}(#{1,6})(?:[ \t]|$)/.exec(rest)?.[1]?.length ?? 0;
      if (list && indent === 0 && !item && (previous?.kind === "blank" || heading)) list = false;
      const paragraphAbove = previous?.kind === "text" && !previous.headingLevel && !previous.definition;
      if (indent >= 4 && !list && !paragraphAbove) line.kind = "indented-code";
      else if (FENCE.test(rest) && (indent < 4 || list)) {
        line.kind = "fence-open";
        fence = { run: FENCE.exec(rest)[1], quotes, indent: list ? indent : 0 };
      } else {
        if (item) list = true;
        line.topLevelItem = item && quotes === 0 && indent < 2;
        line.headingLevel = heading;
        line.definition = DEFINITION.test(rest) && !paragraphAbove;
        comment = codeAndCommentMask(raw).comment;
      }
    }
    lines.push(line);
    previous = line;
    start = end + 1;
  }
  return lines;
}
function indentOf(text2) {
  let columns = 0;
  for (const character of text2) {
    if (character === " ") columns++;
    else if (character === "	") columns += 4 - columns % 4;
    else break;
  }
  return columns;
}
function codeAndCommentMask(text2) {
  const mask = new Uint8Array(text2.length);
  for (let index = 0; index < text2.length; ) {
    if (text2[index] === "\\") {
      index += 2;
    } else if (text2[index] === "`") {
      const run = runLength(text2, index);
      let close = text2.indexOf("`", index + run);
      while (close >= 0 && runLength(text2, close) !== run) close = text2.indexOf("`", close + runLength(text2, close));
      if (close < 0) {
        index += run;
        continue;
      }
      mask.fill(1, index, close + run);
      index = close + run;
    } else if (text2.startsWith("<!--", index)) {
      const close = text2.indexOf("-->", index + 4);
      if (close < 0) {
        mask.fill(1, index);
        return { mask, comment: true };
      }
      mask.fill(1, index, close + 3);
      index = close + 3;
    } else {
      index++;
    }
  }
  return { mask, comment: false };
}
function runLength(text2, index) {
  let end = index;
  while (text2[end] === "`") end++;
  return end - index;
}
function rewriteTargets(source, where) {
  const lines = scanLines(source);
  const edits = [];
  for (let first = 0; first < lines.length; first++) {
    if (lines[first].kind !== "text") continue;
    let last2 = first;
    while (last2 + 1 < lines.length && lines[last2 + 1].kind === "text") last2++;
    const offset = lines[first].start;
    const text2 = source.slice(offset, lines[last2].end);
    const { mask } = codeAndCommentMask(text2);
    const add = (start, end, target, image) => {
      const replacement = localTarget(target, where, image);
      if (replacement !== null) edits.push({ start: offset + start, end: offset + end, text: replacement });
    };
    inlineTargets(text2, mask, add);
    for (let index = first; index <= last2; index++) {
      if (!lines[index].definition) continue;
      const lineText = source.slice(lines[index].start, lines[index].end);
      const target = definitionTarget(lineText);
      if (target && !mask[lines[index].start - offset + target.start])
        add(lines[index].start - offset + target.start, lines[index].start - offset + target.end, target.target, false);
    }
    for (const tag of text2.matchAll(/<(img|a)\b[^>]*>/gi)) {
      if (mask[tag.index]) continue;
      const name = tag[1].toLowerCase() === "img" ? "src" : "href";
      const attribute = new RegExp(`(?<=\\s)${name}[ \\t\\n]*=[ \\t\\n]*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\`]+))`, "i").exec(tag[0]);
      if (!attribute) continue;
      const value = attribute[1] ?? attribute[2] ?? attribute[3] ?? "";
      const start = tag.index + attribute.index + attribute[0].length - value.length - (attribute[3] === void 0 ? 1 : 0);
      add(start, start + value.length, value, name === "src");
    }
    first = last2;
  }
  let result = "";
  let last = 0;
  for (const edit of edits.sort((a, b) => a.start - b.start)) {
    if (edit.start < last) continue;
    result += source.slice(last, edit.start) + edit.text;
    last = edit.end;
  }
  return result + source.slice(last);
}
function inlineTargets(text2, mask, add) {
  for (let close = text2.indexOf("]("); close >= 0; close = text2.indexOf("](", close + 1)) {
    if (mask[close] || escaped(text2, close)) continue;
    const open4 = linkOpen(text2, mask, close);
    if (open4 < 0) continue;
    const destination = inlineDestination(text2, close + 2);
    if (destination) add(destination.start, destination.end, destination.target, open4 > 0 && text2[open4 - 1] === "!" && !escaped(text2, open4 - 1));
  }
}
function linkOpen(text2, mask, close) {
  let depth = 0;
  for (let index = close - 1; index >= 0; index--) {
    if (mask[index] || escaped(text2, index)) continue;
    if (text2[index] === "]") depth++;
    else if (text2[index] === "[" && depth-- === 0) return index;
  }
  return -1;
}
function escaped(text2, index) {
  let slashes = 0;
  while (index - slashes - 1 >= 0 && text2[index - slashes - 1] === "\\") slashes++;
  return slashes % 2 === 1;
}
function inlineDestination(text2, from) {
  let index = skipSpace(text2, from);
  const start = index;
  if (text2[index] === "<") {
    const close = angleEnd(text2, index);
    if (close < 0) return null;
    index = close + 1;
  } else {
    let depth = 0;
    for (; index < text2.length; index++) {
      const character = text2.charAt(index);
      if (character === "\\" && isPunctuation(text2.charAt(index + 1))) index++;
      else if (character === "(") depth++;
      else if (character === ")" && depth-- === 0) break;
      else if (/[\s\x00-\x1f]/.test(character)) break;
    }
    if (depth > 0) return null;
  }
  const end = index;
  index = skipSpace(text2, index);
  if (index > end && /["'(]/.test(text2[index] ?? "")) {
    index = titleEnd(text2, index);
    if (index < 0) return null;
    index = skipSpace(text2, index);
  }
  if (text2[index] !== ")") return null;
  return { start, end, target: unescape(text2[start] === "<" ? text2.slice(start + 1, end - 1) : text2.slice(start, end)) };
}
function definitionTarget(line) {
  const label = DEFINITION.exec(line.slice(QUOTES.exec(line)[0].length));
  if (!label) return null;
  const start = skipSpace(line, QUOTES.exec(line)[0].length + label[0].length);
  let end = start;
  if (line[start] === "<") end = angleEnd(line, start) + 1;
  else while (end < line.length && !/\s/.test(line.charAt(end))) end++;
  if (end <= start) return null;
  const after = line.slice(end);
  if (after.trim() && !/^\s+("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^)\\]|\\.)*\))\s*$/.test(after)) return null;
  return { start, end, target: unescape(line[start] === "<" ? line.slice(start + 1, end - 1) : line.slice(start, end)) };
}
function angleEnd(text2, open4) {
  for (let index = open4 + 1; index < text2.length; index++) {
    if (text2.charAt(index) === "\\") index++;
    else if (text2.charAt(index) === ">") return index;
    else if (text2.charAt(index) === "<" || text2.charAt(index) === "\n") return -1;
  }
  return -1;
}
function titleEnd(text2, open4) {
  const close = text2.charAt(open4) === "(" ? ")" : text2.charAt(open4);
  for (let index = open4 + 1; index < text2.length; index++) {
    if (text2.charAt(index) === "\\") index++;
    else if (text2.charAt(index) === close) return index + 1;
  }
  return -1;
}
function skipSpace(text2, index) {
  let newlines = 0;
  while (index < text2.length && /[ \t\n]/.test(text2.charAt(index)) && (text2.charAt(index) !== "\n" || newlines++ === 0)) index++;
  return index;
}
function isPunctuation(character) {
  return character !== void 0 && /[!-/:-@[-`{-~]/.test(character);
}
function unescape(text2) {
  return text2.replace(/\\([!-/:-@[-`{-~])/g, "$1");
}
function localTarget(written, where, image) {
  if (/^(?:[a-z][a-z0-9+.-]*:|[#/\\~])/i.test(written)) return null;
  const split = written.search(/[?#]/);
  const path = split < 0 ? written : written.slice(0, split);
  if (!path) return null;
  const hash = written.indexOf("#");
  const fragment = image || hash < 0 ? "" : written.slice(hash + 1);
  const { resolve: resolve8, relative: relative4, isAbsolute: isAbsolute3, sep: sep3 } = where.path;
  const decoded = decode2(path);
  const absolute = resolve8(where.folder, decoded);
  const inside = relative4(where.root, absolute);
  if (inside === ".." || inside.startsWith(`..${sep3}`) || isAbsolute3(inside)) return null;
  const folder = decoded.endsWith("/") || decoded.endsWith(sep3);
  const slashed = absolute.split(sep3).join("/") + (folder && !absolute.endsWith(sep3) ? "/" : "");
  if (slashed.startsWith("//")) return null;
  return encodeTarget(slashed) + (fragment ? `#${encodeTarget(decode2(fragment))}` : "");
}
function decode2(text2) {
  try {
    return decodeURIComponent(text2);
  } catch {
    return text2;
  }
}
function encodeTarget(path) {
  const drive = /^[A-Za-z]:\//.exec(path)?.[0] ?? "";
  let encoded = drive;
  for (const character of path.slice(drive.length)) {
    if (/[A-Za-z0-9\-._~!$*+,;@/]/.test(character)) encoded += character;
    else {
      const escape = encodeURIComponent(character);
      encoded += escape === character ? `%${character.charCodeAt(0).toString(16).toUpperCase()}` : escape;
    }
  }
  return encoded;
}

// server/safe-open.ts
import { constants } from "node:fs";
import { open as open2, realpath, stat as stat3 } from "node:fs/promises";
async function openVerified(path, options = {}) {
  const root = options.realRoot !== void 0 ? options.realRoot : options.root === void 0 ? null : await realpath(options.root).catch(() => null);
  if ((options.realRoot !== void 0 || options.root !== void 0) && !root) return { state: "missing" };
  const real = await realpath(path).catch(() => null);
  if (!real) return { state: "missing" };
  if (root && !isInside(root, real)) return { state: "outside" };
  if (options.expect && options.expect.real !== real) return { state: "changed" };
  options.trace?.beforeOpen?.(real);
  let handle;
  try {
    handle = await open2(real, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error2) {
    const code = error2.code;
    if (code === "ELOOP" || code === "EMLINK") return { state: "outside" };
    if (code === "EISDIR") return directoryAt(real, root);
    return { state: "missing" };
  }
  const close = () => handle.close().catch(() => {
  });
  try {
    options.trace?.afterOpen?.(real);
    const info = await handle.stat().catch(() => null);
    if (!info) {
      await close();
      return { state: "missing" };
    }
    const again = await realpath(real).catch(() => null);
    if (!again || again !== real || root && !isInside(root, again)) {
      await close();
      return { state: "outside" };
    }
    const current = await stat3(again).catch(() => null);
    if (!current || current.dev !== info.dev || current.ino !== info.ino) {
      await close();
      return { state: "outside" };
    }
    if (options.expect && (info.dev !== options.expect.dev || info.ino !== options.expect.ino)) {
      await close();
      return { state: "changed" };
    }
    if (info.isDirectory()) {
      await close();
      return { state: "directory", real: again, info };
    }
    if (!info.isFile()) {
      await close();
      return { state: "special" };
    }
    return { state: "opened", handle, real: again, info };
  } catch (error2) {
    await close();
    throw error2;
  }
}
async function directoryAt(real, root) {
  const again = await realpath(real).catch(() => null);
  if (!again) return { state: "missing" };
  if (root && !isInside(root, again)) return { state: "outside" };
  const info = await stat3(again).catch(() => null);
  if (!info) return { state: "missing" };
  return info.isDirectory() ? { state: "directory", real: again, info } : { state: "missing" };
}
async function readExactly(handle, size) {
  const content = Buffer.alloc(size);
  let read = 0;
  while (read < size) {
    const { bytesRead } = await handle.read(content, read, size - read, read);
    if (!bytesRead) break;
    read += bytesRead;
  }
  return content.subarray(0, read);
}

// server/snapshot.ts
import { createHash as createHash2 } from "node:crypto";
import { randomUUID as randomUUID3 } from "node:crypto";
import { constants as constants2, lstatSync, mkdirSync, realpathSync as realpathSync3 } from "node:fs";
import { link, open as open3, realpath as realpath3, rm as rm2, stat as stat5, unlink as unlink2 } from "node:fs/promises";
import { basename as basename4, dirname as dirname4, extname, join as join6, resolve as resolve3 } from "node:path";

// server/store.ts
import { createHash } from "node:crypto";
import { realpathSync as realpathSync2 } from "node:fs";
import { readdir, realpath as realpath2, stat as stat4 } from "node:fs/promises";
import { homedir as homedir2 } from "node:os";
import { basename as basename3, join as join5, normalize, resolve as resolve2 } from "node:path";

// server/json-state.ts
import { readFile as readFile3 } from "node:fs/promises";
async function readJsonState(path, schema, fallback) {
  try {
    return schema.parse(JSON.parse(await readFile3(path, "utf8")));
  } catch {
    return fallback;
  }
}
async function writeJsonState(folder, name, value, { mode } = {}) {
  await writeFileIn(folder, name, `${JSON.stringify(value)}
`, { atomic: true, mode });
}

// server/store.ts
var SAVE_RUNS_KEY = `${PLUGIN_ID}.saveRuns`;
var SAVE_STATUS_NAME = "history-save.json";
var GIT_TIMEOUT_MS = 1e4;
async function git(root, args) {
  const { code, stdout } = await runProgramResult("git", ["-C", resolve2(root), ...args], { timeout: GIT_TIMEOUT_MS, maxBuffer: 1024 * 1024 });
  return { code, stdout };
}
function stateRoot(home = homedir2()) {
  return join5(home, ".local", "state", PLUGIN_ID);
}
function outsideDirectory(root, home = homedir2()) {
  let real = root;
  try {
    real = realpathSync2(root);
  } catch {
  }
  const hash = createHash("sha1").update(real).digest("hex").slice(0, 8);
  return join5(stateRoot(home), `${basename3(real)}-${hash}`);
}
function findStore(root, home = homedir2()) {
  const directory = outsideDirectory(root, home);
  return { directory, shown: directory.startsWith(home) ? `~${directory.slice(home.length)}` : directory };
}
var configFiles = /* @__PURE__ */ new Map();
var savedFolders = /* @__PURE__ */ new Map();
async function configFile(root) {
  if (!hasGitEntry(root)) return null;
  if (!configFiles.has(root)) {
    const { code, stdout } = await git(root, ["rev-parse", "--git-common-dir"]);
    if (code !== 0) return null;
    configFiles.set(root, join5(resolve2(root, stdout.trim()), "config"));
  }
  return configFiles.get(root);
}
async function inGitRepo(root) {
  return await configFile(root) !== null;
}
async function historyFolder(root) {
  const file = await configFile(root);
  if (file === null) return null;
  const mtimeMs = (await stat4(file).catch(() => null))?.mtimeMs ?? 0;
  const cached2 = savedFolders.get(file);
  if (cached2 && cached2.mtimeMs === mtimeMs) return cached2.folder;
  const { stdout } = await git(root, ["config", "--get", SAVE_RUNS_KEY]);
  const checked = checkFolder(stdout);
  const folder = "folder" in checked ? checked.folder : null;
  savedFolders.set(file, { mtimeMs, folder });
  return folder;
}
function checkFolder(raw) {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return { error: "Choose a folder" };
  const folder = normalize(trimmed);
  if (outside(folder) || folder === ".") return { error: "Choose a folder inside the repo" };
  if (inGitFolder(folder)) return { error: "Choose a folder outside .git" };
  return { folder };
}
async function setHistoryFolder(root, raw) {
  if (raw === null) {
    const { code: code2 } = await git(root, ["config", "--local", "--unset-all", SAVE_RUNS_KEY]);
    if (code2 !== 0 && code2 !== 5) throw new Error("Could not change this repo's git settings.");
    await forgetSave(root);
    return null;
  }
  const checked = checkFolder(raw);
  if ("error" in checked) throw new Error(checked.error);
  const { code } = await git(root, ["config", "--local", SAVE_RUNS_KEY, checked.folder]);
  if (code !== 0) throw new Error("Could not save this in the repo's git settings. Is it a git repo?");
  return checked.folder;
}
function runFileName(startedAt, title) {
  const stamp = startedAt.replace(/\.\d+Z$/, "").replace(/[-:]/g, "").replace("T", "-");
  const slug = title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  return `${stamp}${slug ? `-${slug}` : ""}.jsonl`;
}
async function saveRunCopy(root, text2) {
  const folder = await historyFolder(root);
  if (!folder) return;
  const [start] = latestRun(parseProgress(text2).events);
  if (start?.event.type !== "run.start") return;
  const at = (/* @__PURE__ */ new Date()).toISOString();
  const lines = text2.split("\n").slice(start.line - 1).filter((line) => line.trim());
  let directory = null;
  try {
    directory = await makeFoldersIn(await realpath2(root), folder);
  } catch (error2) {
    return recordSave(root, { folder, ok: false, at, problem: saveProblem(error2) });
  }
  if (!directory) return recordSave(root, { folder, ok: false, at, problem: "folderUnusable" });
  try {
    await writeFileIn(directory, runFileName(start.event.ts, start.event.title), `${lines.join("\n")}
`, { atomic: true });
  } catch {
    return recordSave(root, { folder, ok: false, at, problem: "writeFailed" });
  }
  await recordSave(root, { folder, ok: true, at });
}
function saveProblem(error2) {
  const code = error2?.code;
  return code === "ENOTDIR" || code === "EEXIST" ? "folderUnusable" : "writeFailed";
}
var saveStatusSchema = object({
  folder: string2(),
  ok: boolean2(),
  at: string2().refine((at) => !Number.isNaN(Date.parse(at))),
  problem: unknown().optional()
}).transform(({ folder, ok, at, problem }) => {
  if (ok) return { folder, ok: true, at };
  return problem === "folderUnusable" || problem === "writeFailed" ? { folder, ok: false, at, problem } : { folder, ok: false, at };
});
async function lastSaveStatus(root) {
  return readJsonState(join5(findStore(root).directory, SAVE_STATUS_NAME), saveStatusSchema, null);
}
async function forgetSave(root) {
  try {
    await removeIn(findStore(root).directory, SAVE_STATUS_NAME);
  } catch {
  }
}
async function recordSave(root, status) {
  const { directory } = findStore(root);
  try {
    await makeFolder(directory, { mode: 448 });
    await writeJsonState(directory, SAVE_STATUS_NAME, status, { mode: 384 });
  } catch {
  }
}
async function listFolders(root, folder) {
  const checked = folder === "" ? { folder: "" } : checkFolder(folder);
  if ("error" in checked) throw new Error(checked.error);
  const entries = await readdir(join5(root, checked.folder), { withFileTypes: true }).catch((error2) => {
    if (error2.code === "ENOENT") return [];
    throw error2;
  });
  const folders = entries.filter((entry) => entry.isDirectory() && !inGitFolder(entry.name)).map((entry) => entry.name);
  return { folder: checked.folder, folders: folders.toSorted((a, b) => a.localeCompare(b)) };
}

// server/snapshot.ts
var SNAPSHOT_FOLDER = "attachments";
var MAX_SNAPSHOT_BYTES = 32 * 1024 * 1024;
function ownedFolder(worktree, name) {
  const store = findStore(worktree).directory;
  const root = stateRoot();
  let realRoot;
  try {
    realRoot = realpathSync3(root);
  } catch {
    realRoot = root;
  }
  const storeEntry = lstatSync(store, { throwIfNoEntry: false });
  if (storeEntry?.isSymbolicLink() || storeEntry && !storeEntry.isDirectory()) return null;
  let realStore = join6(realRoot, basename4(store));
  if (storeEntry) {
    try {
      realStore = realpathSync3(store);
    } catch {
      return null;
    }
    if (dirname4(realStore) !== realRoot || basename4(realStore) !== basename4(store)) return null;
  }
  const lexical = join6(store, name);
  const entry = lstatSync(lexical, { throwIfNoEntry: false });
  if (entry?.isSymbolicLink() || entry && !entry.isDirectory()) return null;
  const real = join6(realStore, name);
  if (entry) {
    let resolved;
    try {
      resolved = realpathSync3(lexical);
    } catch {
      return null;
    }
    if (resolved !== real) return null;
  }
  return { lexical, real };
}
function attachmentsFolder(worktree) {
  return ownedFolder(worktree, SNAPSHOT_FOLDER);
}
function snapshotName(recorded) {
  const hash = createHash2("sha1").update(recorded).digest("hex").slice(0, 8);
  const extension2 = extname(recorded).replace(/[^A-Za-z0-9.]/g, "").slice(0, 12);
  const stem = basename4(recorded, extname(recorded)).replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+/, "").slice(0, 60) || "report";
  return `${stem}-${hash}${extension2}`;
}
function snapshotNameFor(recorded, scope) {
  const base2 = snapshotName(recorded);
  const run = Number.isFinite(scope.runId) && scope.runId > 0 ? String(Math.trunc(scope.runId)) : "0";
  const id = scope.deliverableId.replace(/[^A-Za-z0-9._-]/g, "").slice(0, 24) || "D";
  const dot = base2.lastIndexOf(".");
  return dot > 0 ? `${base2.slice(0, dot)}-r${run}-${id}${base2.slice(dot)}` : `${base2}-r${run}-${id}`;
}
function copyNames(recorded, scope) {
  return scope ? [snapshotNameFor(recorded, scope), snapshotName(recorded)] : [snapshotName(recorded)];
}
async function copyIntoAttachments(worktree, source, options = {}) {
  const { name = snapshotName(source), expect, trace } = options;
  const opened = await openVerified(source, { expect, trace });
  if (opened.state === "missing") return { state: "missing" };
  if (opened.state === "outside" || opened.state === "changed") return { state: "changed" };
  if (opened.state === "directory") return { state: "folder" };
  if (opened.state === "special") return { state: "special" };
  const { handle, real, info } = opened;
  try {
    if (!info.isFile()) return { state: "missing" };
    const folder = attachmentsFolder(worktree);
    if (!folder) return { state: "unavailable" };
    if (isInside(folder.real, real)) return { state: "inside", path: real };
    if (info.size > MAX_SNAPSHOT_BYTES) return { state: "tooLarge", bytes: info.size };
    trace?.afterCheck?.();
    mkdirSync(folder.lexical, { recursive: true, mode: 448 });
    const content = await readExactly(handle, info.size);
    if (content.length !== info.size) return { state: "changed" };
    const target = await writeOwnedFile(folder, name, content, trace);
    if (!target) return { state: "unavailable" };
    return { state: "copied", path: target, bytes: content.length, source: real };
  } finally {
    await handle.close().catch(() => {
    });
  }
}
function resolveRecordedFile(worktree, recorded, scope) {
  let realWorktree;
  try {
    realWorktree = realpathSync3(worktree);
  } catch {
    return { state: "missing" };
  }
  let realTarget = null;
  try {
    realTarget = realpathSync3(resolve3(worktree, recorded));
  } catch {
    realTarget = null;
  }
  if (realTarget && isInside(realWorktree, realTarget))
    return { state: "present", real: realTarget, root: worktree, rootReal: realWorktree, copy: false, repaired: false };
  const folder = attachmentsFolder(worktree)?.real ?? null;
  if (realTarget && folder && isInside(folder, realTarget))
    return { state: "present", real: realTarget, root: folder, rootReal: folder, copy: true, repaired: false };
  if (folder) {
    for (const name of copyNames(recorded, scope)) {
      let repaired = null;
      try {
        repaired = realpathSync3(join6(folder, name));
      } catch {
        repaired = null;
      }
      if (repaired && isInside(folder, repaired))
        return { state: "present", real: repaired, root: folder, rootReal: folder, copy: true, repaired: true };
    }
  }
  return realTarget ? { state: "outside" } : { state: "missing" };
}
async function writeOwnedFile(folder, name, content, trace) {
  const directory = await open3(folder.lexical, constants2.O_RDONLY | constants2.O_NOFOLLOW).catch(() => null);
  if (!directory) return null;
  const temporary = join6(folder.lexical, `.${name}.${randomUUID3()}.tmp`);
  let file = null;
  let placed = false;
  try {
    const [info, current] = await Promise.all([directory.stat(), realpath3(folder.lexical).catch(() => null)]);
    const anchor2 = current === folder.real ? await stat5(folder.real).catch(() => null) : null;
    if (!info.isDirectory() || !anchor2 || anchor2.dev !== info.dev || anchor2.ino !== info.ino) return null;
    trace?.afterAnchor?.();
    file = await open3(temporary, constants2.O_CREAT | constants2.O_EXCL | constants2.O_WRONLY | constants2.O_NOFOLLOW, 384).catch(() => null);
    if (!file) return null;
    const created = await file.stat().catch(() => null);
    const where = await realpath3(temporary).catch(() => null);
    const at = where ? await stat5(where).catch(() => null) : null;
    if (!created || !where || !isInside(folder.real, where) || !at || at.dev !== created.dev || at.ino !== created.ino) return null;
    await file.writeFile(content);
    await file.close();
    file = null;
    const still = await realpath3(temporary).catch(() => null);
    if (!still || !isInside(folder.real, still)) return null;
    const target = join6(folder.lexical, name);
    const took = await link(temporary, target).then(
      () => true,
      (error2) => {
        if (error2.code !== "EEXIST") throw error2;
        return false;
      }
    );
    await unlink2(temporary).catch(() => {
    });
    placed = true;
    const final = await realpath3(target).catch(() => null);
    if (!final || !isInside(folder.real, final)) return null;
    if (!took) {
      const existing = await stat5(final).catch(() => null);
      if (!existing?.isFile()) return null;
    }
    return target;
  } finally {
    await file?.close().catch(() => {
    });
    if (!placed) await rm2(temporary, { force: true }).catch(() => {
    });
    await directory.close().catch(() => {
    });
  }
}

// server/open.ts
function openCommand(path, platform, browser) {
  if (platform === "win32") return ["explorer", [path]];
  const toBrowser = previewKind(path) === "text";
  return toBrowser ? ["open", ["-b", browser ?? "com.apple.Safari", path]] : ["open", [path]];
}
async function defaultBrowser() {
  try {
    const plist = join7(homedir3(), "Library/Preferences/com.apple.LaunchServices/com.apple.launchservices.secure.plist");
    const { stdout } = await runProgram("plutil", ["-convert", "json", "-o", "-", plist]);
    const handlers = JSON.parse(stdout).LSHandlers ?? [];
    return handlers.find((handler) => handler.LSHandlerURLScheme === "https")?.LSHandlerRoleAll ?? null;
  } catch {
    return null;
  }
}
function canOpenFiles(platform) {
  return platform === "darwin" || platform === "win32";
}
function hostOpener(platform) {
  return async (path) => {
    if (!canOpenFiles(platform)) throw new Error(`Can't open files on ${hostname()}`);
    const browser = platform === "darwin" ? await defaultBrowser() : null;
    const [command, args] = openCommand(path, platform, browser);
    await runProgram(command, args);
  };
}
async function attachmentRun(store, runId) {
  if (runId !== void 0) {
    const found = await readRun(store, runId);
    if (!found) throw new Error("That run isn't in this worktree's progress file any more.");
    return { dashboard: found.dashboard, scopeRunId: runId };
  }
  const live = await readLive(store);
  return { dashboard: live.dashboard, scopeRunId: live.runId };
}
async function resolveAttachment(directory, ref, verb, runId) {
  const { base: base2, inner } = splitRef(ref);
  const worktree = findRoot(directory);
  const store = (await findStore(worktree)).directory;
  const { dashboard, scopeRunId } = await attachmentRun(store, runId);
  const attachment = findAttachment(dashboard, base2);
  const folder = attachment?.path;
  if (!folder) throw new Error(`No local ${base2.startsWith("Q") ? "attachment" : "deliverable"} ${base2} in this worktree.`);
  const path = inner ? join7(folder, inner) : folder;
  if (!isInside(resolve4(worktree, folder), resolve4(worktree, path))) throw new Error(`${path} is outside ${folder}, so it was not ${verb}.`);
  const scope = /^D\d+$/.test(base2) && scopeRunId !== null ? { runId: scopeRunId, deliverableId: base2 } : void 0;
  const found = resolveRecordedFile(worktree, path, scope);
  if (found.state === "missing") throw new Error(`${path} no longer exists.`);
  if (found.state === "outside") throw new Error(`${path} is outside this worktree, so it was not ${verb}.`);
  let folderReal = null;
  if (inner && !found.copy) {
    try {
      folderReal = realpathSync4(resolve4(worktree, folder));
    } catch {
      throw new Error(`${folder} no longer exists.`);
    }
    if (!isInside(folderReal, found.real)) throw new Error(`${path} is outside ${folder}, so it was not ${verb}.`);
  }
  const rootReal = folderReal ?? found.rootReal;
  const where = folderReal && inner ? folder : "this worktree";
  return { path, realTarget: found.real, root: found.root, rootReal, copy: found.copy, scope, addedAt: attachment?.addedAt, where };
}
async function deliverableFilePath(directory, ref, runId, expectedAddedAt) {
  let resolved;
  try {
    resolved = await resolveAttachment(directory, ref, "opened", runId);
  } catch {
    return null;
  }
  if (expectedAddedAt && resolved.addedAt !== expectedAddedAt) return null;
  const opened = await openVerified(resolved.realTarget, { realRoot: resolved.rootReal });
  if (opened.state !== "opened") return null;
  await opened.handle.close().catch(() => {
  });
  return { path: opened.real, copy: resolved.copy };
}
var HOST_OPEN_FOLDER = "opens";
var MAX_HOST_OPEN_BYTES = 64 * 1024 * 1024;
var HOST_OPEN_KEEP_MS = 24 * 60 * 60 * 1e3;
async function openDeliverable(directory, id, opener, runId, trace) {
  const { path, realTarget, rootReal, where } = await resolveAttachment(directory, id, "opened", runId);
  const worktree = findRoot(directory);
  const opened = await openVerified(realTarget, { realRoot: rootReal, trace });
  if (opened.state === "missing") throw new Error(`${path} no longer exists.`);
  if (opened.state === "outside") throw new Error(`${path} is outside ${where}, so it was not opened.`);
  if (opened.state === "changed") throw new Error(`${path} changed while fishbone Progress read it, so it was not opened. Try again.`);
  if (opened.state === "special") throw new Error(`${path} isn't a regular file, so it was not opened.`);
  if (opened.state === "directory") throw new Error(`fishbone Progress opens only images, video, audio, PDFs and text files, not ${path}`);
  const { handle, real, info } = opened;
  let copy;
  try {
    if (!opensOnHost(real)) throw new Error(`fishbone Progress opens only images, video, audio, PDFs and text files, not ${path}`);
    if (info.size > MAX_HOST_OPEN_BYTES)
      throw new Error(`${path} is ${formatBytes(info.size)}, too large to hand to its app from here (the limit is ${formatBytes(MAX_HOST_OPEN_BYTES)}). Open it from its folder instead.`);
    copy = await copyForHost(worktree, handle, info.size, real);
  } finally {
    await handle.close().catch(() => {
    });
  }
  await opener(copy);
  return { opened: copy };
}
async function copyForHost(worktree, handle, size, source) {
  const folder = ownedFolder(worktree, HOST_OPEN_FOLDER);
  if (!folder) throw new Error("fishbone Progress can't open files from this dashboard: its own folder isn't where it should be.");
  mkdirSync2(folder.lexical, { recursive: true, mode: 448 });
  await pruneHostOpens(folder.lexical);
  const content = await readExactly(handle, size);
  if (content.length !== size) throw new Error(`${source} changed while fishbone Progress read it, so it was not opened. Try again.`);
  const name = basename5(source) || "file";
  const folderName = randomUUID4();
  mkdirSync2(join7(folder.lexical, folderName), { recursive: true, mode: 448 });
  const target = await writeOwnedFile({ lexical: join7(folder.lexical, folderName), real: join7(folder.real, folderName) }, name, content);
  if (!target) throw new Error("fishbone Progress couldn't make a copy to open: its own folder isn't where it should be.");
  return target;
}
async function pruneHostOpens(folder) {
  const cutoff = Date.now() - HOST_OPEN_KEEP_MS;
  for (const entry of await readdir2(folder, { withFileTypes: true }).catch(() => [])) {
    const path = join7(folder, entry.name);
    const info = await statFile(path).catch(() => null);
    if (info && info.mtimeMs < cutoff) await rm3(path, { recursive: true, force: true }).catch(() => {
    });
  }
}
var MAX_PREVIEW_BYTES = 720 * 1024;
var MAX_PREVIEW_TEXT_BYTES = 256 * 1024;
var PIECED_LIMIT_BYTES = {
  video: 200 * 1024 * 1024,
  pdf: 100 * 1024 * 1024
};
var PIECE_BYTES = 512 * 1024;
var MAX_FOLDER_ENTRIES = 500;
async function previewDeliverable(directory, id, runId, trace) {
  const { path, realTarget, root, rootReal, where } = await resolveAttachment(directory, id, "previewed", runId);
  const opened = await openVerified(realTarget, { realRoot: rootReal, trace });
  if (opened.state === "missing") throw new Error(`${path} no longer exists.`);
  if (opened.state === "outside") throw new Error(`${path} is outside ${where}, so it was not previewed.`);
  if (opened.state === "changed") throw new Error(`${path} changed while fishbone Progress read it, so it was not previewed. Try again.`);
  if (opened.state === "special") throw new Error(`${path} isn't a regular file, so it can't be previewed.`);
  if (opened.state === "directory") return { kind: "folder", ...await listFolder(opened.real) };
  const { handle, real, info } = opened;
  try {
    const kind = previewKind(real);
    if (!kind || kind === "html") throw new Error(`${path} isn't an image, video, PDF or text file, so it can't be previewed.`);
    const { size } = info;
    if (isPieced(kind)) {
      if (size > PIECED_LIMIT_BYTES[kind]) throw new Error(tooLarge(path, size));
      return kind === "video" ? { kind, mimeType: videoMimeType(real), bytes: size, path: real } : { kind, bytes: size, path: real };
    }
    if (kind === "text") {
      const { buffer, bytesRead } = await handle.read({ buffer: Buffer.alloc(Math.min(size, MAX_PREVIEW_TEXT_BYTES)), position: 0 });
      const bytes = buffer.subarray(0, bytesRead);
      const truncated = size > MAX_PREVIEW_TEXT_BYTES;
      if (textFormat(real) === "plain") return { kind, text: previewText(bytes, truncated), bytes: size, truncated, path: real };
      const where2 = { root, folder: dirname5(resolve4(root, path)), path: nodePath };
      return { kind: "markdown", markdown: prepareMarkdown(bytes, truncated, where2), bytes: size, truncated, path: real };
    }
    if (size > MAX_PREVIEW_BYTES) throw new Error(`${path} is ${formatBytes(size)}, too large to preview here (720 KiB inline image limit).`);
    const data = await readExactly(handle, size);
    return { kind, dataUri: `data:${imageMimeType(real)};base64,${data.toString("base64")}`, bytes: size, path: real };
  } finally {
    await handle.close().catch(() => {
    });
  }
}
async function listFolder(target) {
  const entries = [];
  for (const entry of await readdir2(target, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const linkedFolder = entry.isSymbolicLink() && (await statFile(join7(target, entry.name)).catch(() => null))?.isDirectory();
    entries.push({ name: entry.name, folder: entry.isDirectory() || Boolean(linkedFolder) });
  }
  entries.sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name, void 0, { numeric: true, sensitivity: "base" }));
  return { entries: entries.slice(0, MAX_FOLDER_ENTRIES), truncated: entries.length > MAX_FOLDER_ENTRIES };
}
function tooLarge(path, size) {
  return `${path} is ${formatBytes(size)}, too large to preview.`;
}
async function readVerifiedPage(opened, copy) {
  const { handle, real, info } = opened;
  try {
    if (!/\.html?$/i.test(real)) return { state: "not_page", copy };
    if (info.size > MAX_PAGE_BYTES) return { state: "too_large", copy, bytes: info.size, path: real };
    return { state: "ok", html: (await readExactly(handle, info.size)).toString("utf8"), name: basename5(real), copy, path: real };
  } finally {
    await handle.close().catch(() => {
    });
  }
}
async function readDeliverablePage(directory, id, runId, expectedAddedAt) {
  let resolved;
  try {
    resolved = await resolveAttachment(directory, id, "read", runId);
  } catch {
    return { state: "missing", copy: false };
  }
  if (expectedAddedAt && resolved.addedAt !== expectedAddedAt) return { state: "stale", copy: resolved.copy };
  const { realTarget, rootReal, copy } = resolved;
  const opened = await openVerified(realTarget, { realRoot: rootReal });
  if (opened.state === "missing") return { state: "missing", copy };
  if (opened.state === "outside") return { state: "outside", copy };
  if (opened.state === "changed") return { state: "changed", copy };
  if (opened.state === "special") return { state: "special", copy };
  if (opened.state === "directory") return { state: "not_page", copy };
  return readVerifiedPage(opened, copy);
}
async function readDeliverablePiece(directory, id, offset, runId) {
  const { path, realTarget, rootReal, where } = await resolveAttachment(directory, id, "previewed", runId);
  const opened = await openVerified(realTarget, { realRoot: rootReal });
  if (opened.state === "missing") throw new Error(`${path} no longer exists.`);
  if (opened.state === "outside") throw new Error(`${path} is outside ${where}, so it was not previewed.`);
  if (opened.state === "changed") throw new Error(`${path} changed while fishbone Progress read it, so it was not previewed. Try again.`);
  if (opened.state === "special") throw new Error(`${path} isn't a regular file, so it can't be previewed.`);
  if (opened.state === "directory") throw new Error(`${path} isn't a video or PDF.`);
  const kind = previewKind(opened.real);
  if (!isPieced(kind)) {
    await opened.handle.close().catch(() => {
    });
    throw new Error(`${path} isn't a video or PDF.`);
  }
  const { handle, info } = opened;
  try {
    const { size } = info;
    if (size > PIECED_LIMIT_BYTES[kind]) throw new Error(tooLarge(path, size));
    const length = Math.max(0, Math.min(PIECE_BYTES, size - offset));
    if (!length) return { data: "", bytes: size };
    const { buffer, bytesRead } = await handle.read({ buffer: Buffer.alloc(length), position: offset });
    return { data: buffer.subarray(0, bytesRead).toString("base64"), bytes: size };
  } finally {
    await handle.close().catch(() => {
    });
  }
}
async function handlePreviewDeliverable(input, _context) {
  return previewDeliverable(input.workspaceDirectory, input.ref, input.runId);
}
async function handleReadDeliverablePiece(input, _context) {
  return readDeliverablePiece(input.workspaceDirectory, input.ref, input.offset, input.runId);
}
async function handleOpenDeliverable(input, _context) {
  return openDeliverable(input.workspaceDirectory, input.ref, hostOpener(process.platform), input.runId);
}
async function handleCanOpenOnHost(_input, _context) {
  return { canOpen: canOpenFiles(process.platform) };
}

// server/cli.ts
import { existsSync as existsSync3, readFileSync, realpathSync as realpathSync5, statSync as statSync2 } from "node:fs";
import { basename as basename8, dirname as dirname9, join as join12, relative as relative2, resolve as resolve6 } from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";
import { parseArgs } from "node:util";

// server/launcher.ts
import { existsSync as existsSync2 } from "node:fs";
import { readFile as readFile4 } from "node:fs/promises";
import { homedir as homedir4 } from "node:os";
import { basename as basename6, dirname as dirname6, join as join8, posix, win32 } from "node:path";
import { fileURLToPath } from "node:url";
function pluginRoot(from = dirname6(fileURLToPath(import.meta.url))) {
  let directory = from;
  while (!existsSync2(join8(directory, "orca-plugin.json"))) {
    const parent = dirname6(directory);
    if (parent === directory) return dirname6(from);
    directory = parent;
  }
  return directory;
}
function launcherPluginDirectory(root) {
  return root.replace(PLUGIN_HASH_PATH_RE, "$1");
}
function launcherScript(directory = launcherPluginDirectory(pluginRoot()), name = COMMAND_NAME) {
  return `#!/usr/bin/env node
// Written by the ${PLUGIN_ID} Orca plugin. Runs the ${name} command from the
// copy of the plugin Orca runs.
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 18)) {
  console.error("${name} needs Node.js 22.18 or later; this is " + process.version + ".");
  process.exit(1);
}
// Not require: a package.json with "type": "module" above this folder makes Node load it as ESM.
const { spawnSync } = process.getBuiltinModule("node:child_process");
const { existsSync, readFileSync, statSync } = process.getBuiltinModule("node:fs");
const { join } = process.getBuiltinModule("node:path");

// Orca's \`current\` is a file holding the name of the version it runs, and is read
// on every run so an update needs no new launcher. A folder named \`current\` is
// taken as the copy itself. A development folder has no \`current\`: it is used as is.
function runningCopy(folder) {
  try {
    const current = join(folder, "current");
    if (statSync(current).isDirectory()) return current;
    const hash = readFileSync(current, "utf8").trim();
    return /${HASH_FOLDER_RE.source}/.test(hash) ? join(folder, hash) : folder;
  } catch {
    return folder;
  }
}

const directory = process.env.FISHBONE_PROGRESS_PLUGIN_DIR || runningCopy(${JSON.stringify(directory)});
// Orca installs plugins from Git with the command already built in dist/.
const entry = [join(directory, "dist", "server", "cli.js"), join(directory, "server", "cli.ts")].find((path) => existsSync(path));
if (!entry) {
  console.error("The ${PLUGIN_ID} plugin isn't installed in Orca any more (looked in " + directory + "). Install the command again from the fishbone Progress panel in Orca.");
  process.exit(1);
}
const run = spawnSync(process.execPath, [entry, ...process.argv.slice(2)], { stdio: "inherit" });
process.exit(run.status === null ? 1 : run.status);
`;
}
var MARKER = `Written by the ${PLUGIN_ID} Orca plugin`;
function defaultLauncherPath(home = homedir4()) {
  return join8(home, ".local", "bin", COMMAND_NAME);
}
function launcherFiles(path, platform, directory) {
  const files = [{ path, content: launcherScript(directory, basename6(path)) }];
  if (platform === "win32") {
    const node2 = process.execPath.replaceAll("%", "%%");
    const asNode = process.versions.electron ? `set "ELECTRON_RUN_AS_NODE=1"\r
` : "";
    files.push({
      path: `${path}.cmd`,
      content: `@echo off\r
rem ${MARKER}. Lets PowerShell and cmd run ${basename6(path)}.\r
setlocal\r
${asNode}"${node2}" "%~dp0${basename6(path)}" %*\r
exit /b %errorlevel%\r
`
    });
  }
  return files;
}
async function fileState(file) {
  const current = await readFile4(file.path, "utf8").catch(() => null);
  if (current === null) return "missing";
  if (current === file.content) return "current";
  return current.includes(MARKER) ? "outdated" : "foreign";
}
async function fileStates(path, platform, directory) {
  const files = launcherFiles(path, platform, directory);
  const states = await Promise.all(files.map(fileState));
  return files.map((file, index) => ({ ...file, state: states[index] }));
}
async function installLauncher(path, platform = process.platform, directory) {
  const files = await fileStates(path, platform, directory);
  const foreign = files.find((file) => file.state === "foreign");
  if (foreign) throw new Error(`${foreign.path} already exists and was not written by this plugin. Move it, or pass another path.`);
  let wrote = false;
  for (const file of files) {
    if (file.state === "current") continue;
    await writeFileIn(dirname6(file.path), basename6(file.path), file.content, { executable: true });
    wrote = true;
  }
  return wrote;
}
async function launcherStatus(path = defaultLauncherPath(), pathEnv = process.env.PATH ?? "", platform = process.platform, directory) {
  const files = await fileStates(path, platform, directory);
  const states = files.map((file) => file.state);
  const foreign = files.find((file) => file.state === "foreign");
  const state = foreign ? "foreign" : states.every((each) => each === "current") ? "current" : states.every((each) => each === "missing") ? "missing" : "outdated";
  const paths = platform === "win32" ? win32 : posix;
  const folder = (dir) => platform === "win32" ? dir.replace(/[\\/]+$/, "").toLowerCase() : dir.replace(/\/+$/, "");
  return {
    path: foreign?.path ?? path,
    state,
    onPath: pathEnv.split(paths.delimiter).some((entry) => folder(entry) === folder(paths.dirname(path)))
  };
}
async function handleLauncherStatus() {
  return launcherStatus();
}
async function handleInstallLauncher() {
  const path = defaultLauncherPath();
  await installLauncher(path);
  return launcherStatus(path);
}
async function removeLauncher(path, platform = process.platform, directory) {
  const files = await fileStates(path, platform, directory);
  const removal = { removed: [], kept: [] };
  for (const file of files) {
    if (file.state === "missing") continue;
    if (file.state === "foreign") {
      removal.kept.push(file.path);
      continue;
    }
    await removeIn(dirname6(file.path), basename6(file.path));
    removal.removed.push(file.path);
  }
  return removal;
}

// server/remove.ts
import { homedir as homedir6 } from "node:os";

// server/skill.ts
import { lstat as lstat2, readFile as readFile6, readlink } from "node:fs/promises";
import { homedir as homedir5 } from "node:os";
import { basename as basename7, dirname as dirname8, join as join10, resolve as resolve5 } from "node:path";

// server/skillshare.ts
import { readFile as readFile5 } from "node:fs/promises";
import { dirname as dirname7, join as join9 } from "node:path";
var runSkillshare = async (args) => runProgramResult("skillshare", args, { timeout: 6e4 });
function json(stdout) {
  try {
    return JSON.parse(stdout);
  } catch {
    return null;
  }
}
async function sourceFolder(run) {
  const { code, stdout } = await run(["status", "--json", "-g"]);
  const path = code === 0 ? json(stdout)?.source?.path : null;
  return typeof path === "string" && path ? path : null;
}
async function recordedSource(run) {
  const { code, stdout } = await run(["list", "--json", "-g"]);
  if (code !== 0) return void 0;
  const entries = json(stdout);
  if (!Array.isArray(entries)) return void 0;
  const entry = entries.find((item) => item?.name === SKILL_NAME);
  return entry ? typeof entry.source === "string" ? entry.source : "" : null;
}
async function sameSkill(a, b) {
  const [left, right] = await Promise.all([a, b].map((folder) => readFile5(join9(folder, "SKILL.md"), "utf8").catch(() => null)));
  return left !== null && left === right;
}
async function syncDiff(run) {
  const { code, stdout } = await run(["diff", "--json", "-g"]);
  if (code !== 0) return { state: "unknown", paths: [] };
  const value = json(stdout);
  if (!value || !Array.isArray(value.targets)) return { state: "unknown", paths: [] };
  const paths = /* @__PURE__ */ new Set();
  for (const target of value.targets) {
    if (!target || typeof target !== "object") return { state: "unknown", paths: [] };
    const { path, items } = target;
    if (!Array.isArray(items)) return { state: "unknown", paths: [] };
    for (const item of items) {
      if (!item || typeof item !== "object") return { state: "unknown", paths: [] };
      const entry = item;
      if (typeof entry.name !== "string" || entry.name.length === 0) return { state: "unknown", paths: [] };
      if (entry.name !== SKILL_NAME) continue;
      if (typeof entry.kind !== "string") return { state: "unknown", paths: [] };
      if (entry.kind !== "skill") continue;
      if (typeof entry.is_sync !== "boolean" || typeof entry.action !== "string") return { state: "unknown", paths: [] };
      if (entry.is_sync && entry.action.length > 0) {
        if (typeof path !== "string") return { state: "unknown", paths: [] };
        paths.add(path);
      }
    }
  }
  return { state: paths.size ? "outdated" : "current", paths: [...paths] };
}
async function skillshareStatus(pluginDirectory, run = runSkillshare) {
  const source = await sourceFolder(run);
  if (!source) return null;
  const path = join9(source, SKILL_NAME);
  const recorded = await recordedSource(run);
  const result = (state) => ({ state, targets: [{ path, state }], manager: "skillshare" });
  if (recorded === void 0) return null;
  if (recorded === null) {
    const there = await readFile5(join9(path, "SKILL.md")).then(
      () => true,
      () => false
    );
    return result(there ? "foreign" : "missing");
  }
  const ours = recorded === skillSource(pluginDirectory) || recorded !== "" && await isCopyOfThisPlugin(dirname7(dirname7(recorded)), pluginDirectory);
  if (!ours) return result("foreign");
  const sourceCurrent = recorded === skillSource(pluginDirectory) && await sameSkill(path, skillSource(pluginDirectory));
  const diff = await syncDiff(run);
  const targets = [{ path, state: sourceCurrent ? "current" : "outdated" }];
  if (diff.state === "outdated") targets.push(...diff.paths.map((targetPath) => ({ path: targetPath, state: "outdated" })));
  if (diff.state === "unknown" && sourceCurrent) targets[0] = { path, state: "outdated" };
  return { state: sourceCurrent && diff.state === "current" ? "current" : "outdated", targets, manager: "skillshare" };
}
async function installAndSync(pluginDirectory, run) {
  const install = await run(["install", skillSource(pluginDirectory), "--name", SKILL_NAME, "--update", "-g", "--json"]);
  if (install.code !== 0) throw new Error(`skillshare install failed: ${(install.stderr || install.stdout).trim()}`);
  const sync = await run(["sync", "-g", "--json"]);
  if (sync.code !== 0) throw new Error(`skillshare sync failed: ${(sync.stderr || sync.stdout).trim()}`);
}
async function sourceIsCurrent(pluginDirectory, run, status) {
  const path = status.targets[0]?.path;
  return Boolean(path && await recordedSource(run) === skillSource(pluginDirectory) && await sameSkill(path, skillSource(pluginDirectory)));
}
async function syncOnly(run) {
  const sync = await run(["sync", "-g", "--json"]);
  if (sync.code !== 0) throw new Error(`skillshare sync failed: ${(sync.stderr || sync.stdout).trim()}`);
}
async function installWithSkillshare(pluginDirectory, run = runSkillshare) {
  const status = await skillshareStatus(pluginDirectory, run);
  if (!status) throw new Error("skillshare isn't available.");
  if (status.state === "foreign") throw new Error(`skillshare already has a ${SKILL_NAME} skill that this plugin didn't install (${status.targets[0].path}).`);
  if (status.state !== "current") {
    if (await sourceIsCurrent(pluginDirectory, run, status)) await syncOnly(run);
    else await installAndSync(pluginDirectory, run);
  }
  return await skillshareStatus(pluginDirectory, run) ?? status;
}
async function refreshSkillshare(pluginDirectory, run = runSkillshare) {
  const status = await skillshareStatus(pluginDirectory, run);
  if (status?.state !== "outdated") return false;
  if (await sourceIsCurrent(pluginDirectory, run, status)) await syncOnly(run);
  else await installAndSync(pluginDirectory, run);
  return true;
}
async function removeWithSkillshare(pluginDirectory, run = runSkillshare) {
  const status = await skillshareStatus(pluginDirectory, run);
  if (!status || status.state === "missing") return { removed: [], kept: [] };
  const paths = status.targets.map((target) => target.path);
  if (status.state === "foreign") return { removed: [], kept: paths };
  const uninstall = await run(["uninstall", SKILL_NAME, "--global", "--json"]);
  if (uninstall.code !== 0) throw new Error(`skillshare uninstall failed: ${(uninstall.stderr || uninstall.stdout).trim()}`);
  await syncOnly(run);
  return { removed: paths, kept: [] };
}

// server/skill.ts
var SKILL_NAME = PLUGIN_ID;
var PLUGIN_IDS = [PLUGIN_ID];
function defaultSkillPaths(home = homedir5()) {
  return [".agents", ".claude", ".codex"].map((folder) => join10(home, folder, "skills", SKILL_NAME));
}
function skillSource(pluginDirectory) {
  return join10(pluginDirectory, "skills", SKILL_NAME);
}
async function skillState(path, pluginDirectory) {
  const stats = await lstat2(path).catch(() => null);
  if (!stats) return "missing";
  if (!stats.isSymbolicLink()) return "foreign";
  const target = resolve5(dirname8(path), await readlink(path));
  if (target === skillSource(pluginDirectory)) return "current";
  if (basename7(target) !== SKILL_NAME || basename7(dirname8(target)) !== "skills") return "foreign";
  return await isCopyOfThisPlugin(dirname8(dirname8(target)), pluginDirectory) ? "outdated" : "foreign";
}
async function isCopyOfThisPlugin(root, pluginDirectory) {
  if (HASH_FOLDER_RE.test(basename7(pluginDirectory)) && dirname8(root) === dirname8(pluginDirectory)) return true;
  const manifest = await readFile6(join10(root, "orca-plugin.json"), "utf8").catch(() => null);
  try {
    return manifest !== null && PLUGIN_IDS.includes(JSON.parse(manifest).id);
  } catch {
    return false;
  }
}
async function relinkSkill(paths, pluginDirectory) {
  let wrote = false;
  for (const path of paths) {
    if (await skillState(path, pluginDirectory) !== "outdated") continue;
    await removeLinkIn(dirname8(path), basename7(path));
    await link2(path, pluginDirectory);
    wrote = true;
  }
  return wrote;
}
async function installSkill(paths, pluginDirectory) {
  const states = await Promise.all(paths.map((path) => skillState(path, pluginDirectory)));
  if (states.every((state) => state === "foreign")) throw new Error(`${paths.join(", ")} already exist and were not linked by this plugin.`);
  let wrote = await relinkSkill(paths, pluginDirectory);
  for (const [index, path] of paths.entries()) {
    if (states[index] !== "missing") continue;
    await link2(path, pluginDirectory);
    wrote = true;
  }
  return wrote;
}
async function link2(path, pluginDirectory) {
  await linkFolderIn(dirname8(path), basename7(path), skillSource(pluginDirectory));
}
async function skillStatus(paths, pluginDirectory) {
  const targets = await Promise.all(paths.map(async (path) => ({ path, state: await skillState(path, pluginDirectory) })));
  const states = targets.map((target) => target.state);
  const state = states.includes("outdated") ? "outdated" : states.includes("missing") ? "missing" : states.includes("current") ? "current" : "foreign";
  return { state, targets };
}
async function findPluginDirectory() {
  return pluginRoot();
}
var repair = null;
function repairSkill() {
  repair ??= findPluginDirectory().then(async (directory) => [await relinkSkill(defaultSkillPaths(), directory), await refreshSkillshare(directory).catch(() => false)]).catch(() => {
  });
  return repair;
}
async function handleSkillStatus() {
  await repairSkill();
  const directory = await findPluginDirectory();
  return await skillshareStatus(directory) ?? skillStatus(defaultSkillPaths(), directory);
}
function skillDocument(text2) {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text2);
  const description = /^description:[ \t]*(.*)$/m.exec(frontmatter?.[1] ?? "")?.[1]?.trim().replace(/^(["'])(.*)\1$/, "$2") ?? "";
  return { markdown: text2.slice(frontmatter?.[0].length ?? 0).trimStart(), description };
}
async function readSkill(pluginDirectory) {
  return skillDocument(await readFile6(join10(skillSource(pluginDirectory), "SKILL.md"), "utf8"));
}
async function handleReadSkill() {
  return readSkill(await findPluginDirectory());
}
async function handleInstallSkill() {
  await repairSkill();
  const pluginDirectory = await findPluginDirectory();
  if (await skillshareStatus(pluginDirectory)) return installWithSkillshare(pluginDirectory);
  await installSkill(defaultSkillPaths(), pluginDirectory);
  return skillStatus(defaultSkillPaths(), pluginDirectory);
}
async function removeSkill(paths, pluginDirectory) {
  const removal = { removed: [], kept: [] };
  for (const path of paths) {
    const state = await skillState(path, pluginDirectory);
    if (state === "missing") continue;
    if (state === "foreign") {
      removal.kept.push(path);
      continue;
    }
    await removeLinkIn(dirname8(path), basename7(path));
    removal.removed.push(path);
  }
  return removal;
}

// server/remove.ts
async function removeSetup({
  home = homedir6(),
  platform = process.platform,
  launcherPath = defaultLauncherPath(home),
  pluginDirectory,
  run = runSkillshare
} = {}) {
  const launcher = await removeLauncher(launcherPath, platform);
  const directory = pluginDirectory ?? await findPluginDirectory();
  const skill = await skillshareStatus(directory, run) ? await removeWithSkillshare(directory, run) : await removeSkill(defaultSkillPaths(home), directory);
  return { launcher, skill };
}
async function handleRemoveSetup() {
  const { launcher, skill } = await removeSetup();
  const directory = await findPluginDirectory();
  return {
    launcher: await launcherStatus(),
    skill: await skillshareStatus(directory) ?? await skillStatus(defaultSkillPaths(), directory),
    removed: [...launcher.removed, ...skill.removed]
  };
}

// server/question-mode.ts
import { homedir as homedir7 } from "node:os";
import { join as join11 } from "node:path";
var mirrorSchema = object({ questionMode: _enum(QUESTION_MODES) });
var SETTINGS_NAME = "settings.json";
function questionModePath(home = homedir7()) {
  return join11(stateRoot(home), SETTINGS_NAME);
}
async function readQuestionMode(home = homedir7()) {
  return (await readJsonState(questionModePath(home), mirrorSchema, { questionMode: DEFAULT_QUESTION_MODE })).questionMode;
}
async function writeQuestionMode(mode, home = homedir7()) {
  await writeJsonState(stateRoot(home), SETTINGS_NAME, { questionMode: mode });
}
function mirrorQuestionMode(settings, home = homedir7()) {
  let writes = Promise.resolve();
  let changed = false;
  const write = (state) => {
    const mode = state?.status === "ready" ? state.values.mode : DEFAULT_QUESTION_MODE;
    writes = writes.then(() => writeQuestionMode(mode, home)).catch(() => {
    });
    return writes;
  };
  const unsubscribe = settings.subscribe((state) => {
    changed = true;
    return write(state);
  });
  const settled = settings.read().catch(() => null).then((state) => changed ? writes : write(state));
  return {
    settled,
    async stop() {
      await unsubscribe();
      await settled;
      await writes;
      await removeIn(stateRoot(home), SETTINGS_NAME);
    }
  };
}

// shared/show.ts
var RECAP_MAX_TICKETS = 8;
var RECAP_MAX_QUESTIONS = 3;
var RECAP_MAX_ANSWERS = 3;
var RECAP_MAX_BLOCKERS = 4;
var RECAP_MAX_DELIVERABLES = 5;
var RECAP_MAX_REPORTING = 3;
var RECAP_NOTE_CHARS = 100;
var RECAP_TITLE_CHARS = 72;
var RECAP_SETTLED_NAMES = 8;
var RECAP_SETTLED_TITLE_CHARS = 60;
var RECAP_QUESTION_CHARS = 200;
var RECAP_OPTION_CHARS = 60;
var RECAP_CONSEQUENCE_CHARS = 80;
var RECAP_BIG_CHARS = 160;
var STATUS = { not_started: "Not started", working: "Working", blocked: "Blocked", done: "Done", skipped: "Skipped" };
var QUESTION_STATE = {
  stopped: "agent stopped until the answer",
  waiting: "waiting for the answer",
  building: "building with it"
};
function pasteable(choice) {
  if (/^[A-Z]$/.test(choice)) return choice;
  const escaped2 = choice.replace(/[\\"$`]/g, (character) => `\\${character}`).replace(/\s*\r?\n\s*/g, " ");
  return `"${escaped2}"`;
}
function clipped(text2, max) {
  return text2.length <= max ? text2 : `${text2.slice(0, max - 1).trimEnd()}\u2026`;
}
function choiceLabel(question, choice) {
  const option = question.options.find((entry) => entry.letter === choice);
  return option ? `${choice} (${option.label})` : choice;
}
var RECAP_STATUS = { not_started: "not started", working: "working", blocked: "blocked", done: "done", skipped: "skipped" };
function ticketStatusLine(ticket) {
  if (ticket.waitingFor) return `waiting for ${ticket.waitingFor.id}`;
  if (ticket.status === "working" && ticket.stage) return `working, ${ticket.stage} stage`;
  return RECAP_STATUS[ticket.status] ?? ticket.status;
}
function ticketRecapLine(ticket, nowMs) {
  const time3 = ticketTime(ticket, nowMs);
  const took = ticket.status === "done" ? formatActual(time3.activeMin, ticket.points, true) : formatPoints(ticket.points);
  const parts = [`- ${ticket.id} ${ticketStatusLine(ticket)} (${took})`, clipped(stripSelfNumber(ticket.title), RECAP_TITLE_CHARS)];
  if (ticket.source) parts.push(`source: ${ticket.source.path ?? ticket.source.url}${ticket.source.label ? ` (${ticket.source.label})` : ""}`);
  if (ticket.note) parts.push(`last note: ${clipped(ticket.note, RECAP_NOTE_CHARS)}`);
  return parts.join(" \u2014 ");
}
function answerStateLine(answer) {
  if (answer.acknowledgedAt) return "acknowledged by the agent";
  if (answer.delivery?.state === "failed")
    return `delivery to the agent's terminal failed${answer.delivery.reason ? `: ${clipped(answer.delivery.reason, RECAP_NOTE_CHARS)}` : ""}, so the agent may not have it`;
  if (answer.delivery?.state === "accepted") return "typed into the agent's terminal (accepted by Orca, not necessarily read)";
  if (answer.source === "panel") return "saved in the panel, not yet typed into the agent's terminal";
  return "recorded by the agent";
}
function deliverableStateLine(state) {
  if (state === "missing") return "no file at that path any more";
  if (state === "outside") return "that path now leads outside the workspace";
  return "";
}
function reviewSummary(review) {
  const what = review.state === "changes_requested" ? "changes requested" : "reviewed";
  const who = review.by ? ` by ${review.by}` : "";
  return review.comment ? `${what}${who}: ${printedComment(review.comment)}` : `${what}${who}`;
}
function printedComment(comment) {
  return clipped(oneLine(comment), MAX_REVIEW_COMMENT_CHARS);
}
function changesRequested(dashboard) {
  return dashboard.deliverables.filter((deliverable) => deliverable.review?.state === "changes_requested");
}
function changesRequestedRecapLines(dashboard) {
  const waiting = changesRequested(dashboard);
  if (!waiting.length) return [];
  const lines = ["", `Changes requested (${waiting.length})`];
  for (const deliverable of waiting) lines.push(`- ${deliverable.id} ${clipped(deliverable.title, RECAP_TITLE_CHARS)}: ${printedComment(deliverable.review.comment ?? "")}`);
  return lines;
}
function deliverableRecapLine(deliverable, files) {
  const ticket = deliverable.ticketId ? ` (${deliverable.ticketId})` : "";
  const parts = [`- ${deliverable.id} ${clipped(deliverable.title, RECAP_TITLE_CHARS)}: ${deliverable.url ?? deliverable.path}${ticket}`];
  const state = deliverableStateLine(files.find((entry) => entry.id === deliverable.id)?.state ?? "present");
  if (state) parts.push(state);
  if (deliverable.review) parts.push(reviewSummary(deliverable.review));
  return parts.join(" \u2014 ");
}
function moreLine(shown2, total, noun) {
  return total > shown2 ? `(+${total - shown2} more ${noun} not shown; open the dashboard for the rest.)` : null;
}
function recapText(options) {
  const { dashboard, nowMs, workspace, historical = false } = options;
  const files = options.files;
  const command = options.command ?? "fishbone-progress";
  const lines = [];
  const run = dashboard.run;
  if (!run) {
    lines.push("# Handoff recap", `Workspace: ${workspace}`, "", `No run recorded in this workspace yet. Start one with: ${command} start "<title>"`);
    return lines.join("\n");
  }
  const label = ITEM_LABEL;
  const settled = dashboard.tickets.filter((ticket) => ticket.status === "done" || ticket.status === "skipped").length;
  lines.push(
    `# Handoff recap: ${run.title}`,
    `Workspace: ${workspace}`,
    `Run: ${run.title} (${label}s) \u2014 started ${formatClock(run.startedAt)} (${formatAgo(run.startedAt, nowMs)})`
  );
  if (run.finished) {
    lines.push(`Status: finished ${formatClock(run.finished.at)} \u2014 ${run.finished.outcome}`);
  } else {
    const working = dashboard.tickets.some((ticket) => ticket.status === "working");
    const progress2 = dashboard.progress.totalPoints ? `, ${dashboard.progress.percent}% of the points done` : "";
    lines.push(`Status: ${working ? "Working" : "Open"}, ${settled} of ${dashboard.tickets.length} ${label.toLowerCase()}${dashboard.tickets.length === 1 ? "" : "s"} done or skipped${progress2}`);
  }
  if (historical) lines.push("Archived run: this is a recorded run from the worktree's history, so it is read-only and nothing updates it.");
  lines.push(
    "",
    `Everything below comes from the progress log only: no file contents, no environment, no AI. A ticket's size is its story points, relative size, not hours; its time is every minute it was working.`,
    `Recap taken ${formatClock(new Date(nowMs).toISOString())}.`
  );
  if (dashboard.deliverables.length && !files) lines.push("File presence not checked: the deliverable paths are as the progress log recorded them.");
  if (dashboard.stale && dashboard.updatedAt && !run.finished) lines.push(`Possibly stalled: no progress update for ${formatMinutes(minutesSince(dashboard.updatedAt, nowMs))}.`);
  if (dashboard.ticker) lines.push(`Now: ${dashboard.ticker.text}`);
  if (dashboard.reporting.length) {
    const gaps = dashboard.reporting.slice(0, RECAP_MAX_REPORTING).map((gap) => `${gap.ticketId} (last update ${formatAgo(gap.since, nowMs)})`);
    lines.push(`No recent progress update: ${gaps.join("; ")}`);
  }
  if (dashboard.tickets.length) {
    lines.push("", `${label}s (${dashboard.tickets.length})`);
    if (dashboard.tickets.length <= RECAP_MAX_TICKETS) {
      lines.push(...dashboard.tickets.map((ticket) => ticketRecapLine(ticket, nowMs)));
    } else {
      const remaining = dashboard.tickets.filter((ticket) => !isSettled(ticket));
      const finished = dashboard.tickets.filter(isSettled);
      if (remaining.length) {
        lines.push(`Remaining (${remaining.length})`, ...remaining.slice(0, RECAP_MAX_TICKETS).map((ticket) => ticketRecapLine(ticket, nowMs)));
        const more = moreLine(RECAP_MAX_TICKETS, remaining.length, `${label.toLowerCase()}s`);
        if (more) lines.push(more);
      } else {
        lines.push(`Every ${label.toLowerCase()} is done or skipped.`, ...finished.slice(0, 3).map((ticket) => ticketRecapLine(ticket, nowMs)));
      }
      if (finished.length) {
        const named = finished.slice(0, RECAP_SETTLED_NAMES).map((ticket) => `${ticket.id} ${clipped(stripSelfNumber(ticket.title), RECAP_SETTLED_TITLE_CHARS)}`);
        const rest = finished.slice(RECAP_SETTLED_NAMES).map((ticket) => ticket.id);
        lines.push(`Done or skipped (${finished.length}): ${[...named, rest.join(", ")].filter(Boolean).join("; ")}.`);
      }
    }
  }
  if (dashboard.questions.open.length) {
    lines.push("", `Open questions (${dashboard.questions.open.length})`);
    for (const question of dashboard.questions.open.slice(0, RECAP_MAX_QUESTIONS)) {
      const ticket = question.ticketId ? ` [${question.ticketId}]` : "";
      const recommended = question.options.find((option) => option.letter === question.recommended);
      const big = question.big ? `. Big: ${clipped(question.big, RECAP_BIG_CHARS)}` : "";
      lines.push(
        `- ${question.id} (${clipped(question.title, RECAP_TITLE_CHARS)})${ticket}: ${clipped(question.question, RECAP_QUESTION_CHARS)} Recommended: ${question.recommended}${recommended ? ` (${clipped(recommended.label, RECAP_OPTION_CHARS)})` : ""}, ${QUESTION_STATE[question.state]}${big}`
      );
      for (const option of question.options) lines.push(`  ${option.letter}) ${clipped(option.label, RECAP_OPTION_CHARS)}${option.consequence ? `: ${clipped(option.consequence, RECAP_CONSEQUENCE_CHARS)}` : ""}`);
    }
    const more = moreLine(RECAP_MAX_QUESTIONS, dashboard.questions.open.length, "open questions");
    if (more) lines.push(more);
  }
  if (dashboard.questions.answered.length) {
    lines.push("", `Answers recorded (${dashboard.questions.answered.length})`);
    for (const question of dashboard.questions.answered.slice(0, RECAP_MAX_ANSWERS)) {
      const answer = question.answer;
      const parts = [`- ${question.id} (${clipped(question.title, RECAP_TITLE_CHARS)}): ${choiceLabel(question, answer.choice)}`];
      if (answer.words) parts.push(`words: "${clipped(answer.words, RECAP_NOTE_CHARS)}"`);
      if (answer.changedCourse) parts.push("changed course");
      parts.push(answerStateLine(answer));
      lines.push(parts.join(" \u2014 "));
    }
    const more = moreLine(RECAP_MAX_ANSWERS, dashboard.questions.answered.length, "answers");
    if (more) lines.push(more);
  }
  if (dashboard.stuck.length) {
    lines.push("", `Blockers (${dashboard.stuck.length})`);
    for (const item of dashboard.stuck.slice(0, RECAP_MAX_BLOCKERS)) {
      if (item.kind === "blocked") lines.push(`- ${clipped(item.title, RECAP_TITLE_CHARS)} \u2014 blocked${item.note ? `: ${clipped(item.note, RECAP_NOTE_CHARS)}` : ""} (since ${formatClock(item.since)})`);
      else lines.push(`- ${item.id} ${clipped(item.reason, RECAP_NOTE_CHARS)}${item.ticketId ? ` (${item.ticketId})` : ""} (since ${formatClock(item.since)})`);
    }
    const more = moreLine(RECAP_MAX_BLOCKERS, dashboard.stuck.length, "blockers");
    if (more) lines.push(more);
  }
  if (dashboard.deliverables.length) {
    lines.push("", `Deliverables (${dashboard.deliverables.length})`);
    for (const deliverable of dashboard.deliverables.slice(0, RECAP_MAX_DELIVERABLES)) lines.push(deliverableRecapLine(deliverable, files ?? []));
    const more = moreLine(RECAP_MAX_DELIVERABLES, dashboard.deliverables.length, "deliverables");
    if (more) lines.push(more);
  }
  lines.push(...changesRequestedRecapLines(dashboard));
  lines.push("", "What to do next");
  const next = [];
  if (run.finished) {
    next.push(`- The run is finished. Start new work with: ${command} start "<title>".`);
  } else {
    if (dashboard.questions.open.length) next.push(`- Ask the owner to answer ${dashboard.questions.open.map((question) => question.id).join(", ")}: the questions and their options are above.`);
    const blocked = dashboard.stuck.flatMap((item) => item.kind === "blocked" ? [item.ticketId] : []);
    if (blocked.length) next.push(`- Unblock ${[...new Set(blocked)].join(", ")}.`);
    const waitingOnReview = changesRequested(dashboard);
    if (waitingOnReview.length)
      next.push(
        `- Fix what the owner asked to change on ${waitingOnReview.map((deliverable) => deliverable.id).join(", ")} (above), then add the corrected deliverable with: ${command} deliverable add "<title>" <path> --ticket <id>. Only the owner marks a review.`
      );
    for (const item of dashboard.stuck.slice(0, RECAP_MAX_BLOCKERS)) {
      if (item.kind === "manual") next.push(`- Clear ${item.id} with ${command} stuck clear ${item.id}.`);
    }
    const working = dashboard.tickets.filter((ticket) => ticket.status === "working");
    if (working.length) {
      const named = working.slice(0, 3).map((ticket) => ticket.stage ? `${ticket.id} (${ticket.stage} stage)` : ticket.id);
      next.push(`- Continue ${named.join(", ")}${working.length > 3 ? ` and ${working.length - 3} more` : ""}.`);
    }
    const unstarted = dashboard.tickets.filter((ticket) => ticket.status === "not_started" && !ticket.waitingFor);
    if (unstarted.length) next.push(`- Start ${unstarted.slice(0, 3).map((ticket) => ticket.id).join(", ")}${unstarted.length > 3 ? ` and ${unstarted.length - 3} more` : ""}.`);
    const held = dashboard.tickets.filter((ticket) => ticket.waitingFor);
    if (held.length) {
      const waits = [...new Set(held.flatMap((ticket) => ticket.waitingFor ? [ticket.waitingFor.id] : []))];
      next.push(`- ${held.map((ticket) => ticket.id).join(", ")} ${held.length === 1 ? "starts" : "start"} after ${waits.join(", ")}.`);
    }
    if (!dashboard.tickets.length) next.push(`- Add the first ${label.toLowerCase()} with ${command} ticket add "<title>" --points <1, 2, 3, 5 or 8>.`);
    if (dashboard.tickets.length && settled === dashboard.tickets.length) next.push(`- Every ${label.toLowerCase()} is done or skipped: close the run with ${command} finish "<outcome>".`);
    next.push(`- Record updates as you work with ${command} ticket update <id> --stage <stage>; this recap is a snapshot of the log.`);
  }
  lines.push(...next);
  return lines.join("\n");
}
function dashboardText(dashboard, nowMs, command = "fishbone-progress") {
  if (!dashboard.run && !dashboard.tickets.length) return `No run yet. Start one with: ${command} start "<title>"`;
  const lines = [];
  const when = (iso) => `${formatClock(iso)} (${formatAgo(iso, nowMs)})`;
  lines.push(dashboard.run?.title ?? "fishbone Progress");
  lines.push(headlineText(dashboard));
  if (dashboard.run?.finished) {
    lines.push(`Finished ${when(dashboard.run.finished.at)}: ${dashboard.run.finished.outcome}`);
    lines.push(`This run is closed. Start new work with: ${command} start "<title>"`);
  }
  if (dashboard.ticker) lines.push(`Now: ${dashboard.ticker.text}`);
  if (dashboard.updatedAt) lines.push(`Last updated ${when(dashboard.updatedAt)}`);
  if (dashboard.stale && dashboard.updatedAt) lines.push(`POSSIBLY STALE: no update for ${formatMinutes(minutesSince(dashboard.updatedAt, nowMs))}.`);
  if (dashboard.progress.totalPoints) {
    lines.push(
      `${dashboard.progress.percent}% of the points done, ${formatWorkDone({ workedMin: workedMinutes(dashboard.tickets, nowMs), leftMin: dashboard.progress.forecastLeftMin, tookMin: dashboard.progress.tookMin })}`
    );
  }
  if (dashboard.issues.length) {
    lines.push("", `Skipped lines: ${dashboard.issues.map((issue2) => `line ${issue2.line} (${issue2.reason})`).join(", ")}`);
  }
  if (dashboard.reporting.length) {
    lines.push("", "No recent progress update");
    for (const gap of dashboard.reporting) {
      lines.push(`  ${gap.title}: no progress update for ${formatMinutes(minutesSince(gap.since, nowMs))}, since ${when(gap.since)}`);
    }
  }
  if (dashboard.stuck.length) {
    lines.push("", "Stuck");
    for (const item of dashboard.stuck) {
      const detail = item.kind === "blocked" ? `blocked${item.note ? `: ${item.note}` : ""}` : `${item.id}: ${item.reason}`;
      lines.push(`  ${item.title} (${detail}), since ${when(item.since)}`);
    }
  }
  lines.push("", `${ITEM_LABEL}s`);
  for (const ticket of dashboard.tickets) {
    const stage = ticket.status === "working" && ticket.stage ? `, ${ticket.stage} stage` : "";
    const status = ticket.waitingFor ? `Waiting for ${taskLabel(ticket.waitingFor.id)}` : STATUS[ticket.status];
    const time3 = ticketTime(ticket, nowMs);
    lines.push(`  ${ticket.id}  ${status}${stage}  ${formatActual(time3.activeMin, ticket.points, ticket.status === "done")}  ${stripSelfNumber(ticket.title)}`);
    if (ticket.source) lines.push(`      Source: ${ticket.source.path ?? ticket.source.url}${ticket.source.label ? ` (${ticket.source.label})` : ""}`);
  }
  if (dashboard.questions.open.length) {
    lines.push("", "Questions waiting");
    for (const question of dashboard.questions.open) {
      lines.push(
        `  ${question.id} ${question.ticketId ? `[${question.ticketId}] ` : ""}(${question.title}): ${question.question} You recommended ${question.recommended}, ${QUESTION_STATE[question.state]}${question.big ? `. Big: ${question.big}` : ""}`
      );
      for (const option of question.options) lines.push(`      ${option.letter}) ${option.label}${option.consequence ? `: ${option.consequence}` : ""}`);
    }
  }
  if (dashboard.questions.answered.length) {
    lines.push("", "Answered");
    for (const question of dashboard.questions.answered) {
      const answer = question.answer;
      const confirm = answer.source === "panel" && !answer.acknowledgedAt ? ` (recorded in the panel; confirm it with: question answer ${question.id} ${pasteable(answer.choice)})` : "";
      lines.push(`  ${question.id} (${question.title}): ${answer.choice}${answer.changedCourse ? " (changed course)" : ""}${confirm}`);
    }
  }
  if (dashboard.deliverables.length) {
    lines.push("", "Latest deliverables");
    for (const deliverable of dashboard.deliverables.slice(0, 5)) {
      const ticket = deliverable.ticketId ? `, ${deliverable.ticketLabel ?? taskLabel(deliverable.ticketId)}` : "";
      const review = deliverable.review ? ` (${reviewSummary(deliverable.review)})` : "";
      lines.push(`  ${deliverable.id}  ${deliverable.title}: ${deliverable.url ?? deliverable.path}${ticket}${review}`);
    }
    const waiting = changesRequested(dashboard);
    if (waiting.length) {
      lines.push("", `Changes requested (${waiting.length})`);
      for (const deliverable of waiting) lines.push(`  ${deliverable.id}  ${deliverable.title}: ${printedComment(deliverable.review.comment ?? "")}`);
    }
  }
  if (dashboard.activity.length) {
    lines.push("", "Activity");
    for (const entry of dashboard.activity.slice(0, 5))
      lines.push(`  ${entry.id}  ${entry.ticketId ? `[${entry.ticketId}] ` : ""}${entry.text} (${formatAgo(entry.at, nowMs)})`);
  }
  return lines.join("\n");
}

// client/errors.ts
function messageOf(error2) {
  return error2 instanceof Error ? error2.message : String(error2);
}

// server/cli.ts
var AGENT_SHOW_TIMEOUT_MS = 8e3;
var AGENT_SHOW_RETRY_PAUSES_MS = [500, 650, 800];
var AGENT_SHOW_BUDGET_MS = 17e3;
var NATIVE_SESSION_ENV = {
  claude: "CLAUDE_CODE_SESSION_ID",
  codex: "CODEX_SESSION_ID",
  opencode: "OPENCODE_SESSION_ID"
};
function nativeAgentIdOf(agentKind, env = process.env) {
  const name = agentKind ? NATIVE_SESSION_ENV[agentKind.trim().toLowerCase()] : void 0;
  if (!name) return void 0;
  return env[name]?.trim() || void 0;
}
function ownerOf(input) {
  const workspaceId = input.workspace?.id ?? input.agentPlace?.workspaceId;
  const sameWorkspace = Boolean(input.agentPlace?.workspaceId) && input.agentPlace?.workspaceId === workspaceId;
  const path = subagentCheckoutOf(input.cwd) ?? input.workspace?.path ?? sessionWorkspace(input.cwd, input.agentCwd) ?? (sameWorkspace ? input.agentPlace?.path : void 0) ?? // #90: with --dashboard, `root` is the coordinator's log, not where this
  // agent is, so the fallback path is the command's own worktree.
  (workspaceId ? void 0 : findRoot(input.cwd));
  const agentKind = input.agentPlace?.agentKind;
  return { workspaceId, path, agentKind, nativeAgentId: nativeAgentIdOf(agentKind) };
}
function placementOf(shown2) {
  const places = shown2?.result?.places;
  if (!Array.isArray(places) || !places.length) return null;
  const local = places.filter((place2) => {
    const host = place2?.hostId;
    return host === void 0 || host === null || host === "local";
  });
  if (!local.length) return null;
  const place = local[0];
  const textOf = (value) => typeof value === "string" && value.trim() ? value.trim() : void 0;
  const worktreeId = textOf(place.worktreeId);
  const at = worktreeId ? worktreeId.indexOf("::") : -1;
  return {
    workspaceId: worktreeId,
    path: at >= 0 ? textOf(worktreeId.slice(at + 2)) : void 0,
    agentKind: textOf(place.agent)
  };
}
async function lookupAgentPlacement(sessionId) {
  const command = process.env.ORCA_CLI_COMMAND?.trim() || "orca";
  try {
    const { code, stdout } = await runProgramResult(command, ["agent", "show", sessionId, "--json"], {
      timeout: AGENT_SHOW_TIMEOUT_MS,
      maxBuffer: 256 * 1024
    });
    if (code !== 0) return null;
    return placementOf(JSON.parse(stdout));
  } catch {
    return null;
  }
}
async function lookupAgentPlacementWithRetries(sessionId, options) {
  const lookup = options.agentShow;
  const clock2 = options.monotonicMs ?? (() => performance.now());
  const pause = options.sleep ?? ((ms) => new Promise((resolve8) => setTimeout(resolve8, ms)));
  const started = clock2();
  for (let retry = 0; ; retry += 1) {
    try {
      const place = await lookup(sessionId);
      if (place) return place;
    } catch {
    }
    const wait = AGENT_SHOW_RETRY_PAUSES_MS[retry];
    if (wait === void 0 || clock2() - started + wait + AGENT_SHOW_TIMEOUT_MS > AGENT_SHOW_BUDGET_MS) return null;
    await pause(wait);
  }
}
async function lookupAgentPlacementOnce(sessionId, options) {
  try {
    return await options.agentShow(sessionId) ?? null;
  } catch {
    return null;
  }
}
function unownedClaims(dashboard, session) {
  if (!session || dashboard.run?.finished) return [];
  return dashboard.tickets.filter((ticket) => {
    const owner = ticket.owner;
    return owner?.claimed === true && owner.agentId === session && !owner.agentKind && !owner.terminalId;
  });
}
function ownerRepairs(dashboard, session, owner) {
  if (!owner.agentKind) return [];
  const found = { workspaceId: owner.workspaceId, path: owner.path, agentKind: owner.agentKind, nativeAgentId: owner.nativeAgentId };
  return unownedClaims(dashboard, session).flatMap((ticket) => {
    const missing = Object.fromEntries(
      Object.entries(found).filter(([key, value]) => value !== void 0 && ticket.owner?.[key] === void 0)
    );
    return Object.keys(missing).length ? [{ type: "ticket.owner", id: ticket.id, ...missing }] : [];
  });
}
var UsageError = class extends Error {
};
var USAGE_NAME = "fishbone-progress";
function programName() {
  return "fishbone-progress";
}
function dashboardFromEnv(env = process.env) {
  return env.FISHBONE_PROGRESS_DASHBOARD?.trim() || void 0;
}
var COMMAND_WORDS = /* @__PURE__ */ new Set([
  "start",
  "finish",
  "show",
  "recap",
  "mcp",
  "ticket",
  "question",
  "deliverable",
  "activity",
  "ticker",
  "stuck",
  "run",
  "install-launcher",
  "uninstall",
  "help",
  "version",
  "--help",
  "-h",
  "--version",
  "-V"
]);
function takeDashboard(argv) {
  const rest = [];
  let dashboard;
  let seenCommandWord = false;
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index];
    if (argument === "--dashboard") {
      const value = argv[++index];
      if (!value?.trim() || !seenCommandWord && COMMAND_WORDS.has(value.trim()))
        throw new UsageError("--dashboard needs a worktree path (or use FISHBONE_PROGRESS_DASHBOARD).");
      dashboard = value;
    } else if (argument.startsWith("--dashboard=")) {
      dashboard = argument.slice("--dashboard=".length);
      if (!dashboard.trim()) throw new UsageError("--dashboard needs a worktree path (or use FISHBONE_PROGRESS_DASHBOARD).");
    } else if (argument === "--") {
      rest.push(...argv.slice(index));
      break;
    } else {
      seenCommandWord = true;
      rest.push(argument);
    }
  }
  return { argv: rest, dashboard };
}
function dashboardTarget(options, dashboard, fromEnv) {
  const source = fromEnv ? "FISHBONE_PROGRESS_DASHBOARD" : "--dashboard";
  const hint = fromEnv ? " Unset FISHBONE_PROGRESS_DASHBOARD or pass --dashboard to choose another." : ` Pass the coordinator's worktree path as --dashboard "<path>".`;
  let root;
  try {
    root = dashboardRoot(options.cwd, dashboard);
  } catch (error2) {
    throw new UsageError(`${messageOf(error2)}${hint}`);
  }
  const store = findStore(root);
  if (!hasGitEntry(root) && !existsSync3(store.directory)) {
    throw new UsageError(
      `Refusing ${source} "${dashboard}": there is no worktree or fishbone Progress dashboard at "${root}". A log there would be written to ${store.shown}, where the fishbone Progress panel never looks. Give the coordinator's Orca worktree path.${hint}`
    );
  }
  return root;
}
function modeLine(mode) {
  return `Question mode: ${QUESTION_MODE_RULES[mode].label}, set by the user in Orca's Settings. For each question, do what "question ask" prints.`;
}
function required2(value, name) {
  if (!value?.trim()) throw new UsageError(`Missing ${name}.`);
  return value.trim();
}
function minutesOption(value, name) {
  if (value === void 0) return void 0;
  const number3 = Number(value);
  if (!Number.isInteger(number3) || number3 <= 0) throw new UsageError(`--${name} must be a whole number of minutes, like 90.`);
  return number3;
}
function pointsOption(value) {
  if (value === void 0) return void 0;
  const number3 = Number(value);
  if (!POINT_SIZES.includes(number3)) {
    throw new UsageError(`--points must be one of ${POINT_SIZES.join(", ")}, the story points for a ticket's size (got ${String(value)}).`);
  }
  return number3;
}
function sizeOptions(values) {
  const points2 = pointsOption(values.points);
  const estimateMin = minutesOption(values.estimate, "estimate");
  if (points2 !== void 0 && estimateMin !== void 0) throw new UsageError("Pass --points or --estimate, not both.");
  return { points: points2, estimateMin };
}
function estimateNote(estimateMin) {
  if (estimateMin === void 0) return "";
  const points2 = pointsForMinutes(estimateMin);
  return `. Note: --estimate is the old way; sized ${formatPoints(points2)} (from ${estimateMin}m)`;
}
function statusOption(value) {
  if (value === void 0) return void 0;
  const status = String(value).replace(/-/g, "_");
  if (!TICKET_STATUSES.includes(status)) {
    throw new UsageError(`--status must be one of: ${TICKET_STATUSES.join(", ")}.`);
  }
  return status;
}
function stringOption(value) {
  return typeof value === "string" ? value : void 0;
}
function listOption(value) {
  return Array.isArray(value) ? value.filter((entry) => typeof entry === "string") : [];
}
function parseOption(raw) {
  const match = /^\s*([A-Za-z])\s*=\s*(.+)$/.exec(raw);
  if (!match) throw new UsageError(`--option must look like "A=<label> | <consequence>", got "${raw}".`);
  const [label, ...rest] = match[2].split("|").map((part) => part.trim());
  if (!label) throw new UsageError(`--option ${match[1].toUpperCase()} needs a label.`);
  return { letter: match[1].toUpperCase(), label, consequence: rest.join(" | ") || void 0 };
}
var URL_PATTERN = /^[a-z][a-z\d+.-]*:\/\//i;
function sessionWorkspace(cwd, agentCwd) {
  if (!agentCwd) return void 0;
  const workspace = findRoot(agentCwd);
  return isInside(workspace, resolve6(cwd)) ? workspace : void 0;
}
function parseFile(raw, cwd, root) {
  const isUrl = URL_PATTERN.test(raw);
  let index = isUrl ? raw.lastIndexOf("=") : raw.indexOf("=");
  if (isUrl) while (index !== -1 && /[?&][^=&#]*$/.test(raw.slice(0, index))) index = raw.lastIndexOf("=", index - 1);
  const target = (index === -1 ? raw : raw.slice(0, index)).trim();
  const label = index === -1 ? void 0 : raw.slice(index + 1).trim() || void 0;
  if (!target) throw new UsageError(`--file needs a path or URL, got "${raw}".`);
  if (!isUrl) return { path: rootRelative(target, cwd, root), label };
  if (!/^https?:\/\//i.test(target)) throw new UsageError("Only http(s) URLs are supported; give local files as a path.");
  return { url: target, label };
}
function existingById(collection, id, label, listLabel) {
  const wanted = required2(id, `${label} id`).toUpperCase();
  const entry = collection.find((candidate) => candidate.id.toUpperCase() === wanted);
  if (!entry) {
    const known = collection.map((candidate) => candidate.id).join(", ") || "none";
    throw new UsageError(`No ${label} ${wanted} in this run. ${listLabel}: ${known}.`);
  }
  return entry;
}
function existingActivity(state, id) {
  return existingById(state.dashboard.activity, id, "activity", "Activity");
}
function existingQuestion(state, id) {
  const { open: open4, answered } = state.dashboard.questions;
  return existingById([...open4, ...answered], id, "question", "Questions");
}
function planAnswer(question, rawChoice, rawWords, from, options = {}) {
  let choice = rawChoice.trim();
  if (!choice) return { kind: "invalid", message: `Missing choice: an option letter or the user's own answer.` };
  const letters = question.options.map((option) => option.letter);
  if (/^[A-Za-z]$/.test(choice)) {
    choice = choice.toUpperCase();
    if (letters.length && !letters.includes(choice)) return { kind: "invalid", message: `${question.id} has options ${letters.join(", ")}, not ${choice}.` };
  } else if (choice.length > MAX_ANSWER_CHARS) {
    return { kind: "invalid", message: `An answer is at most ${MAX_ANSWER_CHARS} characters; this one has ${choice.length}. Summarize it instead.` };
  }
  const words = rawWords?.trim() || void 0;
  if (words && words.length > MAX_ANSWER_CHARS) {
    return { kind: "invalid", message: `--words is at most ${MAX_ANSWER_CHARS} characters; this one has ${words.length}.` };
  }
  const asRecommended = choice.toLowerCase() === question.recommended.toLowerCase();
  const built = question.state === "building";
  const next = !built ? "Build it now." : asRecommended ? "Carry on with it." : `Undo the work built on your recommendation and build ${choice} before anything else.`;
  const recorded = question.answer;
  if (recorded && recorded.choice.trim().toLowerCase() === choice.trim().toLowerCase()) {
    return recorded.source === "panel" && from === "agent" ? { kind: "acknowledge", choice, message: `Acknowledged ${question.id}: ${choice}, which the user recorded in the panel. ${next}` } : { kind: "unchanged", message: `${question.id} is already answered ${recorded.choice}. Nothing new to record. ${next}` };
  }
  if (recorded && (recorded.source === "panel" || from === "panel")) {
    if (from === "panel" && options.replace && recorded.source === "panel") {
      return {
        kind: "record",
        source: from,
        choice,
        words,
        changedCourse: built && !asRecommended ? true : void 0,
        message: `Replaced ${question.id}'s answer with ${choice}. ${next}`
      };
    }
    const by = recorded.source === "panel" ? " in the panel" : "";
    return {
      kind: "conflict",
      message: `${question.id} was already answered ${recorded.choice}${by}. Recording ${choice} would contradict it, so nothing was recorded. ${from === "panel" ? "Confirm the replacement to record it." : "Ask the user which one they meant."}`
    };
  }
  return {
    kind: "record",
    source: from,
    choice,
    words,
    changedCourse: built && !asRecommended ? true : void 0,
    message: `Answered ${question.id}: ${choice}${asRecommended ? " (as you recommended)" : ` (not your recommendation, ${question.recommended})`}. ${next}`
  };
}
function recommendOption(recommend, letters) {
  if (!letters.length) return recommend;
  if (!/^[A-Za-z]$/.test(recommend) || !letters.includes(recommend.toUpperCase())) {
    throw new UsageError(`--recommend must be one of the option letters: ${letters.join(", ")}.`);
  }
  return recommend.toUpperCase();
}
function titleOption(value) {
  const title = stringOption(value);
  return title === void 0 ? void 0 : stripSelfNumber(oneLine(title));
}
function existingTicket(state, id) {
  return existingById(state.dashboard.tickets, id, "ticket", "Tickets");
}
function unfinishedWork(dashboard) {
  const label = ITEM_LABEL.toLowerCase();
  const tickets = dashboard.tickets.filter((ticket) => !isSettled(ticket));
  const flagged = dashboard.stuck.filter((item) => item.kind === "manual");
  return [
    dashboard.questions.open.length ? `open questions ${dashboard.questions.open.map((question) => question.id).join(", ")} (record the answer with "question answer", or withdraw with "question remove")` : "",
    tickets.length ? `${label}s not done or skipped: ${tickets.map((ticket) => ticket.id).join(", ")}` : "",
    flagged.length ? `flagged blockers ${flagged.map((item) => item.id).join(", ")} (clear with "stuck clear")` : ""
  ].filter(Boolean);
}
function startRefusal(dashboard, title) {
  const details = unfinishedWork(dashboard);
  const opening = details.length ? `unfinished, with ${details.join("; ")}` : "still open, but it has nothing left to do";
  const next = details.length ? `See what is left with "${USAGE_NAME} show", or keep working on that run and close it with "${USAGE_NAME} finish".` : `It only needs ${USAGE_NAME} finish "<outcome>" before you start a new run.`;
  return new UsageError(
    [
      `Can't start "${title}": the run "${dashboard.run.title}" is ${opening}.`,
      next,
      `Only if the user wants to abandon the open run, replace it with: ${USAGE_NAME} start "${title}" --replace`
    ].join("\n")
  );
}
function addedByOthers(events, dashboard, agentId) {
  if (!agentId) return [];
  const since = events.findLastIndex((event) => event.by === agentId);
  if (since === -1) return [];
  const added = new Set(events.slice(since + 1).flatMap((event) => event.type === "ticket.add" && event.by !== agentId ? [event.id] : []));
  return dashboard.tickets.filter((ticket) => added.has(ticket.id) && !isSettled(ticket));
}
function addedByOthersText(tickets) {
  if (!tickets.length) return "";
  const label = ITEM_LABEL.toLowerCase();
  const one = tickets.length === 1;
  return [
    "",
    "",
    `Another session added ${one ? `a ${label}` : `${tickets.length} ${label}s`} since your last update:`,
    ...tickets.map((ticket) => `  ${ticket.id}  ${stripSelfNumber(ticket.title)}`),
    `${one ? "It is" : "They are"} part of this run: work ${one ? "it" : "them"} in order after your current ${label}.`
  ].join("\n");
}
function shown(value) {
  return typeof value === "object" ? value.path ?? value.url : value;
}
function clearTicker() {
  return { event: { type: "ticker.clear" }, message: "Ticker cleared" };
}
var commands = {
  start: {
    usage: `start "<title>" [--replace]`,
    summary: "Start a new run. Earlier runs stay in the file but leave the dashboard. Refuses while a run is unfinished; pass --replace to leave that run and start over. --item-label is still accepted so old commands keep working, but it no longer changes the word: the panel and show always say Task. --subtitle is still accepted so old commands keep working, but it is ignored: a run has no subtitle.",
    // --subtitle is accepted and ignored: older instructions still pass it.
    options: { subtitle: { type: "string" }, "item-label": { type: "string" }, replace: { type: "boolean" } },
    run({ positionals, values, state, mode }) {
      const title = oneLine(required2(positionals[0], "run title"));
      if (state.dashboard.run && !state.dashboard.run.finished && values.replace !== true) throw startRefusal(state.dashboard, title);
      return {
        event: { type: "run.start", title, itemLabel: stringOption(values["item-label"]) },
        message: `Started run: ${title}
${modeLine(mode)}`
      };
    }
  },
  "run update": {
    usage: `run update --title <text>`,
    summary: "Fix the run's title without replacing it. An empty --title is refused. The run, its tickets and their history stay exactly as they were.",
    options: { title: { type: "string" } },
    run({ values, state }) {
      if (!state.dashboard.run) throw new UsageError(`No run to update. Start one with: ${USAGE_NAME} start "<title>"`);
      if (values.title === void 0) throw new UsageError("Nothing to change. Pass --title.");
      const title = oneLine(required2(stringOption(values.title), "run title"));
      return { event: { type: "run.update", title }, message: `Updated the run: title ${title}` };
    }
  },
  finish: {
    usage: `finish "<outcome>"`,
    summary: "Close the run with a one-line outcome. Every ticket must be done or skipped, no question open, nothing flagged stuck. New work after this needs start.",
    run({ positionals, state }) {
      const outcome = required2(positionals[0], "outcome");
      if (!state.dashboard.run) throw new UsageError("No run to finish.");
      const left = unfinishedWork(state.dashboard);
      if (left.length) throw new UsageError(`Can't finish yet. Still open: ${left.join("; ")}.`);
      return { event: { type: "run.finish", outcome }, message: `Finished run: ${state.dashboard.run.title}` };
    }
  },
  "ticket add": {
    usage: `ticket add "<title>" [--points <1|2|3|5|8>] [--estimate <minutes>] [--status <status>] [--stage <name>] [--waits-for <id>] [--source <path or http(s) URL>[=<label>]]`,
    summary: `Add a ticket. Prints its id (T01, T02, ...). Titles carry no numbering: the panel shows each task as Task NN from its id, so "Login screen", not "Ticket 03: Login screen" (a leading self-number is dropped). --points sizes it in story points: 1 = a few edits; 2 = one or two files with tests; 3 = several files; 5 = large, with review rounds; 8 = too big, split it before you start. Points are relative size, not hours. Without --points the ticket is 2 points, and the output says so. --estimate <minutes> is the old way: it still works and converts to points (up to 15m is 1, 45m 2, 90m 3, 180m 5, more 8), with a note. The dashboard counts the time each ticket is worked. --stage names the step in progress when it starts as working, like Build. --waits-for names a ticket it can't start before; that is the order of work, not a blocker. --source is where the ticket is written up, like its spec file or issue link. The dashboard shows the time worked on each ticket: every minute it is working.`,
    options: {
      points: { type: "string" },
      estimate: { type: "string" },
      status: { type: "string" },
      stage: { type: "string" },
      "waits-for": { type: "string" },
      source: { type: "string" }
    },
    run({ positionals, values, state, cwd, root }) {
      const waitsFor = values["waits-for"] === void 0 ? void 0 : existingTicket(state, stringOption(values["waits-for"])).id;
      const title = stripSelfNumber(oneLine(required2(positionals[0], "ticket title")));
      const { points: points2, estimateMin } = sizeOptions(values);
      const size = points2 ?? (estimateMin === void 0 ? DEFAULT_POINTS : pointsForMinutes(estimateMin));
      const sized = points2 === void 0 && estimateMin === void 0 ? `${formatPoints(size)}, the default; pass --points to size it` : formatPoints(size);
      const source = values.source === void 0 ? void 0 : parseFile(String(values.source), cwd, root);
      const stage = stringOption(values.stage)?.trim() || void 0;
      const id = state.nextIds.ticket;
      return {
        event: { type: "ticket.add", id, title, points: size, status: statusOption(values.status), stage, waitsFor, source },
        message: `Added ${id}: ${title} (${sized})${estimateNote(estimateMin)}${stage ? `, stage ${stage}` : ""}${waitsFor ? `, waits for ${waitsFor}` : ""}${source ? `, source ${source.path ?? source.url}` : ""}`
      };
    }
  },
  "ticket update": {
    usage: `ticket update <id> [--status <status>] [--stage <name>] [--title <text>] [--points <1|2|3|5|8>] [--estimate <minutes>] [--note <text>] [--waits-for <id>] [--source <path or http(s) URL>[=<label>]]`,
    summary: `Change a ticket. Titles carry no numbering: the panel shows each task as Task NN from its id, so --title takes "Login screen", not "Ticket 03: Login screen" (a leading self-number is dropped). Statuses: ${TICKET_STATUSES.join(", ")}. --points re-sizes it when you learn more (1, 2, 3, 5 or 8: the rubric is on ticket add); it is never rewritten for you. --estimate <minutes> is the old way and converts to points, with a note. The dashboard shows the time worked on each ticket: every minute it is working. --stage names the step in progress, like Build or Fixes ("" clears it). --waits-for names a ticket it can't start before ("" clears it); waiting is not stuck, so don't mark it blocked for that. --source is where the ticket is written up ("" clears it).`,
    options: {
      status: { type: "string" },
      stage: { type: "string" },
      title: { type: "string" },
      points: { type: "string" },
      estimate: { type: "string" },
      note: { type: "string" },
      "waits-for": { type: "string" },
      source: { type: "string" }
    },
    run({ positionals, values, state, cwd, root }) {
      const ticket = existingTicket(state, positionals[0]);
      const rawWaitsFor = values["waits-for"] === void 0 ? void 0 : String(values["waits-for"]).trim();
      const waitsFor = rawWaitsFor === void 0 || rawWaitsFor === "" ? rawWaitsFor : existingTicket(state, rawWaitsFor).id;
      if (waitsFor && waitsFor === ticket.id) throw new UsageError(`${ticket.id} can't wait for itself.`);
      for (let next = waitsFor ? state.dashboard.tickets.find((entry) => entry.id === waitsFor) : void 0, seen = 0; next?.waitsFor && seen < 1e3; seen++) {
        if (next.waitsFor === ticket.id)
          throw new UsageError(`${ticket.id} can't wait for ${waitsFor}: ${next.id} already waits for ${ticket.id}, so neither could start.`);
        next = state.dashboard.tickets.find((entry) => entry.id === next.waitsFor);
      }
      const { points: points2, estimateMin } = sizeOptions(values);
      const event = {
        type: "ticket.update",
        id: ticket.id,
        title: titleOption(values.title),
        points: points2 ?? (estimateMin === void 0 ? void 0 : pointsForMinutes(estimateMin)),
        status: statusOption(values.status),
        stage: stringOption(values.stage),
        note: stringOption(values.note),
        waitsFor,
        source: values.source === void 0 ? void 0 : String(values.source).trim() === "" ? "" : parseFile(String(values.source), cwd, root)
      };
      const changes = Object.entries(event).filter(([key, value]) => key !== "type" && key !== "id" && value !== void 0);
      if (!changes.length) throw new UsageError("Nothing to change. Pass --status, --stage, --title, --points, --note, --waits-for, or --source.");
      return { event, message: `Updated ${ticket.id}: ${changes.map(([key, value]) => `${key} ${shown(value)}`).join(", ")}${estimateNote(estimateMin)}` };
    }
  },
  // #74: the session that works a ticket says so, so the dashboard can show
  // which agent and workspace are on it, and a coordinator's bookkeeping stops
  // taking the ticket over.
  "ticket claim": {
    usage: `ticket claim <id> [--stage <stage>] [--orca-session-id <id>]`,
    summary: `Claim the ticket as yours: the panel shows your agent and your workspace on it while it isn't finished, and the claim is how the dashboard knows who is working it \u2014 another session's notes, stage or status changes can still move the ticket. Claiming a ticket that hasn't started also sets it to working, so the dashboard counts it as work in progress; a blocked ticket stays blocked. Claiming a done ticket reopens it as working, at stage Fixes or the --stage given: a review that sends work back is claimed this way. --stage also sets the stage of an open ticket; a reviewer claims with --stage Review. Claim when you start working on a ticket, not while coordinating. If the command lacks session and terminal identity, --orca-session-id accepts your own Orca session in this worktree. --dashboard "<the dashboard's path>" (or FISHBONE_PROGRESS_DASHBOARD) records the claim on the coordinator's dashboard from your own worktree.`,
    options: { stage: { type: "string" }, "orca-session-id": { type: "string" } },
    run({ positionals, values, state, root, session, terminalHandle, workspace, agentCwd, cwd, agentPlace }) {
      const ticket = existingTicket(state, positionals[0]);
      if (!session && !terminalHandle)
        throw new UsageError("ticket claim needs an Orca agent session or terminal: in MCP, retry with your own ORCA_AGENT_SESSION_ID as orcaSessionId. In the CLI, run it from your agent or set FISHBONE_PROGRESS_AGENT_ID to your orcaSessionId from `orca agent list --json`.");
      const reopened = ticket.status === "done";
      if (isSettled(ticket) && !reopened) throw new UsageError(`${ticket.id} is ${ticket.status}; there is nothing to claim.`);
      const { workspaceId, path, agentKind, nativeAgentId } = ownerOf({ cwd, root, agentCwd, workspace, agentPlace });
      const terminalId = session ? void 0 : terminalHandle;
      const claim2 = { type: "ticket.claim", id: ticket.id, workspaceId, path, agentKind, nativeAgentId, terminalId };
      const started = ticket.status === "not_started";
      const given = typeof values.stage === "string" && values.stage.trim() ? values.stage.trim() : void 0;
      if (reopened) {
        const stage = given ?? "Fixes";
        return {
          event: [claim2, { type: "ticket.update", id: ticket.id, status: "working", stage }],
          message: `Claimed ${ticket.id}: reopened as working, stage ${stage}`
        };
      }
      const update = started || given ? { type: "ticket.update", id: ticket.id, ...started ? { status: "working" } : {}, ...given ? { stage: given } : {} } : void 0;
      return {
        event: update ? [claim2, update] : claim2,
        message: ticket.status === "blocked" ? `Claimed ${ticket.id}: this session is working on it (it stays blocked)` : started ? `Claimed ${ticket.id}: this session is working on it, and it is now working` : `Claimed ${ticket.id}: this session is working on it`
      };
    }
  },
  "ticket remove": {
    usage: `ticket remove <id>`,
    summary: "Remove a ticket from the dashboard.",
    run({ positionals, state }) {
      const ticket = existingTicket(state, positionals[0]);
      return { event: { type: "ticket.remove", id: ticket.id }, message: `Removed ${ticket.id}: ${stripSelfNumber(ticket.title)}` };
    }
  },
  "question ask": {
    usage: `question ask "<short title>" "<question>" [--option "A=<label> | <consequence>" ...] --recommend <letter or word> [--big "<why, in a few plain words>"] [--background <text>] [--file <path or http(s) URL>[=<label>] ...] [--raised-by <text>] [--ticket <id>]`,
    summary: "Ask the user a question. Prints its reference (Q1, Q2, ...) and what to do until the answer, which depends on the question mode the user picks in Orca's Settings: Stop (stop all work until an answer), Work around (build nothing the question affects, work on the rest), or Keep building (build your recommendation now, change course if the user picks another). --recommend is the option you would pick. Add --big with the reason when the question is big; it only changes what you do in Keep building, where a big question holds like Work around. A question is big when one of these holds, and only then: (1) building your recommendation before the answer would mean something leaves this computer: pushing, publishing, deploying, changing live data, sending messages, spending money; (2) the answer sets something people or programs outside this repo will rely on: a saved data format, a database schema, a public API, command or setting name, or removing or renaming something people already use; (3) most of the tickets or steps still ahead would be built on the answer. Every other question is small, large code changes included. When you can't name the test it meets, it's small. Name the test in the --big reason.",
    options: {
      option: { type: "string", multiple: true },
      recommend: { type: "string" },
      big: { type: "string" },
      background: { type: "string" },
      file: { type: "string", multiple: true },
      "raised-by": { type: "string" },
      ticket: { type: "string" }
    },
    run({ positionals, values, state, cwd, root, mode, session, terminalHandle, workspace, agentCwd, agentPlace }) {
      const title = oneLine(required2(positionals[0], "short title"));
      const ticket = values.ticket === void 0 ? void 0 : existingTicket(state, stringOption(values.ticket));
      const question = required2(positionals[1], "question");
      const options = listOption(values.option).map(parseOption);
      const letters = options.map((option) => option.letter);
      const duplicate = letters.find((letter, index) => letters.indexOf(letter) !== index);
      if (duplicate) throw new UsageError(`Option ${duplicate} is given twice.`);
      const recommend = recommendOption(required2(stringOption(values.recommend), "--recommend (the option you would pick)"), letters);
      const id = state.nextIds.question;
      const big = values.big === void 0 ? void 0 : required2(stringOption(values.big), "--big reason (why the question is big)");
      const rules = QUESTION_MODE_RULES[mode];
      const rule = `Mode: ${rules.label}. ${rules.askRule({ recommend, big: Boolean(big) })}`;
      const asked = session ? ownerOf({ cwd, root, agentCwd, workspace, agentPlace }) : null;
      return {
        event: {
          type: "question.ask",
          byWorkspaceId: asked?.workspaceId,
          byPath: asked?.path,
          byAgentKind: asked?.agentKind,
          byNativeAgentId: asked?.nativeAgentId,
          // A terminal agent may have no session id at all; the handle still names
          // a live row through `agents.list`, so the answer can be sent (#155).
          byTerminalId: terminalHandle,
          id,
          title,
          question,
          options: options.length ? options : void 0,
          recommend,
          mode,
          big,
          background: stringOption(values.background),
          files: listOption(values.file).length ? listOption(values.file).map((raw) => parseFile(raw, cwd, root)) : void 0,
          raisedBy: stringOption(values["raised-by"]),
          ticket: ticket?.id
        },
        message: `Asked ${id} (${title}). You recommend ${recommend}. ${rule}`
      };
    }
  },
  "question answer": {
    usage: `question answer <id> <choice> [--words "<what the user said>"]`,
    summary: "Record the user's answer. Choice is an option letter or the user's own short answer. An answer the user already recorded in the panel is never overwritten: the same choice records your acknowledgment, a different one asks you to check with them.",
    options: { words: { type: "string" } },
    repairsOwner: false,
    run({ positionals, values, state, from }) {
      const question = existingQuestion(state, positionals[0]);
      const plan = planAnswer(question, required2(positionals[1], "choice"), stringOption(values.words), from);
      if (plan.kind === "conflict" || plan.kind === "invalid") throw new UsageError(plan.message);
      if (plan.kind === "unchanged") return { event: null, message: plan.message };
      return {
        event: {
          type: "question.answer",
          id: question.id,
          choice: plan.choice,
          words: plan.kind === "record" ? plan.words : void 0,
          changedCourse: plan.kind === "record" ? plan.changedCourse : void 0,
          source: plan.kind === "record" ? plan.source : "agent"
        },
        message: plan.message
      };
    }
  },
  "question update": {
    usage: `question update <id> [--recommend <letter or word>] [--background <text>] [--question <text>] [--file <path or http(s) URL>[=<label>] ...]`,
    summary: "Add detail to a question: change your recommendation while it's open, replace its background or wording, or add files. Its reference stays.",
    options: { recommend: { type: "string" }, background: { type: "string" }, question: { type: "string" }, file: { type: "string", multiple: true } },
    run({ positionals, values, state, cwd, root, mode }) {
      const question = existingQuestion(state, positionals[0]);
      const files = listOption(values.file).map((raw) => parseFile(raw, cwd, root));
      let recommend;
      if (values.recommend !== void 0) {
        if (question.answer) throw new UsageError(`${question.id} was already answered, so its recommendation can't change.`);
        const letters = question.options.map((option) => option.letter);
        recommend = recommendOption(required2(stringOption(values.recommend), "--recommend (the option you would pick)"), letters);
        if (recommend === question.recommended) throw new UsageError(`${question.id} already recommends ${recommend}.`);
      }
      const event = {
        type: "question.update",
        id: question.id,
        question: stringOption(values.question),
        background: stringOption(values.background),
        files: files.length ? files : void 0,
        recommend
      };
      if (!event.question && !event.background && !event.files && !recommend)
        throw new UsageError("Nothing to change. Pass --recommend, --background, --question, or --file.");
      if (!recommend) return { event, message: `Updated ${question.id} (${question.title})` };
      const rules = QUESTION_MODE_RULES[mode];
      const next = question.state === "building" ? `Undo the work built on ${question.recommended} and build ${recommend} instead.` : `Mode: ${rules.label}. ${rules.askRule({ recommend, big: Boolean(question.big) })}`;
      return { event, message: `${question.id} now recommends ${recommend} (was ${question.recommended}). ${next}` };
    }
  },
  "question remove": {
    usage: `question remove <id>`,
    summary: "Withdraw a question. Its reference is not reused.",
    run({ positionals, state }) {
      const question = existingQuestion(state, positionals[0]);
      return { event: { type: "question.remove", id: question.id }, message: `Removed ${question.id} (${question.title})` };
    }
  },
  "deliverable add": {
    usage: `deliverable add "<title>" <path or http(s) URL> [--ticket <id>] [--kind ${DELIVERABLE_KINDS.join("|")}]`,
    summary: `Add something the user can review. Pass --ticket: the panel lists deliverables in their ticket's dialog, and one without a ticket appears only in show and recap. Paths are relative to where you run the command. Prints its id (D1, D2, ...). A file outside this dashboard's worktree (your own checkout, a scratchpad) is copied into the dashboard's own attachments, so the panel can preview it and the copy outlives your worktree. An HTML deliverable opens in the fishbone Progress panel's preview as a static page: its markup, its inline CSS and its data: images are drawn, while scripts, refresh redirects, link targets and event handlers are removed and the frame carries a policy that allows nothing from the web \u2014 a report cannot reach the network from there, and an interactive page won't run. Keep the page self-contained and embed images as data URIs.`,
    options: { ticket: { type: "string" }, kind: { type: "string" } },
    async run({ positionals, values, state, cwd, root }) {
      const title = oneLine(required2(positionals[0], "deliverable title"));
      const target = required2(positionals[1], "path or URL");
      const ticket = values.ticket === void 0 ? void 0 : existingTicket(state, stringOption(values.ticket));
      const kind = stringOption(values.kind);
      if (kind !== void 0 && !DELIVERABLE_KINDS.includes(kind)) {
        throw new UsageError(`--kind must be one of: ${DELIVERABLE_KINDS.join(", ")}.`);
      }
      const isUrl = URL_PATTERN.test(target);
      if (isUrl && !/^https?:\/\//i.test(target)) throw new UsageError("Only http(s) URLs are supported; give local files as a path.");
      const id = state.nextIds.deliverable;
      const { runs: liveRuns } = isUrl ? { runs: [] } : await readRuns(findStore(root).directory);
      const scope = liveRuns[0] ? { runId: liveRuns[0].id, deliverableId: id } : void 0;
      const recorded = isUrl ? { path: void 0, note: "" } : await recordPath(target, cwd, root, id, scope);
      return {
        event: {
          type: "deliverable.add",
          id,
          title,
          ...isUrl ? { url: target } : { path: recorded.path },
          ticket: ticket?.id,
          kind: kind ?? guessKind(target, isUrl, cwd)
        },
        message: `Added ${id}: ${title}${recorded.note}`
      };
    }
  },
  // a report recorded from another worktree (or before recording copied
  // one) is repaired by copying the file it names into the dashboard's own
  // attachments, which the panel reads — in this run or by looking it up by
  // name in an earlier one, whose record is left exactly as written. The
  // deliverable itself stays: its title, ticket and the owner's review are
  // untouched.
  "deliverable import": {
    usage: `deliverable import <id> --source <the path it recorded> [--run <title, number, latest or #id>]`,
    summary: "Copy a deliverable's file into this dashboard's attachments, so the panel can preview it. Use it for a deliverable recorded before fishbone Progress copied files from outside the dashboard's worktree (its row says it points outside this worktree). --source must be the path the run recorded, so the file being copied is one you saw and named, never one a log talked the command into: the log alone never picks a file. The file has to still be there, and only the file is copied, never a link. --run names an earlier run when the same id exists in the run the panel shows (1 is the newest run, as in recap; #<id> names one by its own id, the only unambiguous way when titles repeat). Its title, ticket and review stay. In the run the panel is showing, its path becomes the copy; a finished or earlier run keeps the path it recorded, and the panel reads the copy recorded for that run and deliverable. Every suggested command it prints is quoted so a shell runs it literally, and names the run by its own #<id> \u2014 never an ordinal or a title, which a new run or a repeated title would point elsewhere.",
    options: { source: { type: "string" }, run: { type: "string" } },
    allowedWhenFinished: true,
    repairsOwner: false,
    async run({ positionals, values, state, root }) {
      const wanted = required2(positionals[0], "deliverable id").toUpperCase();
      const { directory } = findStore(root);
      const { runs } = await readRuns(directory);
      const named = stringOption(values.run)?.trim();
      let deliverable;
      let from;
      if (named !== void 0) {
        from = pickRun(runs, named);
        if (!from) throw new UsageError(`No run matches "${named}". Runs: ${runs.map((run) => `"${run.title}"`).join(", ") || "none"}. Use --run <title>, --run latest, --run <number> (1 is the newest) or --run <#id> (the run's own id).`);
        const found2 = await readRun(directory, from.id);
        deliverable = found2?.dashboard.deliverables.find((entry) => entry.id === wanted);
        if (!deliverable)
          throw new UsageError(`The run "${from.title}" has no deliverable ${wanted}. Its deliverables: ${found2?.dashboard.deliverables.map((entry) => entry.id).join(", ") || "none"}.`);
      } else {
        deliverable = state.dashboard.deliverables.find((candidate) => candidate.id === wanted);
        if (deliverable) from = runs[0];
      }
      if (!deliverable) {
        for (const summary of runs.slice(1)) {
          const found2 = await readRun(directory, summary.id);
          const candidate = found2?.dashboard.deliverables.find((entry) => entry.id === wanted);
          if (!candidate) continue;
          deliverable = candidate;
          from = summary;
          break;
        }
      }
      if (!deliverable) {
        const known = state.dashboard.deliverables.map((candidate) => candidate.id).join(", ") || "none";
        throw new UsageError(`No deliverable ${wanted} in this run or an earlier one. This run's deliverables: ${known}.`);
      }
      if (!from)
        throw new UsageError(
          `${deliverable.id} (${deliverable.title}) was recorded before any run was started, so there is no run to copy it for. Start a run first: ${USAGE_NAME} start "<title>", then add it again once the file exists.`
        );
      const earlier = from.id !== runs[0]?.id ? from.title : "";
      if (!deliverable.path) throw new UsageError(`${deliverable.id} is a link, so it has no file to copy.`);
      const scope = { runId: from.id, deliverableId: deliverable.id };
      const found = resolveRecordedFile(root, deliverable.path, scope);
      if (found.state === "present" && !found.repaired) {
        throw new UsageError(
          found.copy ? `${deliverable.id} already points at its copy in this dashboard's attachments, so there is nothing to copy.` : `${deliverable.id} already points inside this worktree, so there is nothing to copy.`
        );
      }
      const absolute = resolve6(root, deliverable.path);
      const canonical = sourceOfOrNull(absolute);
      const expected = canonical && canonical !== absolute ? canonical : deliverable.path;
      const source = stringOption(values.source);
      if (source === void 0)
        throw new UsageError(
          `${deliverable.id} was recorded at ${deliverable.path}${expected === deliverable.path ? "" : `, which is ${expected}`}. Copy it with: ${importHint(deliverable.id, expected, from.id)}`
        );
      if (source.trim() !== expected)
        throw new UsageError(
          expected === deliverable.path ? `${deliverable.id} was recorded at ${deliverable.path}, not ${source.trim()}. Nothing was copied.` : `${deliverable.id} is recorded at ${deliverable.path}, which is ${expected}, not ${source.trim()}. Nothing was copied.`
        );
      const missing = () => {
        if (found.state === "present")
          throw new UsageError(`${deliverable.path} no longer exists, so it was not copied again; the dashboard already has the copy made of it.`);
        throw new UsageError(
          `${deliverable.path} no longer exists, so there is nothing to copy. Record it again with: ${USAGE_NAME} deliverable add ${quoteArg(deliverable.title)} ${quoteArg(deliverable.path)}`
        );
      };
      if (!canonical) return missing();
      const confirmed = statSync2(canonical, { throwIfNoEntry: false });
      if (!confirmed) return missing();
      if (!confirmed.isFile())
        throw new UsageError(`${deliverable.path} isn't a regular file, so it can't be copied into this dashboard's attachments.`);
      const expect = { real: canonical, dev: confirmed.dev, ino: confirmed.ino };
      const copied = await copyOrExplain(root, canonical, {
        name: snapshotNameFor(deliverable.path, scope),
        expect
      });
      if (copied.state === "missing") return missing();
      if (copied.state === "folder") throw new UsageError(`${deliverable.path} is a folder; only a file can be copied into this dashboard's attachments.`);
      if (copied.state === "special") throw new UsageError(`${deliverable.path} isn't a regular file, so it can't be copied into this dashboard's attachments.`);
      copyFailure(copied, deliverable.path);
      if (copied.state === "tooLarge")
        throw new UsageError(`${deliverable.path} is ${formatBytes(copied.bytes)}, too large to copy into this dashboard (the limit is ${formatBytes(MAX_SNAPSHOT_BYTES)}).`);
      const panelShowsThisRun = earlier === "" && !state.dashboard.run?.finished;
      if (!panelShowsThisRun)
        return {
          event: null,
          message: `Copied ${sourceOf(root, deliverable.path)} into this dashboard's attachments${earlier ? `, for the run "${earlier}"` : ""}. Its record keeps the path it was given, and the panel reads the copy by name.`
        };
      return {
        event: { type: "deliverable.update", id: deliverable.id, path: copied.path },
        message: `Imported ${deliverable.id}: ${deliverable.title} (copied ${sourceOf(root, deliverable.path)} into this dashboard's attachments)`
      };
    }
  },
  "deliverable remove": {
    usage: `deliverable remove <id>`,
    summary: "Remove a deliverable from the dashboard.",
    run({ positionals, state }) {
      const wanted = required2(positionals[0], "deliverable id").toUpperCase();
      const deliverable = state.dashboard.deliverables.find((candidate) => candidate.id === wanted);
      if (!deliverable) {
        const known = state.dashboard.deliverables.map((candidate) => candidate.id).join(", ") || "none";
        throw new UsageError(`No deliverable ${wanted} in this run. Deliverables: ${known}.`);
      }
      return { event: { type: "deliverable.remove", id: deliverable.id }, message: `Removed ${deliverable.id}: ${deliverable.title}` };
    }
  },
  "activity add": {
    usage: `activity add "<text>" [--ticket <id>]`,
    summary: "Log a short note under the ticket's current stage in its dialog. Pass --ticket: without it the note shows only under whichever ticket was working then. Prints its id (A1, A2, ...).",
    options: { ticket: { type: "string" } },
    run({ positionals, values, state }) {
      const text2 = required2(positionals[0], "activity text");
      const ticket = values.ticket === void 0 ? void 0 : existingTicket(state, stringOption(values.ticket));
      const id = state.nextIds.activity;
      return { event: { type: "activity.add", id, text: text2, ticket: ticket?.id }, message: `Logged ${id}${ticket ? ` on ${ticket.id}` : ""}: ${text2}` };
    }
  },
  "activity update": {
    usage: `activity update <id> "<text>"`,
    summary: "Reword an activity note.",
    run({ positionals, state }) {
      const entry = existingActivity(state, positionals[0]);
      const text2 = required2(positionals[1], "activity text");
      return { event: { type: "activity.update", id: entry.id, text: text2 }, message: `Updated ${entry.id}: ${text2}` };
    }
  },
  "activity remove": {
    usage: `activity remove <id>`,
    summary: "Remove an activity note.",
    run({ positionals, state }) {
      const entry = existingActivity(state, positionals[0]);
      return { event: { type: "activity.remove", id: entry.id }, message: `Removed ${entry.id}: ${entry.text}` };
    }
  },
  "ticker set": {
    usage: `ticker set "<text>"`,
    summary: 'Show one line at the top saying what you are doing right now, until the next ticket update or activity. Pass "" to hide it.',
    run({ positionals }) {
      if (positionals[0]?.trim() === "") return clearTicker();
      const text2 = required2(positionals[0], "ticker text");
      return { event: { type: "ticker.set", text: text2 }, message: `Ticker: ${text2}` };
    }
  },
  "ticker clear": {
    usage: `ticker clear`,
    summary: "Hide the ticker line.",
    run: clearTicker
  },
  "stuck set": {
    usage: `stuck set "<reason>" [--ticket <id>]`,
    summary: "Flag a blocker that is not a ticket status. Prints its id (S1, S2, ...).",
    options: { ticket: { type: "string" } },
    run({ positionals, values, state }) {
      const reason = required2(positionals[0], "reason");
      const ticket = values.ticket === void 0 ? void 0 : existingTicket(state, stringOption(values.ticket));
      const id = state.nextIds.stuck;
      return { event: { type: "stuck.set", id, reason, ticket: ticket?.id }, message: `Flagged ${id}: ${reason}` };
    }
  },
  "stuck clear": {
    usage: `stuck clear <id>`,
    summary: "Clear a flagged blocker.",
    run({ positionals, state }) {
      const wanted = required2(positionals[0], "stuck id").toUpperCase();
      const item = state.dashboard.stuck.find((candidate) => candidate.kind === "manual" && candidate.id === wanted);
      if (!item || item.kind !== "manual") {
        const known = state.dashboard.stuck.flatMap((candidate) => candidate.kind === "manual" ? [candidate.id] : []).join(", ") || "none";
        throw new UsageError(`No flagged blocker ${wanted}. Flagged: ${known}.`);
      }
      return { event: { type: "stuck.clear", id: item.id }, message: `Cleared ${item.id}: ${item.reason}` };
    }
  }
};
function importHint(id, source, runId) {
  return `${USAGE_NAME} deliverable import ${quoteArg(id)} --source ${quoteArg(source)} --run ${quoteArg(`#${runId}`)}`;
}
function rootRelative(target, cwd, root) {
  const absolute = resolve6(cwd, target);
  const inside = relative2(root, absolute);
  const suffix = target.endsWith("/") || statSync2(absolute, { throwIfNoEntry: false })?.isDirectory() ? "/" : "";
  if (!inside) return "./";
  return outside(inside) ? absolute + suffix : inside + suffix;
}
async function recordPath(target, cwd, root, id, scope) {
  const absolute = resolve6(cwd, target);
  const canonicalRoot = realpathSync5(root);
  const canonicalCwd = realpathSync5(cwd);
  const rooted = rootedPath(root, cwd, target);
  let canonical = rooted;
  try {
    canonical = realpathSync5(absolute);
  } catch {
  }
  if (isInside(canonicalRoot, rooted) && isInside(canonicalRoot, canonical))
    return { path: rootRelative(target.endsWith("/") ? `${rooted}/` : rooted, canonicalCwd, canonicalRoot), note: "" };
  const copied = await copyOrExplain(root, absolute, { name: scope ? snapshotNameFor(absolute, scope) : snapshotName(absolute) });
  if (copied.state === "copied")
    return {
      path: copied.path,
      note: ` (copied into this dashboard's attachments, because ${absolute} is outside this worktree${copied.source === absolute ? "" : `; the file it names is ${copied.source}`})`
    };
  if (copied.state === "inside") return { path: copied.path, note: " (already in this dashboard's attachments)" };
  copyFailure(copied, absolute);
  if (copied.state === "folder")
    throw new UsageError(`${absolute} is a folder outside this worktree, so this dashboard can't show it. Record the files instead, or record a folder inside this worktree.`);
  if (copied.state === "tooLarge")
    throw new UsageError(
      `${absolute} is ${formatBytes(copied.bytes)}, too large to copy into this dashboard (the limit is ${formatBytes(MAX_SNAPSHOT_BYTES)}). Record it as a link, or from inside this worktree.`
    );
  let willBe = absolute;
  try {
    willBe = join12(realpathSync5(dirname9(absolute)), basename8(absolute));
  } catch {
    willBe = absolute;
  }
  if (scope === void 0)
    return {
      path: rootRelative(target, cwd, root),
      note: ` (${absolute} doesn't exist yet, so nothing was copied, and no run has been started to record it in: start one with ${USAGE_NAME} start "<title>" and add it again once the file exists)`
    };
  return {
    path: rootRelative(target, cwd, root),
    // The deferred hint names the run it was recorded in: the same pending path
    // added as D1 in two runs would otherwise repair whichever run the id
    // resolves to when the operator gets around to it.
    note: ` (${absolute} doesn't exist yet, so nothing was copied: this dashboard can't preview it until you run: ${importHint(id, willBe, scope.runId)})`
  };
}
function copyFailure(copied, source) {
  if (copied.state === "changed")
    throw new UsageError(`${source} changed into a link or another file while fishbone Progress read it, so nothing was copied. Run the command again.`);
  if (copied.state === "unavailable")
    throw new UsageError(`This dashboard's attachments folder isn't the plugin's own any more (a link where its store or its folder should be), so nothing was copied. Remove the link and run the command again.`);
}
async function copyOrExplain(worktree, source, options = {}) {
  try {
    return await copyIntoAttachments(worktree, source, options);
  } catch (error2) {
    throw new UsageError(`Could not copy ${source} into this dashboard's attachments: ${messageOf(error2)}. Record it from inside this worktree instead.`);
  }
}
function pickRun(runs, wanted) {
  const byId = /^#(\d+)$/.exec(wanted);
  if (byId) return runs.find((run) => run.id === Number(byId[1]));
  if (/^\d+$/.test(wanted)) return runs[Number(wanted) - 1];
  const folded = wanted.toLowerCase();
  if (folded === "latest") return runs[0];
  const matches = runs.filter((run) => run.title.toLowerCase().includes(folded));
  const exact = matches.filter((run) => run.title.toLowerCase() === folded);
  return exact.length === 1 ? exact[0] : matches.length === 1 ? matches[0] : void 0;
}
function quoteArg(value) {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}
function sourceOf(root, recorded) {
  return sourceOfOrNull(resolve6(root, recorded)) ?? recorded;
}
function sourceOfOrNull(absolute) {
  try {
    return realpathSync5(absolute);
  } catch {
    return null;
  }
}
function guessKind(target, isUrl, cwd) {
  if (isUrl) return "link";
  if (target.endsWith("/") || statSync2(resolve6(cwd, target), { throwIfNoEntry: false })?.isDirectory()) return "folder";
  if (imageMimeType(target)) return "screenshot";
  return "file";
}
var SHOW_SUMMARY = "Print the dashboard as text: what the user sees in the fishbone Progress panel.";
var RECAP_USAGE = "recap [--run <title, number, latest or #id>]";
var RECAP_SUMMARY = `Print a plain-text recap of the run to hand the work to another agent: where it stands, every ticket with its status, stage, source and last note, the open questions with their options, the answers and how far each reached the agent, the blockers, the deliverables and what to do next. It reads only the progress log, so it is the same text every time and needs no model. --run recaps an earlier run of this worktree: a title (or part of one), latest, a number counting back from the newest (2 is the run before the newest), or #<id> for one run's own id, among the newest ${MAX_RUNS} runs.`;
var INSTALL_SUMMARY = "Write the fishbone-progress launcher (default ~/.local/bin/fishbone-progress). It runs this command from the copy of the plugin Orca runs.";
var DEFAULT_LAUNCHER = "~/.local/bin/fishbone-progress";
var UNINSTALL_SUMMARY = "Remove what Install wrote: the fishbone-progress launcher (default ~/.local/bin/fishbone-progress) and the agent skill links, or skillshare's copy of the skill. Only files this plugin wrote are removed; another tool's stay where they are. Progress history stays in ~/.local/state/fishbone-progress/. The plugin itself is removed in Orca: orca plugin uninstall lilykos.fishbone-progress.";
var VERSION_SUMMARY = "Print the fishbone-progress version.";
var MAX_POSITIONALS = {
  start: 1,
  "run update": 0,
  finish: 1,
  "ticket add": 1,
  "ticket update": 1,
  "ticket claim": 1,
  "ticket remove": 1,
  "question ask": 2,
  "question answer": 2,
  "question update": 1,
  "question remove": 1,
  "deliverable add": 2,
  "deliverable import": 1,
  "deliverable remove": 1,
  "activity add": 1,
  "activity update": 2,
  "activity remove": 1,
  "ticker set": 1,
  "ticker clear": 0,
  "stuck set": 1,
  "stuck clear": 1
};
var SPECIAL_USAGE = {
  mcp: "mcp",
  show: "show",
  recap: RECAP_USAGE,
  "install-launcher": "install-launcher [path]",
  uninstall: "uninstall [path]",
  version: "--version"
};
var SPECIAL_SUMMARY = {
  mcp: "Serve the dashboard tools over MCP stdio for an agent. The connection closes when the agent closes stdin.",
  show: SHOW_SUMMARY,
  recap: RECAP_SUMMARY,
  "install-launcher": INSTALL_SUMMARY,
  uninstall: UNINSTALL_SUMMARY,
  version: VERSION_SUMMARY
};
function specialHelp(name) {
  return `Usage: ${USAGE_NAME} ${SPECIAL_USAGE[name]}

${SPECIAL_SUMMARY[name]}`;
}
function leafHelp(name) {
  const command = commands[name];
  return `Usage: ${USAGE_NAME} ${command.usage}

${command.summary}`;
}
function groupLeaves(group) {
  return Object.keys(commands).filter((name) => name.startsWith(`${group} `));
}
function isGroup(name) {
  return Boolean(name) && groupLeaves(name).length > 0;
}
function groupHelp(group) {
  return [
    `Usage: ${USAGE_NAME} ${group} <command> [options]`,
    "",
    ...groupLeaves(group).flatMap((name) => [`  ${commands[name].usage}`, `      ${commands[name].summary}`])
  ].join("\n");
}
function packageVersion() {
  let directory = dirname9(fileURLToPath2(import.meta.url));
  for (let depth = 0; depth < 4; depth++) {
    try {
      const parsed = JSON.parse(readFileSync(join12(directory, "package.json"), "utf8"));
      if (parsed.name === "fishbone-progress" && typeof parsed.version === "string" && parsed.version) return parsed.version;
    } catch {
    }
    const parent = dirname9(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return "unknown";
}
function help() {
  return [
    `Usage: ${USAGE_NAME} <command> [--dashboard <path>]`,
    "",
    `Records progress for this worktree, shown by the fishbone Progress panel in Orca. The file lives outside the repo, so git never sees it.`,
    `Add --help after any command or group for its options.`,
    `--dashboard <path>, or FISHBONE_PROGRESS_DASHBOARD, records on that existing worktree's dashboard (a git worktree or one that already has a fishbone Progress log) instead: a worker can record on the coordinator's, and its claim still records its own workspace.`,
    "",
    `Working with fishbone Progress (docs/workflow.md):`,
    `  Coordinator: one ticket per unit of work, sized with --points 1, 2, 3, 5 or 8 (1 = a few edits; 2 = one or two files with tests; 3 = several files; 5 = large, with review rounds; 8 = too big: split it before you start) and --source; dispatch with the ticket id and the dashboard; never claim, and leave workers' status and stage to them; when a review sends work back, dispatch the worker again with the findings.`,
    `  Worker: ticket claim first (which also starts it), stages Build and Verify, then done; don't set Review yourself: a reviewer's claim sets it while a review is open. --ticket on every activity and deliverable, recorded at least every 10 minutes; re-size with ticket update <id> --points <n> --dashboard "<the dashboard's path>" when you learn more. A working ticket with no update for over 30 minutes shows as Quiet; after 15 minutes with nothing recorded the panel can show the run as possibly stale, and deliverables and ticker set don't count as updates. When a review sends work back, ticket claim <id> --stage Fixes reopens it; finish with ticket update <id> --status done again.`,
    `  Reviewer: ticket claim <id> --stage Review when review starts, record findings as activity or a deliverable on the ticket, and mark it done if the review passes.`,
    "",
    ...Object.values(commands).flatMap((command) => [`  ${command.usage}`, `      ${command.summary}`]),
    `  show`,
    `      ${SHOW_SUMMARY}`,
    `  ${RECAP_USAGE}`,
    `      ${RECAP_SUMMARY}`,
    `  mcp`,
    `      ${SPECIAL_SUMMARY.mcp}`,
    `  install-launcher [path]`,
    `      ${INSTALL_SUMMARY}`,
    `  uninstall [path]`,
    `      ${UNINSTALL_SUMMARY}`,
    `  --version`,
    `      ${VERSION_SUMMARY}`,
    `  version`,
    `      ${VERSION_SUMMARY}`
  ].join("\n");
}
async function runCli(argv, options) {
  const out = options.out ?? ((line) => console.log(line));
  const err = options.err ?? (options.out ? out : (line) => console.error(line));
  const now = options.now ?? (() => /* @__PURE__ */ new Date());
  USAGE_NAME = options.program ?? "fishbone-progress";
  let args = argv;
  let flag;
  try {
    ({ argv: args, dashboard: flag } = takeDashboard(argv));
  } catch (error2) {
    if (error2 instanceof UsageError) {
      err(`${error2.message}
Usage: ${USAGE_NAME} <command> [--dashboard <path>]`);
      return 1;
    }
    throw error2;
  }
  const dashboardPath = flag ?? options.dashboard;
  const fromEnv = !flag && Boolean(options.dashboard);
  const targetRoot = () => dashboardPath ? dashboardTarget(options, dashboardPath, fromEnv) : progressRoot(options.cwd, options.agentCwd);
  const printedRoot = () => {
    try {
      return targetRoot();
    } catch (error2) {
      if (error2 instanceof UsageError) {
        err(error2.message);
        return null;
      }
      throw error2;
    }
  };
  const [first, second] = args;
  if (first === "--version" || first === "-V" || first === "version") {
    let parsedVersion;
    try {
      parsedVersion = parseArgs({
        args: args.slice(1),
        options: { help: { type: "boolean", short: "h" } },
        allowPositionals: true,
        strict: true
      });
    } catch (error2) {
      err(`${messageOf(error2)}
Usage: ${USAGE_NAME} --version`);
      return 1;
    }
    if (parsedVersion.values.help) {
      out(specialHelp("version"));
      return 0;
    }
    if (parsedVersion.positionals.length) {
      err(`Too many arguments for "${first}".
Usage: ${USAGE_NAME} --version`);
      return 1;
    }
    out(`${USAGE_NAME} ${packageVersion()}`);
    return 0;
  }
  if (!first) {
    err(help());
    return 1;
  }
  if (first === "mcp") {
    if (args.length === 2 && (args[1] === "--help" || args[1] === "-h")) {
      out(specialHelp(first));
      return 0;
    }
    if (args.length !== 1) {
      err(`Unexpected arguments for "mcp".
Usage: ${USAGE_NAME} mcp`);
      return 1;
    }
    const entry = import.meta.url.endsWith(".ts") ? "./mcp.ts" : "./mcp.js";
    const { runMcp } = await import(entry);
    runMcp(
      packageVersion(),
      (argv2, write) => runCli(argv2, { ...options, dashboard: dashboardPath, out: write, err: write })
    );
    return 0;
  }
  if (first === "--help" || first === "-h" || first === "help") {
    const path = args.slice(1);
    while (path[0] === "--help" || path[0] === "-h") path.shift();
    if (!path.length) {
      out(help());
      return 0;
    }
    if (path.length === 1 && SPECIAL_USAGE[path[0]]) {
      out(specialHelp(path[0]));
      return 0;
    }
    if (path.length === 1 && isGroup(path[0])) {
      out(groupHelp(path[0]));
      return 0;
    }
    if (path.length === 2 && commands[`${path[0]} ${path[1]}`]) {
      out(leafHelp(`${path[0]} ${path[1]}`));
      return 0;
    }
    if (path.length === 1 && commands[path[0]]) {
      out(leafHelp(path[0]));
      return 0;
    }
    err(`Unknown command: ${[first, ...path].join(" ")}

${help()}`);
    return 1;
  }
  if (first === "show" || first === "install-launcher" || first === "uninstall" || first === "recap") {
    const requested = args.slice(1);
    const specialOptions = first === "recap" ? { run: { type: "string" }, help: { type: "boolean", short: "h" } } : { help: { type: "boolean", short: "h" } };
    let parsedSpecial;
    try {
      parsedSpecial = parseArgs({ args: requested, options: specialOptions, allowPositionals: true, strict: true });
    } catch (error2) {
      err(`${messageOf(error2)}
Usage: ${USAGE_NAME} ${SPECIAL_USAGE[first]}`);
      return 1;
    }
    if (parsedSpecial.values.help) {
      out(specialHelp(first));
      return 0;
    }
    const maxSpecial = first === "install-launcher" || first === "uninstall" ? 1 : 0;
    if (parsedSpecial.positionals.length > maxSpecial) {
      err(`Too many arguments for "${first}".
Usage: ${USAGE_NAME} ${SPECIAL_USAGE[first]}`);
      return 1;
    }
    if (first === "recap") {
      const wanted = stringOption(parsedSpecial.values.run);
      const root = printedRoot();
      if (root === null) return 1;
      const store = await findStore(root);
      const recapAt = now();
      const { runs } = await readRuns(store.directory, recapAt);
      const title = wanted?.trim();
      if (!title) {
        const { dashboard } = await readProgress(store.directory, recapAt);
        out(recapText({ dashboard, nowMs: recapAt.getTime(), workspace: root, command: USAGE_NAME }));
        return 0;
      }
      const listed = (run2) => `"${run2.title}" (started ${formatClock(run2.startedAt)})`;
      const byId = /^#(\d+)$/.exec(title);
      const index = /^\d+$/.test(title) ? Number(title) : void 0;
      let match = pickRun(runs, title);
      if (byId && !match) {
        err(`No run #${byId[1]} among the newest ${MAX_RUNS} runs of this worktree.
Usage: ${USAGE_NAME} ${RECAP_USAGE}`);
        return 1;
      }
      if (index !== void 0 && (!match || index < 1)) {
        const why = index < 1 ? `--run ${title} starts at 1 for the newest run.` : `This worktree has ${runs.length} run${runs.length === 1 ? "" : "s"} among the newest ${MAX_RUNS}.`;
        err(`${why}
Usage: ${USAGE_NAME} ${RECAP_USAGE}`);
        return 1;
      }
      if (!match) {
        const folded = title.toLowerCase();
        const matches = runs.filter((run2) => run2.title.toLowerCase().includes(folded));
        const why = matches.length > 1 ? `More than one run matches "${title}". Runs: ${matches.map(listed).join(", ")}. Use --run latest, --run <number> (1 is the newest), or a longer title.` : `No run matching "${title}" among the newest ${MAX_RUNS} runs of this worktree. Runs: ${runs.map(listed).join(", ") || "none yet"}. Use --run latest or --run <number> (1 is the newest).`;
        err(`${why}
Usage: ${USAGE_NAME} ${RECAP_USAGE}`);
        return 1;
      }
      const run = await readRun(store.directory, match.id, recapAt);
      if (!run) {
        err(`The run "${match.title}" is no longer in this worktree's progress file.
Usage: ${USAGE_NAME} ${RECAP_USAGE}`);
        return 1;
      }
      out(recapText({ dashboard: run.dashboard, nowMs: recapAt.getTime(), workspace: root, historical: match.id !== runs[0]?.id, command: USAGE_NAME }));
      return 0;
    }
    if (first === "show") {
      const root = printedRoot();
      if (root === null) return 1;
      const store = await findStore(root);
      const { dashboard } = await readProgress(store.directory, now());
      const added = addedByOthersText(addedByOthers(await readLatestRun(store.directory), dashboard, options.agentId));
      out(`Worktree: ${root}
${modeLine(await readQuestionMode())}

${dashboardText(dashboard, now().getTime(), USAGE_NAME)}${added}`);
      return 0;
    }
    if (first === "uninstall") {
      const target2 = resolve6(options.cwd, expandHome(parsedSpecial.positionals[0] ?? DEFAULT_LAUNCHER));
      const { launcher, skill } = await removeSetup({ launcherPath: target2 });
      const removed = [...launcher.removed, ...skill.removed];
      const kept = [...launcher.kept, ...skill.kept];
      if (!removed.length) out("Nothing to remove: neither the command nor the skill at these paths was written by this plugin.");
      for (const path of removed) out(`Removed ${path}`);
      if (kept.length) out(`Left alone, because this plugin didn't write ${kept.length === 1 ? "it" : "them"}: ${kept.join(", ")}`);
      out("Progress stays in ~/.local/state/fishbone-progress/. Remove the plugin itself in Orca: orca plugin uninstall lilykos.fishbone-progress");
      return 0;
    }
    const target = resolve6(options.cwd, expandHome(parsedSpecial.positionals[0] ?? DEFAULT_LAUNCHER));
    out(await installLauncher(target) ? `Installed the launcher at ${target}` : `The launcher at ${target} is already current`);
    return 0;
  }
  if (isGroup(first) && !commands[`${first} ${second}`]) {
    let parsedGroup;
    try {
      parsedGroup = parseArgs({
        args: args.slice(1),
        options: { help: { type: "boolean", short: "h" } },
        allowPositionals: true,
        strict: true
      });
    } catch (error2) {
      err(`${messageOf(error2)}
Usage: ${USAGE_NAME} ${first} <command> [options]`);
      return 1;
    }
    if (parsedGroup.values.help) {
      const [leaf] = parsedGroup.positionals;
      if (!leaf) {
        out(groupHelp(first));
        return 0;
      }
      if (parsedGroup.positionals.length === 1 && commands[`${first} ${leaf}`]) {
        out(leafHelp(`${first} ${leaf}`));
        return 0;
      }
      err(`Unknown command: ${first} ${parsedGroup.positionals.join(" ")}

${groupHelp(first)}`);
      return 1;
    }
    if (!parsedGroup.positionals.length) {
      err(`No command given for "${first}".

${groupHelp(first)}`);
      return 1;
    }
    err(`Unknown command: ${first} ${parsedGroup.positionals.join(" ")}

${groupHelp(first)}`);
    return 1;
  }
  const twoWord = commands[`${first} ${second}`];
  const command = twoWord ?? commands[first];
  if (!command) {
    err(`Unknown command: ${[first, second].filter(Boolean).join(" ")}

${help()}`);
    return 1;
  }
  const commandName = twoWord ? `${first} ${second}` : first;
  const rest = args.slice(twoWord ? 2 : 1);
  try {
    let parsed;
    try {
      parsed = parseArgs({
        args: rest,
        options: { ...command.options ?? {}, help: { type: "boolean", short: "h" } },
        allowPositionals: true,
        strict: true
      });
    } catch (error2) {
      throw new UsageError(messageOf(error2));
    }
    if (parsed.values.help) {
      out(leafHelp(commandName));
      return 0;
    }
    const maxPositionals = MAX_POSITIONALS[commandName];
    if (maxPositionals !== void 0 && parsed.positionals.length > maxPositionals) {
      throw new UsageError(`Too many arguments for "${commandName}".`);
    }
    let agentPlace = null;
    const supplied = "orca-session-id" in parsed.values ? stringOption(parsed.values["orca-session-id"]) : void 0;
    if (supplied && !options.agentId && !options.terminalHandle) {
      const session = supplied.replace(/^orca_session_id:/, "");
      if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(session))
        throw new UsageError("Expected your Orca session UUID.");
      agentPlace = await lookupAgentPlacementOnce(session, options);
      if (!agentPlace?.path || canonicalForCompare(agentPlace.path) !== canonicalForCompare(findRoot(options.cwd)))
        throw new UsageError("Orca could not confirm that session in this worktree. Run ticket claim from your agent's shell.");
      options = { ...options, agentId: session };
    } else if ((command === commands["ticket claim"] || command === commands["question ask"]) && options.agentId && options.agentShow) {
      try {
        agentPlace = await lookupAgentPlacementWithRetries(options.agentId, options);
      } catch {
        agentPlace = null;
      }
    }
    const root = targetRoot();
    const store = await findStore(root);
    const mode = await readQuestionMode();
    const from = options.answerFrom ?? "agent";
    let repair2;
    if (command !== commands["ticket claim"] && command.repairsOwner !== false && options.agentId && options.agentShow) {
      const session = options.agentId;
      const { dashboard } = await readProgress(store.directory, now());
      if (unownedClaims(dashboard, session).length && !await repairUnavailable(store.directory, session)) {
        const place = agentPlace ?? await lookupAgentPlacementOnce(options.agentId, options);
        if (place && !place.agentKind) await recordRepairUnavailable(store.directory, session);
        if (place) repair2 = ownerOf({ cwd: options.cwd, root, agentCwd: options.agentCwd, workspace: options.workspace, agentPlace: place });
      }
    }
    const message = await appendProgress(
      store.directory,
      now,
      async (state) => {
        if (!state.dashboard.run && command !== commands.start) {
          throw new UsageError(`No run yet. Start one first: ${USAGE_NAME} start "<title>"`);
        }
        const finished = state.dashboard.run?.finished;
        if (finished && command !== commands.start && !command.allowedWhenFinished) {
          throw new UsageError(`The run "${state.dashboard.run.title}" is finished. Start new work with: ${USAGE_NAME} start "<title>"`);
        }
        const repairs = repair2 ? ownerRepairs(state.dashboard, options.agentId, repair2) : [];
        const { event, message: summary } = await command.run({
          positionals: parsed.positionals,
          values: parsed.values,
          state,
          cwd: options.cwd,
          root,
          mode,
          from,
          session: options.agentId,
          terminalHandle: options.terminalHandle,
          agentCwd: options.agentCwd,
          workspace: options.workspace,
          agentPlace
        });
        const added = command === commands.start ? "" : addedByOthersText(addedByOthers(state.events, state.dashboard, options.agentId));
        const by = (draft) => ({ ...draft, by: options.agentId });
        const own2 = event === null ? [] : Array.isArray(event) ? event : [event];
        const drafted = repairs.length || own2.length ? [...repairs, ...own2].map(by) : null;
        return { event: drafted, result: `${summary}${added}` };
      },
      (text2) => saveRunCopy(root, text2)
    );
    out(message);
    return 0;
  } catch (error2) {
    if (error2 instanceof UsageError || error2 instanceof InvalidEvent) {
      err(`${error2.message}
Usage: ${USAGE_NAME} ${command.usage}`);
      return 1;
    }
    throw error2;
  }
}
function isMain() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync5(process.argv[1]) === realpathSync5(fileURLToPath2(import.meta.url));
  } catch {
    return false;
  }
}
if (isMain()) {
  runCli(process.argv.slice(2), {
    cwd: process.cwd(),
    program: programName(),
    // Orca gives every agent session ORCA_AGENT_SESSION_ID; the plugin's
    // agent-launch hook sets the workspace for subagents in their own checkouts.
    agentId: process.env.FISHBONE_PROGRESS_AGENT_ID || process.env.ORCA_AGENT_SESSION_ID || void 0,
    terminalHandle: process.env.ORCA_TERMINAL_HANDLE || void 0,
    // PROGRESS_AGENT_CWD is what the launch hook sets (#162).
    agentCwd: process.env.PROGRESS_AGENT_CWD || void 0,
    // The dashboard the coordinator named (#90), when it did.
    dashboard: dashboardFromEnv(),
    // Where Orca's own CLI says this session is, which is what a ticket claim
    // needs for the panel to find its live agent (#96).
    agentShow: lookupAgentPlacement,
    // The workspace Orca opened the session's terminal in, which is where the
    // work happens even when the command runs in the coordinator's checkout.
    workspace: {
      id: process.env.ORCA_WORKSPACE_ID || void 0,
      path: process.env.ORCA_WORKSPACE_ROOT || process.env.ORCA_WORKTREE_PATH || void 0
    }
  }).then(
    (code) => {
      process.exitCode = code;
    },
    (error2) => {
      console.error(messageOf(error2));
      console.error(`Usage: ${programName()} <command> [--dashboard <path>]`);
      process.exitCode = 1;
    }
  );
}

// adapter/plugin.ts
var RPC_NAME = /^[a-z][a-z0-9._-]*$/;
function defineRpc(definition) {
  const name = definition.name.trim();
  if (!RPC_NAME.test(name)) throw new Error(`Invalid plugin RPC method: ${definition.name}`);
  return { ...definition, name };
}
function defineSettings(definition) {
  if (!/^[a-z][a-z0-9_-]*$/.test(definition.id)) throw new Error("Invalid settings ID");
  if (definition.scope !== "host") throw new Error("Only host-scoped settings are supported");
  if (!Number.isSafeInteger(definition.version) || definition.version < 1) throw new Error("Invalid settings version");
  return definition;
}

// shared/rpc.ts
var getDashboard = defineRpc({
  name: "progress.get",
  input: object({
    workspaceId: string2().min(1),
    workspaceDirectory: string2().min(1),
    // The version the caller already has; if it's current, the reply is `unchanged`.
    since: string2().optional()
  }),
  output: custom()
});
var getAttention = defineRpc({
  name: "progress.attention",
  input: object({
    workspaceId: string2().min(1),
    workspaceDirectory: string2().min(1)
  }),
  output: custom()
});
var getNeedsYou = defineRpc({
  name: "progress.needs-you",
  input: object({}),
  output: custom()
});
var reviewRequest = object({
  workspaceId: string2().min(1),
  // A deliverable of the current run, like "D3".
  deliverableId: string2().min(1),
  // When the panel saw that deliverable added. Ids restart with every run, so this
  // is what tells this run's D1 from a newer run's reused id (fix round 1, F2).
  expectAddedAt: string2().trim().min(1),
  state: _enum(REVIEW_STATES),
  // Trimmed before the limit, so padding can't make an acceptable comment refused.
  // Only Changes requested is offered a comment by the panel (#53 fix round 1, F5).
  comment: string2().trim().max(MAX_REVIEW_COMMENT_CHARS).optional()
});
function planReview(deliverable, id, state, expectAddedAt, rawComment) {
  if (!deliverable) return { kind: "invalid", message: `${id} isn't in this run.` };
  if (deliverable.addedAt !== expectAddedAt) return { kind: "invalid", message: "This run has changed; reopen the deliverable." };
  const comment = rawComment === void 0 ? void 0 : oneLine(rawComment) || void 0;
  if (comment && comment.length > MAX_REVIEW_COMMENT_CHARS)
    return { kind: "invalid", message: `A review comment is at most ${MAX_REVIEW_COMMENT_CHARS} characters; this one has ${comment.length}. Summarize it instead.` };
  if (state === "changes_requested" && !comment) return { kind: "invalid", message: "Changes requested needs a short comment saying what should change." };
  return { kind: "record", ...comment ? { comment } : {} };
}
var markPanelOpened2 = defineRpc({
  name: "progress.panel.opened",
  input: object({
    workspaceId: string2().min(1),
    workspaceDirectory: string2().min(1)
  }),
  output: object({})
});
var launcherStatus2 = object({
  path: string2(),
  state: _enum(["missing", "current", "outdated", "foreign"]),
  onPath: boolean2()
});
var getLauncherStatus = defineRpc({
  name: "progress.launcher.status",
  input: object({}),
  output: launcherStatus2
});
var installLauncher2 = defineRpc({
  name: "progress.launcher.install",
  input: object({}),
  output: launcherStatus2
});
var TOOLS_STATES = ["unsupported", "off", "on"];
var getToolsStatus = defineRpc({
  name: "progress.tools.status",
  input: object({}),
  output: object({ state: _enum(TOOLS_STATES) })
});
var skillState2 = _enum(["missing", "current", "outdated", "foreign"]);
var skillStatus2 = object({
  state: skillState2,
  targets: array(object({ path: string2(), state: skillState2 })),
  // Orca: "skillshare" when skillshare installs the skill for every agent (#1).
  manager: literal("skillshare").optional()
});
var getSkillStatus = defineRpc({
  name: "progress.skill.status",
  input: object({}),
  output: skillStatus2
});
var installSkill2 = defineRpc({
  name: "progress.skill.install",
  input: object({}),
  output: skillStatus2
});
var removeSetup2 = defineRpc({
  name: "progress.setup.remove",
  input: object({}),
  output: object({ launcher: launcherStatus2, skill: skillStatus2, removed: array(string2()) })
});
var readSkill2 = defineRpc({
  name: "progress.skill.read",
  input: object({}),
  output: object({ markdown: string2(), description: string2() })
});
var listFolders2 = defineRpc({
  name: "progress.folders.list",
  input: object({
    workspaceId: string2().min(1),
    workspaceDirectory: string2().min(1),
    folder: string2()
  }),
  output: object({ folder: string2(), folders: array(string2()) })
});
var setHistoryFolder2 = defineRpc({
  name: "progress.history.set",
  input: object({
    workspaceId: string2().min(1),
    workspaceDirectory: string2().min(1),
    folder: string2().nullable()
  }),
  output: object({ savedTo: string2().nullable() })
});
var listRuns = defineRpc({
  name: "progress.runs",
  input: object({
    workspaceId: string2().min(1),
    workspaceDirectory: string2().min(1)
  }),
  output: custom()
});
var getRun = defineRpc({
  name: "progress.run.get",
  input: object({
    workspaceId: string2().min(1),
    workspaceDirectory: string2().min(1),
    runId: number2().int().min(1)
  }),
  output: custom()
});
var openDeliverable2 = defineRpc({
  name: "progress.deliverable.open",
  input: object({
    workspaceId: string2().min(1),
    workspaceDirectory: string2().min(1),
    // A deliverable ("D3") or a question attachment ("Q7.2").
    ref: string2().min(1),
    // The run to read it from, when it is an earlier run the browser shows.
    runId: number2().int().min(1).optional()
  }),
  output: object({ opened: string2() })
});
var canOpenOnHost = defineRpc({
  name: "progress.host.can-open",
  input: object({
    workspaceId: string2().min(1),
    workspaceDirectory: string2().min(1)
  }),
  output: object({ canOpen: boolean2() })
});
var previewDeliverable2 = defineRpc({
  name: "progress.deliverable.preview",
  input: object({
    workspaceId: string2().min(1),
    workspaceDirectory: string2().min(1),
    // A deliverable ("D3") or a question attachment ("Q7.2").
    ref: string2().min(1),
    // The run to read it from, when it is an earlier run the browser shows.
    runId: number2().int().min(1).optional()
  }),
  output: discriminatedUnion("kind", [
    object({ kind: literal("image"), path: string2(), dataUri: string2(), bytes: number2() }),
    object({ kind: literal("video"), path: string2(), mimeType: string2(), bytes: number2() }),
    object({ kind: literal("pdf"), path: string2(), bytes: number2() }),
    object({ kind: literal("text"), path: string2(), text: string2(), bytes: number2(), truncated: boolean2() }),
    object({ kind: literal("markdown"), path: string2(), markdown: string2(), bytes: number2(), truncated: boolean2() }),
    object({ kind: literal("folder"), entries: array(object({ name: string2(), folder: boolean2() })), truncated: boolean2() })
  ])
});
var readDeliverablePiece2 = defineRpc({
  name: "progress.deliverable.piece",
  input: object({
    workspaceId: string2().min(1),
    workspaceDirectory: string2().min(1),
    ref: string2().min(1),
    // The run to read it from, when it is an earlier run the browser shows.
    runId: number2().int().min(1).optional(),
    offset: number2().int().min(0)
  }),
  output: object({ data: string2(), bytes: number2() })
});
var getWhatsNew = defineRpc({
  name: "progress.whats-new.get",
  input: object({}),
  output: custom()
});
var dismissWhatsNew = defineRpc({
  name: "progress.whats-new.dismiss",
  input: object({ version: string2().min(1) }),
  output: object({})
});

// adapter/client-core.ts
function isLocalWorkspace(row) {
  return row.hostId == null || row.hostId === "local";
}
var HOST_CALL_TIMEOUT_MS = 2e3;
var HOST_TIMED_OUT = Symbol("host call timed out");
async function timedHostCall(call) {
  let timer;
  const late = new Promise((resolve8) => {
    timer = setTimeout(() => resolve8(HOST_TIMED_OUT), HOST_CALL_TIMEOUT_MS);
  });
  try {
    return await Promise.race([call, late]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
async function focusedWorkspaceId(orca) {
  const context = await timedHostCall(orca.host.call("workspace.readContext", {}));
  if (context === HOST_TIMED_OUT) throw new Error(`workspace.readContext timed out after ${HOST_CALL_TIMEOUT_MS} ms`);
  return context?.workspaceId ?? null;
}
function workspaceSnapshot(row) {
  const state = row.status?.state;
  return {
    id: row.id,
    local: isLocalWorkspace(row),
    projectId: row.projectId ?? "",
    projectDisplayName: row.project ?? row.name,
    projectRootPath: row.path,
    directory: row.path,
    projectKind: row.kind === "worktree" ? "git" : "directory",
    kind: row.kind === "worktree" ? "worktree" : "directory",
    name: row.name,
    // #55: the panel names the focused workspace's branch in its run header.
    branch: row.branch,
    title: null,
    status: state === "working" ? "running" : state === "permission" ? "needs_input" : "done"
  };
}
function agentSnapshot(agent) {
  const blocked = agent.state === "blocked";
  return {
    title: agent.title,
    agent: agent.agent ?? null,
    requiresAttention: blocked,
    attentionReason: blocked ? "permission" : null,
    status: agent.state === "working" || blocked ? "running" : "idle"
  };
}
function answerReply(question, choice) {
  return `${question.id} (${oneLine(question.title)}): ${oneLine(choice)}`;
}

// adapter/server.ts
var RequestError = class extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
};
var canonicalPath = canonicalForCompare;
async function listWorkspaces(orca, { includeStatus = false } = {}) {
  const listed = await timedHostCall(
    orca.host.call("workspace.list", includeStatus ? { includeStatus: true } : {})
  );
  if (listed === HOST_TIMED_OUT) return { workspaces: [], truncated: true, timedOut: true };
  return {
    workspaces: (listed?.workspaces ?? []).filter((row) => typeof row?.id === "string" && typeof row.path === "string").map((row) => ({ ...row, name: row.name ?? row.id, branch: row.branch ?? null, hostId: row.hostId ?? null })),
    truncated: Boolean(listed?.truncated),
    ...listed?.statusTruncated ? { statusTruncated: true } : {}
  };
}
async function resolveWorkspace(orca, workspaceId, { fromOrcaEvent = false } = {}) {
  const list = await listWorkspaces(orca);
  const rows = list.workspaces;
  const at = fromOrcaEvent ? workspaceId.indexOf("::") : -1;
  const row = rows.find((workspace) => workspace.id === workspaceId) ?? (at >= 0 ? rows.find((workspace) => isLocalWorkspace(workspace) && canonicalPath(workspace.path) === canonicalPath(workspaceId.slice(at + 2))) : void 0);
  if (!row) return list.truncated ? { unavailable: "unknown", truncated: true } : { unavailable: "unknown" };
  if (!isLocalWorkspace(row)) return { unavailable: "remote" };
  return { directory: row.path };
}
var UNAVAILABLE = {
  unknown: "This isn't a workspace Orca knows on this computer.",
  remote: "fishbone Progress isn't available for remote workspaces yet."
};
function createServerContext(orca) {
  return {
    handle(contract, handler) {
      orca.panels.handle(contract.name, async (raw) => {
        const parsed = await contract.input.safeParseAsync(raw ?? {});
        if (!parsed.success) throw new RequestError("invalid_params", parsed.error.issues.map((issue2) => `${issue2.path.join(".") || "input"}: ${issue2.message}`).join("; "));
        const input = parsed.data;
        if (typeof input.workspaceId === "string") {
          const workspace = await resolveWorkspace(orca, input.workspaceId);
          if ("unavailable" in workspace) {
            const message = workspace.unavailable === "unknown" && workspace.truncated ? "Orca couldn't confirm this workspace because its workspace list was cut short. Try again." : UNAVAILABLE[workspace.unavailable];
            throw new RequestError("unavailable", message);
          }
          input.workspaceDirectory = workspace.directory;
        }
        const output = await handler(input, {});
        return output === void 0 ? null : JSON.parse(JSON.stringify(output));
      });
    },
    registerSettings(definition) {
      const fields = Object.keys(definition.schema.shape ?? {});
      const prefix = `${definition.id}.`;
      const read = async () => {
        const stored = {};
        for (const field of fields) {
          const value = await orca.settings.get(prefix + field);
          if (value !== void 0) stored[field] = value;
        }
        const revision = JSON.stringify(stored);
        const parsed = definition.schema.safeParse(stored);
        if (!parsed.success) return { status: "invalid", revision, error: parsed.error.message };
        return { status: "ready", revision: JSON.stringify(parsed.data), values: parsed.data };
      };
      return {
        read,
        subscribe(listener) {
          const subscription = orca.settings.onDidChange(({ key }) => {
            if (key.startsWith(prefix)) void read().then(listener);
          });
          return () => subscription.dispose();
        }
      };
    }
  };
}
var hostOffers = (orca, method) => typeof orca.host.has === "function" ? orca.host.has(method) : true;
function createWorkspaceHandlers(orca) {
  const handleWorkspace = async (input) => {
    const { workspaceId } = input ?? {};
    const list = await listWorkspaces(orca, { includeStatus: true });
    const row = list.workspaces.find((workspace) => workspace.id === workspaceId);
    return row ? workspaceSnapshot(row) : null;
  };
  const handleWorkspaceByPath = async (input) => {
    const { path } = input ?? {};
    if (typeof path !== "string" || !path.trim()) return null;
    const list = await listWorkspaces(orca);
    const wanted = canonicalPath(path);
    const row = list.workspaces.find((workspace) => isLocalWorkspace(workspace) && canonicalPath(workspace.path) === wanted);
    return row ? { id: row.id, name: row.name, path: row.path } : null;
  };
  const handleOpenWorkspace = async (input) => {
    const { workspaceId } = input ?? {};
    if (typeof workspaceId !== "string" || !workspaceId) return { opened: false };
    const list = await listWorkspaces(orca).catch(() => null);
    if (!list?.workspaces?.some((workspace) => workspace.id === workspaceId)) return { opened: false };
    await orca.host.call("workspace.open", { workspaceId });
    return { opened: true };
  };
  return { handleWorkspace, handleWorkspaceByPath, handleOpenWorkspace };
}
function createAgentHandlers(orca) {
  const AGENT_SCAN_TTL_MS = 5e3;
  const OPEN_AGENT_SCAN_MS = 1e3;
  const AGENT_SCAN_LIMIT = 64;
  const AGENT_SCAN_CONCURRENCY = 6;
  const AGENT_CALL_TIMEOUT_MS = 2e3;
  const AGENT_SCAN_DEADLINE_MS = 1e4;
  const CAP_LOG_INTERVAL_MS = 6e4;
  let capLog = { key: "", at: 0 };
  const lastSeen = /* @__PURE__ */ new Map();
  let scan = null;
  let scanInFlight = null;
  const historyCache = /* @__PURE__ */ new Map();
  const historyTitles = async (workspaceId) => {
    if (!workspaceId) return /* @__PURE__ */ new Map();
    const cached2 = historyCache.get(workspaceId);
    if (cached2 && Date.now() - cached2.at < AGENT_SCAN_TTL_MS) return cached2.past;
    const history = answered(
      await answerInTime(
        orca.host.call("agent.listSessions", { workspaceId, limit: 200 })
      )
    );
    const past = new Map((history?.sessions ?? []).map((session) => [session.sessionId, session.title]));
    historyCache.set(workspaceId, { at: Date.now(), past });
    return past;
  };
  const TIMED_OUT = Symbol("timed out");
  const answerInTime = async (call) => {
    let timer;
    const late = new Promise((resolve8) => {
      timer = setTimeout(() => resolve8(TIMED_OUT), AGENT_CALL_TIMEOUT_MS);
    });
    try {
      return await Promise.race([call, late]);
    } catch {
      return TIMED_OUT;
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
  const answered = (result) => result === TIMED_OUT ? null : result;
  const listAgents = async (workspaceId) => {
    try {
      const live = answered(await answerInTime(orca.host.call("agents.list", { workspaceId })));
      return live === null ? null : live?.agents ?? [];
    } catch {
      return null;
    }
  };
  const runScan = async () => {
    const at = Date.now();
    const deadline = at + AGENT_SCAN_DEADLINE_MS;
    const payload = await listWorkspaces(orca, { includeStatus: true }).catch(() => null);
    const list = payload && !payload.timedOut ? payload : null;
    const rows = list ? list.workspaces.filter(isLocalWorkspace) : [];
    const busy = (row) => row.status?.state === "working" || row.status?.state === "permission" ? 0 : 1;
    const ordered = rows.map((row, index) => ({ row, index })).sort((a, b) => busy(a.row) - busy(b.row) || a.index - b.index).map(({ row }) => row);
    const scanned = ordered.slice(0, AGENT_SCAN_LIMIT);
    if (list?.truncated || scanned.length < ordered.length) {
      const key = `${scanned.length}/${ordered.length}${list?.truncated ? " truncated" : ""}`;
      if (key !== capLog.key || Date.now() - capLog.at >= CAP_LOG_INTERVAL_MS) {
        capLog = { key, at: Date.now() };
        orca.log(
          `fishbone Progress: ${scanned.length} of ${ordered.length} workspaces on this computer were searched for agents${list?.truncated ? " (Orca's workspace list was truncated)" : ""}; an owner in the rest can't be placed.`
        );
      }
    }
    const answers = [];
    let next = 0;
    const readNext = async () => {
      while (next < scanned.length && Date.now() < deadline) {
        const row = scanned[next++];
        answers.push({ row, agents: await listAgents(row.id) });
      }
    };
    await Promise.all(Array.from({ length: Math.min(AGENT_SCAN_CONCURRENCY, scanned.length) }, readNext));
    const live = /* @__PURE__ */ new Map();
    const every = [];
    const listed = /* @__PURE__ */ new Set();
    for (const answer of answers) {
      if (!answer.agents) continue;
      listed.add(answer.row.id);
      const place = { id: answer.row.id, name: answer.row.name, path: answer.row.path };
      for (const agent of answer.agents) {
        const row = { agent, place };
        every.push(row);
        if (agent.sessionId) live.set(agent.sessionId, row);
      }
    }
    return { at, live, every, listed, known: list && !list.truncated ? new Set(rows.map((row) => row.id)) : null, paths: new Map(rows.map((row) => [row.id, row.path])) };
  };
  const currentScan = async (maxAgeMs = AGENT_SCAN_TTL_MS) => {
    if (scan && Date.now() - scan.at < maxAgeMs) return scan;
    if (!scanInFlight) {
      scanInFlight = runScan().then((result) => {
        scan = result;
        return result;
      }).finally(() => {
        scanInFlight = null;
      });
    }
    return scanInFlight;
  };
  const freshAgent = (snapshot, agentId) => snapshot.live.get(agentId) ?? null;
  const liveAgent = (snapshot, agentId) => {
    const found = snapshot.live.get(agentId);
    if (found) {
      lastSeen.set(agentId, found);
      return found;
    }
    const previous = lastSeen.get(agentId);
    if (!previous) return null;
    if (snapshot.known === null) return previous;
    if (snapshot.listed.has(previous.place.id) || !snapshot.known.has(previous.place.id)) {
      lastSeen.delete(agentId);
      return null;
    }
    return previous;
  };
  const sameKind = (kind, wanted) => (kind ?? "").trim().toLowerCase() === wanted.trim().toLowerCase();
  const claimedWorkspace = (snapshot, workspaceId) => {
    if (snapshot.paths.has(workspaceId)) return workspaceId;
    const at = workspaceId.indexOf("::");
    if (at < 0) return null;
    const wanted = canonicalPath(workspaceId.slice(at + 2));
    for (const [id, listed] of snapshot.paths) if (canonicalPath(listed) === wanted) return id;
    return null;
  };
  const AMBIGUOUS = { ambiguous: true };
  const placedAgent = (snapshot, agentId, workspaceId, kind) => {
    const previous = lastSeen.get(agentId);
    const workspace = claimedWorkspace(snapshot, workspaceId);
    if (workspace) {
      const candidates = [...snapshot.live.values()].filter((row) => row.place.id === workspace && sameKind(row.agent.agent, kind));
      if (candidates.length === 1) {
        lastSeen.set(agentId, candidates[0]);
        return { row: candidates[0] };
      }
      if (snapshot.listed.has(workspace)) {
        lastSeen.delete(agentId);
        return candidates.length > 1 ? { ambiguous: true } : null;
      }
      return previous ? { row: previous } : { ambiguous: true };
    }
    if (snapshot.known === null) return previous ? { row: previous } : { ambiguous: true };
    if (previous) lastSeen.delete(agentId);
    return null;
  };
  const handleAgent = async (input) => {
    const { agentId, workspaceId, agentKind, nativeAgentId, terminalId } = input ?? {};
    if (!agentId && !terminalId) return null;
    const snapshot = await currentScan();
    const claimed = workspaceId ? claimedWorkspace(snapshot, workspaceId) ?? workspaceId : null;
    const titled = async (agent, workspace) => {
      if (agent.title) return agent;
      const past = await historyTitles(workspace);
      return { ...agent, title: (agent.sessionId ? past.get(agent.sessionId) : void 0) ?? (nativeAgentId ? past.get(nativeAgentId) : void 0) ?? agent.title };
    };
    const archived = async () => {
      const past = await historyTitles(claimed);
      const title = (nativeAgentId ? past.get(nativeAgentId) : void 0) ?? (agentId ? past.get(agentId) : void 0);
      return title ? { ...agentSnapshot({ title, state: null }), terminalId: null } : null;
    };
    if (nativeAgentId) {
      const found2 = liveAgent(snapshot, nativeAgentId);
      return found2 ? { ...agentSnapshot(await titled(found2.agent, found2.place.id)), terminalId: found2.agent.terminalId, workspace: found2.place } : archived();
    }
    if (terminalId) {
      const rows = snapshot.every.filter((row) => row.agent.terminalId === terminalId && (!agentKind || sameKind(row.agent.agent, agentKind)));
      if (rows.length === 1) return { ...agentSnapshot(await titled(rows[0].agent, rows[0].place.id)), terminalId, workspace: rows[0].place };
      const everywhereRead = snapshot.known !== null && snapshot.known.size > 0 && [...snapshot.known].every((id) => snapshot.listed.has(id));
      return rows.length === 0 && everywhereRead ? null : AMBIGUOUS;
    }
    if (!agentId) return null;
    if (workspaceId && agentKind) {
      const placed = placedAgent(snapshot, agentId, workspaceId, agentKind);
      if (placed && "row" in placed) return { ...agentSnapshot(await titled(placed.row.agent, placed.row.place.id)), terminalId: placed.row.agent.terminalId, workspace: placed.row.place };
      return placed ? AMBIGUOUS : archived();
    }
    const found = liveAgent(snapshot, agentId);
    return found ? { ...agentSnapshot(await titled(found.agent, found.place.id)), terminalId: found.agent.terminalId, workspace: found.place } : archived();
  };
  const handleOpenAgent = async (input) => {
    const { agentId, terminalId, agentKind } = input ?? {};
    if (typeof agentId !== "string" && typeof terminalId !== "string") return { opened: false };
    const snapshot = await currentScan(OPEN_AGENT_SCAN_MS);
    const byTerminal = typeof terminalId === "string" ? snapshot.every.filter((row) => row.agent.terminalId === terminalId && (typeof agentKind !== "string" || !agentKind.trim() || sameKind(row.agent.agent, agentKind))) : [];
    const found = typeof agentId === "string" ? freshAgent(snapshot, agentId) : byTerminal.length === 1 ? byTerminal[0] : null;
    if (!found) return { opened: false };
    if (found.agent.terminalId) {
      if (!hostOffers(orca, "terminal.focus")) return { opened: false };
      await orca.host.call("terminal.focus", { terminalId: found.agent.terminalId });
      return { opened: true };
    }
    if (!hostOffers(orca, "workspace.open")) return { opened: false };
    await orca.host.call("workspace.open", { workspaceId: found.place.id });
    return { opened: true };
  };
  return { handleAgent, handleOpenAgent, currentScan, freshAgent, placedAgent, claimedWorkspace };
}
function createAnswerHandlers(orca, agents) {
  const { currentScan, freshAgent, placedAgent, claimedWorkspace } = agents;
  const delivering = /* @__PURE__ */ new Set();
  const runStore = async (workspaceId) => {
    const workspace = await resolveWorkspace(orca, workspaceId);
    if ("unavailable" in workspace) return null;
    const root = findRoot(workspace.directory);
    return { root, store: findStore(root).directory };
  };
  const answerQuestion = async (workspaceId, questionId) => {
    const place = await runStore(workspaceId);
    if (!place) return null;
    const asked = (await readLatestRun(place.store)).findLast(
      (event) => event.type === "question.ask" && event.id === questionId
    );
    const { dashboard } = await readProgress(place.store);
    const question = [...dashboard.questions.open, ...dashboard.questions.answered].find((candidate) => candidate.id === questionId);
    return { ...place, asked, question };
  };
  const answerTarget = async (workspaceId, questionId) => {
    if (typeof workspaceId !== "string" || !workspaceId || typeof questionId !== "string" || !questionId) return { available: false, reason: "unknown" };
    const found = await answerQuestion(workspaceId, questionId);
    if (!found) return { available: false, reason: "unknown" };
    if (!found.question) return { available: false, reason: "not_open" };
    const asked = found.asked;
    if (!asked || !asked.by && !asked.byTerminalId) return { available: false, reason: "no_session" };
    const by = asked.by ?? asked.byTerminalId ?? "";
    const snapshot = await currentScan();
    const named = Boolean(asked.byNativeAgentId || asked.byTerminalId || asked.byWorkspaceId && asked.byAgentKind);
    let placed;
    let certain = false;
    if (asked.byNativeAgentId) {
      const row = freshAgent(snapshot, asked.byNativeAgentId);
      placed = row ? { row } : null;
      certain = Boolean(row);
    } else if (asked.byTerminalId) {
      const rows = snapshot.every.filter((candidate) => candidate.agent.terminalId === asked.byTerminalId);
      placed = rows.length === 1 ? { row: rows[0] } : null;
      certain = rows.length === 1;
    } else if (asked.byWorkspaceId && asked.byAgentKind) {
      placed = placedAgent(snapshot, by, asked.byWorkspaceId, asked.byAgentKind);
    } else {
      const row = freshAgent(snapshot, by);
      placed = row ? { row } : null;
    }
    if (placed && "ambiguous" in placed) return { available: false, reason: "ambiguous" };
    if (!placed) {
      const workspace = asked.byWorkspaceId ? claimedWorkspace(snapshot, asked.byWorkspaceId) : null;
      const gone = snapshot.known !== null && asked.byWorkspaceId !== void 0 && workspace === null;
      const everywhereRead = snapshot.known !== null && snapshot.known.size > 0 && [...snapshot.known].every((id) => snapshot.listed.has(id));
      const read = asked.byWorkspaceId === void 0 ? everywhereRead : workspace !== null && snapshot.listed.has(workspace);
      const scanned = gone || snapshot.known !== null && read;
      return { available: false, reason: named && scanned ? "asker_gone" : "no_session" };
    }
    const agent = placed.row.agent;
    if (!agent.terminalId) return { available: false, reason: "chat_unsupported" };
    if (!certain) return { available: false, reason: "unconfirmed" };
    if (!hostOffers(orca, "terminal.sendText")) return { available: false, reason: "no_host_route" };
    return { available: true, terminalId: agent.terminalId, title: agent.title, question: found.question, root: found.root, store: found.store };
  };
  const handleAnswerTarget = async (input) => {
    const { workspaceId, questionId } = input ?? {};
    const target = await answerTarget(workspaceId, questionId);
    return target.available ? { available: true, terminalId: target.terminalId, title: target.title } : { available: false, reason: target.reason };
  };
  const handleRecordAnswer = async (input) => {
    const { workspaceId, questionId, option, text: text2, replace } = input ?? {};
    if (typeof workspaceId !== "string" || !workspaceId || typeof questionId !== "string" || !questionId) {
      return { state: "invalid", message: "The panel needs a workspace and a question." };
    }
    const choice = typeof option === "string" && option ? option : typeof text2 === "string" ? text2 : "";
    const place = await runStore(workspaceId);
    if (!place) return { state: "invalid", message: UNAVAILABLE.unknown };
    const { root, store } = place;
    return appendProgress(
      store,
      () => /* @__PURE__ */ new Date(),
      ({ dashboard }) => {
        const question = [...dashboard.questions.open, ...dashboard.questions.answered].find((candidate) => candidate.id === questionId);
        if (!question) return { event: null, result: { state: "invalid", message: `${questionId} isn't open in this run.` } };
        const plan = planAnswer(question, choice, void 0, "panel", { replace: replace === true });
        if (plan.kind === "invalid" || plan.kind === "acknowledge") return { event: null, result: { state: "invalid", message: plan.message } };
        if (plan.kind === "unchanged") return { event: null, result: { state: "unchanged" } };
        if (plan.kind === "conflict") {
          const recorded = question.answer;
          return { event: null, result: { state: "conflict", recorded: { choice: recorded.choice, source: recorded.source ?? "agent" } } };
        }
        return {
          event: { type: "question.answer", id: question.id, choice: plan.choice, words: plan.words, changedCourse: plan.changedCourse, source: "panel" },
          result: { state: "recorded", answer: { choice: plan.choice, source: "panel" } }
        };
      },
      (text3) => saveRunCopy(root, text3)
    );
  };
  const handleRecordReview = async (input) => {
    const parsed = reviewRequest.safeParse(input ?? {});
    if (!parsed.success) {
      return { state: "invalid", message: parsed.error.issues.map((issue2) => `${issue2.path.join(".") || "input"}: ${issue2.message}`).join("; ") };
    }
    const { workspaceId, deliverableId, state, expectAddedAt, comment } = parsed.data;
    const place = await runStore(workspaceId);
    if (!place) return { state: "invalid", message: UNAVAILABLE.unknown };
    const at = /* @__PURE__ */ new Date();
    return appendProgress(
      place.store,
      () => at,
      ({ dashboard }) => {
        const plan = planReview(
          dashboard.deliverables.find((deliverable) => deliverable.id === deliverableId),
          deliverableId,
          state,
          expectAddedAt,
          comment
        );
        if (plan.kind === "invalid") return { event: null, result: { state: "invalid", message: plan.message } };
        return {
          // No `by`: the panel recorded it, so the log says the owner reviewed it.
          event: { type: "deliverable.review", id: deliverableId, state, comment: plan.comment },
          result: { state: "recorded", review: { state, ...plan.comment ? { comment: plan.comment } : {}, at: at.toISOString() } }
        };
      },
      (text2) => saveRunCopy(place.root, text2)
    );
  };
  const handleDeliverAnswer = async (input) => {
    const { workspaceId, questionId } = input ?? {};
    if (typeof workspaceId !== "string" || !workspaceId || typeof questionId !== "string" || !questionId) return { state: "unavailable", reason: "unknown" };
    const key = `${workspaceId}:${questionId}`;
    if (delivering.has(key)) return { state: "in_progress" };
    delivering.add(key);
    try {
      const target = await answerTarget(workspaceId, questionId);
      if (!target.available) return { state: "unavailable", reason: target.reason };
      const answer = target.question.answer;
      if (!answer) return { state: "unavailable", reason: "not_answered" };
      if (answer.source !== "panel") return { state: "unavailable", reason: "not_panel" };
      if (answer.delivery?.state === "accepted") return { state: "already" };
      const askedAt = target.question.askedAt;
      const answeredAt = answer.at;
      const reply = answerReply(target.question, answer.choice);
      let reason = null;
      try {
        const result = await orca.host.call("terminal.sendText", { terminalId: target.terminalId, text: reply, enter: true });
        if (!result?.accepted) reason = "Orca didn't accept the text for the terminal.";
      } catch (error2) {
        const message = messageOf(error2);
        if (/outside the active worktree/i.test(message)) return { state: "unavailable", reason: "outside_focus" };
        reason = message.slice(0, 200);
      }
      const delivery = reason ? { state: "failed", reason } : { state: "accepted" };
      await appendProgress(
        target.store,
        () => /* @__PURE__ */ new Date(),
        ({ dashboard }) => {
          const question = dashboard.questions.answered.find(
            (candidate) => candidate.id === questionId && candidate.askedAt === askedAt && candidate.answer?.at === answeredAt
          );
          return question ? { event: { type: "question.update", id: question.id, delivery }, result: null } : { event: null, result: null };
        },
        (text2) => saveRunCopy(target.root, text2)
      );
      return reason ? { state: "failed", reason } : { state: "accepted" };
    } finally {
      delivering.delete(key);
    }
  };
  return { handleAnswerTarget, handleRecordAnswer, handleRecordReview, handleDeliverAnswer };
}
function createFileHandlers(orca) {
  const focusedWorkspace = async (pinned) => {
    const workspaceId = await focusedWorkspaceId(orca).catch(() => null);
    if (!workspaceId) return null;
    if (typeof pinned === "string" && pinned && pinned !== workspaceId) return null;
    const workspace = await resolveWorkspace(orca, workspaceId);
    if ("unavailable" in workspace) return null;
    return { workspaceId, directory: workspace.directory };
  };
  const insideWithRoots = async (path, pinned, rootsFor, options = {}) => {
    if (typeof path !== "string" || !path) return null;
    const focused = await focusedWorkspace(pinned);
    if (!focused) return null;
    const roots = await rootsFor(focused);
    for (const { root, realRoot, copy } of roots) {
      if (options.verified) {
        const opened = await openVerified(resolve7(root, path), { realRoot });
        if (opened.state === "opened") return { ...opened, copy };
        if (opened.state === "directory") return { state: "directory" };
        if (opened.state === "outside") continue;
        return null;
      }
      const file = await realpath4(resolve7(root, path)).catch(() => null);
      if (!file || !isInside(realRoot, file)) continue;
      const inside = relative3(realRoot, file);
      if (!inside && !options.allowRoot) continue;
      return { state: "lexical", workspaceId: focused.workspaceId, file, inside, copy };
    }
    return null;
  };
  const insideFocused = async (path, pinned) => {
    const found = await insideWithRoots(path, pinned, async (focused) => [
      { root: focused.directory, realRoot: await realpath4(focused.directory), copy: false }
    ]);
    return found?.state === "lexical" ? { workspaceId: found.workspaceId, file: found.file, inside: found.inside } : null;
  };
  const insideFocusedPage = async (path, pinned) => {
    const found = await insideWithRoots(
      path,
      pinned,
      async (focused) => {
        const workspaceReal = await realpath4(focused.directory).catch(() => null);
        if (!workspaceReal) return [];
        const copies = attachmentsFolder(focused.directory)?.real;
        return [
          { root: focused.directory, realRoot: workspaceReal, copy: false },
          ...copies ? [{ root: copies, realRoot: copies, copy: true }] : []
        ];
      },
      { verified: true }
    );
    return found && found.state !== "lexical" ? found : null;
  };
  const attachmentCopy = async (path, pinned) => {
    const found = await insideWithRoots(
      path,
      pinned,
      async (focused) => {
        const copies = attachmentsFolder(focused.directory)?.real;
        return copies ? [{ root: copies, realRoot: copies, copy: true }] : [];
      },
      { allowRoot: true }
    );
    return found?.state === "lexical" ? found.file : null;
  };
  const handleOpenFile = async (input) => {
    const { path, workspaceId, ref, runId, addedAt } = input ?? {};
    if (typeof ref === "string" && ref) {
      const focused = await focusedWorkspace(workspaceId);
      if (!focused) return { opened: false };
      const found = await deliverableFilePath(
        findRoot(focused.directory),
        ref,
        typeof runId === "number" && Number.isInteger(runId) && runId > 0 ? runId : void 0,
        typeof addedAt === "string" && addedAt ? addedAt : void 0
      );
      if (!found) return { opened: false };
      await orca.host.call("editor.open", { path: found.path });
      return { opened: true };
    }
    const target = await insideFocused(path, workspaceId);
    if (target) {
      await orca.host.call("editor.open", { workspaceId: target.workspaceId, path: target.inside });
      return { opened: true };
    }
    const copy = await attachmentCopy(path, workspaceId);
    if (!copy) return { opened: false };
    await orca.host.call("editor.open", { path: copy });
    return { opened: true };
  };
  const handleReadPage = async (input) => {
    const { path, ref, runId, addedAt, workspaceId } = input ?? {};
    let page;
    if (typeof ref === "string" && ref) {
      const focused = await focusedWorkspace(workspaceId);
      if (!focused) return { error: "outside" };
      const run = typeof runId === "number" && Number.isInteger(runId) && runId > 0 ? runId : void 0;
      page = await readDeliverablePage(focused.directory, ref, run, typeof addedAt === "string" && addedAt ? addedAt : void 0);
    } else {
      const opened = await insideFocusedPage(path, workspaceId);
      if (!opened) return { error: "outside" };
      if (opened.state === "directory") return { error: "missing" };
      page = await readVerifiedPage(opened, opened.copy);
    }
    if (page.state !== "ok") {
      if (page.state === "too_large") return { error: page.copy ? "too_large_copy" : "too_large", path: page.path };
      return { error: page.state };
    }
    const reply = { html: page.html, name: page.name, path: page.path };
    if (replyBytes(reply) > MAX_PAGE_BYTES) return { error: page.copy ? "too_large_copy" : "too_large", path: page.path };
    return reply;
  };
  return { handleOpenFile, handleReadPage };
}
function registerOrcaRequests(orca) {
  const workspace = createWorkspaceHandlers(orca);
  const agents = createAgentHandlers(orca);
  const answers = createAnswerHandlers(orca, agents);
  const files = createFileHandlers(orca);
  const registrations = [
    ["adapter.workspace", workspace.handleWorkspace],
    ["adapter.workspace-by-path", workspace.handleWorkspaceByPath],
    ["adapter.open-workspace", workspace.handleOpenWorkspace],
    ["adapter.open-agent", agents.handleOpenAgent],
    ["adapter.answer-target", answers.handleAnswerTarget],
    ["adapter.record-answer", answers.handleRecordAnswer],
    ["adapter.record-review", answers.handleRecordReview],
    ["adapter.deliver-answer", answers.handleDeliverAnswer],
    ["adapter.open-file", files.handleOpenFile],
    ["adapter.read-page", files.handleReadPage],
    ["adapter.agent", agents.handleAgent]
  ];
  for (const [name, handler] of registrations) orca.panels.handle(name, handler);
}

// server/dashboard.ts
import { createHash as createHash3 } from "node:crypto";
import { readFile as readFile7, stat as stat6 } from "node:fs/promises";
import { join as join13 } from "node:path";
var versions = /* @__PURE__ */ new WeakMap();
async function handleMarkPanelOpened(input, _context) {
  await markPanelOpened((await findStore(findRoot(input.workspaceDirectory))).directory);
  return {};
}
async function handleGetDashboard(input, _context) {
  const root = findRoot(input.workspaceDirectory);
  const store = await findStore(root);
  const result = await readProgress(store.directory);
  const file = join13(store.shown, PROGRESS_FILE_NAME);
  const savedTo = await historyFolder(root);
  const inRepo = await inGitRepo(root);
  const lastSave = savedTo ? await lastSaveStatus(root) : null;
  const key = JSON.stringify([result.panelOpened, file, savedTo, inRepo, lastSave]);
  let cached2 = versions.get(result.dashboard);
  if (!cached2 || cached2.key !== key) {
    cached2 = {
      key,
      version: createHash3("sha1").update(JSON.stringify(result) + key).digest("base64url")
    };
    versions.set(result.dashboard, cached2);
  }
  const { version: version2 } = cached2;
  if (input.since === version2) return { unchanged: true, version: version2 };
  const { dashboard, trimmed } = fitDashboard(
    result.dashboard,
    (candidate, marks) => replyBytes({ ...result, dashboard: candidate, file, savedTo, inRepo, lastSave, root, version: version2, ...hasTrim(marks) ? { trimmed: marks } : {} }) <= RUN_REPLY_BYTES,
    result.dashboard.activity.length
  );
  return boundReply({
    ...result,
    dashboard,
    file,
    savedTo,
    inRepo,
    lastSave,
    root,
    version: version2,
    ...hasTrim(trimmed) ? { trimmed } : {}
  });
}
async function handleListRuns(input, _context) {
  return readRuns((await findStore(findRoot(input.workspaceDirectory))).directory);
}
async function handleGetRun(input, _context) {
  const root = findRoot(input.workspaceDirectory);
  const found = await readRun((await findStore(root)).directory, input.runId);
  if (!found) throw new Error("That run isn't in this worktree's progress file any more.");
  const files = await runFileStates(root, input.runId, found.dashboard.deliverables);
  const activityTotal = found.dashboard.activity.length;
  const { dashboard, trimmed } = fitDashboard(
    found.dashboard,
    (candidate, marks) => replyBytes({ run: found.summary, dashboard: candidate, files, activityTotal, ...marks.history ? { trimmed: { history: marks.history } } : {} }) <= RUN_REPLY_BYTES,
    RUN_ACTIVITY_LIMIT
  );
  return boundReply({
    run: found.summary,
    dashboard,
    files,
    activityTotal,
    ...trimmed.history ? { trimmed: { history: trimmed.history } } : {}
  });
}
var hasTrim = (marks) => Boolean(marks.activity || marks.history || marks.text || marks.items);
function fitDashboard(dashboard, fits, activityLimitStart) {
  const activityTotal = dashboard.activity.length;
  const historyTotal = dashboard.tickets.reduce((sum, ticket) => sum + ticket.history.length, 0);
  const longestHistory = dashboard.tickets.reduce((longest, ticket) => Math.max(longest, ticket.history.length), 0);
  let activityLimit = Math.min(activityLimitStart, activityTotal);
  let historyLimit = longestHistory;
  const marksFor = (candidate) => {
    const shownHistory = candidate.tickets.reduce((sum, ticket) => sum + ticket.history.length, 0);
    return {
      ...activityLimit < activityTotal ? { activity: { shown: candidate.activity.length, total: activityTotal } } : {},
      ...shownHistory < historyTotal ? { history: { shown: shownHistory, total: historyTotal } } : {}
    };
  };
  for (; ; ) {
    let candidate = activityLimit >= activityTotal ? dashboard : { ...dashboard, activity: dashboard.activity.slice(0, activityLimit) };
    if (historyLimit < longestHistory) candidate = { ...candidate, tickets: trimHistories(candidate.tickets, historyLimit) };
    const trimmed = marksFor(candidate);
    if (fits(candidate, trimmed)) return { dashboard: candidate, trimmed };
    if (activityLimit > 0) activityLimit = Math.floor(activityLimit / 2);
    else if (historyLimit > 1) historyLimit = Math.max(1, Math.floor(historyLimit / 2));
    else return { dashboard: candidate, trimmed: marksFor(candidate) };
  }
}
var REPLY_TEXT_CHARS = 2e3;
var NARROW_TEXT_CHARS = 200;
function boundReply(reply) {
  for (const [textChars, itemCap] of [
    [REPLY_TEXT_CHARS, Infinity],
    [REPLY_TEXT_CHARS, 50],
    [NARROW_TEXT_CHARS, 20],
    [NARROW_TEXT_CHARS, 5]
  ]) {
    const capped2 = capEverything(reply, textChars, itemCap);
    if (!capped2.text && !capped2.items) {
      if (replyBytes(reply) <= RUN_REPLY_BYTES) return reply;
      continue;
    }
    const base3 = capped2.value;
    const marks = {
      ...base3.trimmed ?? {},
      ...capped2.text ? { text: true } : {},
      ...capped2.items ? { items: true } : {}
    };
    if (capped2.items) {
      const shown2 = base3.dashboard;
      if (marks.history && shown2) {
        const history = shown2.tickets.reduce((sum, ticket) => sum + ticket.history.length, 0);
        marks.history = { shown: history, total: marks.history.total };
      }
      if (marks.activity && shown2) marks.activity = { shown: shown2.activity.length, total: marks.activity.total };
    }
    const bounded = { ...base3, trimmed: marks };
    if (replyBytes(bounded) <= RUN_REPLY_BYTES) return bounded;
  }
  const capped = capEverything(reply, NARROW_TEXT_CHARS, 5);
  const base2 = capped.value;
  return { ...base2, trimmed: { ...base2.trimmed ?? {}, ...capped.text ? { text: true } : {}, ...capped.items ? { items: true } : {} } };
}
function capEverything(value, textChars, itemCap) {
  const cut = { text: false, items: false };
  const walk = (item) => {
    if (typeof item === "string") {
      if (item.length <= textChars) return item;
      cut.text = true;
      return `${item.slice(0, textChars)}\u2026`;
    }
    if (Array.isArray(item)) {
      const shown2 = itemCap === Infinity || item.length <= itemCap ? item : item.slice(0, itemCap);
      const mapped = shown2.map(walk);
      const changedLength = shown2.length !== item.length;
      if (changedLength) cut.items = true;
      return mapped.some((entry, index) => entry !== shown2[index]) || changedLength ? mapped : item;
    }
    if (item && typeof item === "object") {
      const entries = Object.entries(item);
      let changed = false;
      const next = {};
      for (const [key, entry] of entries) {
        const walked2 = walk(entry);
        if (walked2 !== entry) changed = true;
        next[key] = walked2;
      }
      return changed ? next : item;
    }
    return item;
  };
  const walked = walk(value);
  return { value: walked, text: cut.text, items: cut.items };
}
function trimHistories(tickets, limit) {
  return tickets.map((ticket) => ticket.history.length > limit ? { ...ticket, history: ticket.history.slice(-limit) } : ticket);
}
async function runFileStates(root, runId, deliverables) {
  const states = [];
  for (const deliverable of deliverables) {
    if (!deliverable.path) {
      states.push({ id: deliverable.id, state: "url" });
      continue;
    }
    const found = resolveRecordedFile(root, deliverable.path, { runId, deliverableId: deliverable.id });
    if (found.state !== "present") {
      states.push({ id: deliverable.id, state: found.state });
      continue;
    }
    const info = await stat6(found.real).catch(() => null);
    if (!info) {
      states.push({ id: deliverable.id, state: "missing" });
      continue;
    }
    states.push({ id: deliverable.id, state: "present", ...info.isDirectory() ? { folder: true } : {} });
  }
  return states;
}
async function handleGetAttention(input, _context) {
  const { configured, dashboard, panelOpened } = await readProgress((await findStore(findRoot(input.workspaceDirectory))).directory);
  return {
    configured,
    questions: dashboard.questions.open.length,
    stuck: dashboard.stuck.length,
    run: runState(dashboard),
    panelOpened
  };
}
function runState(dashboard) {
  if (!dashboard.run || dashboard.run.finished) return "closed";
  return hasTicketsAndAllSettled(dashboard.tickets) ? "ticketsSettled" : "ticketsLeft";
}
async function handleListFolders(input, _context) {
  return listFolders(findRoot(input.workspaceDirectory), input.folder);
}
async function handleSetHistoryFolder(input, _context) {
  const root = findRoot(input.workspaceDirectory);
  const savedTo = await setHistoryFolder(root, input.folder);
  if (savedTo) {
    const text2 = await readFile7(join13(findStore(root).directory, PROGRESS_FILE_NAME), "utf8").catch(() => null);
    if (text2) await saveRunCopy(root, text2);
  }
  return { savedTo };
}

// server/tool.ts
async function handleToolsStatus() {
  return { state: "unsupported" };
}

// server/whats-new.ts
import { readdir as readdir3, readFile as readFile8 } from "node:fs/promises";
import { homedir as homedir8 } from "node:os";
import { join as join14 } from "node:path";

// shared/whats-new.ts
var NOTE_KINDS = {
  new: { label: "New", tone: "green" },
  improved: { label: "Improved", tone: "violet" },
  fixed: { label: "Fixed", tone: "amber" }
};

// shared/blocks.ts
function spans(text2) {
  const result = [];
  text2.split(/(`[^`]+`)/).forEach((part) => {
    if (!part) return;
    if (/^`[^`]+`$/.test(part)) {
      result.push({ text: part.slice(1, -1), code: true });
      return;
    }
    part.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").split(/((?:\*\*|__).+?(?:\*\*|__))/).forEach((piece) => {
      if (!piece) return;
      const strong = /^(\*\*|__).+\1$/.test(piece);
      const unmarked = (strong ? piece.slice(2, -2) : piece).replace(/(^|[\s(])[*_](\S(?:.*?\S)?)[*_](?=[\s).,;:!?]|$)/g, "$1$2");
      result.push(strong ? { text: unmarked, strong } : { text: unmarked });
    });
  });
  return result;
}

// server/whats-new.ts
var seenSchema = object({ seen: string2().regex(/^\d+\.\d+\.\d+$/) });
var packageSchema = object({ version: string2() });
var WHATS_NEW_NAME = "whats-new.json";
function whatsNewPath(home = homedir8()) {
  return join14(stateRoot(home), WHATS_NEW_NAME);
}
function changelog(readme) {
  const releases = [];
  let inChangelog = false;
  let current = null;
  for (const line of readme.replace(/\r\n?/g, "\n").split("\n")) {
    if (/^##\s/.test(line)) {
      inChangelog = line.trim() === "## Changelog";
      current = null;
      continue;
    }
    if (!inChangelog) continue;
    if (/^###\s/.test(line)) {
      const version2 = /^###\s+(\d+\.\d+\.\d+)\s*$/.exec(line)?.[1];
      current = null;
      if (version2) releases.push({ version: version2, bullets: current = [] });
    } else if (current && /^[-*]\s/.test(line)) current.push(line.slice(2).trim());
    else if (current?.length && /^\s+\S/.test(line) && !/^\s+([-*+]|\d+[.)])\s/.test(line)) {
      current[current.length - 1] += ` ${line.trim()}`;
    }
  }
  return releases.filter((release3) => release3.bullets.length).map(({ version: version2, bullets }) => ({ version: version2, notes: bullets.map(noteFromBullet) })).toSorted((a, b) => compareVersions(b.version, a.version));
}
function compareVersions(a, b) {
  const [x, y] = [a, b].map((version2) => version2.split(".").map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}
function noteFromBullet(bullet) {
  const tag = /^\[([a-z]+)\]\s*(.*)$/i.exec(bullet);
  const kind = tag ? noteKind(tag[1]) : void 0;
  const rest = kind ? tag[2] : bullet;
  const text2 = rest.split(/(`[^`]+`)/).map((part, index) => index % 2 ? part : curly(part)).join("");
  const lead = /^\*\*([^*]+?[.!?])\*\*\s*(.*)$/.exec(text2);
  return { ...kind && { kind }, ...lead ? { title: plain(lead[1]), body: lead[2] } : { body: text2 } };
}
function noteKind(tag) {
  const key = tag.toLowerCase();
  return Object.hasOwn(NOTE_KINDS, key) ? key : void 0;
}
function curly(text2) {
  return text2.replace(/(^|[\s([{])"/g, "$1\u201C").replace(/"/g, "\u201D").replace(/(^|[\s([{])'/g, "$1\u2018").replace(/'/g, "\u2019");
}
function plain(markdown) {
  return spans(markdown).map((span) => span.text).join("");
}
function headline2(note) {
  if (note.title) return note.title;
  const body = plain(note.body);
  return /^.*?[.!?](?=\s|$)/.exec(body)?.[0] ?? body;
}
async function readSeen(home) {
  return (await readJsonState(whatsNewPath(home), seenSchema, null))?.seen ?? null;
}
async function markWhatsNewSeen(version2, home = homedir8()) {
  await writeJsonState(stateRoot(home), WHATS_NEW_NAME, { seen: version2 });
}
async function usedBefore(home) {
  const entries = await readdir3(stateRoot(home), { withFileTypes: true }).catch(() => []);
  return entries.some((entry) => entry.isDirectory() && /-[0-9a-f]{8}$/.test(entry.name));
}
async function whatsNew({ version: version2, readme }, home = homedir8()) {
  const seen = await readSeen(home);
  if (seen === version2) return null;
  if (seen === null && !await usedBefore(home)) {
    await markWhatsNewSeen(version2, home);
    return null;
  }
  const releases = (readme === null ? [] : changelog(readme)).filter(
    (release3) => seen === null ? release3.version === version2 : compareVersions(release3.version, seen) > 0 && compareVersions(release3.version, version2) <= 0
  );
  if (!releases.length) return null;
  const notes = releases.flatMap((release3) => release3.notes);
  return { version: version2, headline: headline2(notes.find((note) => note.kind === "new") ?? notes[0]), releases };
}
var release2 = null;
async function readRelease(directory) {
  return {
    version: packageSchema.parse(JSON.parse(await readFile8(join14(directory, "package.json"), "utf8"))).version,
    readme: await readFile8(join14(directory, "README.md"), "utf8").catch(() => null)
  };
}
function currentRelease() {
  release2 ??= findPluginDirectory().then(readRelease);
  release2.catch(() => {
    release2 = null;
  });
  return release2;
}
async function handleGetWhatsNew() {
  return whatsNew(await currentRelease());
}
async function handleDismissWhatsNew(input) {
  await markWhatsNewSeen(input.version);
  return {};
}

// shared/settings.ts
var questionSettings = defineSettings({
  id: "questions",
  scope: "host",
  version: 1,
  schema: object({ mode: _enum(QUESTION_MODES).default(DEFAULT_QUESTION_MODE) })
});
var notificationsSettings = defineSettings({
  id: "notifications",
  scope: "host",
  version: 1,
  schema: object({ questions: boolean2().default(true) })
});
var WORKING_INDICATORS = ["spinner", "sparkle", "braille", "pulse", "dots", "bars", "orbit", "pie"];
var DEFAULT_WORKING_INDICATOR = "spinner";
var workingIndicatorSettings = defineSettings({
  id: "display",
  scope: "host",
  version: 1,
  // #276: a stored value this build does not offer (`agent`, or anything else) reads as the
  // default instead of making the whole section invalid, so the dropdown still works.
  schema: object({ workingIndicator: _enum(WORKING_INDICATORS).catch(DEFAULT_WORKING_INDICATOR) })
});

// index.server.ts
function contribute(server) {
  server.handle(getDashboard, handleGetDashboard);
  server.handle(getAttention, handleGetAttention);
  server.handle(markPanelOpened2, handleMarkPanelOpened);
  server.handle(getLauncherStatus, handleLauncherStatus);
  server.handle(installLauncher2, handleInstallLauncher);
  server.handle(openDeliverable2, handleOpenDeliverable);
  server.handle(canOpenOnHost, handleCanOpenOnHost);
  server.handle(previewDeliverable2, handlePreviewDeliverable);
  server.handle(readDeliverablePiece2, handleReadDeliverablePiece);
  server.handle(getSkillStatus, handleSkillStatus);
  server.handle(installSkill2, handleInstallSkill);
  server.handle(removeSetup2, handleRemoveSetup);
  server.handle(readSkill2, handleReadSkill);
  server.handle(listFolders2, handleListFolders);
  server.handle(setHistoryFolder2, handleSetHistoryFolder);
  server.handle(listRuns, handleListRuns);
  server.handle(getRun, handleGetRun);
  server.handle(getToolsStatus, handleToolsStatus);
  server.handle(getWhatsNew, handleGetWhatsNew);
  server.handle(dismissWhatsNew, handleDismissWhatsNew);
  void handleGetWhatsNew().catch(() => {
  });
  void repairSkill();
  const mirror = mirrorQuestionMode(server.registerSettings(questionSettings));
  return mirror.stop;
}

// src/open-panel.ts
var runCli2 = async (command, args) => {
  const { code, stdout } = await runProgramResult(command, args, { timeout: 1e4 });
  if (code !== 0) throw new Error(`${command} did not open the panel (exit ${code}).`);
  return stdout;
};
function pluginKey(root) {
  return PLUGIN_HASH_PATH_RE.exec(root)?.[1]?.split(/[\\/]/).at(-1) ?? `local.${PLUGIN_ID}`;
}
function cliCandidates(platform, env = process.env) {
  const own2 = env.ORCA_CLI_COMMAND ? [env.ORCA_CLI_COMMAND] : [];
  if (platform === "win32") return [...own2, "orca", ...env.LOCALAPPDATA ? [`${env.LOCALAPPDATA}\\Programs\\Orca\\resources\\bin\\orca.cmd`] : []];
  return [...own2, "orca", ...platform === "darwin" ? ["/Applications/Orca.app/Contents/Resources/bin/orca"] : []];
}
async function openPanel(root, run = runCli2, platform = process.platform, env = process.env) {
  const args = ["plugin", "open", pluginKey(root), "--panel", PLUGIN_ID, "--json"];
  const commands2 = cliCandidates(platform, env);
  for (const command of commands2) {
    try {
      await run(command, args);
      return "Opened fishbone Progress.";
    } catch {
    }
  }
  return "Couldn't reach Orca's command line. Open fishbone Progress from the sidebar instead.";
}

// client/locales/en.ts
var messages = {
  status: {
    not_started: "Not started",
    working: "Working",
    blocked: "Blocked",
    done: "Done",
    skipped: "Skipped"
  },
  questionModes: {
    stop: {
      label: "Stop",
      hint: "Agents stop all work when they ask, until you answer."
    },
    "work-around": {
      label: "Work around",
      hint: "Agents hold what your answer affects and keep working on the rest."
    },
    "keep-building": {
      label: "Keep building",
      hint: "Agents build their recommended option while you decide, except big questions, which wait."
    }
  },
  // #103: the working indicator styles, one name each in the Settings dropdown.
  workingIndicators: {
    spinner: "Spinner",
    sparkle: "Sparkle",
    braille: "Braille",
    pulse: "Pulse",
    dots: "Dots",
    bars: "Bars",
    orbit: "Orbit",
    pie: "Pie"
  },
  noteKinds: {
    new: "New",
    improved: "Improved",
    fixed: "Fixed"
  },
  loading: "Loading\u2026",
  loadingProgress: "Loading progress",
  productName: "fishbone Progress",
  readProgressHint: "Check that Orca is still running this plugin. It tries again every few seconds, or try again now.",
  noWorkspaceTitle: "No workspace open",
  noWorkspaceBody: "Open a workspace to see its progress.",
  unknownError: "something went wrong",
  noProgress: "No progress recorded yet",
  emptyIntroLead: "Copy the starter prompt into an agent working in this worktree; its progress shows up here as soon as the run starts.",
  finished: "Finished",
  lastUpdated: "Updated",
  activity: "Activity",
  answered: "Answered",
  deliverables: "Deliverables",
  noActivity: "No activity yet.",
  noDeliverables: "No deliverables yet.",
  // #53: the owner's review of what the agent produced.
  reviewReady: "Ready to review",
  reviewReviewed: "Reviewed",
  reviewChanges: "Changes requested",
  reviewChange: "Change",
  reviewChangeFor: (title) => `Change the review of ${title}`,
  reviewMarkReviewed: "Mark reviewed",
  reviewRequestChanges: "Request changes",
  reviewRecord: "Record review",
  reviewRecording: "Recording\u2026",
  reviewRecorded: "Review recorded",
  reviewFailure: "Couldn't record the review.",
  reviewFailureWith: (error2) => `Couldn't record the review: ${error2}`,
  reviewAsReviewed: (title) => `Mark ${title} reviewed`,
  reviewAsChanges: (title) => `Mark ${title} as needing changes`,
  reviewComment: (title) => `What should change in ${title}?`,
  reviewCommentPlaceholder: "What should change?",
  cancelReviewComment: (title) => `Cancel the changes request for ${title}`,
  workDoneSpoken: (percent) => `${percent}% of the points done`,
  stuck: "Stuck",
  possiblyStalled: "Possibly stalled",
  paused: "Paused",
  waiting: "Waiting",
  flagged: "Flagged ",
  questions: "Questions",
  copyFailure: "Couldn't copy. Select the text and use Copy.",
  changedCourse: " The agent had already built another option, so work changed course.",
  answerRecorded: "Answer recorded ",
  buildingWith: "Building with ",
  recommended: "Recommended",
  agentStopped: "Agent stopped until you answer",
  waitingForYou: "Waiting for you",
  big: "Big",
  colon: ": ",
  parenthetical: (text2) => ` (${text2})`,
  listSeparator: ", ",
  sentenceBreak: ". ",
  yourAnswer: "Your answer",
  recordAnswer: "Record answer",
  recordingAnswer: "Recording\u2026",
  answerOther: "Or write your own answer",
  answerYourOwn: "Your own answer",
  answerPlaceholder: "A sentence is enough",
  answerTarget: (agent) => `It is saved here and typed into ${agent}'s terminal.`,
  answerSaved: "Saved here.",
  answerSavedToast: (id, choice) => `Saved ${id}: ${choice}`,
  answerNotDelivered: "It isn't in the agent's terminal yet.",
  answerDelivering: "Typing it into the agent's terminal\u2026",
  answerDelivered: "Delivered to the agent's terminal.",
  answerWaitingForAgent: "The agent hasn't recorded it yet.",
  answerAcknowledged: "The agent recorded this answer ",
  answerDeliverFailed: (reason) => `Couldn't type it into the agent's terminal: ${reason}`,
  answerFailure: "Couldn't record the answer. Nothing was saved.",
  // The answer is recorded; only the second step, typing it into the terminal,
  // never came back. Never say nothing was saved (see the #150 review).
  answerDeliveryUnknown: "Orca didn't answer; the answer is saved here",
  answerTargetUnknown: "Couldn't check where the agent runs. The answer is saved here: copy it, or try again in a moment.",
  answerRetry: "Try again",
  answerDeliver: "Type it into the terminal",
  answerChange: "Change answer",
  answerConflict: (id, choice) => `${id} already has ${choice} recorded. Recording another answer would contradict it.`,
  answerReplace: (choice) => `Record ${choice} instead`,
  answerCopyInstead: "Copy it instead.",
  // #54: a native chat can't be typed into by a plugin, so its answer is saved
  // here and copied into the chat by the user.
  answerChatNoSend: "Orca's plugin API can't send text to a chat yet, so copy the answer and send it in the chat.",
  answerCopy: "Copy answer",
  // #164: Orca types only into the workspace that is open, so the panel says what to do.
  answerOpenWorkspace: "Open that agent's workspace in Orca, then press Type it into the terminal again. Copy the answer if you'd rather send it yourself.",
  answerNoTarget: {
    unknown: "This workspace isn't available on this computer.",
    not_open: "This question isn't open in this run.",
    no_session: "fishbone Progress doesn't know which agent asked, so there's no terminal to type it into.",
    asker_gone: "The agent that asked isn't running in this workspace.",
    not_answered: "There's no recorded answer to type yet.",
    not_panel: "The agent recorded this answer itself, so the panel doesn't type it again.",
    // #54 F1: an inference from the row, not a promise in Orca's types, so the
    // line says what Orca lists rather than asserting a fact it cannot prove.
    chat_unsupported: "Orca lists the agent that asked as a native chat: it has no terminal.",
    no_host_route: "This Orca has no way for a plugin to type into a terminal.",
    ambiguous: "Several live agents of the kind that asked are in its workspace, so fishbone Progress can't tell which one asked.",
    unconfirmed: "Can't confirm this is the agent that asked.",
    // #164: Orca refused the text because that terminal is in another workspace.
    outside_focus: "Orca only types into the workspace that's open."
  },
  chooseAnswer: (id, letter) => `Choose ${letter} for ${id}`,
  agent: "the agent",
  asked: "Asked ",
  openProgress: "Open fishbone Progress",
  needsYou: "fishbone Progress needs you",
  nothingNeedsYou: "Nothing needs you right now.",
  questionPosition: (total) => ["Question ", ` of ${total}`],
  previousQuestion: "Previous question",
  nextQuestion: "Next question",
  agentWorking: "Agent working",
  agentIdle: "Agent idle",
  agentUnavailable: "Agent unavailable",
  waitingForPermission: "Waiting for your permission",
  rowAgentUnavailable: "agent unavailable",
  rowWaitingForPermission: "waiting for your permission",
  chatNamed: (title) => `chat ${title}`,
  skippedReason: (reason) => `Skipped: ${reason}`,
  agentNames: { claude: "Claude", codex: "Codex", pi: "Pi", opencode: "OpenCode", other: "Agent" },
  ownerWorkingOn: (agent, title) => `${agent} is working on ${title}`,
  ownerWaitingPermissionOn: (agent, title) => `${agent} is waiting for your permission on ${title}`,
  ownerIdleOn: (agent, title) => `${agent} is idle on ${title}`,
  metaSeparator: " \xB7 ",
  factRunning: "Running",
  factUpdated: "Updated",
  factQuiet: "Quiet",
  factDone: "Done",
  factAgo: (duration3) => `${duration3} ago`,
  stageClock: (stage, clock2, duration3) => `${stage} stage since ${clock2}, ${duration3} so far`,
  workingClock: (clock2, duration3) => `working since ${clock2}, ${duration3} so far`,
  updateClock: (clock2, duration3) => `last progress update ${clock2}, ${duration3} ago`,
  tookTime: (took) => `took ${took}`,
  workedTime: (worked) => `worked ${worked}`,
  leftAbout: (left) => `about ${left} left`,
  workedPoints: (worked, points2) => `Active ${worked}, size ${points2}`,
  tookPoints: (took, points2) => `took ${took}, size ${points2}`,
  pointsCount: (points2) => points2 === 1 ? "1 point" : `${points2} points`,
  sizePoints: (points2) => `size ${points2}`,
  workingIn: (workspace) => `Working in ${workspace}`,
  openWorkspace: "Open workspace",
  workspaceGone: "Not open in Orca",
  openSource: (label) => `Open ${label}`,
  openIssueOnGitHub: (number3) => `Open issue #${number3} on GitHub`,
  openPullOnGitHub: (number3) => `Open pull request #${number3} on GitHub`,
  openChat: "Open chat",
  factStarted: "Started",
  factSize: "Size",
  factTook: "Took",
  factWorked: "Worked",
  factLeft: "Left",
  issueButton: (number3) => `Issue #${number3}`,
  noteMore: "More",
  noteLess: "Less",
  pullButton: (number3) => `PR #${number3}`,
  claimedBy: (chat) => `claimed by ${chat}`,
  byTime: "  by time",
  added: "Added",
  resetStatus: "Back to not started",
  copyPathDone: "Copied path",
  copyPathFailure: "Couldn't copy. Select the path and use Copy.",
  openFailure: "Couldn't open it",
  openRefused: "fishbone Progress opens only images, video, audio, PDFs and text files",
  linkFailure: "Couldn't open this link.",
  showFewer: "Show fewer",
  seeWhatsNew: "See what\u2019s new",
  dismissWhatsNew: "Dismiss what's new",
  whatsNewAll: "What\u2019s new in fishbone Progress",
  gotIt: "Got it",
  loadingPreview: "Loading preview",
  truncatedText: "Showing the first 256 KB.",
  openRest: " Press Open to see the rest in its default app.",
  open: "Open",
  openDefault: "Open in its default app",
  openInOrca: "Open in Orca",
  back: "Back",
  previousFile: "Previous file",
  nextFile: "Next file",
  fullScreen: "Full screen",
  exitFullScreen: "Exit full screen",
  fitToWidth: "Fit to width",
  fitToScreen: "Fit to screen",
  fileChanged: "the file changed while it was loading. Try again.",
  refresh: "Refresh",
  refreshPreview: "Read the file again",
  localHistory: "Run history stays on this computer.",
  historyStopped: "Runs will stay on this computer. Files already saved stay in the repo.",
  historyFailure: "Couldn't change where runs are saved.",
  saving: "Saving\u2026",
  stopSaving: "Stop saving",
  stopping: "Stopping\u2026",
  saveToRepo: "Save to repo\u2026",
  historyFolderTitle: "Save run history to a folder",
  historyFolderHint: "Each run becomes its own file in this folder, in every worktree of this repo. Commit them like any other file.",
  repoTop: "Top of the repo",
  loadingFolders: "Loading folders",
  noFolders: "No folders in here.",
  listFoldersFailure: "Couldn't list the folders.",
  newFolder: "New folder",
  newFolderName: "New folder name",
  useNewFolder: "Use new folder",
  pickFolderHint: "Open a folder to use it, or make a new one.",
  cancel: "Cancel",
  useFolder: "Use folder",
  installCommand: "Install command",
  updateCommand: "Update command",
  installCommandFailure: "Couldn't install the command.",
  installSkill: "Install skill",
  updateSkill: "Update skill",
  skillForeign: "Something else already exists at every fishbone-progress skill path, so the plugin won't install the skill.",
  skillInstalled: "Installed the fishbone-progress skill. New agent sessions will use it.",
  installSkillFailure: "Couldn't install the skill.",
  removeSetup: "Remove command and skill",
  removeSetupHint: "Deletes only what this plugin wrote: the command in ~/.local/bin and the skill in your agent folders. The plugin itself is removed in Orca.",
  remove: "Remove",
  removing: "Removing\u2026",
  removeSetupFailure: "Couldn't remove the command and skill.",
  setupRemoved: (count) => `Removed ${count === 1 ? "1 file" : `${count} files`} this plugin wrote.`,
  setupNothingRemoved: "Nothing to remove: neither the command nor the skill was written by fishbone Progress.",
  agentSkill: "Agent Skills",
  skillName: "fishbone-progress skill",
  viewSkill: "View skill",
  installing: "Installing\u2026",
  loadingSettings: "Loading settings\u2026",
  reload: "Reload",
  reset: "Reset",
  questionMode: "When an agent asks you a question",
  // Compact Settings: the one line about saving, and the questions group's purpose.
  savesOnTheirOwn: "Changes save on their own",
  questionsHint: "What agents do while a question waits, and how you hear about it.",
  display: "Display",
  workingIndicator: "Working indicator",
  readProgressError: (error2) => `Couldn't read progress: ${error2}`,
  savedOutside: ["Progress is saved outside the repo, in ", ", so git never sees it."],
  staleWarning: (duration3) => `Possibly stale. No update for ${duration3}. The work may have stopped, so working items show a warning until the next update.`,
  itemHeading: (label) => `${label}s`,
  noItems: (label) => `No ${label.toLowerCase()}s yet.`,
  skippedLines: (count, file) => `Skipped ${count} ${count === 1 ? "line" : "lines"} in ${file}: `,
  issueLine: (line, reason) => `line ${line} (${reason})`,
  issueList: (items, more) => `${items.join(", ")}${more ? `, and ${more} more` : ""}.`,
  blockedSince: (note, narrow) => `Blocked${note ? `: ${note}` : ""}${narrow ? ", " : ". Since "}`,
  doneCount: (count) => `${count} done`,
  skippedCount: (count) => `${count} skipped`,
  toggleFinished: (shown2, label) => `${shown2 ? "Hide" : "Show"} ${label}`,
  tookFor: (duration3) => `took ${duration3}`,
  details: (id) => `${id} details`,
  waitsFor: (title) => `Waits for ${title}`,
  hasDeliverables: (count) => count === 1 ? "Has a deliverable" : `Has ${count} deliverables`,
  questionCount: (count) => `${count} ${count === 1 ? "question" : "questions"}`,
  shortQuestions: (count) => `${count}Q`,
  stuckCount: (count) => `${count} stuck`,
  // #49: the status bar's counts for waits outside the focused workspace.
  permissionCount: (count) => `${count} waiting for permission`,
  elsewhereCount: (count) => `${count} elsewhere`,
  readFailedCount: (count) => `${count} read failed`,
  // #49: the Needs you view across local workspaces.
  needsYouHeading: "Needs you",
  // #55: what the stacked section covers. It lists the *other* local
  // workspaces; the focused one's own questions are shown in its dashboard.
  needsYouScope: "Other local workspaces on this computer",
  needsYouChecking: "Checking your other local workspaces\u2026",
  needsYouUnavailable: "Couldn't check what needs you in other workspaces.",
  needsYouReadError: "Couldn't read this workspace's progress.",
  needsYouTruncated: "Some workspaces weren't checked",
  needsYouPermission: "Waiting for your permission",
  needsYouRemote: (count) => `${count} remote ${count === 1 ? "workspace is" : "workspaces are"} not supported yet`,
  needsYouOpen: (workspace) => `Open ${workspace}`,
  workContinuing: "work continuing",
  workStopped: "work stopped",
  waitingCount: (count) => `${count} waiting`,
  headlineDone: (done, total, label) => `${done} of ${total} ${label.toLowerCase()}${total === 1 ? "" : "s"} done`,
  copiedChoice: (id, letter) => `Copied "${id} ${letter}". Paste it to your agent.`,
  copiedQuestion: (id) => `Copied ${id} for your reply`,
  copyQuestion: (id) => `Copy ${id} for your reply`,
  questionChoices: (id) => `${id} choices`,
  raisedBy: (name) => `, raised by ${name}`,
  copyChoice: (id, letter) => `Copy ${id} ${letter}`,
  copyChoiceForAgent: (id, letter) => `Copy ${id} ${letter} for your agent`,
  blockedAside: (note) => ` (blocked${note ? `: ${note}` : ""})`,
  waitingForTicket: (id) => `Waiting for ${id}`,
  tooltipStarted: (clock2) => `Started ${clock2}`,
  tooltipTook: (took) => `Took ${took}`,
  openItem: (title) => `Open ${title}`,
  byTimeHint: (id, label) => `Items marked \u201Cby time\u201D weren't tagged to ${id}; they happened while it was the ${label.toLowerCase()} being worked on.`,
  stageLabel: (stage) => `${stage} stage`,
  opened: (title) => `Opened ${title}`,
  openedCopy: (title) => `Opened a copy of ${title}`,
  copyItemPath: (title) => `Copy the path of ${title}`,
  readError: (error2) => `Couldn't read it here: ${error2}`,
  showOlder: (count) => `Show ${count} older`,
  newVersion: (version2) => `New in ${version2}:`,
  updatedTo: (version2) => `Updated to ${version2}:`,
  whatsNewTitle: (version2) => `What\u2019s new in fishbone Progress ${version2}`,
  loadingPieces: (kind, percent) => `Loading ${kind === "pdf" ? "PDF" : "video"}, ${percent}%`,
  previewError: (error2) => `Couldn't preview it: ${error2}`,
  emptyFolder: (title) => `Nothing in ${title} yet.`,
  firstEntries: (count) => `Showing the first ${count}.`,
  galleryPosition: (index, count) => `${index} of ${count}`,
  historySaved: (path) => `Each run will be saved to ${path}.`,
  historyInRepo: ["Each run is saved to ", " for every worktree of this repo."],
  useNamedFolder: (name) => `Use ${name}`,
  launcherMissing: (path) => `Agents record progress with the fishbone-progress command, which isn't installed yet. Installing adds it at ${path}`,
  launcherOutdated: (path) => `The fishbone-progress command at ${path} is missing or out of date.`,
  launcherForeign: (path) => `Something else already exists at ${path}, so the plugin won't install there. The README shows how to install it elsewhere.`,
  launcherOffPath: (path) => `fishbone-progress is installed, but its folder isn't on the PATH Orca uses, so agents need the full path: ${path}`,
  launcherInstalled: (path) => `Installed fishbone-progress at ${path}`,
  skillSkipped: (paths) => ` Something else is already at ${paths}, so the plugin leaves it alone.`,
  skillMissing: (paths, skipped) => `Agents learn when to record progress from the fishbone-progress skill, which isn't installed yet. Installing adds a link in ${paths}.${skipped}`,
  skillOutdated: (paths, skipped) => `The fishbone-progress skill in ${paths} points to a copy of the plugin Orca no longer runs.${skipped}`,
  questionForYouIn: (workspace) => `Question for you in ${workspace}`,
  skillshareMissing: (source) => `Agents learn when to record progress from the fishbone-progress skill, which isn't installed yet. Installing adds it to skillshare (${source}), which links it for every agent it manages.`,
  skillshareOutdated: (source) => `The fishbone-progress skill in skillshare (${source}) needs an update or its target links need syncing.`,
  skillshareForeign: (source) => `skillshare already has a fishbone-progress skill in ${source} that this plugin didn't install, so the plugin leaves it alone.`,
  // Orca (#57): one setup checklist for the command, the skill source and its sync.
  setup: "Setup",
  setupHealthy: "The fishbone-progress command, the agent skill and its sync are up to date.",
  setupUnreachable: "Couldn't check setup",
  setupUnreadable: (error2) => `Couldn't read setup health: ${error2}`,
  commandRow: "Agent command",
  skillRow: "Agent skill",
  syncRow: "Skill sync",
  skillshareUnsynced: (source, targets) => `The fishbone-progress skill in skillshare (${source}) hasn't reached ${targets} yet. Syncing links it into every agent skillshare manages.`,
  syncSkill: "Sync skill",
  skillSynced: "Synced the fishbone-progress skill to its agent folders.",
  // The empty state's starter prompt and the raw commands/paths behind it.
  starterCopy: "Copy a starter prompt for an agent",
  starterCopied: "Copied the starter prompt. Paste it to your agent.",
  starterCopyFailed: "Couldn't copy the starter prompt. Open Commands and paths and copy the commands instead.",
  starterPrompt: () => `Record this work with the fishbone-progress skill (or the fishbone-progress command). The one workflow is in docs/workflow.md.
- Coordinator: fishbone-progress start "<what you are doing>" opens the run (a plain start refuses while an earlier run is unfinished: continue that run, or pass --replace only if I ask). Size each step with --points 1, 2, 3, 5 or 8 (1 = a few edits; 2 = one or two files with tests; 3 = several files; 5 = large, with review rounds; 8 = too big: split it before you start), and add it with fishbone-progress ticket add "<step>" --points <n> --source <issue URL> --dashboard "<the dashboard's path>" when the step has an issue. Points are relative size, not hours; the dashboard shows the time worked on each ticket. Titles carry no numbering: the panel shows each task as Task NN from its id, so write "Login screen", not "Ticket 03: Login screen". Dispatch each worker with its ticket id and the dashboard path; never claim a ticket yourself, and leave workers' status and stage to them.
- Worker (dispatched with a ticket id and the dashboard path): claim first with fishbone-progress ticket claim <id> --dashboard "<the dashboard's path>" (it also starts it), from your own worktree, never cd. Then fishbone-progress ticket update <id> --stage Build --dashboard "<the dashboard's path>", fishbone-progress ticket update <id> --stage Verify --dashboard "<the dashboard's path>", then fishbone-progress ticket update <id> --status done --dashboard "<the dashboard's path>". Don't set Review yourself: a reviewer's claim sets it while a review is open. Re-size with fishbone-progress ticket update <id> --points <n> --dashboard "<the dashboard's path>" when you learn more. A working ticket with no update for over 30 minutes shows as Quiet.
- Always pass --ticket, and record on the step at least every 10 minutes: fishbone-progress activity add "<what changed>" --ticket <id> --dashboard "<the dashboard's path>" for milestones, and fishbone-progress deliverable add "<title>" <path> --ticket <id> --dashboard "<the dashboard's path>" for anything I can review. After 15 minutes with nothing recorded the panel can show the run as possibly stale. Deliverables and ticker set don't count as updates. When a review sends work back, claim the ticket again with fishbone-progress ticket claim <id> --stage Fixes --dashboard "<the dashboard's path>"; that reopens a done ticket; finish with fishbone-progress ticket update <id> --status done --dashboard "<the dashboard's path>" again.
- Reviewer: fishbone-progress ticket claim <id> --stage Review --dashboard "<the dashboard's path>" when review starts; record findings as activity or a deliverable on the ticket, never rewriting the worker's history; mark it done if the review passes.
- Ask me instead of guessing: fishbone-progress question ask "<title>" "<question>" --option "A=<label> | <what it means>" --recommend <letter> --ticket <id> --dashboard "<the dashboard's path>".
- Finish preconditions: every ticket done or skipped, every question answered and no blocker still flagged (stuck clear). Close it with fishbone-progress finish "<outcome>" --dashboard "<the dashboard's path>".`,
  setupDetails: "Commands and paths",
  // Orca (#57): the panel's Notifications setting, over Orca's notifications.questions.
  notifyQuestions: "Notify me when an agent asks a question",
  notifyQuestionsHint: "A desktop notification for each new question, in every workspace where an agent records progress.",
  switchOn: "On",
  resetTo: (label) => `Go back to ${label}`,
  ago: (duration3) => `${duration3} ago`,
  justNow: "just now",
  lessThanMinute: "<1m",
  zeroMinutes: "0m",
  minutes: (minutes2) => `${minutes2}m`,
  hours: (hours) => `${hours}h`,
  hoursMinutes: (hours, minutes2) => `${hours}h ${minutes2}m`,
  searchItems: (label) => `Search ${label.toLowerCase()}s by title or ID`,
  searchPlaceholder: "Search\u2026",
  allItems: "All",
  clear: "Clear",
  clearFilters: "Clear search and filters",
  noFilteredItems: (query, filter, label) => {
    const items = `${label.toLowerCase()}s`;
    if (query && filter) return `No ${items} match \u201C${query}\u201D in ${filter}.`;
    if (query) return `No ${items} match \u201C${query}\u201D.`;
    if (filter) return `No ${items} ${filter.toLowerCase()} right now.`;
    return `No ${items}.`;
  },
  // Orca (#58): what the last save into the repo's chosen folder actually did.
  historySaveOk: (when) => `Last saved ${when}.`,
  historySaveFailed: (folder) => `The last save failed, so ${folder} may not have this run.`,
  historySaveFailedFolder: (folder) => `The last save failed: ${folder} is a file or a link, so nothing was written.`,
  historySaveFailedWrite: (folder) => `The last save failed: nothing could be written in ${folder}.`,
  historyNotSavedYet: "No run has been saved here yet.",
  retry: "Try again",
  suggestedFolder: (folder) => `Suggested: ${folder}`,
  // Orca (#50): browsing earlier runs.
  browseRuns: "Browse runs",
  // Orca (#52): copying a handoff recap for another agent.
  copyRecap: "Copy recap",
  progressMenu: "fishbone Progress menu",
  settingsItem: "Settings",
  gearRecapHint: "Paste a handoff recap of this run into another agent",
  gearRunsHint: "Every run this worktree recorded",
  gearSaveHint: "Run history stays on this computer until you save it",
  recapCopied: "Copied the recap. Paste it to another agent.",
  recapCopyFailed: "Couldn't copy the recap.",
  runsTitle: "Runs",
  runsIntro: "Past runs open read-only, so the dashboard keeps showing the current one.",
  noRuns: "No runs recorded in this worktree yet.",
  runsTruncated: (count) => `Only the newest ${count} runs are listed.`,
  runsFailure: "Couldn't read this worktree's runs.",
  currentRun: "Current",
  runStarted: (when) => `Started ${when}`,
  runFinished: (when) => `finished ${when}`,
  runOutcome: "Outcome",
  runUnfinishedLabel: "Unfinished",
  runTickets: (unfinished, total, label) => `${unfinished} of ${total} ${label.toLowerCase()}${total === 1 ? "" : "s"} unfinished`,
  readOnly: "Read-only",
  runReadOnlyNote: "This run is closed: nothing here reopens it or changes the current run.",
  allRuns: "All runs",
  runFailure: "Couldn't open that run.",
  runActivityShown: (shown2, total) => `Showing the newest ${shown2} of ${total} updates.`,
  runFileMissing: (path) => `No file at ${path} any more: it was moved or deleted.`,
  runFileOutside: (path) => `${path} now points outside this worktree, so it can't be opened from here.`,
  runNoAnswer: "Not answered",
  runHistoryTrimmed: (shown2, total) => `Showing the newest ${shown2} of ${total} ticket updates.`
};

// src/attention.ts
function statusItem(report, m = messages, more = {}) {
  const questions = report?.questions.length ?? 0;
  const stuck = report?.stuck ?? 0;
  const permission = more.permission ?? 0;
  const elsewhere = more.elsewhere ?? 0;
  const readFailed = more.readFailed ?? 0;
  const truncated = Boolean(more.truncated);
  const waiting = Boolean(questions || stuck || permission || elsewhere || readFailed || truncated);
  if (!waiting) return { visible: false };
  const parts = ["Progress"];
  if (questions) parts.push(m.questionCount(questions));
  if (stuck) parts.push(m.stuckCount(stuck));
  if (permission) parts.push(m.permissionCount(permission));
  if (elsewhere) parts.push(m.elsewhereCount(elsewhere));
  if (readFailed) parts.push(m.readFailedCount(readFailed));
  if (truncated) parts.push(m.needsYouTruncated);
  return {
    visible: true,
    text: parts.join(" \xB7 "),
    tone: stuck || readFailed || truncated || more.danger ? "danger" : questions || permission || elsewhere ? "warning" : "neutral",
    tooltip: m.needsYou
  };
}
function permissionItem(workspace) {
  return { kind: "permission", id: "permission", title: null, since: isoOrNull(workspace.status?.lastActivityAt) };
}
function isoOrNull(ms) {
  return typeof ms === "number" && Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null;
}
function needsReport(readings, at, truncated = false) {
  const workspaces = [];
  let remote = 0;
  for (const reading of readings) {
    const { workspace } = reading;
    if (!isLocalWorkspace(workspace)) {
      remote++;
      continue;
    }
    if (reading.failed) {
      workspaces.push({ workspaceId: workspace.id, name: workspace.name, branch: workspace.branch ?? null, state: "error", items: [] });
      continue;
    }
    if (!reading.attention?.configured) continue;
    const items = [
      ...reading.attention.questions.map((question) => ({ kind: "question", id: question.id, title: question.question, since: question.askedAt ?? null })),
      ...(reading.attention.blockers ?? []).map((blocker) => ({ kind: "blocker", id: blocker.id, title: blocker.title, since: blocker.since }))
    ];
    if (workspace.status?.state === "permission") items.push(permissionItem(workspace));
    workspaces.push({
      workspaceId: workspace.id,
      name: workspace.name,
      branch: workspace.branch ?? null,
      state: "ok",
      work: workspace.status?.state === "working" ? "continuing" : "stopped",
      items
    });
  }
  return {
    at,
    count: workspaces.reduce((total, workspace) => total + workspace.items.length, 0),
    remote,
    workspaces,
    // A cut list is unknown, not complete: the view says some workspaces
    // weren't checked (#49 fix round 1).
    ...truncated ? { truncated: true } : {}
  };
}
async function look(deps) {
  const focused = deps.focused ? await deps.focused() : null;
  const listed = await deps.workspaces();
  const workspaces = Array.isArray(listed) ? listed : listed.workspaces;
  const truncated = !Array.isArray(listed) && Boolean(listed.truncated || listed.statusTruncated);
  const readings = [];
  for (const workspace of workspaces) {
    if (!isLocalWorkspace(workspace)) {
      readings.push({ workspace, attention: null });
      continue;
    }
    let attention = null;
    let failed = false;
    try {
      attention = await deps.read(workspace.path);
    } catch {
      failed = true;
    }
    readings.push({ workspace, attention, failed });
  }
  return { focused, readings, report: needsReport(readings, (/* @__PURE__ */ new Date()).toISOString(), truncated) };
}
function statusFor(result, m = messages) {
  const focusedReport = result.readings.find((reading) => reading.workspace.id === result.focused)?.attention ?? null;
  const own2 = result.report.workspaces.find((workspace) => workspace.workspaceId === result.focused);
  const others = result.report.workspaces.filter((workspace) => workspace.workspaceId !== result.focused);
  return statusItem(focusedReport, m, {
    permission: own2?.items.filter((item) => item.kind === "permission").length ?? 0,
    elsewhere: others.reduce((total, workspace) => total + workspace.items.length, 0),
    readFailed: result.report.workspaces.filter((workspace) => workspace.state === "error").length,
    truncated: Boolean(result.report.truncated),
    // A permission wait is waiting, not stuck; a blocker or a failed read
    // elsewhere is what turns the badge red.
    danger: others.some((workspace) => workspace.state === "error" || workspace.items.some((item) => item.kind === "blocker"))
  });
}
var SEEN_KEY = "attention.seenQuestions";
function questionKey(workspaceId, question) {
  return `${workspaceId} ${question.id} ${question.askedAt ?? ""}`;
}
var RefusedHostCall = class extends Error {
  constructor(message) {
    super(message);
    this.name = "RefusedHostCall";
  }
};
function createAttentionWatcher(deps) {
  let seen = null;
  let last = null;
  const refused = /* @__PURE__ */ new Set();
  const host = async (call, run) => {
    try {
      return await run();
    } catch (error2) {
      const message = messageOf(error2);
      const key = `${call}\0${message}`;
      if (!refused.has(key)) {
        refused.add(key);
        deps.log?.(`attention: ${call} refused: ${message}`);
      }
      throw new RefusedHostCall(message);
    }
  };
  return {
    async tick() {
      if (!seen) {
        const stored = await host("storage.get", () => deps.storage.get(SEEN_KEY));
        seen = Array.isArray(stored) ? new Set(stored) : null;
      }
      const baseline = seen === null;
      const next = /* @__PURE__ */ new Set();
      const notifyOn = await host("settings.get", () => deps.setting("notifications.questions")) !== false;
      const m = messages;
      const result = await look({
        focused: () => host("workspace.readContext", () => deps.focused()),
        workspaces: () => host("workspace.list", () => deps.workspaces()),
        read: deps.read
      });
      const { readings, report: found } = result;
      for (const { workspace, attention, failed } of readings) {
        if (failed) {
          for (const key of seen ?? []) if (key.startsWith(`${workspace.id} `)) next.add(key);
        }
        for (const question of attention?.questions ?? []) {
          const key = questionKey(workspace.id, question);
          next.add(key);
          if (!baseline && !seen.has(key) && notifyOn) {
            await host("notifications.show", () => deps.notify({ title: m.questionForYouIn(workspace.name), body: `${question.id}: ${question.question}` })).catch(() => {
            });
          }
        }
      }
      last = found;
      await host("statusBar.update", () => deps.status(statusFor(result, m))).catch(() => {
      });
      const changed = baseline || next.size !== seen.size || [...next].some((key) => !seen.has(key));
      seen = next;
      if (changed) await host("storage.set", () => deps.storage.set(SEEN_KEY, [...next])).catch(() => {
      });
      return last;
    },
    // The last completed look, or null before the first one (#49).
    report() {
      return last;
    }
  };
}

// src/worker.ts
var stop;
var attentionTimer;
var NEEDS_YOU_CACHE_MS = 2e3;
var STATUS_UPDATE_MS = 3e3;
var statusAt = 0;
var statusRefused = /* @__PURE__ */ new Set();
var needsYou = null;
var needsYouLook = null;
var disposables = [];
var looking = null;
var stopping = false;
function keep(registration) {
  if (registration && typeof registration.dispose === "function") disposables.push(registration);
}
var ATTENTION_POLL_MS = 3e3;
var ATTENTION_BACKOFF_MS = 10 * 6e4;
var attentionRetryAt = 0;
var workspacesOf = (orca) => listWorkspaces(orca, { includeStatus: true });
async function updateStatus(orca, result) {
  const now = Date.now();
  if (now - statusAt < STATUS_UPDATE_MS) return;
  statusAt = now;
  try {
    await orca.host.call("statusBar.update", { id: PLUGIN_ID, ...statusFor(result) });
    statusRefused.clear();
  } catch (error2) {
    const message = messageOf(error2);
    const key = `statusBar.update\0${message}`;
    if (statusRefused.has(key)) return;
    statusRefused.add(key);
    orca.log(`attention: statusBar.update refused: ${message}`);
  }
}
async function attentionOf(directory) {
  const report = await handleGetAttention({ workspaceId: "", workspaceDirectory: directory }, {});
  if (!report.configured) return null;
  const { dashboard } = await readProgress(findStore(findRoot(directory)).directory);
  return {
    configured: true,
    run: report.run,
    stuck: report.stuck,
    questions: dashboard.questions.open.map(({ id, question, askedAt }) => ({ id, question, askedAt })),
    // Both blocked tickets and blockers the agent flagged are explicit waits.
    blockers: dashboard.stuck.map(({ key, title, since }) => ({ id: key, title, since }))
  };
}
function activate(orca) {
  if (attentionTimer) clearInterval(attentionTimer);
  attentionTimer = void 0;
  for (const registration of disposables.splice(0)) {
    try {
      registration.dispose();
    } catch {
    }
  }
  if (stop) {
    const previous = stop;
    stop = void 0;
    void Promise.resolve().then(() => previous()).catch(() => {
    });
  }
  needsYouLook = null;
  looking = null;
  stopping = false;
  needsYou = null;
  statusAt = 0;
  statusRefused.clear();
  attentionRetryAt = 0;
  const server = createServerContext(orca);
  stop = contribute(server);
  registerOrcaRequests(orca);
  server.handle(getNeedsYou, async () => {
    if (needsYou && Date.now() - needsYou.at < NEEDS_YOU_CACHE_MS) return needsYou.report;
    if (!needsYouLook) {
      let focusedFailed = false;
      const running = look({
        focused: async () => {
          try {
            return await focusedWorkspaceId(orca);
          } catch {
            focusedFailed = true;
            return null;
          }
        },
        workspaces: () => workspacesOf(orca),
        read: attentionOf
      }).then((result) => {
        if (!stopping) {
          needsYou = { at: Date.now(), report: result.report };
          if (!focusedFailed) void updateStatus(orca, result).catch(() => {
          });
        }
        return result.report;
      }).finally(() => {
        if (needsYouLook === running) needsYouLook = null;
      });
      needsYouLook = running;
    }
    return needsYouLook;
  });
  keep(orca.commands?.register(`${PLUGIN_ID}.open`, () => openPanel(pluginRoot())));
  if (orca.storage) {
    const looked = createAttentionWatcher({
      focused: () => focusedWorkspaceId(orca),
      workspaces: () => workspacesOf(orca),
      read: attentionOf,
      notify: async (notification) => void await orca.host.call("notifications.show", notification),
      status: async (item) => void await orca.host.call("statusBar.update", { id: PLUGIN_ID, ...item }),
      setting: (key) => orca.settings.get(key),
      storage: orca.storage,
      log: (message) => orca.log(message)
    });
    const poll = () => {
      if (looking || stopping || Date.now() < attentionRetryAt) return;
      const tick = looked.tick().then(() => {
        attentionRetryAt = 0;
      }).catch((error2) => {
        if (error2 instanceof RefusedHostCall) {
          attentionRetryAt = Date.now() + ATTENTION_BACKOFF_MS;
          return;
        }
        orca.log(`attention: ${messageOf(error2)}`);
      });
      looking = tick;
      void tick.finally(() => {
        if (looking === tick) looking = null;
      });
    };
    poll();
    attentionTimer = setInterval(poll, ATTENTION_POLL_MS);
    keep(orca.events?.on("workspace.changed", poll));
  }
  keep(orca.hooks?.on("agent.launch.before", async (event, next) => {
    if (!event.workspaceId) return next();
    const workspace = await resolveWorkspace(orca, event.workspaceId, { fromOrcaEvent: true }).catch(() => null);
    if (!workspace || "unavailable" in workspace) return next();
    return next({ ...event, env: { ...event.env, PROGRESS_AGENT_CWD: workspace.directory } });
  }));
}
async function deactivate() {
  stopping = true;
  needsYou = null;
  needsYouLook = null;
  if (attentionTimer) clearInterval(attentionTimer);
  attentionTimer = void 0;
  for (const registration of disposables.splice(0)) {
    try {
      registration.dispose();
    } catch {
    }
  }
  if (looking) {
    let timer;
    try {
      await Promise.race([
        looking,
        new Promise((resolve8) => {
          timer = setTimeout(resolve8, HOST_CALL_TIMEOUT_MS);
        })
      ]);
    } catch {
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  await stop?.();
}
export {
  deactivate,
  activate as default
};
