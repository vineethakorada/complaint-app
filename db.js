// SQLite database stored in data.db. No database server is needed.
const fs = require('fs'), path = require('path'), initSqlJs = require('sql.js');
const FILE = path.join(__dirname, 'data.db');

module.exports = async function openDb() {
  const SQL = await initSqlJs();
  const db = new SQL.Database(fs.existsSync(FILE) ? fs.readFileSync(FILE) : undefined);
  // export() reopens the database, so foreign keys must be switched on again
  const save = () => { fs.writeFileSync(FILE, Buffer.from(db.export())); db.run('PRAGMA foreign_keys=ON'); };
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  save();
  return {
    async query(sql, params = []) {
      const st = db.prepare(sql);
      try {
        st.bind(params);
        const rows = [];
        while (st.step()) rows.push(st.getAsObject());
        if (/^\s*select/i.test(sql)) return [rows];
      } finally { st.free(); }
      const insertId = db.exec('SELECT last_insert_rowid()')[0].values[0][0];
      save();
      return [{ insertId }];
    }
  };
};
