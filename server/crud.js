const express = require('express');
const { q, one, all } = require('./db');
const { h, audit, fail } = require('./util');
const { allow } = require('./auth');

function cast(type, v) {
  if (v === undefined) return undefined;
  if (v === '' || v === null) return null;
  switch (type) {
    case 'int': { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; }
    case 'num': { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; }
    case 'bool': return v === true || v === 'true' || v === 1 || v === '1' || v === 'on';
    default: return String(v).trim();
  }
}

/**
 * Fabrique de routes CRUD multi-tenant.
 * cfg: { entity, table, fields:{col:{type,required,label}}, read:[roles], write:[roles],
 *        list(req), get(req,id), validate(req,data,old), beforeDelete(req,row) -> string|null,
 *        onForceDelete(req,row), afterCreate(req,row), softDelete=true, defaults(req) }
 */
function crud(cfg) {
  const r = express.Router();
  const soft = cfg.softDelete !== false;
  const read = cfg.read || ['admin', 'director'];
  const write = cfg.write || ['admin', 'director'];

  const pick = (body, partial) => {
    const data = {};
    for (const [col, def] of Object.entries(cfg.fields)) {
      if (def.readonly) continue;
      const v = cast(def.type || 'text', body[col]);
      if (v !== undefined) data[col] = v;
      else if (!partial && def.default !== undefined) data[col] = def.default;
    }
    return data;
  };
  const checkRequired = (data, old) => {
    for (const [col, def] of Object.entries(cfg.fields)) {
      if (!def.required) continue;
      const v = data[col] !== undefined ? data[col] : old ? old[col] : undefined;
      if (v === null || v === undefined || v === '') fail(422, `Le champ « ${def.label || col} » est obligatoire`);
    }
  };
  const fetch = (req, id) => one(
    `SELECT * FROM ${cfg.table} WHERE id=$1 AND school_id=$2 ${soft ? 'AND deleted_at IS NULL' : ''}`, [id, req.schoolId]);

  r.get('/', allow(...read), h(async (req, res) => {
    if (cfg.list) return res.json(await cfg.list(req));
    res.json(await all(`SELECT * FROM ${cfg.table} WHERE school_id=$1 ${soft ? 'AND deleted_at IS NULL' : ''} ORDER BY id DESC`, [req.schoolId]));
  }));

  r.get('/:id', allow(...read), h(async (req, res) => {
    const row = cfg.get ? await cfg.get(req, +req.params.id) : await fetch(req, +req.params.id);
    if (!row) fail(404, 'Introuvable');
    res.json(row);
  }));

  r.post('/', allow(...write), h(async (req, res) => {
    const defs = cfg.defaults ? cfg.defaults(req) : {};
    const data = { ...defs };
    for (const [k, v] of Object.entries(pick(req.body, false))) if (v !== null || defs[k] === undefined) data[k] = v;
    checkRequired(data);
    if (cfg.validate) await cfg.validate(req, data, null);
    data.school_id = req.schoolId;
    const cols = Object.keys(data);
    const row = await one(
      `INSERT INTO ${cfg.table} (${cols.join(',')}) VALUES (${cols.map((_, i) => '$' + (i + 1)).join(',')}) RETURNING *`,
      cols.map((c) => data[c]));
    await audit(req, 'create', cfg.entity, row.id, null, data);
    if (cfg.afterCreate) await cfg.afterCreate(req, row);
    res.status(201).json(row);
  }));

  r.put('/:id', allow(...write), h(async (req, res) => {
    const old = await fetch(req, +req.params.id);
    if (!old) fail(404, 'Introuvable');
    if (cfg.canEdit) await cfg.canEdit(req, old);
    const data = pick(req.body, true);
    checkRequired(data, old);
    if (cfg.validate) await cfg.validate(req, data, old);
    const cols = Object.keys(data);
    if (!cols.length) return res.json(old);
    const row = await one(
      `UPDATE ${cfg.table} SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(',')} WHERE id=$${cols.length + 1} AND school_id=$${cols.length + 2} RETURNING *`,
      [...cols.map((c) => data[c]), old.id, req.schoolId]);
    const before = {}, after = {};
    for (const c of cols) {
      const a = old[c] instanceof Date ? old[c].toISOString() : old[c];
      const b = row[c] instanceof Date ? row[c].toISOString() : row[c];
      if (String(a) !== String(b)) { before[c] = a; after[c] = b; }
    }
    if (Object.keys(after).length) await audit(req, 'update', cfg.entity, row.id, before, after);
    res.json(row);
  }));

  r.delete('/:id', allow(...write), h(async (req, res) => {
    const row = await fetch(req, +req.params.id);
    if (!row) fail(404, 'Introuvable');
    if (cfg.canEdit) await cfg.canEdit(req, row);
    const force = req.query.force === 'true';
    if (cfg.beforeDelete) {
      const blocker = await cfg.beforeDelete(req, row);
      if (blocker) {
        if (!force || !cfg.onForceDelete) return res.status(409).json({ error: blocker, canForce: !!cfg.onForceDelete });
        await cfg.onForceDelete(req, row);
      }
    }
    if (soft) await q(`UPDATE ${cfg.table} SET deleted_at=now() WHERE id=$1`, [row.id]);
    else await q(`DELETE FROM ${cfg.table} WHERE id=$1`, [row.id]);
    await audit(req, force ? 'delete_forced' : 'delete', cfg.entity, row.id, row, null);
    res.json({ ok: true });
  }));

  return r;
}

module.exports = { crud, cast };
