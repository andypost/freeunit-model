"""Touch, click and type in the 3D scene the way a visitor does.

Needs Playwright and Chromium; without them the tests are skipped, unless
SCENE_BROWSER=required. SCENE_CHROMIUM names another Chromium binary.
"""

import functools
import http.server
import os
import threading
from pathlib import Path

import pytest

SCENE = Path(__file__).resolve().parent.parent / "docs" / "scene"

if os.environ.get("SCENE_BROWSER") == "required":
    from playwright import sync_api
else:
    sync_api = pytest.importorskip("playwright.sync_api")


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@pytest.fixture(scope="module")
def url():
    handler = functools.partial(Quiet, directory=str(SCENE))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_address[1]}/index.html"
    server.shutdown()


@pytest.fixture(scope="module")
def browser():
    with sync_api.sync_playwright() as p:
        try:
            b = p.chromium.launch(
                executable_path=os.environ.get("SCENE_CHROMIUM"),
                args=["--use-gl=angle", "--use-angle=swiftshader",
                      "--enable-unsafe-swiftshader"])
        except sync_api.Error as e:
            if os.environ.get("SCENE_BROWSER") == "required":
                raise
            pytest.skip(f"no Chromium: {e}")
        yield b
        b.close()


class Visitor:
    """A finger, a mouse and a keyboard. The scene moves only in run()."""

    def __init__(self, page, cdp):
        self.page, self.cdp = page, cdp

    def run(self, seconds=3):
        self.page.evaluate("s => scene.go(s)", seconds)

    def layer(self, name):
        """Turn a layer on or off; the row of layers is folded at first."""
        if self.page.get_attribute("#all", "aria-expanded") == "false":
            self.page.click("#all")
        self.page.click(f"#layers [data-l={name}]")

    def label(self, name):
        """The middle of a visible label."""
        spot = self.page.evaluate("""name => {
            const e = [...document.querySelectorAll('#words button')].find(
                b => b.textContent === name
                  && getComputedStyle(b).visibility === 'visible');
            if (!e) return null;
            const r = e.getBoundingClientRect();
            return [r.x + r.width / 2, r.y + r.height / 2]}""", name)
        assert spot, f"no label {name}"
        return spot

    def finger(self, spot, ms=80, shake=0):
        def send(kind, points):
            self.cdp.send("Input.dispatchTouchEvent",
                          {"type": kind, "touchPoints": points})

        x, y = spot
        send("touchStart", [{"x": x, "y": y}])
        if shake:
            send("touchMove", [{"x": x + shake, "y": y}])
        self.page.wait_for_timeout(ms)
        send("touchEnd", [])

    def tab(self, name):
        """Touch a tab of the panel."""
        self.page.tap(f"#tabs [data-tab={name}]")

    @property
    def panel(self):
        """What the panel shows: a tab, a card or nothing."""
        return self.page.evaluate("""() => {
            const e = [...document.querySelectorAll('#panel [data-p], #sheet')]
                .filter(e => !e.hidden);
            return e.map(x => x.dataset.p || 'card').join()}""")

    @property
    def place(self):
        return self.page.evaluate("scene.inn")

    @property
    def sheet(self):
        """The name on the open sheet, or None."""
        return self.page.evaluate(
            "document.getElementById('sheet').hidden"
            " ? null : document.getElementById('nm').value")


@pytest.fixture
def visit(browser, url):
    opened = []

    def go(place=""):
        context = browser.new_context(
            viewport={"width": 400, "height": 800}, locale="en-US",
            has_touch=True, is_mobile=True)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(e.message))
        page.route("**/*google*/**", lambda route: route.abort())
        page.goto(url + place)
        page.wait_for_function("window.scene")
        page.evaluate("scene.stop()")
        visitor = Visitor(page, context.new_cdp_session(page))
        visitor.run()
        opened.append((context, errors))
        return visitor

    yield go
    for context, errors in opened:
        context.close()
        assert not errors


@pytest.mark.parametrize("ms, shake", [(40, 0), (300, 6), (1200, 0),
                                       (700, 10)])
