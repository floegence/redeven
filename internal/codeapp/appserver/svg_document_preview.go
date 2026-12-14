package appserver

import (
	"bytes"
	"encoding/xml"
	"io"
	"regexp"
	"strings"
)

const svgDocumentMaxBytes = 512 << 10

// Document previews are image resources. The more restrictive source-icon
// profile is independent and is also used for remotely acquired icons.
func validSVGDocument(data []byte) bool {
	const elements = " svg g path rect circle ellipse line polyline polygon defs linearGradient radialGradient stop clipPath mask use title desc metadata style text tspan textPath marker symbol pattern "
	decoder := xml.NewDecoder(bytes.NewReader(bytes.TrimPrefix(data, []byte("\xef\xbb\xbf"))))
	root := false
	depth := 0
	var style *strings.Builder
	for {
		token, err := decoder.Token()
		if err == io.EOF {
			return root && depth == 0
		}
		if err != nil {
			return false
		}
		switch t := token.(type) {
		case xml.StartElement:
			if style != nil || !strings.Contains(elements, " "+t.Name.Local+" ") || t.Name.Space != "http://www.w3.org/2000/svg" {
				return false
			}
			if depth == 0 {
				if root || t.Name.Local != "svg" {
					return false
				}
				root = true
			}
			for _, attr := range t.Attr {
				if !validSVGDocumentAttribute(attr) {
					return false
				}
			}
			if t.Name.Local == "style" {
				style = &strings.Builder{}
			}
			depth++
		case xml.CharData:
			if depth == 0 && len(bytes.TrimSpace(t)) != 0 {
				return false
			}
			if style != nil {
				style.Write(t)
			}
		case xml.EndElement:
			if style != nil {
				if !validSVGStylesheet(style.String()) {
					return false
				}
				style = nil
			}
			depth--
		case xml.Directive:
			return false
		case xml.ProcInst:
			if t.Target != "xml" || root {
				return false
			}
		}
	}
}

var (
	svgFragment    = regexp.MustCompile(`^#[\pL\pN_.:-]+$`)
	svgSelector    = regexp.MustCompile(`^[a-zA-Z0-9_.*#,\s>\-]+$`)
	svgStaticValue = regexp.MustCompile(`(?i)^(?:[\pL\pN\s.,%#'"_+\-]+|(?:rgb|hsl)a?\([0-9.,%+\s/\-]+\)|url\(\s*#[\pL\pN_.:\-]+\s*\))$`)
)

func validSVGDocumentAttribute(attr xml.Attr) bool {
	name := strings.ToLower(attr.Name.Local)
	value := strings.TrimSpace(attr.Value)
	if strings.HasPrefix(name, "on") || name == "base" || strings.Contains(value, `\`) {
		return false
	}
	switch name {
	case "href":
		return svgFragment.MatchString(value)
	case "style":
		return validSVGDeclarations(value)
	case "fill", "stroke", "marker", "marker-start", "marker-mid", "marker-end", "clip-path", "mask", "filter", "cursor":
		return svgStaticValue.MatchString(value)
	}
	return !strings.Contains(strings.ToLower(value), "url(")
}

// Restrict styles to flat rules for static presentation. In particular, there
// are no imports, nested rules, CSS escapes, custom properties or remote URLs.
func validSVGStylesheet(css string) bool {
	for css = strings.TrimSpace(css); css != ""; css = strings.TrimSpace(css) {
		selector, body, ok := strings.Cut(css, "{")
		if !ok || !svgSelector.MatchString(selector) {
			return false
		}
		var declarations string
		declarations, css, ok = strings.Cut(body, "}")
		if !ok || !validSVGDeclarations(declarations) {
			return false
		}
	}
	return true
}

func validSVGDeclarations(css string) bool {
	for declaration := range strings.SplitSeq(css, ";") {
		if strings.TrimSpace(declaration) == "" {
			continue
		}
		name, value, ok := strings.Cut(declaration, ":")
		if !ok || !svgStaticValue.MatchString(strings.TrimSpace(value)) {
			return false
		}
		switch strings.ToLower(strings.TrimSpace(name)) {
		case "color", "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity",
			"stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset",
			"opacity", "font", "font-family", "font-size", "font-style", "font-weight", "font-variant",
			"letter-spacing", "word-spacing", "text-anchor", "text-decoration", "dominant-baseline",
			"alignment-baseline", "baseline-shift", "white-space", "marker", "marker-start", "marker-mid",
			"marker-end", "clip-path", "clip-rule", "mask", "stop-color", "stop-opacity", "paint-order",
			"vector-effect", "visibility", "display", "shape-rendering", "text-rendering":
		default:
			return false
		}
	}
	return true
}
