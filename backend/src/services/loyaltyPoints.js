const earnPerVnd = 10000;
const pointValue = 100;
const maxRedeemPercent = 10;

function maximumPoints(netItems) {
  return Math.floor(Math.max(0, netItems) * maxRedeemPercent / 100 / pointValue);
}

function earnedPoints(netItems) {
  return Math.floor(Math.max(0, netItems) / earnPerVnd);
}

async function getBalance(db, buyerId) {
  const [[row]] = await db.query(
    `SELECT
       COALESCE((SELECT SUM(points) FROM buyer_points_ledger WHERE buyer_id = ?), 0) +
       COALESCE((SELECT SUM(points_restored - points_reversed) FROM order_item_refunds WHERE buyer_id = ?), 0) AS balance`,
    [buyerId, buyerId],
  );
  return Number(row.balance);
}

async function recordPoints(db, buyerId, orderId, entryType, points) {
  if (!points) return;
  await db.query(
    'INSERT INTO buyer_points_ledger (buyer_id, order_id, entry_type, points) VALUES (?, ?, ?, ?)',
    [buyerId, orderId, entryType, points],
  );
}

module.exports = { earnPerVnd, pointValue, maxRedeemPercent, maximumPoints, earnedPoints, getBalance, recordPoints };
