#!/usr/bin/env python3
# === CONTEXT ===
# Purpose:     Run the whole page in a browser at phone and desktop width; screenshots go to the folder given as argument.
# Decisions:   Tray.prototype is wrapped from outside to look at the dice at the moment they come to rest,
#              so app.js and tray.js need no test hook.
#              Shaking is played with made-up motion events; a real sensor cannot be tested here.
#              Own dice: DRAWS fixes the values drawn, so that the counted symbols are known.
#              The offline check runs on a copy with versions filled in, as the deployment does.
# Constraints: pip install playwright pillow; uses installed Chrome (CHROME=/path) with software WebGL, so it is slow.
# Limitations: No Safari. One habit of the iPad is imitated (FLAT: text measured without depth below the line).
# Tests:       python3 tools/test_page.py [screenshot folder]
# === END CONTEXT ===
import functools, http.server, os, re, shutil, sys, tempfile, threading, base64, json
from pathlib import Path
from playwright.sync_api import sync_playwright

SITE = Path(__file__).parent.parent / "site"
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else None
if OUT: OUT.mkdir(exist_ok=True)

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
def serve(folder):
    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(folder)))
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s, f"http://127.0.0.1:{s.server_port}/"

# CTX: Wraps methods of the tray; a wrapper that forgets an argument breaks what it should only watch
#      (it once swallowed the callbacks that start the sound).
# Depends: site/tray.js::play, site/tray.js::rattle
SPY = """async () => {
  const { Tray } = await import('./tray.js'), { SHAPES, topFace } = await import('./shapes.js');
  window.rests = [];
  const set = Tray.prototype.set; Tray.prototype.set = function (d) { window.tray = this; return set.call(this, d); };
  const play = Tray.prototype.play, rattle = Tray.prototype.rattle;
  Tray.prototype.rattle = function () { window.rattled = (window.rattled ?? 0) + 1; return rattle.call(this); };
  Tray.prototype.play = async function (r, o) {
    window.tray = this; this.playing = true; window.recording = r;
    const skipped = await play.call(this, r, o);
    this.playing = false;
    window.rests.push(this.dice.filter(d => !d.held).map(d => {
      const s = SHAPES[d.body.sides], q = d.mesh.quaternion, top = topFace(s, [q.x, q.y, q.z, q.w]);
      return { want: d.body.number, shown: s.faces[top.face].number, tilt: top.tilt };
    }));
    return skipped;
  };
}"""
checks = 0
def ok(what, good, detail=""):
    global checks
    if not good: raise SystemExit(f"FAILED: {what} {detail}")
    checks += 1; print("ok", what)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"),
        args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox"])
    server, url = serve(SITE)

    def page(width=390, height=700, link="", phone=True, start=True, script=None, **more):
        for old in browser.contexts: old.close()               # some 60 pages with 3D pictures at once fill the memory
        c = browser.new_context(viewport={"width": width, "height": height}, has_touch=phone, is_mobile=phone, locale=more.pop("locale", "en-GB"), **more)
        g = c.new_page(); g.errors = []
        g.on("pageerror", lambda e: g.errors.append(str(e)))
        g.on("console", lambda m: g.errors.append(m.text) if m.type == "error" else None)
        if script: g.add_init_script(script)
        g.goto(url + link); g.wait_for_selector("#roll:not(:empty)")
        if start: g.evaluate(SPY)
        return g
    def done(g): g.wait_for_selector(".sum", timeout=90000)
    def roll(g): g.click("#roll"); done(g); g.wait_for_timeout(400)
    numbers = lambda g: g.eval_on_selector_all("#result .row", "rows => rows.map(r => [...r.querySelectorAll('.numbers button')].map(b => [b.querySelector('small').textContent, +b.firstChild.textContent.replace('−', '-'), b.className]))")
    sums = lambda g: g.eval_on_selector_all(".sum", "l => l.map(e => +e.textContent.replace('−', '-'))")
    shot = lambda g, name: OUT and g.screenshot(path=str(OUT / f"{name}.png"))
    fits = lambda g: g.evaluate("document.documentElement.scrollWidth <= innerWidth")

    # --- phone -----------------------------------------------------------------------------------
    g = page()
    shot(g, "1-start")
    ok("starts with d20 and d4", g.input_value("#text") == "1d20+1d4")
    for _ in range(5): g.click("#modMore")
    roll(g); shot(g, "2-thrown")
    n = numbers(g)[0]
    ok("sum = dice + modifier", sums(g) == [n[0][1] + n[1][1] + 5], (n, sums(g)))
    ok("sorted d20 before d4", [x[0] for x in n] == ["d20", "d4"])

    g.fill("#text", "4d4+4d6+4d8+3d10+3d12+4d20+2d100"); g.press("#text", "Enter"); done(g); shot(g, "3-many")
    ok("a long result scrolls in its own box", g.evaluate("document.querySelector('header').getBoundingClientRect().bottom <= document.querySelector('#result').getBoundingClientRect().top + 1"))
    for _ in range(3): roll(g)
    rests = g.evaluate("rests"); flat = [d for r in rests for d in r]
    ok("dice come to rest showing the drawn value", len(flat) == 4 * 26 + 2 and all(d["want"] == d["shown"] and d["tilt"] < 3.01 for d in flat), flat[:3])
    ok("d100 counts once", len([x for x in numbers(g)[0] if x[0] == "d100"]) == 2)

    g.fill("#text", "5d6"); g.press("#text", "Enter"); done(g); g.wait_for_timeout(500)
    ids = g.eval_on_selector_all("#result [data-id]", "l => l.map(b => b.dataset.id)"); before = numbers(g)[0]
    for i in (0, 1):
        at = g.evaluate("id => tray.screenPosition(id)", ids[i]); g.mouse.click(at["x"], at["y"]); g.wait_for_timeout(900)
    ok("a tap holds a die", [x[2] for x in numbers(g)[0]].count("held") == 2, numbers(g)); shot(g, "4-held")
    held = [x[1] for x in numbers(g)[0] if x[2] == "held"]
    for _ in range(3): roll(g)
    now = numbers(g)[0]
    ok("held dice stay, others are thrown", [x[1] for x in now if x[2] == "held"] == held and g.evaluate("recording.faces.length") == 3, now)
    ok("held dice count", sums(g) == [sum(x[1] for x in now)])
    g.click("#release"); ok("release all", not [x for x in numbers(g)[0] if x[2]])
    b = g.locator("#result .numbers button").first; value = numbers(g)[0][0][1]; total = sums(g)[0]; b.click()
    ok("a number can be left out", sums(g) == [total - value] and numbers(g)[0][0][2] == "no")
    b.click(); ok("and counted again", sums(g) == [total])
    b.press("h"); ok("H holds from the keyboard", numbers(g)[0][0][2] == "held")

    g.fill("#text", "2d20kh1+5"); g.press("#text", "Enter"); done(g); n = numbers(g)[0]
    ok("advantage", sums(g) == [max(x[1] for x in n) + 5] and [x[2] for x in n] == ["", "no"]); shot(g, "5-advantage")
    g.click("#newGroup"); g.click('[data-sides="6"]'); g.click('[data-sides="6"]'); g.click("#modMore")
    ok("second group by buttons", g.input_value("#text") == "2d20kh1+5; 2d6+1"); roll(g); shot(g, "6-groups")
    ok("two sums", len(sums(g)) == 2 and sums(g)[1] == sum(x[1] for x in numbers(g)[1]) + 1)
    g.click(".keep"); ok("keep button", g.input_value("#text") == "2d20kh1+5; 2d6kh1+1")

    box = g.locator("#view").bounding_box(); x, y = box["x"] + 60, box["y"] + box["height"] / 2
    g.mouse.move(x, y); g.mouse.down(); g.mouse.move(x + 200, y, steps=4); g.mouse.up(); done(g)
    f = g.evaluate("(() => { const { frames, faces } = recording, n = faces.length * 7; return frames[n * 10] - frames[0]; })()")
    ok("a swipe throws in its direction", f > 3, f)

    for text, part in (("1d7", "d7"), ("abc", "abc"), ("31d6", "30"), ("<img src=x onerror=window.hacked=1>", "img")):
        g.fill("#text", text); g.click("#roll")
        ok(f"refused: {text}", part in g.inner_text("#problem"), g.inner_text("#problem"))
    ok("nothing injected", g.evaluate("window.hacked") is None)

    g.fill("#text", "1d20+7"); g.click("#openSaved"); g.fill("#saveName", "<b>Attack</b>"); g.click("#saveForm button"); shot(g, "7-saved")
    ok("saved, name as plain text", "<b>Attack</b>" in g.inner_text("#savedList")); g.click("#savedDialog [data-close]")
    g.fill("#text", "1d4"); g.click("#quick button"); done(g)
    ok("one tap throws a saved one", numbers(g)[0][0][0] == "d20" and g.input_value("#text") == "1d20+7")
    g.click("#openLast"); ok("last throws", 5 < g.locator("#lastList li").count() <= 20 and "1d20+7" in g.locator("#lastList li").first.inner_text()); g.click("#lastDialog [data-close]")
    g.reload(); ok("remembered after reload", g.input_value("#text") == "1d20+7" and g.locator("#quick button").count() == 1)
    g.click("#openHelp"); ok("manual", g.locator("#manual h3").count() == 14); g.select_option("#lang", "de"); shot(g, "8-help")
    ok("German", "Schütteln" in g.inner_text("#manual")); g.click("#helpDialog [data-close]"); ok("German button", g.inner_text("#roll") == "Würfeln")
    ok("no errors on the page", not g.errors, g.errors)

    # --- shaking ---------------------------------------------------------------------------------
    CALM = "setInterval(() => dispatchEvent(new DeviceMotionEvent('devicemotion', { acceleration: { x: 0, y: 0, z: 0 }, accelerationIncludingGravity: { x: 0, y: 9.8, z: 0 } })), 100)"
    SHAKE = """async () => { const t0 = performance.now();
      while (performance.now() - t0 < 1400) { const t = (performance.now() - t0) / 1000, x = t < 1 ? 25 * Math.sin(25 * t) : 0;
        dispatchEvent(new DeviceMotionEvent('devicemotion', { acceleration: { x, y: 0, z: 0 }, accelerationIncludingGravity: { x, y: 9.8, z: 0 } }));
        await new Promise(r => setTimeout(r, 16)); } }"""
    g = page(); roll(g); g.evaluate(CALM); g.click("#shake"); g.wait_for_selector("#shake[aria-pressed=true]", timeout=3000); ok("shake is on", True)
    g.evaluate("""() => { window.during = []; const o = new MutationObserver(() => window.during.push(!!document.querySelector('.sum'))); o.observe(document.querySelector('#result'), { childList: true }); }""")
    g.evaluate(SHAKE); ok("the old sum is gone while rattling", g.evaluate("during.length > 0 && !during[0]")); done(g); ok("shaking rattles and throws", g.evaluate("rattled") == 1 and len(numbers(g)[0]) == 2)
    g = page(); g.evaluate("window.starts = 0; const add = window.addEventListener; window.addEventListener = function (t, ...a) { if (t === 'devicemotion') starts++; return add.call(this, t, ...a); }; document.querySelector('#shake').click(); document.querySelector('#shake').click();"); g.wait_for_timeout(200)
    ok("a double tap listens once", g.evaluate("starts") == 1, g.evaluate("starts"))
    g = page(); g.click("#shake"); g.wait_for_timeout(1900); ok("no sensor is noticed", "sensor" in g.inner_text("#note") and g.get_attribute("#shake", "aria-pressed") == "false")
    ASK = "window.asked = 0; DeviceMotionEvent.requestPermission = async () => { window.asked++; return '%s'; };"
    g = page(script=ASK % "denied"); g.click("#shake"); g.wait_for_timeout(200); ok("refused access is explained", "refused" in g.inner_text("#note"))
    g = page(script=ASK % "granted"); g.evaluate(CALM); g.click("#shake"); g.wait_for_selector("#shake[aria-pressed=true]", timeout=3000); g.evaluate(SHAKE); done(g); g.reload(); g.wait_for_timeout(300)
    ok("iOS: not asked without a tap", g.evaluate("asked") == 0); g.click("#roll"); ok("iOS: asked again at the first roll", g.evaluate("asked") == 1)

    # --- full screen -------------------------------------------------------------------------------
    def drag(g, x0, y0, x1, y1):
        g.mouse.move(x0, y0); g.mouse.down(); g.mouse.move((x0 + x1) / 2, (y0 + y1) / 2); g.mouse.move(x1, y1); g.mouse.up(); g.wait_for_timeout(150)
    def pixel(g, x, y):                      # what the browser shows, not what the canvas holds
        from PIL import Image; import io
        return Image.open(io.BytesIO(g.screenshot(scale="css"))).convert("RGB").getpixel((int(x), int(y)))
    opened = lambda g: g.evaluate("[...document.querySelectorAll('.open')].map(e => e.id).join()")
    middle = lambda g, s: (lambda b: (b["x"] + b["width"] / 2, b["y"] + b["height"] / 2))(g.locator(s).first.bounding_box())
    g = page(393, 760, "#5d6;2d8", script=ASK % "granted"); small = g.locator("#view").bounding_box(); g.click("#full"); g.wait_for_timeout(500); large = g.locator("#view").bounding_box()
    ok("the tray fills the page", large["width"] == 393 and large["height"] == 760 and small["height"] < 400)
    g.click("#rollBar"); done(g); g.wait_for_timeout(700); shot(g, "10-full")
    RIM = """() => { const v = document.querySelector('#view').getBoundingClientRect(), top = document.querySelector('#top').getBoundingClientRect().bottom, low = document.querySelector('#bottom').getBoundingClientRect().top;
      const x = tray.size.w / 2 + 1.1, z = tray.size.l / 2 + 1.1, p = [[-x, -z], [x, -z], [-x, z], [x, z]].map(([a, b]) => { const q = tray.camera.position.clone().set(a, 2.2, b).project(tray.camera); return [(q.x + 1) / 2 * v.width, (1 - q.y) / 2 * v.height]; });
      return p.every(([a, b]) => a >= -1 && a <= v.width + 1 && b >= top - 1 && b <= low + 1); }"""
    clear = """() => { const top = document.querySelector('#top').getBoundingClientRect().bottom, low = document.querySelector('#bottom').getBoundingClientRect().top;
      return tray.dice.every(d => { const p = tray.screenPosition(d.id); return p.y > top + 8 && p.y < low - 8; }); }"""
    ok("resting dice are clear of the bars", g.evaluate(clear))
    ok("the whole rim lies between the bars", g.evaluate(RIM), g.evaluate(RIM.replace("return p.every", "return JSON.stringify([top, low, p]) || p.every")))
    pill = lambda: g.evaluate("(b => b.left + b.width / 2)(document.querySelector('#bottomGrip i').getBoundingClientRect())")
    ok("the lower handle is in the middle", abs(pill() - 196.5) < 1, pill())
    x, y = middle(g, "#bottomGrip"); drag(g, x, y, x, y - 90); ok("flick up opens the dice", opened(g) == "bottom"); ok("and stays there", abs(pill() - 196.5) < 1, pill()); g.wait_for_timeout(500); ok("resting dice move above the open panel", g.evaluate(clear))
    r, gr, b = pixel(g, 330, g.evaluate("(document.querySelector('#top').getBoundingClientRect().bottom + 70)")); ok("the tray is really on the screen", abs(r - 32) + abs(gr - 18) + abs(b - 10) > 20, (r, gr, b)); shot(g, "11-dice")
    x, y = middle(g, "#bottomGrip"); drag(g, x, y, x, y + 60); ok("flick down closes them", opened(g) == "")
    x, y = middle(g, "#topGrip"); drag(g, x, y, x, y + 80); ok("flick down opens the menu", opened(g) == "top"); shot(g, "12-menu")
    x, y = middle(g, "#topGrip"); drag(g, x, y, x, y - 60); ok("flick up closes it", opened(g) == "")
    before = numbers(g); x, y = middle(g, "#result .numbers button"); drag(g, x, y, x, y + 80)
    ok("a flick on a number opens the menu and leaves the number", opened(g) == "top" and numbers(g) == before)
    g.click("#bottomGrip"); ok("one panel at a time, by tap", opened(g) == "bottom"); g.keyboard.press("Escape"); ok("Escape closes", opened(g) == ""); g.wait_for_timeout(700)
    for i in range(2):
        at = g.evaluate("i => tray.screenPosition(tray.dice.filter(d => !d.held)[0].id)", i); g.mouse.click(at["x"], at["y"]); g.wait_for_timeout(900)
    ok("held dice lie above the bar", [n[2] for r in numbers(g) for n in r].count("held") == 2 and g.evaluate(clear)); shot(g, "13-full-held")
    ok("held numbers are readable", g.evaluate("getComputedStyle(document.querySelector('#result .held')).backgroundColor") == "rgb(224, 165, 38)")
    g.click("#bottomGrip"); drag(g, 200, 250, 200, 120); ok("a swipe on the tray throws and closes the panel", opened(g) == "" and g.query_selector(".sum") is None); done(g); g.wait_for_timeout(700)
    ok("dice ended on their values in full screen", all(d["want"] == d["shown"] for r in g.evaluate("rests") for d in r))
    size = g.evaluate("JSON.stringify(tray.size)"); g.click("#rollBar"); mid = g.evaluate("JSON.stringify(tray.size)"); done(g); g.wait_for_timeout(500)
    ok("the tray keeps its size during a throw", size == mid == g.evaluate("JSON.stringify(tray.size)"))
    g.reload(); g.wait_for_timeout(400); ok("full screen is remembered", g.evaluate("document.querySelector('#app').classList.contains('full')"))
    g.click("#topGrip"); g.click("#full"); g.wait_for_timeout(300); ok("and can be left", g.locator("#view").bounding_box()["height"] < 400 and g.is_visible("#controls")); ok("no errors in full screen", not g.errors, g.errors)
    for w, h in ((320, 568), (852, 393), (1280, 800)):
        g = page(w, h, "#30d6", phone=w < 1000, script=ASK % "granted"); g.click("#full"); g.wait_for_timeout(300); g.click("#rollBar"); done(g); g.wait_for_timeout(900); shot(g, f"14-full-{w}")
        ok(f"30 dice clear of the bars at {w} x {h}", fits(g) and g.evaluate(clear)); ok("whole rim in sight", g.evaluate(RIM))
        ok("sum in sight", g.evaluate("(s => s.getBoundingClientRect().bottom <= document.querySelector('#topGrip').getBoundingClientRect().top)(document.querySelector('.sum'))"))
        g.reload(); g.wait_for_timeout(700); bar = g.evaluate("document.querySelector('#top').offsetHeight"); shot(g, f"16-reopened-{w}")
        ok("reopened in full screen: upper bar as low as before", bar <= 0.3 * h + 40, bar); g.evaluate(SPY); g.click("#rollBar"); done(g); g.wait_for_timeout(700)
        ok("and the whole rim in sight", g.evaluate(RIM))
        g.click("#bottomGrip"); ok("dice panel fits", g.evaluate("document.querySelector('#bottom').getBoundingClientRect().top >= 0 && (r => r.bottom <= innerHeight)(document.querySelector('#roll').getBoundingClientRect())")); shot(g, f"15-dice-{w}")

    # --- skins ---------------------------------------------------------------------------------------
    look = lambda g: g.evaluate("[getComputedStyle(document.documentElement).getPropertyValue('--bg'), getComputedStyle(document.body).backgroundColor, tray?.skin.page.bg].join()")
    for skin, bg, rgb in (("scifi", "#0a0f16", "rgb(10, 15, 22)"), ("dungeon", "#171412", "rgb(23, 20, 18)"), ("classic", "#1d130c", "rgb(29, 19, 12)")):
        g = page(393, 760, "#2d20kh1+5;3d6;2d8;2d10+1d12+1d4+1d100", script=ASK % "granted"); roll(g); before = numbers(g)
        g.click("#openLook"); shot(g, "17-looks"); g.click(f"[data-skin={skin}]"); g.wait_for_timeout(500)
        ok(f"{skin}: page and tray change", look(g) == f"{bg},{rgb},{bg}", look(g)); ok(f"{skin}: the throw stays", numbers(g) == before); shot(g, f"18-{skin}")
        roll(g); ok(f"{skin}: values on top", all(d["want"] == d["shown"] for r in g.evaluate("rests") for d in r))
        g.click("#full"); g.wait_for_timeout(700); shot(g, f"19-{skin}-full"); ok(f"{skin}: rim in sight", g.evaluate(RIM))
        g.reload(); g.wait_for_timeout(300); ok(f"{skin}: remembered", g.evaluate("getComputedStyle(document.body).backgroundColor") == rgb and "full" in g.get_attribute("#app", "class")); ok(f"{skin}: no errors", not g.errors, g.errors)
        g.evaluate("document.querySelector('#openLook').click()"); at = g.evaluate("document.activeElement.dataset.skin"); ok(f"{skin}: the menu opens on the current look", at == skin, at); shot(g, f"20-{skin}-menu")
    g = page(393, 760); g.click("#roll"); g.evaluate("document.querySelector('[data-skin=scifi]').click()"); done(g); ok("no change of skin during a throw", look(g).startswith("#1d130c"))
    for w in (320, 360, 393):
        for lang in ("en-GB", "de-DE"):
            g = page(w, 760, locale=lang); ok(f"header fits {w} px, {lang}", g.evaluate("(h => h.scrollWidth <= h.clientWidth && [...h.children].every(e => e.scrollWidth <= e.clientWidth + 1))(document.querySelector('header'))"))

    # --- sound ---------------------------------------------------------------------------------------
    EAR = """window.heard = []; window.cut = 0; const start = AudioBufferSourceNode.prototype.start, stop = AudioBufferSourceNode.prototype.stop;
      AudioBufferSourceNode.prototype.start = function (t) { heard.push(t - this.context.currentTime); return start.call(this, t); };
      AudioBufferSourceNode.prototype.stop = function () { cut++; return stop.call(this); };"""
    g = page(script=EAR); roll(g); ok("silent unless switched on", g.evaluate("heard.length") == 0)
    g.click("#sound"); g.wait_for_timeout(400); ok("sample when switched on", g.evaluate("heard.length") == 3)
    g.evaluate("heard.length = 0"); roll(g)
    ok("one sound per hit, within the throw", g.evaluate("heard.length === recording.hits.length && Math.max(...heard) <= Math.min(3.6, recording.count / 120 / 0.55) + 0.05"), g.evaluate("[heard.length, recording.hits.length]"))
    g.evaluate("cut = heard.length = 0; recording.hits = []"); g.click("#roll"); g.evaluate("(async () => { while (!(tray.playing && heard.length > 0 && recording.hits.length > 0)) await new Promise(r => setTimeout(r, 20)); })()"); x, y = middle(g, "#view"); g.mouse.click(x, y); done(g)
    ok("skipping cuts the sound", g.evaluate("cut") > 0)
    g.evaluate("heard.length = 0"); g.evaluate(CALM); g.click("#shake"); g.wait_for_selector("#shake[aria-pressed=true]"); g.evaluate(SHAKE); done(g); ok("rattling sounds", g.evaluate("heard.length > recording.hits.length + 5"), g.evaluate("heard.length"))
    g.reload(); ok("sound is remembered", g.get_attribute("#sound", "aria-pressed") == "true"); roll(g); ok("and sounds after the first tap", g.evaluate("heard.length") > 0); ok("no errors with sound", not g.errors, g.errors)

    # --- links, sizes, missing parts ---------------------------------------------------------------
    g = page(link="#2d20kh1+1d4+5;2d6"); ok("link fills in but does not roll", g.input_value("#text") == "2d20kh1+1d4+5; 2d6" and not g.query_selector(".sum"))
    g = page(link="#d%"); ok("link with a bare %", g.input_value("#text") == "1d100")
    for w, h in ((320, 568), (360, 640), (768, 1024), (1280, 800)):
        g = page(w, h, "#2d20kh1+5;4d6+3;5d8", phone=w < 1000); roll(g); shot(g, f"9-{w}")
        ok(f"fits {w} px", fits(g) and (w < 768 or g.evaluate("document.documentElement.scrollHeight <= innerHeight"))); ok(f"no errors at {w} px", not g.errors, g.errors)
    g = page(844, 390); roll(g); ok("sideways: Roll and sum in sight", fits(g) and all(g.evaluate("s => { const r = document.querySelector(s).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }", s) for s in ("#roll", ".sum"))); shot(g, "9-sideways")
    g = page(reduced_motion="reduce"); g.click("#roll"); g.wait_for_selector(".sum", timeout=3000); ok("reduced motion: result without tumbling", g.evaluate("rests.length") == 0)
    g = page(start=False, script="HTMLCanvasElement.prototype.getContext = () => null;"); ok("missing 3D is explained", "3D" in g.inner_text("#note")); g.click("#roll"); g.wait_for_selector(".sum", timeout=3000); ok("works without 3D", len(numbers(g)[0]) == 2)
    c = browser.new_context(); g = c.new_page(); g.route("**/rapier.js", lambda r: r.abort()); g.goto(url); g.click("#roll"); done(g); ok("works without physics", "physics" in g.inner_text("#note"))

    # --- exploding dice --------------------------------------------------------------------------------
    until = lambda g, what: g.evaluate(f"(async () => {{ while (!({what})) await new Promise(r => setTimeout(r, 20)); }})()")     # wait_for_function needs eval, which the page forbids
    DRAWS = "(() => { const list = %s; crypto.getRandomValues = a => { a[0] = list.length ? list.shift() - 1 : 0; return a; }; })()"
    g = page(link="#3d6"); g.click("#explode"); ok("the star makes the group explode", g.input_value("#text") == "3d6!" and g.get_attribute("#explode", "aria-pressed") == "true", g.input_value("#text"))
    g.click("#dice [data-sides='8']"); ok("a die added later explodes too", g.input_value("#text") == "3d6!+1d8!", g.input_value("#text")); g.click("#explode"); ok("and off again", g.input_value("#text") == "3d6+1d8")
    g = page(link="#3d6!+2"); g.evaluate(DRAWS % "[6, 6, 2, 3, 6, 4]"); g.click("#roll"); until(g, "rests.length === 1"); g.wait_for_timeout(250); shot(g, "21-wave"); ok("tells how many follow", g.inner_text("#result") == "2 more…", g.inner_text("#result")); done(g); g.wait_for_timeout(500); shot(g, "22-exploded")
    ok("three throws, one per wave", [len(r) for r in g.evaluate("rests")] == [3, 2, 1], g.evaluate("rests")); ok("every wave shows its values", all(d["want"] == d["shown"] for r in g.evaluate("rests") for d in r))
    ok("chains stand together and count", sums(g) == [29] and [n[1] for n in numbers(g)[0]] == [6, 6, 2, 6, 4, 3], numbers(g)); ok("all in the tray at rest", g.evaluate("tray.dice.length === 6 && new Set(tray.dice.map(d => d.mesh.scale.x)).size === 1"))
    g.click("#result .numbers button"); ok("a chain is left out as one", sums(g) == [15], sums(g)); g.click("#result .numbers button")
    g.wait_for_timeout(500); p1 = g.evaluate("tray.screenPosition('0.0.0.1')"); g.mouse.click(p1["x"], p1["y"]); g.wait_for_timeout(400); ok("and held as one", g.locator("#result .held").count() == 3)
    g.evaluate("rests.length = 0"); g.evaluate(DRAWS % "[1, 2]"); g.click("#roll"); until(g, "rests.length === 1"); done(g); ok("held chain stays, two dice fly", [n[1] for n in numbers(g)[0]] == [6, 6, 2, 2, 1] and len(g.evaluate("rests[0]")) == 2, numbers(g))
    g = page(link="#3d6!"); g.evaluate(DRAWS % "[6, 6, 2, 3, 6, 4]"); g.click("#roll"); g.wait_for_timeout(500); g.click("#roll"); done(g); g.wait_for_timeout(300); ok("one tap skips all waves", len(g.evaluate("rests")) == 1 and g.evaluate("tray.dice.length") == 6); ok("no errors", not g.errors, g.errors)
    g = page(link="#30d4!"); g.evaluate(DRAWS % "Array(500).fill(4)"); g.click("#roll"); g.wait_for_timeout(700); g.click("#roll"); done(g); g.wait_for_timeout(400); ok("a full tray ends it and says so", g.evaluate("tray.dice.length") == 60 and "full" in g.inner_text("#note")); shot(g, "23-sixty"); ok("fits", fits(g))
    g = page(320, 640, "#30d4!"); roll(g); ok("many exploding dice end on their values", all(d["want"] == d["shown"] and d["tilt"] < 4 for r in g.evaluate("rests") for d in r)); ok("fits 320 px", fits(g)); shot(g, "24-explode-320")
    g = page(393, 760, "#6d6!", script=ASK % "granted"); g.click("#full"); g.wait_for_timeout(300); g.evaluate(DRAWS % "[6, 5, 4, 3, 2, 1, 1]"); g.click("#rollBar"); done(g); g.wait_for_timeout(500); ok("full screen: whole rim in sight", g.evaluate(RIM)); shot(g, "25-explode-full")
    g = page(reduced_motion="reduce", link="#2d6!"); g.evaluate(DRAWS % "[6, 1, 2]"); g.click("#roll"); g.wait_for_selector(".sum"); ok("reduced motion: exploded dice are there", sums(g) == [9] and g.evaluate("tray.dice.every(d => d.mesh.scale.x > 0.5)"))

    # --- own dice --------------------------------------------------------------------------------------
    GAME = {"diceViews": 1, "name": "Test game", "dice": [
        {"name": "Courage", "sides": 6, "colour": "#2e7d4f", "faces": ["⚔⚔", "⚔", "⚔☠", "☠", "", ""]},
        {"name": "Fate +/-", "sides": 6, "colour": None, "faces": [["+", 1], ["+", 1], ["−", -1], ["−", -1], "", ""]},
        {"name": "Doom", "sides": 12, "colour": "#5b2a86", "faces": ["☠", "☠☠", "★", "", "☠", "★★", "☠★", "", "☠", "", "★", "☠"]},
        {"name": "Tiny", "sides": 4, "colour": "#e3c21f", "faces": ["♥", "♣♣", "", "♠"]}, {"name": "Eight", "sides": 8, "colour": "#a3161f", "faces": ["⚔"] * 4 + ["⚔⚔"] * 4},
        {"name": "Ten", "sides": 10, "colour": "#1b1b1f", "faces": ["★"] * 5 + ["☠☠"] * 5}, {"name": "Twenty", "sides": 20, "colour": "#efe6d2", "faces": ["◆"] * 10 + ["◆◇"] * 10}]}
    code = base64.urlsafe_b64encode(json.dumps(GAME, ensure_ascii=False).encode()).decode().rstrip("=")
    tallies = lambda g: g.eval_on_selector_all(".tally span", "l => l.map(e => e.textContent.replaceAll('\\uFE0E', ''))")
    inside = lambda g: g.evaluate("(d => d.scrollWidth <= d.clientWidth)(document.querySelector('#ownDialog'))")

    g = page(393, 760, permissions=["clipboard-read", "clipboard-write"]); g.click("#ownDice"); shot(g, "30-no-sets"); g.click("#ownDialog button:text('New set')")
    ok("a new set has one blank die", g.locator(".sides button").count() == 6 and g.inner_text("#ownDice") == "My set", g.inner_text("#ownDice"))
    g.fill("#ownDialog input >> nth=0", "Quest"); g.fill("#ownDialog input >> nth=1", "Hero"); ok("names reach buttons at once", g.inner_text(".view .chips button >> nth=0") == "Hero")
    pal = lambda s: g.locator(".palette button").filter(has_text=s).first.click()
    pal("⚔"); pal("⚔"); g.click(".sides button >> nth=1"); pal("☠"); g.click(".sides button >> nth=2"); g.fill(".side input", "🔥"); g.click(".sides button >> nth=3"); pal("+"); g.click(".number button >> nth=1")
    ok("sides show what was chosen", [x.replace("\ufe0e", "").strip() for x in g.eval_on_selector_all(".sides .shape", "l => l.map(e => e.textContent)")] == ["⚔⚔", "☠", "🔥", "+", "", ""], g.eval_on_selector_all(".sides .shape", "l => l.map(e => e.textContent)"))
    ok("the side in work is marked", g.get_attribute(".sides button >> nth=3", "aria-pressed") == "true"); ok("a side can have a number", g.inner_text(".number output") == "1"); g.click(".swatch >> nth=4"); shot(g, "31-designer"); ok("designer fits", inside(g) and fits(g))
    g.click("#ownDialog button:text('+ Die')"); g.fill("#ownDialog input >> nth=1", "hero"); ok("a taken name is refused", g.locator("#ownDialog .alarm:visible").count() == 1 and "Die" in g.inner_text(".view .chips button >> nth=1")); g.click("#ownDialog button:text-is('d20')"); ok("another shape has its sides", g.locator(".sides button").count() == 20); g.click(".sides button >> nth=2"); shot(g, "32-designer-d20"); ok("sides and palette are in sight together", g.evaluate("(d => ['.sides', '.palette'].every(s => { const r = document.querySelector(s).getBoundingClientRect(), b = d.getBoundingClientRect(); return r.top >= b.top - 1 && r.bottom <= b.bottom + 1; }))(document.querySelector('#ownDialog'))"))
    g.click("#ownDialog button:text('Delete die')"); ok("deleting asks first", g.locator(".view .chips >> nth=0").locator("button").count() == 3); g.click("#ownDialog button:text('Really delete?')"); ok("and then deletes", g.locator(".view .chips >> nth=0").locator("button").count() == 2)
    with g.expect_download() as d: g.click("#ownDialog button:text('Save file')")
    saved = json.loads(Path(d.value.path()).read_text()); ok("the file holds the set", d.value.suggested_filename == "Quest.dice.json" and saved["dice"][0] == {"name": "Hero", "sides": 6, "colour": "#a3161f", "faces": ["⚔⚔", "☠", "🔥", ["+", 1], "", ""]}, saved)
    g.click("#ownDialog button:text('Copy link')"); g.wait_for_timeout(200); link = g.evaluate("navigator.clipboard.readText()"); ok("the link holds the set", re.fullmatch(re.escape(url) + r"#~[\w-]+", link) is not None, link)
    g.click("#ownDialog button:text('Done')"); g.click("#dice [data-own=Hero]"); g.click("#dice [data-own=Hero]"); ok("own dice go into the throw", g.input_value("#text") == "1d20+1d4+2[Hero]", g.input_value("#text")); ok("they do not explode", (g.click("#explode"), g.input_value("#text"))[1] == "1d20!+1d4!+2[Hero]")
    g.fill("#text", "2[Hero]"); g.press("#text", "Tab"); ok("no star for own dice alone", g.is_disabled("#explode")); roll(g) if False else (g.click("#roll"), g.wait_for_selector(".total", timeout=90000), g.wait_for_timeout(400)); ok("sum and symbols appear", g.locator(".total").count() == 1 and g.locator(".sum").count() == 1); ok("top sides are the drawn ones", all(d["want"] == d["shown"] for r in g.evaluate("rests") for d in r))
    g.click("#openSaved"); g.fill("#saveName", "Test"); g.click("#saveForm button"); g.click("#savedList button:text('Copy link')"); g.wait_for_timeout(200); throw = g.evaluate("navigator.clipboard.readText()"); g.click("#savedDialog [data-close]")
    g.click("#editOwn"); g.click(".sets button:text('Edit')"); g.fill("#ownDialog input >> nth=1", "Knight$&"); g.click("#ownDialog button:text('Done')"); g.wait_for_timeout(100); ok("renaming reaches throw and saved throws", g.input_value("#text") == "2[Knight$&]" and "2[Knight$&]" in g.evaluate("localStorage['dice-views']"), g.input_value("#text"))
    g.reload(); ok("set, throw and row are remembered", g.input_value("#text") == "2[Knight$&]" and g.locator("#dice [data-own^=Knight]").count() == 1); g.click("#ownDice"); ok("the set's button brings the usual dice back", g.locator("#dice [data-sides='20']").count() == 1)
    g.evaluate(SPY); g.click("#quick button"); g.wait_for_selector(".total", timeout=90000); ok("saved throw with own dice rolls", not g.errors, g.errors)
    g.click("#ownDice"); g.click("#editOwn"); g.click("#ownDialog button:text('Without own dice')"); ok("without a set its dice leave the throw", g.input_value("#text") == "" and g.inner_text("#ownDice") == "Own dice", g.input_value("#text")); g.click("#quick button"); g.wait_for_selector(".total", timeout=90000); ok("a saved throw brings its set back", g.input_value("#text") == "2[Knight$&]")

    g = page(393, 760, link=throw[len(url):], permissions=["clipboard-read"]); ok("a foreign set is shown first, from its top", g.evaluate("document.querySelector('#ownDialog').scrollTop") == 0 and g.is_visible("#ownDialog .shape") and "Quest" in g.inner_text("#ownDialog") and g.input_value("#text") == "1d20+1d4"); g.click("#ownDialog button:text('Cancel')"); ok("and can be refused", g.evaluate("JSON.parse(localStorage['dice-views'] ?? '{}').sets?.length ?? 0") == 0)
    g.wait_for_timeout(200); ok("a refused set is not offered on every reload", "~" not in g.url, g.url); g.goto(throw); g.click("#ownDialog button:text-is('Add')"); ok("added, with the throw that came along", g.input_value("#text") == "2[Hero]", g.input_value("#text")); g.goto(throw); g.wait_for_timeout(200); ok("a known set is not asked for again", not g.is_visible("#ownDialog") and g.evaluate("JSON.parse(localStorage['dice-views']).sets.length") == 1)
    g.goto("about:blank"); g.goto(url + "#~abc"); g.wait_for_timeout(200); ok("a broken link says so", "not a set" in g.inner_text("#ownDialog"))

    evil = {"diceViews": 1, "name": "<img src=x onerror=window.bad=1>", "dice": [{"name": "\u202e<b>x</b>", "sides": 4, "colour": None, "faces": ["<", "\u202e\u200b", "S", ""]}]}
    g = page(393, 760); g.click("#ownDice"); g.set_input_files("#ownDialog input[type=file]", {"name": "a.json", "mimeType": "application/json", "buffer": json.dumps(evil).encode()}); g.wait_for_timeout(200); shot(g, "33-foreign")
    ok("texts of a foreign set stay texts", g.locator("#ownDialog img, #ownDialog b").count() == 0 and "\u202e" not in g.inner_text("#ownDialog") and g.evaluate("window.bad === undefined"), g.inner_text("#ownDialog"))
    g.click("#ownDialog button:text('Cancel')"); g.click("#ownDice"); g.set_input_files("#ownDialog input[type=file]", {"name": "a.json", "mimeType": "application/json", "buffer": b"{"}); g.wait_for_timeout(200); ok("a wrong file says so", "not a set" in g.inner_text("#ownDialog")); ok("no errors", not g.errors, g.errors)

    for skin in ("classic", "scifi", "dungeon"):
        g = page(393, 760, link="#2[Courage]+2[Fate +/-];[Doom]+[Tiny]+[Eight];[Ten]+[Twenty]~" + code); g.click("#ownDialog button:text-is('Add')"); g.evaluate(f"document.querySelector('[data-skin={skin}]').click()"); g.evaluate(DRAWS % "[1, 3, 1, 3, 7, 2, 5, 6, 11]"); g.click("#roll"); g.wait_for_selector(".total", timeout=90000); g.wait_for_timeout(500); shot(g, f"34-own-{skin}")
        ok(f"{skin}: symbols counted per group", tallies(g) == ["⚔ 3", "☠ 1", "☠ 1", "★ 1", "♣ 2", "⚔ 2", "☠ 2", "◆ 1", "◇ 1"] and sums(g) == [0], [tallies(g), sums(g)]); ok(f"{skin}: right sides up", all(d["want"] == d["shown"] for r in g.evaluate("rests") for d in r)); ok(f"{skin}: fits", fits(g) and not g.errors, g.errors)
    g.click("#ownDice"); g.click("#ownDice"); ok("row of many own dice stays one line", g.evaluate("(l => new Set([...l].map(e => e.getBoundingClientRect().top)).size)(document.querySelectorAll('#dice .add'))") == 1)
    for lang in ("en-GB", "de-DE"):
        g = page(320, 640, link="#2[Doom]~" + code, locale=lang); shot(g, f"35-offer-{lang}"); ok(f"offer fits 320 px, {lang}", inside(g)); g.click("#ownDialog .roll"); g.click("#editOwn"); ok(f"list fits 320 px, {lang}", inside(g)); shot(g, f"36-list-{lang}"); g.click(".sets li:last-child button:last-child"); ok(f"designer fits 320 px, {lang}", inside(g)); shot(g, f"37-designer-{lang}")
    g = page(393, 760, "#3[Doom]+2[Courage]~" + code, script=ASK % "granted"); g.click("#ownDialog .roll"); g.click("#full"); g.wait_for_timeout(400); g.click("#rollBar"); w0 = g.evaluate("[tray?.size?.w ?? 0]"); g.wait_for_selector("#top .total .tally", timeout=90000); g.wait_for_timeout(900); ok("full screen with own dice: rim in sight", g.evaluate(RIM)); shot(g, "38-own-full")
    g = page(393, 760, start=False, script="HTMLCanvasElement.prototype.getContext = () => null;", link="#2[Doom]~" + code); g.click("#ownDialog .roll"); g.click("#roll"); g.wait_for_selector(".total", timeout=3000); ok("own dice work without 3D", g.locator("#result .numbers button").count() == 2)

    # --- symbols, and own dice: found on the iPad and in the review -------------------------------------
    FLAT = "const p = Object.getOwnPropertyDescriptor(TextMetrics.prototype, 'actualBoundingBoxDescent'); Object.defineProperty(TextMetrics.prototype, 'actualBoundingBoxDescent', { get() { return Math.max(0, p.get.call(this)); } });"      # as on the iPad
    signs = {"diceViews": 1, "name": "Signs", "dice": [{"name": "D", "sides": 6, "colour": "#ffffff", "faces": ["−", "+", "★", "☠", ["", -1], "♥"]}]}
    pack = lambda x: base64.urlsafe_b64encode(json.dumps(x, ensure_ascii=False).encode()).decode().rstrip("=")
    g = page(link="#1[D]~" + pack(signs), script=FLAT); g.click("#ownDialog .roll"); roll_own = lambda g: (g.click("#roll"), g.wait_for_selector(".total", timeout=90000), g.wait_for_timeout(300)); roll_own(g)
    ink = g.evaluate("""() => { const c = tray.dice[0].mesh.material.map.image, n = 3, s = c.width / n, d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        return Array.from({ length: 6 }, (_, f) => { let l = 1e9, r = 0, t = 1e9, b = 0; for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) if (d[((Math.floor(f / n) * s + y) * c.width + (f % n) * s + x) * 4] < 100) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); } return { x: (l + r) / 2 / s, y: (t + b) / 2 / s, size: Math.max(r - l, b - t) / s }; }); }""")
    ok("every symbol sits in the middle of its side", all(abs(f["x"] - 0.5) < 0.02 and abs(f["y"] - 0.5) < 0.02 for f in ink), ink)
    big = [f["size"] for i, f in enumerate(ink) if i != 2]; ok("and all symbols are about as large", max(big) < 1.05 * min(big), ink)      # 2: the side with the number -1

    g = page(link="#1[Hero]~" + pack({"diceViews": 1, "name": "Game", "dice": [{"name": "Hero", "sides": 6, "colour": None, "faces": ["⚔"] * 6}]})); g.click("#ownDialog .roll"); g.click("#editOwn"); g.click(".sets li:last-child button:last-child"); g.locator(".palette button").nth(2).click(); g.click("#ownDialog button:text('Done')"); g.wait_for_timeout(100); g.fill("#text", "2[Hero]"); g.press("#text", "Tab"); g.reload(); g.wait_for_timeout(300)
    ok("a set added by link and then changed is not offered again", not g.is_visible("#ownDialog") and g.input_value("#text") == "2[Hero]", [g.is_visible("#ownDialog"), g.input_value("#text")])
    if g.is_visible("#ownDialog"): g.click("#ownDialog button:text('Cancel')")
    g.fill("#text", "2[Hero]++1"); g.press("#text", "Tab"); ok("messages name the die, not a number", "Hero" in g.inner_text("#problem"), g.inner_text("#problem")); g.fill("#text", "2[Hero]"); g.press("#text", "Tab")
    g.click("#openSaved"); g.fill("#saveName", "Two"); g.click("#saveForm button"); g.click("#savedDialog [data-close]"); g.click("#editOwn"); g.click(".sets li:last-child button:last-child")
    ok("a name field takes no more than a name may have", g.get_attribute("#ownDialog input >> nth=1", "maxlength") == "16"); g.click("#ownDialog button:text('Delete set')"); g.click("#ownDialog button:text('Really delete?')"); g.click("#ownDialog button:text('Close')"); g.wait_for_timeout(100)
    g.click("#openSaved"); ok("saved throws of a deleted set go with it", g.locator("#savedList button").count() == 0); ok("no errors", not g.errors, g.errors)

    g = page(393, 760, link="#2[Courage]~" + code, script=ASK % "granted"); g.click("#ownDialog .roll"); g.click("#full"); g.wait_for_timeout(300); h0 = g.evaluate("document.querySelector('#result').style.minHeight"); g.evaluate("document.querySelector('#editOwn').click()"); g.click(".sets li:last-child button:last-child")
    for i, s in enumerate("★☆✦✚✖●"): g.click(f".sides button >> nth={i}"); g.locator(".palette button").filter(has_text=s).first.click()
    g.click("#ownDialog button:text('Done')"); g.wait_for_timeout(300); ok("full screen keeps room for the new symbols", g.evaluate("document.querySelector('#result').style.minHeight") != h0, h0)

    g = page(393, 760, link="#1[Courage]~" + code); g.click("#ownDialog .roll"); roll_own(g); other = g.context.new_page(); other.goto(url); other.wait_for_selector("#roll:not(:empty)"); other.click("#editOwn"); other.click(".sets li:last-child button:last-child"); other.fill("#ownDialog input >> nth=1", "Valour"); other.click("#ownDialog button:text('Done')"); other.wait_for_timeout(200); g.bring_to_front(); g.wait_for_timeout(300); roll_own(g)
    ok("another tab does not undo changes to a set", g.evaluate("JSON.parse(localStorage['dice-views']).sets[0].dice[0].name") == "Valour" and g.input_value("#text") == "1[Valour]", g.input_value("#text")); ok("no errors with two tabs", not g.errors, g.errors)

    g = page(link="#1[Courage]~" + code); g.click("#ownDialog .roll"); roll_own(g); g.evaluate("""async () => { window.made = new Set(); const { faceText } = await import('./sets.js'); const dice = tray.dice.map(d => d);
        const base = { id: '0.0.0', chain: '0.0.0', group: 0, sides: 20, value: 1, held: false, counts: true };
        for (let i = 0; i < 60; i++) { tray.set([{ ...base, own: { name: 'x', sides: 20, colour: '#123456', faces: Array.from({ length: 20 }, () => ({ s: [String.fromCharCode(65 + i % 26)], v: i })) } }]); const m = tray.dice[0].mesh.material.map; m.addEventListener('dispose', () => made.delete(m)); made.add(m); } }""")
    ok("pictures of dice no longer used are given back", g.evaluate("made.size") <= 30, g.evaluate("made.size"))

    g = page(link="#1[Courage]~" + code, script=ASK % "granted"); g.click("#ownDialog .roll"); roll_own(g); g.evaluate(CALM); g.click("#shake"); g.wait_for_selector("#shake[aria-pressed=true]"); g.evaluate("""() => { for (let i = 0; i < 6; i++) { const x = i % 2 ? 20 : -20; dispatchEvent(new DeviceMotionEvent('devicemotion', { acceleration: { x, y: 0, z: 0 }, accelerationIncludingGravity: { x, y: 9.8, z: 0 } })); } document.querySelector('#editOwn').click(); }"""); g.evaluate("rests.length = 0"); g.wait_for_timeout(1500)
    ok("no throw behind an open dialog", g.is_visible("#ownDialog") and g.evaluate("rests.length") == 0 and not g.evaluate("tray.rattling || tray.moving"), g.evaluate("[rests.length, tray.rattling, tray.moving]"))

    # --- found in the review of 2026-12-31 -----------------------------------------------------------
    where = lambda g: g.evaluate("tray.dice.map(d => ({ want: d.body.number, x: d.mesh.position.x, z: d.mesh.position.z, s: d.mesh.scale.x }))")
    g = page(reduced_motion="reduce"); g.click("#roll"); g.wait_for_selector(".sum"); g.click("#result .numbers button"); g.wait_for_timeout(300)
    ok("reduced motion: dice stay visible after a tap on a number", all(isinstance(v, (int, float)) and v == v for d in where(g) for v in d.values()), where(g))
    g = page(); roll(g); before = where(g); g.fill("#text", "nonsense"); g.click("#roll"); g.wait_for_timeout(300); ok("a refused text leaves the last throw in the tray", [d["want"] for d in where(g)] == [d["want"] for d in before], where(g))
    g = page(); g.click("#newGroup"); roll(g); ok("an empty new group has no sum", len(sums(g)) == 1, sums(g))
    g = page(link="#1d20+1d12+1d10+1d8+1d6+1d4;2d20kh1+1d12+1d10+1d8+1d6+1d4"); g.click("#openSaved")
    for _ in range(2): g.click("#saveForm button")
    ok("a long throw is saved once", g.locator("#savedList li").count() == 1, g.locator("#savedList li").count())
    g = page(); roll(g); x, y = middle(g, "#view"); g.click("#result .numbers button"); g.mouse.click(x, y - 100); g.wait_for_timeout(500); ok("a tap during a small movement skips only that", g.evaluate("!tray.skip"))
    g = page(script=ASK % "granted"); roll(g); g.evaluate(CALM); g.click("#shake"); g.wait_for_selector("#shake[aria-pressed=true]"); g.evaluate("""() => { for (let i = 0; i < 6; i++) { const x = i % 2 ? 20 : -20;
        dispatchEvent(new DeviceMotionEvent('devicemotion', { acceleration: { x, y: 0, z: 0 }, accelerationIncludingGravity: { x, y: 9.8, z: 0 } })); } }"""); rattles = g.evaluate("tray.rattling"); g.evaluate("document.querySelector('#shake').click()"); g.wait_for_timeout(600)
    ok("switching Shake off ends the rattling", rattles and not g.evaluate("tray.rattling"), rattles)
    g = page(); roll(g); g.evaluate("""async () => { const l = tray.renderer.getContext().getExtension('WEBGL_lose_context'); window.drawn = 0; l.loseContext(); await new Promise(r => setTimeout(r, 300));
        const draw = tray.draw; tray.draw = function () { drawn++; return draw.call(this); }; l.restoreContext(); await new Promise(r => setTimeout(r, 600)); }"""); ok("picture comes back after the graphics memory was lost", g.evaluate("drawn") > 0); ok("no errors then", not g.errors, g.errors)
    g = page(); g.click("#roll"); g.evaluate("(async () => { while (!tray.playing) await new Promise(r => setTimeout(r, 5)); })()"); g.evaluate("window.was = tray.size.w"); g.set_viewport_size({"width": 700, "height": 700}); g.wait_for_timeout(700); ok("turning the phone while dice roll keeps their tray", g.evaluate("!tray.playing || tray.size.w === was")); done(g); g.wait_for_timeout(500); ok("and adapts it afterwards", g.evaluate("tray.size.w !== was"))
    g = page(); g.focus("#dice [data-sides='6']"); g.keyboard.press("Enter"); g.keyboard.press("Enter"); ok("the keyboard keeps its place", g.input_value("#text") == "1d20+1d4+2d6", g.input_value("#text"))
    g = page(); g.evaluate("(async () => { const { Tray } = await import('./tray.js'); Tray.prototype.arena = () => { throw new Error('physics broke'); }; })()"); g.click("#roll"); g.wait_for_timeout(1500); ok("a failing simulation still gives the result", len(sums(g)) == 1)

    # --- offline, on a copy prepared like the deployment ----------------------------------------------
    copy = Path(tempfile.mkdtemp()) / "site"; shutil.copytree(SITE, copy)
    steps = re.findall(r"^\s+(sed -i .*|test .*|grep -q .*|! grep .*)$", (SITE.parent / ".github/workflows/pages.yml").read_text(), re.M)
    import subprocess
    subprocess.run(["bash", "-ec", "\n".join(steps)], cwd=copy.parent, env={**os.environ, "GITHUB_SHA": "abcdef0123"}, check=True)
    server2, url2 = serve(copy)
    for old in browser.contexts: old.close()
    c = browser.new_context(); g = c.new_page(); errors = []; g.on("pageerror", lambda e: errors.append(str(e)))
    g.goto(url2); g.evaluate("navigator.serviceWorker.ready.then(() => true)"); g.wait_for_timeout(500)
    ok("every script loaded once, with version", g.evaluate("(() => { const l = performance.getEntriesByType('resource').map(r => r.name).filter(n => n.includes('.js') && !n.includes('sw.js')); return l.every(n => n.endsWith('?v=abcdef0')) && new Set(l).size === l.length; })()"))
    server2.shutdown(); server2.server_close()
    g.reload(); g.click("#roll"); done(g); ok("works offline", len(sums(g)) == 1 and "physics" not in g.inner_text("body")); ok("no errors offline", not errors, errors)

    # --- a new version while the browser still has the old page in its cache --------------------------------
    class Cached(Quiet):
        def end_headers(self): self.send_header("Cache-Control", "no-cache" if "sw.js" in self.path else "max-age=600"); super().end_headers()
    folder = Path(tempfile.mkdtemp()); copy = folder / "site"
    def deploy(version):
        shutil.rmtree(copy, ignore_errors=True); shutil.copytree(SITE, copy)
        lines = re.findall(r"^\s+(sed -i .*)$", (SITE.parent / ".github/workflows/pages.yml").read_text(), re.M)
        subprocess.run(["bash", "-ec", "\n".join(lines)], cwd=folder, env={**os.environ, "GITHUB_SHA": version}, check=True)
    deploy("1111111"); s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Cached, directory=str(copy))); threading.Thread(target=s.serve_forever, daemon=True).start(); url3 = f"http://127.0.0.1:{s.server_port}/"
    c = browser.new_context(); g = c.new_page(); g.goto(url3); g.evaluate("navigator.serviceWorker.ready.then(() => true)"); g.wait_for_timeout(500)
    deploy("2222222"); g.goto("about:blank"); g.goto(url3); g.wait_for_timeout(500); g.evaluate("navigator.serviceWorker.getRegistration().then(r => r.update()).then(() => true)"); g.wait_for_timeout(3000)
    ok("the store of the new version holds the new page", g.evaluate("caches.keys().then(async k => k.length === 1 && k[0].endsWith('2222222') && (await (await (await caches.open(k[0])).match('./')).text()).includes('?v=2222222'))"), g.evaluate("caches.keys()")); s.shutdown(); s.server_close()
    browser.close()
print(f"{checks} checks passed")
