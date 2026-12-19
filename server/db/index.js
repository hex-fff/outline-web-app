'use strict';

const rawMode = (process.env.DB_MODE || 'local').trim().toLowerCase();

if (rawMode !== 'local' && rawMode !== 'mssql') {
  throw new Error(
    `Неподдерживаемый режим работы БД DB_MODE="${rawMode}". Ожидается "local" или "mssql".`
  );
}

const repository = rawMode === 'mssql'
  ? require('./mssqlRepository')
  : require('./localRepository');

module.exports = {
  mode: rawMode,
  ...repository,
};
