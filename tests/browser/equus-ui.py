"""Regresión de Equus: Chrome local, API sintética de solo lectura y cero salida externa."""

import argparse
import json
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

ORIGIN = 'http://127.0.0.1:49189'
DIST = Path(__file__).resolve().parents[2] / 'dist' / 'equus-qa'
CARDS = [
    {'id': i, 'text': f'Tarjeta local {i}', 'emoji': emoji, 'background_color': color}
    for i, emoji, color in [(1, '🍔', '#805030'), (2, '🍋', '#485500'), (3, '⚽', '#265480')]
]
PRODUCTS = [
    {'id': i, 'translations': {'es': {'name': f'Producto local {i:02}'}},
     'price': '4.00', 'available': True, 'image': f'{ORIGIN}/burger.jpg'}
    for i in range(1, 40)
]
PROMOTIONS = [
    {'id': i, 'order': i, 'description': f'Promoción local {i}', 'image_url': f'{ORIGIN}/{image}'}
    for i, image in enumerate(['homePage.jpg', 'burger.jpg', 'logoEquss.png'], 1)
]
DAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
COLD_PATHS = ('/api/products/', '/api/categories/', '/api/promotions/active/', '/api/carousel-cards/active/', '/api/company/')


def paginate(items, query):
    size = int(query.get('page_size', ['10'])[0])
    start = (int(query.get('page', ['1'])[0]) - 1) * size
    return {'count': len(items), 'results': items[start:start + size]}


class TestServer(ThreadingHTTPServer):
    cold: set[str]
    ordering: bool
    revision: str


class LocalSite(SimpleHTTPRequestHandler):

    def log_message(self, *_):
        pass

    def do_GET(self):
        assert isinstance(self.server, TestServer)
        url = urlsplit(self.path)
        query = parse_qs(url.query)
        if url.path in self.server.cold:
            self.server.cold.remove(url.path)
            self.send_response(503)
            self.send_header('Retry-After', '1')
            self.end_headers()
            return
        if url.path == '/api/company/':
            value = {'results': [{
                'id': 1, 'translations': {'es': {'name': 'Equus prueba local'}},
                'business_hours': '\n'.join(f'{day}: 00:00 - 23:59' for day in DAYS),
                'delivery_enabled_days': dict.fromkeys(DAYS, self.server.ordering),
                'email': f'{self.server.revision}@example.invalid',
            }]}
        elif url.path == '/api/products/':
            assert query.get('available') == ['true'], query
            items = PRODUCTS[:9] if query.get('categories') == ['6'] else PRODUCTS
            value = paginate(items, query)
        elif url.path == '/api/categories/':
            value = paginate([{'id': 6, 'translations': {'es': {'name': 'Categoría local'}}}], query)
        elif url.path == '/api/promotions/active/':
            value = PROMOTIONS
        elif url.path == '/api/carousel-cards/active/':
            value = CARDS
        elif url.path == '/api/products/1/':
            value = PRODUCTS[0]
        elif url.path == '/api/ingredients/':
            value = {'results': []}
        elif url.path.startswith('/api'):
            self.send_error(404)
            return
        else:
            if url.path in ('/contact', '/product/1'):
                self.path = '/index.html'
            return super().do_GET()
        body = json.dumps(value).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)


def in_width(box, width):
    return box and box['x'] >= -1 and box['x'] + box['width'] <= width + 1


def ready(page):
    for promo in PROMOTIONS:
        image = page.get_by_role('img', name=promo['description'])
        expect(image).to_have_js_property('complete', True)
        assert image.get_attribute('src') == promo['image_url']
        assert image.evaluate('(img) => img.naturalWidth') > 0
        if promo != PROMOTIONS[-1]:
            page.keyboard.press('ArrowRight')
    page.keyboard.press('Escape')
    expect(page.get_by_role('img', name=PROMOTIONS[-1]['description'])).to_have_count(0)
    expect(page.get_by_text(PRODUCTS[0]['translations']['es']['name'], exact=True)).to_be_visible()


