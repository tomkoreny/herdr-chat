"""Prepare a reply's SVG for Herdr's native image loader, never a browser."""
import json
import math
import re
import sys
import xml.etree.ElementTree as ET

SVG = "http://www.w3.org/2000/svg"
XLINK = "http://www.w3.org/1999/xlink"
ET.register_namespace("", SVG)
ET.register_namespace("xlink", XLINK)
ELEMENTS = set("""svg g defs title desc style path line polyline polygon rect circle ellipse
                  text tspan textPath marker clipPath mask linearGradient radialGradient stop symbol use""".split())
VAR = re.compile(r"var\(\s*--([\w-]+)\s*(?:,\s*([^()]*))?\)")
LOCAL_URL = re.compile(r'''url\(\s*(['"]?)#[\w.:-]+\1\s*\)''', re.I)


def paint(value, colors):
    # Only local paint servers, clips and markers. No CSS imports, escapes or comments.
    if re.search(r"@|\\|/\*|url\s*\(", LOCAL_URL.sub("", value), re.I):
        raise ValueError("only local SVG references are supported")
    return VAR.sub(lambda m: colors.get(m[1]) or m[2] or colors["fg"], value)


def dimensions(root):
    box = root.get("viewBox")
    if box is not None:
        coords = [float(x) for x in re.split(r"[\s,]+", box.strip())]
        if len(coords) != 4 or not all(map(math.isfinite, coords)) or min(coords[2:]) <= 0:
            raise ValueError("invalid SVG viewBox")

    def px(name):
        value = root.get(name, "").strip()
        if not value or value.endswith("%"):
            return None
        return float(re.sub(r"px$", "", value))

    w, h = px("width"), px("height")
    if box is not None:
        bw, bh = coords[2:]
        if w is None:
            w = bw if h is None else h * bw / bh
        if h is None:
            h = w * bh / bw
    if w is None or h is None or not (0 < w <= 4096 and 0 < h <= 4096 and w * h <= 4194304):
        raise ValueError("expected a viewBox or a positive SVG size up to 4 megapixels")
    root.set("width", str(w))
    root.set("height", str(h))
    return w, h


def prepare(source, colors):
    # Parse before checking attributes: XML character references must not hide a URL.
    if "<!DOCTYPE" in source or "\0" in source:
        raise ValueError("invalid SVG document")
    root = ET.fromstring(source)
    if root.tag not in ("svg", "{%s}svg" % SVG):
        raise ValueError("expected an SVG document")
    if root.tag == "svg":
        root.set("xmlns", SVG)
    width, height = dimensions(root)
    root.attrib.setdefault("color", colors["fg"])
    root.attrib.setdefault("font-family", "sans-serif")
    for node in root.iter():
        name = node.tag.split("}")[-1]
        if name not in ELEMENTS or node.tag not in (name, "{%s}%s" % (SVG, name)):
            raise ValueError("only static SVG elements are supported")
        if name == "style" and node.text:
            node.text = paint(node.text, colors)
        for key, value in node.attrib.items():
            attr = key.split("}")[-1].lower()
            if attr.startswith("on") or key == "{http://www.w3.org/XML/1998/namespace}base":
                raise ValueError("active SVG attributes are not supported")
            if attr == "href" and not re.fullmatch(r"#[\w.:-]+", value):
                raise ValueError("only local SVG references are supported")
            if key == "font-family" and value in ("sans-serif", "monospace"):
                value = colors["font" if value == "sans-serif" else "font-mono"]
            node.set(key, paint(value, colors))
    return {"width": width, "height": height, "svg": ET.tostring(root, encoding="unicode")}


if __name__ == "__main__":
    with open(sys.argv[1], encoding="utf-8") as f:
        source = f.read()
    try:
        print(json.dumps(prepare(source, json.loads(sys.argv[2]))))
    except (ET.ParseError, ValueError, RecursionError) as error:
        sys.exit(str(error))
