const page = __ASMAN_HTML__;
const logoBase64 = __ASMAN_LOGO__;
const noStore = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const error = (message, status) => new Response(JSON.stringify({ message }), { status, headers: { ...noStore, 'Content-Type': 'application/json; charset=utf-8' } });
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/' || url.pathname === '/index.html') return new Response(page, { headers: { 'Content-Type': 'text/html; charset=utf-8', ...noStore } });
    if (url.pathname === '/asman-logo.png') {
      const bytes = Uint8Array.from(atob(logoBase64), x => x.charCodeAt(0));
      return new Response(bytes, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' } });
    }
    const match = url.pathname.match(/^\/api\/parts-history\/(09\d{9})$/);
    if (!match) return error('مسیر مورد نظر پیدا نشد.', 404);
    if (request.method !== 'GET') return error('روش درخواست مجاز نیست.', 405);
    if (!env.ASMAN_PARTS_API_KEY) return error('کلید دسترسی سرویس قطعات تنظیم نشده است.', 503);
    try {
      const response = await fetch('https://api.asman-web.ir/api/follow-parts/orders/public/v2/history/' + match[1], {
        headers: { 'x-api-key': env.ASMAN_PARTS_API_KEY, 'Accept': 'application/json' },
        signal: AbortSignal.timeout(15000),
      });
      if (response.status === 401 || response.status === 403) return error('کلید دسترسی سرویس قطعات پذیرفته نشد.', 502);
      if (!response.ok) return error('سرویس قطعات پاسخ موفق نداد.', 502);
      const data = await response.text();
      return new Response(data, { status: 200, headers: { ...noStore, 'Content-Type': 'application/json; charset=utf-8' } });
    } catch {
      return error('اتصال به سرویس قطعات امکان‌پذیر نیست.', 502);
    }
  }
};
