# NOVA ORBIT: a font whose digits are the frames of an animation (23 Dec 2026, his ask:
# "make the nova talk complication animate ... so it feels like a living icon").
#
# watchOS never runs a complication's own animation, but it does tick a timer's text
# every second. In this font the seconds are drawn as Nova's electrons: the ones digit
# is one electron a tenth of the way round its orbit, the tens digit is a second one a
# sixth of the way round another. Minutes and hours are drawn as nothing, by a
# substitution rule, so any running timer is the same animation.
#
#   python3 make_orbit_font.py NovaOrbit.ttf      (needs fonttools)
import math, sys
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString

EM, C = 1000, 500
K = 0.5522847498

def dot(pen, x, y, r):
    n = 10
    pts = [(x + r * math.cos(2 * math.pi * i / n), y + r * math.sin(2 * math.pi * i / n)) for i in range(n)]
    pen.moveTo((round(pts[0][0]), round(pts[0][1])))
    for p in reversed(pts[1:]): pen.lineTo((round(p[0]), round(p[1])))
    pen.closePath()

def on(orbit, a):
    rx, ry, tilt = orbit
    x, y = rx * math.cos(a), ry * math.sin(a)
    return C + x * math.cos(tilt) - y * math.sin(tilt), C + x * math.sin(tilt) + y * math.cos(tilt)

A = (455, 170, math.radians(-28))   # the ones electron: once round in ten seconds
B = (440, 190, math.radians(62))    # the tens electron: once round in a minute, going the other way

def comet(pen, orbit, a, way, head, tail, reach):
    for i in range(tail, -1, -1):       # the tail first, small to large, so the head sits on top
        x, y = on(orbit, a - way * reach * i / max(1, tail))
        dot(pen, x, y, max(7, head * (1 - 0.86 * i / (tail + 1))))

def ones(d):
    pen = TTGlyphPen(None)
    comet(pen, A, 2 * math.pi * d / 10, 1, 46, 9, math.radians(66))
    # a breath: rays off the core on every other second
    if d % 2 == 0:
        for k in range(8):
            t = math.pi / 8 + k * math.pi / 4 + d * 0.2
            for q in range(3): dot(pen, C + (120 + 22 * q) * math.cos(t), C + (120 + 22 * q) * math.sin(t), 9 - 2 * q)
    return pen.glyph()

def tens(d):
    pen = TTGlyphPen(None)
    comet(pen, B, -2 * math.pi * d / 6, -1, 32, 7, math.radians(80))
    return pen.glyph()

names = ['.notdef', 'space', 'colon', 'dash'] + [f'd{i}' for i in range(10)] + [f't{i}' for i in range(10)] + ['blank']
empty = lambda: TTGlyphPen(None).glyph()
glyphs = {n: empty() for n in names}
for i in range(10): glyphs[f'd{i}'] = ones(i); glyphs[f't{i}'] = tens(i % 6)
cmap = {0x20: 'space', 0x3A: 'colon', 0x2E: 'colon', 0x2D: 'dash', 0x2013: 'dash', 0x2014: 'dash', 0x2212: 'dash', 0x2236: 'colon', 0xA0: 'space', 0x202F: 'space', **{0x30 + i: f'd{i}' for i in range(10)}}
fb = FontBuilder(EM, isTTF=True)
fb.setupGlyphOrder(names)
fb.setupCharacterMap(cmap)
fb.setupGlyf(glyphs)
# only the last digit takes up room, so every frame is one square and the two electrons lie on it together
adv = {n: (EM if n.startswith('d') and n != 'dash' else 0, 0) for n in names}
fb.setupHorizontalMetrics({n: (w, glyphs[n].xMin if hasattr(glyphs[n], 'xMin') and glyphs[n].numberOfContours else 0) for n, (w, _) in adv.items()})
fb.setupHorizontalHeader(ascent=EM, descent=0)
fb.setupNameTable({'familyName': 'Nova Orbit', 'styleName': 'Regular', 'psName': 'NovaOrbit'})
fb.setupOS2(sTypoAscender=EM, sTypoDescender=0, usWinAscent=EM, usWinDescent=0, sTypoLineGap=0)
fb.setupPost()
D = '[' + ' '.join(f'd{i}' for i in range(10)) + ']'
T = '[' + ' '.join(f't{i}' for i in range(10)) + ']'
addOpenTypeFeaturesFromString(fb.font, f"""
languagesystem DFLT dflt; languagesystem latn dflt;
lookup hide {{ sub {D} by blank; }} hide;
lookup ten {{ sub {D} by {T}; }} ten;
feature ccmp {{
  sub {D}' lookup hide {D} colon;
  sub {D}' lookup hide colon;
  sub colon {D}' lookup ten {D};
}} ccmp;
""")
fb.save(sys.argv[1])
print('saved', sys.argv[1])
