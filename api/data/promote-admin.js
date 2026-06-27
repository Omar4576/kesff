require('dotenv').config();
const db = require('./db');

const email = process.argv[2];
if (!email) {
  console.error('Usage: npm run promote-admin -- you@example.com');
  process.exit(1);
}

const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email.trim().toLowerCase());
if (!user) {
  console.error(`No account found for ${email}. Register the account on the site first, then run this again.`);
  process.exit(1);
}

db.prepare("UPDATE users SET user_type = 'admin' WHERE id = ?").run(user.id);
console.log(`${email} is now an admin. Log in again on the site to pick up the new role.`);