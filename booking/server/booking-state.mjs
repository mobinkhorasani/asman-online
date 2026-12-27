// Keep small installations compatible with the original records row. Larger snapshots
// use independently paged metadata, appointments and messages so appends only rewrite
// the ends of the affected streams. A D1 batch publishes all changes atomically.
const bookingPageMarker = 'asman-booking-pages-v1:';
const bookingPageKind = 'booking-page-v1';
function bookingPages(s) {
    const { appointments, messages, ...metadata } = s;
    const pages = new Map();
    for (const [section, text] of [['meta', JSON.stringify(metadata)], ['appointments', JSON.stringify(appointments)], ['messages', JSON.stringify(messages)]]) {
        let index = 0, offset = 0;
        while (offset < text.length) {
            let end = Math.min(offset + 96 * 1024, text.length);
            if (end < text.length && text.charCodeAt(end - 1) >= 0xd800 && text.charCodeAt(end - 1) <= 0xdbff)
                end--;
            pages.set('booking-page:' + section + ':' + String(index++).padStart(8, '0'), text.slice(offset, end));
            offset = end;
        }
    }
    return pages;
}
export async function readBookingSnapshot(db, head) {
    if (!head.startsWith(bookingPageMarker))
        return { raw: head, state: JSON.parse(head), snapshot: { head } };
    // Read the head again together with its pages in one SQL snapshot.
    const result = await db.prepare("SELECT id,data FROM records WHERE id='booking-v2' OR kind=? ORDER BY id").bind(bookingPageKind).all();
    const root = result.results.find(row => row.id === 'booking-v2');
    if (!root)
        throw Error('سرآیند داده‌های نوبت‌دهی پیدا نشد.');
    if (!root.data.startsWith(bookingPageMarker))
        return { raw: root.data, state: JSON.parse(root.data), snapshot: { head: root.data } };
    const pages = new Map(result.results.filter(row => row.id !== 'booking-v2').map(row => [row.id, row.data]));
    if (pages.size !== Number(root.data.split(':').at(-1)))
        throw Error('داده‌های نوبت‌دهی ناقص است.');
    function section(key) { return JSON.parse([...pages].filter(([id]) => id.startsWith('booking-page:' + key + ':')).map(([, v]) => v).join('')); }
    const state = { ...section('meta'), appointments: section('appointments'), messages: section('messages') };
    return { raw: JSON.stringify(state), state, snapshot: { head: root.data, pages } };
}
export async function writeBookingSnapshot(db, state, prior) {
    const serialized = JSON.stringify(state);
    const rootWrite = (value) => prior
        ? db.prepare("UPDATE records SET data=? WHERE id='booking-v2' AND data=?").bind(value, prior.head)
        : db.prepare("INSERT OR IGNORE INTO records(id,kind,data) VALUES('booking-v2','state',?)").bind(value);
    if (!prior?.pages && serialized.length <= 400000)
        return (await rootWrite(serialized).run()).meta.changes > 0;
    const pages = bookingPages(state), head = bookingPageMarker + crypto.randomUUID() + ':' + pages.size;
    const batch = [rootWrite(head)];
    // A losing compare-and-swap must not touch any of the winning writer's pages.
    const guard = "EXISTS(SELECT 1 FROM records WHERE id='booking-v2' AND data=?)";
    for (const [id, text] of pages) {
        if (prior?.pages?.get(id) === text)
            continue;
        batch.push(db.prepare("INSERT OR REPLACE INTO records(id,kind,data) SELECT ?,?,? WHERE " + guard).bind(id, bookingPageKind, text, head));
    }
    if (prior?.pages)
        for (const id of prior.pages.keys()) {
            if (!pages.has(id))
                batch.push(db.prepare("DELETE FROM records WHERE id=? AND kind=? AND " + guard).bind(id, bookingPageKind, head));
        }
    const results = await db.batch(batch);
    return results[0].meta.changes > 0;
}