def test_a_tap_opens_a_cloud_however_long_it_is(visit, ms, shake):
    v = visit()
    v.finger(v.label("shared memory"), ms, shake)
    assert (v.place, v.sheet) == ("shm", None)


def test_every_cloud_answers_a_tap_on_its_label(visit):
    v = visit()
    inside = {"router": "router", "shared memory": "shm",
              "prototype": "proto", "files": "files",
              "controller": "ctl", "main": "main", "logs": "logs"}
    for name in ["router", "shared memory", "prototype", "files",
                 "controller", "configuration", "clients", "another server",
                 "Control API", "main", "logs"]:
        v.finger(v.label(name))
        if name in inside:
            assert (v.place, v.sheet) == (inside[name], None), name
            v.page.click("#out")
        else:
            assert (v.place, v.sheet) == (None, name), name
            v.page.click("#done")
        v.page.wait_for_timeout(360)
        v.run()


def test_a_tap_on_a_cloud_takes_the_nearest_one(visit):
    v = visit()
    v.page.click("#names")  # a label over a cloud would take the tap
    for key, name in [("up", "another server"), ("ops", "Control API"),
                      ("conf", "configuration")]:
        spot = v.page.evaluate("key => scene.where(key)", key)
        v.finger(spot)
        assert v.sheet == name
        v.page.click("#done")
        v.page.wait_for_timeout(360)
        v.run()


def test_a_double_tap_goes_one_level_only(visit):
    v = visit()
    spot = v.label("router")
    v.finger(spot, 30)
    v.run(.5)
    v.finger(spot, 30)
    assert (v.place, v.sheet) == ("router", None)


def test_quick_taps_at_different_spots_both_count(visit):
    v = visit()
    v.finger(v.label("configuration"), 30)
    assert v.sheet == "configuration"
    v.finger(v.label("router"), 30)
    assert (v.place, v.sheet) == ("router", None)


def test_deeper_and_back_out(visit):
    v = visit()
    for name, place in [("router", "router"),
                        ("event loop", "router/loop"),
                        ("timers", "router/loop/tm")]:
        v.finger(v.label(name))
        assert (v.place, v.sheet) == (place, None)
        v.run()
    for place in ["router/loop", "router", None]:
        v.page.click("#out")
        v.run()
        assert v.place == place


def test_a_drag_turns_the_scene_and_opens_nothing(visit):
    v = visit()
    x, y = v.label("router")
    before = v.page.evaluate("scene.cam.ty")
    v.finger((x, y), 30, shake=80)
    assert (v.place, v.sheet) == (None, None)
    assert v.page.evaluate("scene.cam.ty") != before


def test_a_returning_visitor_can_still_open_clouds(visit):
    """A scene saved before a cloud got its inside."""
    v = visit()
    v.page.evaluate("""() => {
        const s = {nodes: {}, links: []};
        for (const k in scene.N) {
            s.nodes[k] = {...scene.N[k].o};
            delete s.nodes[k].in}
        localStorage.setItem('freeunit-volume-1', JSON.stringify(s))}""")
    v.page.reload()
    v.page.wait_for_function("window.scene")
    v.page.evaluate("scene.stop()")
    v.run()
    v.finger(v.label("prototype"))
    assert (v.place, v.sheet) == ("proto", None)


def test_the_keyboard_walks_the_same_way(visit):
    v = visit()
    v.page.focus("#words button:text-is('router')")
    v.page.keyboard.press("Enter")
    assert v.place == "router"
    assert v.page.evaluate("document.activeElement.id") == "out"
    v.run()
    v.page.keyboard.press("Escape")
    assert v.place is None


def test_a_layer_and_its_example(visit):
    v = visit()
    v.layer("wasm")
    v.run()
    v.tab("cases")
    v.page.locator("#cases button").first.click()
    assert v.sheet is None
    assert v.page.evaluate("location.hash") == "#+wasm"


