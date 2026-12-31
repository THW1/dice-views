#!/usr/bin/env python3
# === CONTEXT ===
# Purpose:     Run the whole page in a browser at phone and desktop width; screenshots go to the folder given as argument.
# Decisions:   Tray.prototype is wrapped from outside to look at the dice at the moment they come to rest,
#              so app.js and tray.js need no test hook.
#              Shaking is played with made-up motion events; a real sensor cannot be tested here.
#              The offline check runs on a copy with versions filled in, as the deployment does.
# Constraints: pip install playwright; uses installed Chrome (CHROME=/path) with software WebGL, so it is slow.
# Limitations: No Safari.
# Tests:       python3 tools/test_page.py [screenshot folder]
# === END CONTEXT ===
import functools, http.server, os, re, shutil, sys, tempfile, threading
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

SPY = """async () => {
  const { Tray } = await import('./tray.js'), { SHAPES, topFace } = await import('./shapes.js');
  window.rests = [];
  const line = Tray.prototype.lineUp, play = Tray.prototype.play, rattle = Tray.prototype.rattle;
  Tray.prototype.play = async function (r) { window.tray = this; this.playing = true; window.recording = r; await play.call(this, r); this.playing = false; };
  Tray.prototype.rattle = function () { window.rattled = (window.rattled ?? 0) + 1; return rattle.call(this); };
  Tray.prototype.lineUp = function (s) {
    if (this.playing) window.rests.push(this.dice.filter(d => !d.held).map(d => {
      const s = SHAPES[d.body.sides], q = d.mesh.quaternion, top = topFace(s, [q.x, q.y, q.z, q.w]);
      return { want: d.body.number, shown: s.faces[top.face].number, tilt: top.tilt };
    }));
    return line.call(this, s);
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
    g.click("#openHelp"); ok("manual", g.locator("#manual h3").count() == 9); g.select_option("#lang", "de"); shot(g, "8-help")
    ok("German", "Schütteln" in g.inner_text("#manual")); g.click("#helpDialog [data-close]"); ok("German button", g.inner_text("#roll") == "Würfeln")
    ok("no errors on the page", not g.errors, g.errors)

    # --- shaking ---------------------------------------------------------------------------------
    SHAKE = """async () => { const t0 = performance.now();
      while (performance.now() - t0 < 1400) { const t = (performance.now() - t0) / 1000, x = t < 1 ? 25 * Math.sin(25 * t) : 0;
        dispatchEvent(new DeviceMotionEvent('devicemotion', { acceleration: { x, y: 0, z: 0 }, accelerationIncludingGravity: { x, y: 9.8, z: 0 } }));
        await new Promise(r => setTimeout(r, 16)); } }"""
    g = page(); g.click("#shake"); g.wait_for_selector("#shake[aria-pressed=true]", timeout=3000); ok("shake is on", True)
    g.evaluate(SHAKE); done(g); ok("shaking rattles and throws", g.evaluate("rattled") == 1 and len(numbers(g)[0]) == 2)
    g = page(); g.evaluate("window.starts = 0; const add = window.addEventListener; window.addEventListener = function (t, ...a) { if (t === 'devicemotion') starts++; return add.call(this, t, ...a); }; document.querySelector('#shake').click(); document.querySelector('#shake').click();"); g.wait_for_timeout(200)
    ok("a double tap listens once", g.evaluate("starts") == 1, g.evaluate("starts"))
    g = page(); g.click("#shake"); g.wait_for_timeout(1900); ok("no sensor is noticed", "sensor" in g.inner_text("#note") and g.get_attribute("#shake", "aria-pressed") == "false")
    ASK = "window.asked = 0; DeviceMotionEvent.requestPermission = async () => { window.asked++; return '%s'; };"
    g = page(script=ASK % "denied"); g.click("#shake"); g.wait_for_timeout(200); ok("refused access is explained", "refused" in g.inner_text("#note"))
    g = page(script=ASK % "granted"); g.click("#shake"); g.wait_for_selector("#shake[aria-pressed=true]", timeout=3000); g.evaluate(SHAKE); done(g); g.reload(); g.wait_for_timeout(300)
    ok("iOS: not asked without a tap", g.evaluate("asked") == 0); g.click("#roll"); ok("iOS: asked again at the first roll", g.evaluate("asked") == 1)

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

    # --- offline, on a copy prepared like the deployment ----------------------------------------------
    copy = Path(tempfile.mkdtemp()) / "site"; shutil.copytree(SITE, copy)
    steps = re.findall(r"^\s+(sed -i .*|test .*|grep -q .*|! grep .*)$", (SITE.parent / ".github/workflows/pages.yml").read_text(), re.M)
    import subprocess
    subprocess.run(["bash", "-ec", "\n".join(steps)], cwd=copy.parent, env={**os.environ, "GITHUB_SHA": "abcdef0123"}, check=True)
    server2, url2 = serve(copy)
    c = browser.new_context(); g = c.new_page(); errors = []; g.on("pageerror", lambda e: errors.append(str(e)))
    g.goto(url2); g.evaluate("navigator.serviceWorker.ready.then(() => true)"); g.wait_for_timeout(500)
    ok("every script loaded once, with version", g.evaluate("(() => { const l = performance.getEntriesByType('resource').map(r => r.name).filter(n => n.includes('.js') && !n.includes('sw.js')); return l.every(n => n.endsWith('?v=abcdef0')) && new Set(l).size === l.length; })()"))
    server2.shutdown(); server2.server_close()
    g.reload(); g.click("#roll"); done(g); ok("works offline", len(sums(g)) == 1 and "physics" not in g.inner_text("body")); ok("no errors offline", not errors, errors)
    browser.close()
print(f"{checks} checks passed")
