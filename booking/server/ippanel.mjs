// This module is used only by the Asia Khodro booking worker. The sender and
// branch come from server configuration, never from a booking form or reply.
const branch = 'main';
const line = '+9890008743';
const transport = 'ippanel-90008743';
const digits = value => String(value ?? '').replace(/[۰-۹٠-٩]/g, c => String('۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩'.indexOf(c) % 10)).trim();
const mobile = value => digits(value).replace(/^\+98/, '0');
const positiveId = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;

export function usesLine(env, message) {
  return Boolean(env.IPPANEL_9117_API_KEY) && message?.branchId === branch;
}

export function matchesTransport(message, incoming) {
  return message.transport === transport ? incoming === transport && message.branchId === branch : !incoming;
}

async function post(env, resource, body) {
  const res = await fetch('https://edge.ippanel.com/v1/api/' + resource, {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000),
    headers: {Authorization: env.IPPANEL_9117_API_KEY, 'Content-Type': 'application/json'},
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error('IPPanel HTTP ' + res.status);
  const result = await res.json();
  if (result.meta?.status !== true) throw new Error('IPPanel درخواست را تأیید نکرد.');
  return result;
}

function inbox(env, page, size, after) {
  return post(env, 'report/messages-inbox', {page, per_page: size, ...(after === undefined ? {} : {filters: {from_id: after}})});
}

export async function sendLineMessage(env, message, read, update) {
  const to = mobile(message.mobile);
  if (!usesLine(env, message) || !/^09\d{9}$/.test(to)) throw new Error('شعبه یا شمارهٔ پیامک معتبر نیست.');
  // Capture the inbox boundary BEFORE the first send. Never claim older replies.
  if ((await read()).state.ippanel9117Cursor == null) {
    const {data} = await inbox(env, 1, 1);
    if (!Array.isArray(data) || (data.length && !positiveId(data[0].messages_inbox_id))) throw new Error('صندوق دریافت در دسترس نیست.');
    const latest = Number(data[0]?.messages_inbox_id || 0);
    await update(state => { state.ippanel9117Cursor ??= latest; }, true);
  }
  const result = await post(env, 'send', {sending_type: 'webservice', from_number: line,
    params: {recipients: ['+98' + to.slice(1)]}, message: message.text});
  const id = result.data?.message_outbox_ids?.[0];
  if (!positiveId(id)) throw new Error('شناسهٔ ارسال از IPPanel دریافت نشد.');
  return String(id);
}

export async function syncLineReplies(env, read, update, apply) {
  if (!env.IPPANEL_9117_API_KEY) return {changed: false};
  const after = (await read()).state.ippanel9117Cursor;
  if (after == null) return {changed: false};
  // The provider returns newest first. Process the OLDEST outstanding page.
  // If a concurrent arrival changes pagination, retry from the same cursor.
  let page = await inbox(env, 1, 100, after);
  const last = Number(page.meta.last_page);
  if (!Number.isSafeInteger(last) || last < 0 || !Array.isArray(page.data)) throw new Error('صفحهٔ صندوق دریافت معتبر نیست.');
  if (last > 1) {
    page = await inbox(env, last, 100, after);
    if (Number(page.meta.last_page) !== last) return {changed: false};
  }
  if (!Array.isArray(page.data) || page.data.some(row => !positiveId(row.messages_inbox_id))) throw new Error('شناسهٔ پیام دریافتی معتبر نیست.');
  const rows = page.data.filter(row => Number(row.messages_inbox_id) > after).sort((a,b) => a.messages_inbox_id - b.messages_inbox_id);
  if (!rows.length) return {changed: false};
  return update(state => {
    if (state.ippanel9117Cursor !== after) return {changed: false};
    for (const row of rows) {
      const id = Number(row.messages_inbox_id);
      if (row.number === line && ['1', '2'].includes(digits(row.message)) && /^09\d{9}$/.test(mobile(row.from))) {
        const received = Number(row.time) * 1000;
        if (Number.isSafeInteger(received) && received > 0 && received <= Date.now() + 60_000) {
          // A reply with no reference may resolve only to one current appointment
          // for this sender, line and branch, requested before the reply arrived.
          try {
            apply(state, {from: mobile(row.from), text: digits(row.message), eventId: 'ippanel:' + id},
              new Date(received), transport);
          } catch (error) {
            if (!['پاسخ به یک نوبت مشخص و جاری قابل انتساب نیست.', 'این نوبت دیگر در انتظار پاسخ نیست.'].includes(error.message)) throw error;
          }
        }
      }
      state.ippanel9117Cursor = id;
    }
    return {changed: true};
  }, true);
}

export function markLineMessage(message) { message.transport = transport; }