def test_a_tab_opens_and_folds_the_panel(visit):
    v = visit()
    assert v.panel == "play"
    v.tab("play")
    assert v.panel == ""
    for name in ["here", "agent", "edit", "play"]:
        v.tab(name)
        assert v.panel == name
    assert "I am exploring FreeUnit" in v.page.input_value("#prompt")


def test_the_panel_leads_inside(visit):
    v = visit()
    v.tab("here")
    v.page.tap("#near [data-id=router]")
    v.run()
    assert (v.place, v.panel) == ("router", "here")
    v.page.tap("#near [data-id='router/loop']")
    v.run()
    assert (v.place, v.panel) == ("router/loop", "here")
    v.page.tap("#near [data-id='router/loop/run']")
    assert (v.panel, v.sheet) == ("card", "handler")
    v.page.tap("#done")
    assert (v.place, v.panel) == ("router/loop", "here")


def test_a_folded_panel_stays_folded(visit):
    v = visit()
    v.tab("play")
    v.finger(v.label("configuration"))
    assert v.panel == "card"
    v.page.tap("#done")
    assert v.panel == ""
    v.run()
    v.finger(v.label("router"))
    assert (v.place, v.panel) == ("router", "")


def test_each_layer_brings_its_own_tab(visit):
    v = visit()
    tabs = "[...document.querySelectorAll('#tabs button')]" \
           ".map(b => b.dataset.tab).join()"
    assert v.page.evaluate(tabs) == "play,here,agent,edit"
    v.layer("tla")
    v.layer("wasm")
    assert v.page.evaluate(tabs) == "play,here,checks,tries,cases,agent,edit"
    v.tab("cases")
    v.layer("wasm")
    assert v.panel == "play"
    assert v.page.evaluate(tabs) == "play,here,checks,agent,edit"


def test_what_is_coming_leads_deep_inside(visit):
    v = visit("#+wasm")
    v.tab("tries")
    v.page.tap("#stages [data-w=measured]")
    v.page.locator("#tries button").last.tap()
    v.run()
    assert (v.place, v.panel) == ("w1/code/wasm/host/start", "card")
    assert v.sheet == "forge before the start"


def test_an_invariant_opens_from_the_panel_at_any_depth(visit):
    v = visit("#router-loop+tla")
    v.tab("checks")
    v.page.tap("#which [data-w=closed]")
    row = v.page.locator("#rows button").first
    name = row.get_attribute("data-c")
    row.tap()
    v.run()
    assert (v.place, v.panel, v.sheet) == (None, "card", name)
    v.page.tap("#done")
    assert v.panel == "checks"


def test_a_scenario_plays_from_inside(visit):
    v = visit("#router")
    v.tab("play")
    v.page.tap("#scen [data-k='Worker crash']")
    v.run(1)
    assert (v.place, v.panel) == (None, "play")
    assert v.page.inner_text("#say") == "Both workers are busy."


def test_a_scenario_counts_its_steps_and_says_that_it_is_over(visit):
    v = visit()
    say = "#say"
    v.page.tap("#scen [data-k='Traffic surge']")
    assert v.page.get_attribute(say, "data-n") == "1/4"
    for _ in range(90):
        if v.page.inner_text(say).startswith("That is the whole scenario."):
            break
        v.run(1)
    assert v.page.inner_text(say).startswith("That is the whole scenario.")
    assert v.page.get_attribute(say, "data-n") is None
    v.run(10)
    assert v.page.inner_text(say) == "There are more requests than hands."
    v.page.tap("#next")
    assert v.page.inner_text("#scen [aria-pressed=true]") == "The core splits"


def test_the_layers_are_folded_until_asked_for(visit):
    v = visit()
    assert v.page.is_hidden("#layers [data-l=tla]")
    v.layer("tla")
    v.page.tap("#all")
    assert v.page.is_visible("#layers [data-l=tla]")
    assert v.page.is_hidden("#layers [data-l=wasm]")


