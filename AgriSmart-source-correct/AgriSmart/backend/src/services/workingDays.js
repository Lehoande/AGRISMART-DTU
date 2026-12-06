const vietnamOffset = 7 * 60 * 60 * 1000;
// Lịch vận hành 2027 theo lịch nghỉ công bố trên Cổng TTĐT Chính phủ.
const holidays2027 = [
  '2027-01-01',
  '2027-02-04', '2027-02-05', '2027-02-08', '2027-02-09', '2027-02-10',
  '2027-04-16', '2027-04-30', '2027-05-03',
  '2027-07-27', '2027-09-02', '2027-09-03', '2027-11-24',
];

function nextWorkingDay(date, holidays = process.env.VIETNAM_HOLIDAYS || '') {
  const closed = new Set([...holidays2027, ...holidays.split(',').map(value => value.trim()).filter(Boolean)]);
  const local = new Date(date.getTime() + vietnamOffset);
  do {
    local.setUTCDate(local.getUTCDate() + 1);
  } while ([0, 6].includes(local.getUTCDay()) || closed.has(local.toISOString().slice(0, 10)));
  return new Date(local.getTime() - vietnamOffset);
}

module.exports = { nextWorkingDay };
