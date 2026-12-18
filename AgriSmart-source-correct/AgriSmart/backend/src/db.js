const mysql = require('mysql2');
const { isVercel, getMysqlPoolOptions } = require('./dbConfig');

const nativePool = mysql.createPool(getMysqlPoolOptions());

if (isVercel) {
  const { attachDatabasePool } = require('@vercel/functions');
  attachDatabasePool(nativePool);
}

module.exports = nativePool.promise();