def test_only_edit_changes_the_picture(visit):
    v = visit()
    v.finger(v.label("configuration"))
    assert v.page.is_hidden("#acts") and v.page.is_hidden("#kinds")
    v.page.tap("#done")
    v.run()
    v.tab("edit")
    v.finger(v.label("router"))
    assert (v.place, v.sheet) == (None, "router")
    size = "scene.N.router.o.r"
    before = v.page.evaluate(size)
    v.page.tap("#more")
    assert v.page.evaluate(size) > before
    v.page.tap("#tie")
    v.finger(v.label("files"))
    assert "Link removed" in v.page.inner_text("#about")
    v.page.tap("#done")
    v.page.tap("#reset")
    assert v.page.evaluate(size) == before


def test_an_experiment_opens_from_the_list(visit):
    v = visit()
    v.layer("exp")
    v.run()
    assert v.label("encryption in the kernel\nmeasured")
    v.tab("tries")
    v.page.tap("#stages [data-w=PR]")
    v.page.locator("#tries button").first.tap()
    v.run()
    assert (v.place, v.sheet) == ("xktls", "straight from the file")
    assert v.page.get_attribute("#url", "href").endswith("/pull/924")
    v.page.tap("#done")
    assert v.panel == "tries"


@pytest.mark.parametrize("core, there", [(None, True), (["logs"], False)])
def test_a_new_core_cloud_joins_a_saved_picture(visit, core, there):
    """Saved before the cloud existed: it joins. Deleted by the viewer: no."""
    v = visit()
    v.page.evaluate("""async core => {
        const s = await (await fetch('scene.json')).json();
        delete s.nodes.logs;
        s.links = s.links.filter(l => !l.endsWith('>logs'));
        localStorage.setItem('freeunit-volume-1', JSON.stringify(
            {nodes: s.nodes, links: s.links, ...(core && {core})}))}""", core)
    v.page.reload()
    v.page.wait_for_function("window.scene")
    v.page.click("#tabs [data-tab=here]")
    assert v.page.locator("#near [data-id=logs]").count() == int(there)


def test_clouds_of_a_layer_stay_out_of_the_saved_picture(visit):
    v = visit("#xtls+exp")
    assert v.place == "xtls"
    v.layer("exp")
    v.run()
    assert v.place is None
    assert not v.page.evaluate("'xtls' in scene.N")
    v.layer("exp")
    v.run()
    v.tab("edit")
    v.finger(v.label("router"))
    v.page.tap("#more")
    saved = v.page.evaluate("localStorage.getItem('freeunit-volume-1')")
    assert "router" in saved and "xtls" not in saved


def test_a_fix_opens_from_the_list_at_any_depth(visit):
    v = visit("#router+release")
    v.tab("fixes")
    v.page.tap("#spots [data-w=ctl]")
    v.page.locator("#fixes button").first.tap()
    v.run()
    assert (v.place, v.panel, v.sheet) == (None, "card", "controller")
    assert "/commit/" in v.page.get_attribute("#url", "href")
    v.page.tap("#done")
    assert v.panel == "fixes"


def test_a_language_leads_to_its_documentation(visit):
    v = visit("#w1-code")
    v.finger(v.label("PHP"))
    assert v.sheet == "PHP"
    assert v.page.get_attribute("#doc", "href").endswith("-php")
    assert v.page.is_hidden("#url")


def test_an_old_link_into_a_component_still_works(visit):
    v = visit("#w1-code-front+wasm")
    assert v.place == "w1/code/wasm/front"


@pytest.mark.parametrize("code, name, layer",
                         [("ru", "router", "Эксперименты"),
                          ("es", "router", "Experimentos"),
                          ("de", "Router", "Versuche"),
                          ("fr", "routeur", "Expériences"),
                          ("uk", "роутер", "Експерименти"),
                          ("zh", "路由器", "实验")])
def test_the_language_changes_everywhere(visit, code, name, layer):
    v = visit()
    v.page.select_option("#lang", code)
    v.page.wait_for_function(
        "c => document.documentElement.lang.startsWith(c)", arg=code)
    v.run()
    assert v.label(name)
    assert v.page.inner_text("#layers [data-l=exp]") == layer
