const localClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Madrid', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const days = { Mon: 'Lun', Tue: 'Mar', Wed: 'Mié', Thu: 'Jue', Fri: 'Vie', Sat: 'Sáb', Sun: 'Dom' };
const interval = /^((?:[01]\d|2[0-3]):[0-5]\d)\s*-\s*((?:[01]\d|2[0-3]):[0-5]\d)$/;

export default function isOrderingEnabled(company, now = new Date()) {
  if (typeof company?.business_hours !== 'string') return false;
  const { weekday, hour, minute } = Object.fromEntries(
    localClock.formatToParts(now).map(({ type, value }) => [type, value])
  );
  const day = days[weekday];
  if (!day || company.delivery_enabled_days?.[day] !== true) return false;

  // Specific days override the weekly default, including 'Cerrado'.
  const lines = company.business_hours.split('\n').map(line => line.trim());
  const entry = lines.find(line => line.startsWith(`${day}:`))
    ?? lines.find(line => line.startsWith('Lun-Dom:'));
  if (!entry) return false;
  const range = interval.exec(entry.slice(entry.indexOf(':') + 1).trim());
  if (!range) return false;
  const time = `${hour}:${minute}`;
  return time >= range[1] && time <= range[2];
}
