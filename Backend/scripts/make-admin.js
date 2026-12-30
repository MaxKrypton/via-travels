// Give an existing, registered user the Via admin role.
// Usage: npm run make-admin -- person@example.com
const { neon } = require('@neondatabase/serverless');
require('dotenv').config();

const email = process.argv[2];
if (!email) {
  console.error('Usage: npm run make-admin -- person@example.com');
  process.exit(1);
}

(async () => {
  const sql = neon(process.env.NEON_DATABASE_URL);
  const rows = await sql`
    UPDATE user_roles_table SET roles = 'via-admin'
    WHERE user_id = (SELECT id FROM user_table WHERE email = ${email})
    RETURNING user_id`;
  if (rows.length === 0) throw new Error(`No registered user with email ${email}`);
  console.log(`${email} is now a Via admin.`);
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