def exercise(browser, server, width, height, *, motion='no-preference', baseline=False):
    mobile = width == 390
    server.cold = set(COLD_PATHS) if motion == 'reduce' else set()
    context = browser.new_context(viewport={'width': width, 'height': height},
                                  is_mobile=mobile, has_touch=mobile, locale='es-ES',
                                  reduced_motion=motion, service_workers='block')
    api_requests, bad, intercepted, baseline_findings = [], [], set(), []

    def protect(route):
        request = route.request
        url = urlsplit(request.url)
        if f'{url.scheme}://{url.netloc}' != ORIGIN:
            intercepted.add(url.hostname)
            if url.hostname == 'digitalletter-production-d688.up.railway.app' and url.path == '/api' and request.method == 'GET':
                return route.fulfill(status=204, headers={'Access-Control-Allow-Origin': ORIGIN})
            if url.hostname == 'fonts.googleapis.com' and request.method == 'GET':
                return route.fulfill(status=200, content_type='text/css', body='')
            bad.append(f'Intento externo no previsto: {request.method} {url.hostname}')
            return route.abort()
        if request.method not in ('GET', 'HEAD'):
            bad.append(f'Escritura bloqueada: {request.method} {url.path}')
            return route.abort()
        if url.path.startswith('/api/'):
            api_requests.append(url.path)
        return route.continue_()

    context.route('**/*', protect)
    context.route_web_socket('**/*', lambda ws: ws.close())
    context.add_init_script('''
        const setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (!['app_visits', 'unique_visitor_id', 'last_visit_date'].includes(key)) {
            setItem.call(this, key, value);
          }
        };
    ''')
    if motion == 'reduce':
        context.add_init_script("Object.defineProperty(window, 'sessionStorage', { get() { throw new DOMException('Blocked', 'SecurityError'); } });")
    page = context.new_page()
    page.on('pageerror', lambda error: bad.append(str(error)))
    page.on('console', lambda message: bad.append(message.text) if message.type in ('error', 'warning') else None)
    company_calls = lambda: api_requests.count('/api/company/')
    page.goto(ORIGIN, wait_until='networkidle')
    expect(page.locator('#initial-loader')).to_have_count(0)
    assert page.evaluate('innerWidth') == width
    ready(page)
    expected_calls = 2 if motion == 'reduce' else 1
    if motion == 'reduce':
        expect(page.locator('footer').get_by_role('link', name='inicial@example.invalid')).to_be_visible()
    company_home = company_calls()
    if company_home != expected_calls:
        baseline_findings.append(f'GET company en portada: esperado {expected_calls}, observado {company_home}')

    labels = [page.get_by_text(card['text'], exact=True).first for card in CARDS]
    if mobile and motion != 'reduce':
        # Desplazar solo verticalmente: no alterar el offset horizontal inicial.
        labels[0].evaluate('(el) => window.scrollTo(0, el.getBoundingClientRect().top + scrollY - 240)')
        positions = []
        for _ in range(36):
            box = labels[2].bounding_box()
            positions.append(round(box['x']))
            if in_width(box, width):
                break
            page.wait_for_timeout(350)
        else:
            baseline_findings.append(f'Tercera tarjeta no visible; x mínimo {min(positions)} px en {len(positions)} muestras')
        if len(positions) and in_width(labels[2].bounding_box(), width):
            print(f'  móvil: tercera tarjeta visible (x mínima {min(positions)} px en {len(positions)} muestras)')
    elif not mobile:
        assert all(in_width(label.bounding_box(), width) for label in labels)
        print('  escritorio: las 3 tarjetas visibles simultáneamente')

    if baseline:
        print(f'{width}×{height}: {baseline_findings}; consola: {bad}')
        context.close()
        return baseline_findings
    assert not baseline_findings, baseline_findings

    if motion == 'reduce':
        track = page.get_by_role('list', name='Tarjetas destacadas')
        expect(track).to_be_visible(timeout=5000)
        assert all(api_requests.count(path) == 2 for path in COLD_PATHS), api_requests
        expect(page.get_by_role('button', name='Categoría local')).to_be_visible()
        print('  Arranque frío: 503 y un único reintento desde Chrome por cada una de las cinco rutas')
        bad = [msg for msg in bad if '503 (Service Unavailable)' not in msg]
        track.focus()
        track.press('End')

        for _ in range(20):
            if in_width(labels[2].bounding_box(), width):
                break
            page.wait_for_timeout(50)
        assert in_width(labels[2].bounding_box(), width)
        track.blur()
        scroll_before = track.evaluate('(el) => el.scrollLeft')
        page.wait_for_timeout(5500)
        assert track.evaluate('(el) => el.scrollLeft') == scroll_before
        expect(page.get_by_role('button', name='Pausar carrusel')).to_have_count(0)
    else:
        visible_cta = page.get_by_role('link', name='Ver carta')
        assert visible_cta.get_attribute('href') == '#menu-section'
        visible_cta.click()
        assert page.url.endswith('#menu-section')
        seen = []
        for page_number in range(1, 5):
            if page_number > 1:
                page.get_by_role('button', name=str(page_number), exact=True).click()
            items = PRODUCTS[(page_number - 1) * 12:page_number * 12]
            for product in items:
                img = page.get_by_role('img', name=product['translations']['es']['name'], exact=True)
                img.scroll_into_view_if_needed()
                assert img.get_attribute('src') == product['image']
                expect(img).to_have_js_property('complete', True)
                assert img.evaluate('(el) => el.naturalWidth') > 0
                seen.append(product['id'])
        assert len(set(seen)) == len(seen) == len(PRODUCTS)
        page.get_by_role('button', name='Categoría local').click()
        expect(page.get_by_role('img', name='Producto local 01')).to_be_visible()
        expect(page.locator('#menu-section img')).to_have_count(9)
        assert company_calls() == 1, api_requests
        server.ordering, server.revision = False, 'revisada'
        page.get_by_role('heading', name='Producto local 01').click()
        expect(page).to_have_url(f'{ORIGIN}/product/1')
        expect(page.get_by_role('heading', name='Producto local 01')).to_be_visible()
        expect(page.get_by_role('link', name='revisada@example.invalid')).to_be_visible()
        expect(page.get_by_role('button', name='Agregar al carrito')).to_have_count(0)
        assert company_calls() == 2, api_requests
        if mobile:
            page.locator('nav button').last.click()
        # No aceptar como prueba de recarga el dato que quedó del detalle.
        server.revision = 'contacto'
        page.get_by_role('link', name='Contacto', exact=True).click()
        expect(page).to_have_url(f'{ORIGIN}/contact')
        expect(page.locator('main').get_by_role('link', name='contacto@example.invalid')).to_be_visible()
        assert company_calls() == 3, api_requests
        assert page.locator('footer').get_by_role('link', name='contacto@example.invalid').get_attribute('href') == 'mailto:contacto@example.invalid'
        server.ordering, server.revision = True, 'inicial'
        print(f'  catálogo: {len(seen)} imágenes, 4 páginas, filtro (9 productos), modal (3 imágenes)')
        print('  compañía: 1 GET portada/filtros/paginación; +1 detalle; +1 contacto, con cambio de ajustes')
    assert not bad, bad
    print(f'{width}×{height}, movimiento {motion}: OK; consola y excepciones: 0; externos interceptados: {sorted(intercepted)}')
    context.close()
    return []


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--baseline', action='store_true')
    args = parser.parse_args()
    assert (DIST / 'index.html').is_file(), 'Construir primero con node tests/browser/build-equus-ui.mjs'
    with TestServer(('127.0.0.1', 49189), partial(LocalSite, directory=DIST)) as server:
        server.ordering, server.revision = True, 'inicial'
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(channel='chrome', args=[
                    '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
                ])
                print(f'Chrome {browser.version}')
                if not args.baseline:
                    exercise(browser, server, 390, 844, motion='reduce')
                findings = exercise(browser, server, 390, 844, baseline=args.baseline)
                findings += exercise(browser, server, 1440, 900, baseline=args.baseline)
                if args.baseline:
                    assert not findings, findings
                browser.close()
        finally:
            server.shutdown()
            worker.join()


if __name__ == '__main__':
    main()
