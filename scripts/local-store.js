'use strict';

/**
 * Lightweight in-memory MongoDB/Mongoose-compatible store used ONLY by
 * `scripts/dev-local.js` when Docker/MongoDB/Redis/RabbitMQ are not installed locally.
 * Production and Docker Compose use real MongoDB, Redis, and RabbitMQ.
 */

function getByPath(obj, pathStr) {
  return pathStr.split('.').reduce((acc, part) => (acc == null ? undefined : acc[part]), obj);
}

function matchCondition(value, cond) {
  if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date) && !(cond instanceof RegExp)) {
    if ('$regex' in cond) {
      const re = new RegExp(cond.$regex, cond.$options || '');
      return typeof value === 'string' && re.test(value);
    }
    if ('$in' in cond) return cond.$in.some((item) => String(item) === String(value));
    if ('$gt' in cond) return Number(value) > Number(cond.$gt);
    if ('$gte' in cond) return Number(value) >= Number(cond.$gte);
    if ('$lt' in cond) return Number(value) < Number(cond.$lt);
    if ('$lte' in cond) return Number(value) <= Number(cond.$lte);
  }
  return String(value) === String(cond);
}

function matchesFilter(doc, filter = {}) {
  for (const [key, cond] of Object.entries(filter)) {
    if (key === '$or') {
      if (!cond.some((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }
    const val = getByPath(doc, key);
    if (!matchCondition(val, cond)) return false;
  }
  return true;
}

function applySort(items, sortSpec = {}) {
  const entries = Object.entries(sortSpec);
  if (entries.length === 0) return items;
  return [...items].sort((a, b) => {
    for (const [field, dir] of entries) {
      const va = getByPath(a, field);
      const vb = getByPath(b, field);
      const factor = dir === -1 || dir === 'desc' ? -1 : 1;
      if (va === vb) continue;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (va instanceof Date || vb instanceof Date) {
        return (new Date(va).getTime() - new Date(vb).getTime()) * factor;
      }
      if (typeof va === 'number' && typeof vb === 'number') {
        return (va - vb) * factor;
      }
      return String(va).localeCompare(String(vb)) * factor;
    }
    return 0;
  });
}

function createQueryChain(getItems) {
  let sortSpec = null;
  let skipCount = 0;
  let limitCount = null;
  let selectSpec = null;

  const exec = async () => {
    let items = getItems();
    if (sortSpec) items = applySort(items, sortSpec);
    if (skipCount > 0) items = items.slice(skipCount);
    if (limitCount !== null) items = items.slice(0, limitCount);
    return items.map((item) => {
      const copy = { ...item };
      if (selectSpec && selectSpec.startsWith('+')) {
        return copy;
      }
      return copy;
    });
  };

  const query = {
    sort(s) { sortSpec = s; return query; },
    skip(n) { skipCount = Number(n) || 0; return query; },
    limit(n) { limitCount = Number(n); return query; },
    select(s) { selectSpec = s; return query; },
    lean() { return exec(); },
    exec,
    then(resolve, reject) { return exec().then(resolve, reject); },
    catch(reject) { return exec().catch(reject); },
  };
  return query;
}

function createSingleQuery(getItem) {
  const exec = async () => {
    const item = getItem();
    return item ? { ...item } : null;
  };
  const query = {
    select() { return query; },
    sort() { return query; },
    lean() { return exec(); },
    exec,
    then(resolve, reject) { return exec().then(resolve, reject); },
    catch(reject) { return exec().catch(reject); },
  };
  return query;
}

function createCollection(name, { uniqueCheck } = {}) {
  const docs = [];
  let seq = 1;

  function wrapDoc(raw) {
    return {
      ...raw,
      toSafeJSON() {
        const { passwordHash, ...rest } = this;
        return { id: String(this._id), ...rest };
      },
      async save() {
        const idx = docs.findIndex((d) => String(d._id) === String(this._id));
        if (idx >= 0) {
          docs[idx] = { ...docs[idx], ...this, updatedAt: new Date() };
          delete docs[idx].save;
          delete docs[idx].toSafeJSON;
        }
        return this;
      },
    };
  }

  function insertOne(input) {
    if (uniqueCheck) uniqueCheck(docs, input);
    const now = new Date();
    const doc = {
      _id: input._id || `${name}_${seq++}`,
      ...input,
      createdAt: input.createdAt || now,
      updatedAt: now,
    };
    docs.push(doc);
    return wrapDoc(doc);
  }

  return {
    docs,
    find(filter = {}) {
      return createQueryChain(() => docs.filter((d) => matchesFilter(d, filter)).map(wrapDoc));
    },
    findOne(filter = {}) {
      return createSingleQuery(() => {
        const found = docs.find((d) => matchesFilter(d, filter));
        return found ? wrapDoc(found) : null;
      });
    },
    findById(id) {
      return createSingleQuery(() => {
        const found = docs.find((d) => String(d._id) === String(id));
        return found ? wrapDoc(found) : null;
      });
    },
    async create(input) {
      if (Array.isArray(input)) {
        return input.map((item) => insertOne(item));
      }
      return insertOne(input);
    },
    async countDocuments(filter = {}) {
      return docs.filter((d) => matchesFilter(d, filter)).length;
    },
    findOneAndUpdate(filter, update = {}, options = {}) {
      const exec = async () => {
        let idx = docs.findIndex((d) => matchesFilter(d, filter));
        if (idx === -1) {
          if (!options.upsert) return null;
          const base = { ...filter, ...(update.$set || {}), _id: `${name}_${seq++}`, createdAt: new Date(), updatedAt: new Date() };
          docs.push(base);
          return wrapDoc(base);
        }
        const current = docs[idx];
        const next = { ...current, ...(update.$set || {}), updatedAt: new Date() };
        if (update.$inc) {
          for (const [k, v] of Object.entries(update.$inc)) {
            next[k] = (Number(next[k]) || 0) + Number(v);
          }
        }
        docs[idx] = next;
        return wrapDoc(next);
      };
      return {
        lean: exec,
        exec,
        then: (res, rej) => exec().then(res, rej),
        catch: (rej) => exec().catch(rej),
      };
    },
    findByIdAndUpdate(id, update = {}, options = {}) {
      return this.findOneAndUpdate({ _id: id }, update, options);
    },
    findOneAndDelete(filter) {
      const exec = async () => {
        const idx = docs.findIndex((d) => matchesFilter(d, filter));
        if (idx === -1) return null;
        const [removed] = docs.splice(idx, 1);
        return wrapDoc(removed);
      };
      return {
        lean: exec,
        exec,
        then: (res, rej) => exec().then(res, rej),
        catch: (rej) => exec().catch(rej),
      };
    },
    async deleteMany(filter = {}) {
      let count = 0;
      for (let i = docs.length - 1; i >= 0; i--) {
        if (matchesFilter(docs[i], filter)) {
          docs.splice(i, 1);
          count++;
        }
      }
      return { deletedCount: count };
    },
  };
}

function createLocalStore() {
  const dupError = (msg) => {
    const err = new Error(msg);
    err.code = 11000;
    return err;
  };

  return {
    User: createCollection('user', {
      uniqueCheck(docs, input) {
        if (docs.some((d) => d.email === input.email)) throw dupError('Duplicate email');
      },
    }),
    Match: createCollection('match'),
    Ball: createCollection('ball', {
      uniqueCheck(docs, input) {
        if (docs.some((d) => d.matchId === input.matchId && d.sequenceNumber === input.sequenceNumber)) {
          throw dupError('Duplicate ball sequence');
        }
      },
    }),
    InningsStats: createCollection('innings'),
    ScoreSnapshot: createCollection('snapshot'),
    Prediction: createCollection('pred', {
      uniqueCheck(docs, input) {
        if (
          docs.some(
            (d) =>
              String(d.userId) === String(input.userId) &&
              d.matchId === input.matchId &&
              d.inningsNumber === input.inningsNumber &&
              d.overNumber === input.overNumber
          )
        ) {
          throw dupError('Duplicate prediction');
        }
      },
    }),
    Chat: createCollection('chat'),
    Commentary: createCollection('comm', {
      uniqueCheck(docs, input) {
        if (docs.some((d) => d.matchId === input.matchId && d.ballSequence === input.ballSequence)) {
          throw dupError('Duplicate commentary');
        }
      },
    }),
    Notification: createCollection('notif'),
  };
}

module.exports = { createLocalStore };

