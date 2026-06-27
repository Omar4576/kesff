const db = require('./db');

const businesses = db.prepare(`
  SELECT id, name, status, city
  FROM businesses
`).all();

console.log(businesses);