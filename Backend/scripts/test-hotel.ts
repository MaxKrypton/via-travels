// A 100-franc room for trying payments from start to finish. With 18% tax a guest pays 118 francs.
// Usage: npm run test-hotel         (show it in the app)
//        npm run test-hotel -- off  (hide it again; past test bookings are kept)
import path from 'path';

type Run = (sql: string) => Promise<{ rows: any[] }>;

const NAME = 'Via Payment Test (not a real hotel)';

export const setTestHotel = async (run: Run, on: boolean): Promise<string> => {
  const existing = (await run(`SELECT id FROM hotels WHERE name = '${NAME}' LIMIT 1`)).rows[0]?.id;

  if (!on) {
    if (existing) await run(`UPDATE hotels SET hotel_status = 'inactive' WHERE id = '${existing}'`);
    return 'The test hotel is hidden.';
  }
  if (existing) {
    await run(`UPDATE hotels SET hotel_status = 'active' WHERE id = '${existing}'`);
  } else {
    // One statement, so a failure cannot leave a hotel without its room or price.
    // No subaccount: the whole payment stays in Via's own Flutterwave balance.
    await run(`
      WITH new_hotel AS (
        INSERT INTO hotels (name, short_description, long_description, star_rating, property_type,
          street_address, city, state, province, country, total_rooms, cancellation_policy)
        VALUES ('${NAME}', 'For testing payments only.',
          'This is not a real hotel. It exists so the Via team can test payments with a very small amount.',
          1, 'Test', 'Test address', 'Kigali', 'Kigali', 'Kigali City', 'Rwanda', 20, 'Test bookings only.')
        RETURNING id
      ), new_room AS (
        INSERT INTO room (hotel_id, type, description, max_occupancy, num_beds, total_inventory, available_inventory)
        SELECT id, 'Test Room', 'Costs 100 francs a night before tax.', 2, 1, 20, 20 FROM new_hotel
        RETURNING id
      )
      INSERT INTO room_pricing ("roomTypeId", room_fee, service_fee, currency, tax_percentage)
      SELECT id, 100, 0, 'RWF', 18 FROM new_room`);
  }
  return `Ready. Search for "Via Payment Test" in the app. One room for one night costs 118 francs.`;
};

const main = async () => {
  require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
  const { Client } = require('pg');
  if (!process.env.NEON_DATABASE_URL) throw new Error('NEON_DATABASE_URL is missing. Check Backend/.env.');

  const client = new Client({ connectionString: process.env.NEON_DATABASE_URL, ssl: true });
  await client.connect();
  try {
    console.log(await setTestHotel((sql) => client.query(sql), process.argv[2] !== 'off'));
    const isTest = String(process.env.FLW_SECRET_KEY || '').includes('_TEST');
    console.log(isTest ? 'Flutterwave is in TEST mode: no real money moves.' : 'Flutterwave is LIVE: payments are real money.');
  } finally {
    await client.end();
  }
};

if (require.main === module) {
  main().catch((error) => {
    console.error('Could not change the test hotel:', error.message);
    process.exit(1);
  });
}
