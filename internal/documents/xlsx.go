package documents

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"io"
	"math"
	"path"
	"regexp"
	"strconv"
	"strings"

	"github.com/google/uuid"
	"github.com/xuri/excelize/v2"
)

// Excel stores RGB while the editor adapts its palette to the active theme.
var workbookInk = [...]string{"", "5364D8", "087EAB", "008578", "509036", "C67A11", "D54459", "9441CA"}
var workbookFill = [...]string{"", "E0E4FB", "D4EBFA", "CDEEE7", "DFEDD4", "FAE8CB", "FCE0E3", "EFDFFB"}
var workbookAlign = [...]string{"", "left", "center", "right"}

const MaxExcelUpload = 8 << 20
const xmlBudget = 32 << 20

// Enumerate physical cells before the library expands sparse rows. Do not
// follow relationships outside this archive or materialize dense dimensions.
func excelIndex(data []byte) (map[string][]string, error) {
	if len(data) > MaxExcelUpload {
		return nil, ErrContextLimit
	}
	z, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil || len(z.File) > 512 {
		return nil, ErrInvalid
	}
	files := map[string]*zip.File{}
	budget := uint64(xmlBudget)
	for _, f := range z.File {
		name := strings.ToLower(f.Name)
		if f.UncompressedSize64 > budget {
			return nil, ErrContextLimit
		}
		budget -= f.UncompressedSize64
		if strings.Contains(name, "vbaproject") || strings.HasPrefix(name, "xl/externallinks/") || strings.HasPrefix(name, "xl/embeddings/") || files[name] != nil {
			return nil, ErrInvalid
		}
		files[name] = f
	}
	decode := func(name string, out any) error {
		f := files[name]
		if f == nil {
			return ErrInvalid
		}
		rc, e := f.Open()
		if e != nil {
			return ErrInvalid
		}
		defer rc.Close()
		return xml.NewDecoder(rc).Decode(out)
	}
	var workbook struct {
		Sheets []struct {
			Name  string `xml:"name,attr"`
			ID    string `xml:"id,attr"`
			State string `xml:"state,attr"`
		} `xml:"sheets>sheet"`
	}
	var links struct {
		Items []struct {
			ID     string `xml:"Id,attr"`
			Target string `xml:"Target,attr"`
			Mode   string `xml:"TargetMode,attr"`
		} `xml:"Relationship"`
	}
	if decode("xl/workbook.xml", &workbook) != nil || decode("xl/_rels/workbook.xml.rels", &links) != nil || len(workbook.Sheets) < 1 || len(workbook.Sheets) > MaxSheets {
		return nil, ErrInvalid
	}
	parts := map[string]string{}
	for _, l := range links.Items {
		if l.Mode == "External" {
			return nil, ErrInvalid
		}
		target := strings.TrimPrefix(l.Target, "/")
		if !strings.HasPrefix(l.Target, "/") {
			target = path.Join("xl", l.Target)
		}
		parts[l.ID] = strings.ToLower(target)
	}
	count := 0
	out := map[string][]string{}
	for _, s := range workbook.Sheets {
		name := parts[s.ID]
		if s.State != "" && s.State != "visible" || !strings.HasPrefix(name, "xl/worksheets/") || files[name] == nil {
			return nil, ErrInvalid
		}
		r, e := files[name].Open()
		if e != nil {
			return nil, ErrInvalid
		}
		keys, e := worksheetCells(r, &count)
		r.Close()
		if e != nil {
			return nil, e
		}
		out[s.Name] = keys
	}
	return out, nil
}
func worksheetCells(r io.Reader, count *int) ([]string, error) {
	d := xml.NewDecoder(r)
	keys := []string{}
	var merges []rectangle
	covered := 0
	seen := map[string]bool{}
	for {
		token, err := d.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, ErrInvalid
		}
		tag, ok := token.(xml.StartElement)
		if !ok {
			continue
		}
		if tag.Name.Local == "sheetProtection" {
			return nil, ErrInvalid
		}
		if tag.Name.Local != "c" && tag.Name.Local != "row" && tag.Name.Local != "mergeCell" {
			continue
		}
		var a string
		for _, attr := range tag.Attr {
			if attr.Name.Local == "r" || attr.Name.Local == "ref" {
				a = attr.Value
			}
		}
		if tag.Name.Local == "row" {
			if a != "" && !validAddress("A"+a) {
				return nil, ErrContextLimit
			}
			continue
		}
		if tag.Name.Local == "mergeCell" {
			start, end, _ := strings.Cut(a, ":")
			x, y := coordinate(start)
			right, bottom := coordinate(end)
			covered += (right - x + 1) * (bottom - y + 1)
			if !validAddress(start) || !validAddress(end) || right < x || bottom < y || len(merges) >= maxSheetMerges || covered > MaxWorkbookCells {
				return nil, ErrContextLimit
			}
			// Reject overlaps before the codec can coalesce the ranges.
			area := rectangle{left: x, top: y, right: right, bottom: bottom}
			for _, prev := range merges {
				if area.overlaps(prev) {
					return nil, ErrInvalid
				}
			}
			merges = append(merges, area)
			continue
		}
		(*count)++
		if !validAddress(a) || *count > 2*MaxWorkbookCells {
			return nil, ErrContextLimit
		}
		if seen[a] {
			return nil, ErrInvalid
		}
		seen[a] = true
		keys = append(keys, a)
	}
	return keys, nil
}

// External workbook references, DDE and network-capable functions are not
// portable to the offline calculation model. Never turn text into formulas.
var externalFormula = regexp.MustCompile(`(?i)[\[\]|]|\b(WEBSERVICE|HYPERLINK|RTD|DDE|CALL|REGISTER\.ID|IMAGE|SQL\.REQUEST)\s*\(`)

func portableFormula(v string) bool {
	return !strings.HasPrefix(v, "=") || !externalFormula.MatchString(v)
}

func ImportExcel(data []byte) (*Workbook, error) {
	index, err := excelIndex(data)
	if err != nil {
		return nil, err
	}
	f, err := excelize.OpenReader(bytes.NewReader(data), excelize.Options{UnzipSizeLimit: xmlBudget, UnzipXMLSizeLimit: xmlBudget})
	if err != nil {
		return nil, ErrInvalid
	}
	defer f.Close()
	book := &Workbook{Version: 1}
	names := f.GetSheetList()
	if len(names) != len(index) {
		return nil, ErrInvalid
	}
	styles := map[int]*excelize.Style{}
	inputBytes := 0
	for _, name := range names {
		keys, ok := index[name]
		if !ok {
			return nil, ErrInvalid
		}
		s := Worksheet{ID: uuid.NewString(), Name: name, Cells: map[string]string{}, Widths: map[string]int{}, Formats: map[string]int{}}
		panes, e := f.GetPanes(name)
		if e != nil {
			return nil, ErrInvalid
		}
		if panes.Freeze {
			s.FreezeRows = panes.YSplit
			s.FreezeCols = panes.XSplit
		}
		ranges, e := f.GetMergeCells(name, true)
		if e != nil || len(ranges) > maxSheetMerges {
			return nil, ErrInvalid
		}
		if len(ranges) > 0 {
			s.Merges = map[string]bool{}
		}
		for _, m := range ranges {
			first, last := m.GetStartAxis(), m.GetEndAxis()
			s.Merges[first+":"+last] = true
			// Read each physical cell once, without Excelize redirecting covered
			// coordinates to the anchor. The encoder rejects hidden nonempty inputs.
			if err := f.UnmergeCell(name, first, last); err != nil {
				return nil, ErrInvalid
			}
		}
		for i := 1; i <= MaxColumns; i++ {
			col := strings.TrimSuffix(CellAddress(1, i), "1")
			w, e := f.GetColWidth(name, col)
			if e != nil {
				return nil, ErrInvalid
			}
			if w > 0 && w != 9.140625 && w != 9.14 && w != 8.43 {
				s.Widths[col] = min(480, max(56, int(math.Round(w*7+5))))
			}
		}
		for _, a := range keys {
			id, e := f.GetCellStyle(name, a)
			if e != nil {
				return nil, ErrInvalid
			}
			st := styles[id]
			if st == nil {
				if len(styles) >= 4096 {
					return nil, ErrContextLimit
				}
				st, e = f.GetStyle(id)
				if e != nil || st == nil {
					return nil, ErrInvalid
				}
				styles[id] = st
			}
			flags := 0
			if st.Font != nil {
				if st.Font.Underline != "" && st.Font.Underline != "none" {
					flags |= 32
				}
				if st.Font.Strike {
					flags |= 64
				}
				for n, rgb := range workbookInk {
					if strings.EqualFold(rgb, st.Font.Color) {
						flags |= n << 10
					}
				}
				if st.Font.Bold {
					flags |= 1
				}
				if st.Font.Italic {
					flags |= 2
				}
			}
			if st.Fill.Pattern == 1 {
				flags |= 4
				if len(st.Fill.Color) > 0 {
					for n, rgb := range workbookFill {
						if n > 0 && strings.EqualFold(rgb, st.Fill.Color[0]) {
							flags = flags&^4 | n<<13
						}
					}
				}
			}
			if st.Alignment != nil {
				for n, kind := range workbookAlign {
					if st.Alignment.Horizontal == kind {
						flags |= n << 8
					}
				}
			}
			sides := map[string]bool{}
			for _, b := range st.Border {
				if b.Style > 0 {
					sides[b.Type] = true
				}
			}
			if sides["left"] && sides["right"] && sides["top"] && sides["bottom"] {
				flags |= 128
			}
			if st.CustomNumFmt != nil && validPattern(*st.CustomNumFmt) {
				if s.Numbers == nil {
					s.Numbers = make(map[string]string)
				}
				s.Numbers[a] = *st.CustomNumFmt
			} else if st.NumFmt == 9 || st.NumFmt == 10 {
				flags |= 8
			} else if st.NumFmt == 2 || st.NumFmt == 4 {
				flags |= 16
			}
			if flags != 0 {
				s.Formats[a] = flags
			}
			formula, e := f.GetCellFormula(name, a)
			if e != nil {
				return nil, ErrInvalid
			}
			if formula != "" {
				formula = "=" + strings.TrimPrefix(formula, "=")
				if !portableFormula(formula) {
					return nil, ErrInvalid
				}
				s.Cells[a] = formula
			} else {
				typ, e := f.GetCellType(name, a)
				if e != nil {
					return nil, ErrInvalid
				}
				date := typ == excelize.CellTypeDate || st.NumFmt >= 14 && st.NumFmt <= 22 || st.NumFmt >= 45 && st.NumFmt <= 47
				v, e := f.GetCellValue(name, a, excelize.Options{RawCellValue: !date})
				if e != nil {
					return nil, ErrInvalid
				}
				if v != "" {
					switch {
					case typ == excelize.CellTypeBool:
						if v == "1" || strings.EqualFold(v, "true") {
							v = "TRUE"
						} else {
							v = "FALSE"
						}
					case date || typ == excelize.CellTypeSharedString || typ == excelize.CellTypeInlineString:
						if strings.ContainsAny(v[:1], "'=+-0123456789@") || strings.EqualFold(v, "true") || strings.EqualFold(v, "false") {
							v = "'" + v
						}
					}
					s.Cells[a] = v
				}
			}
			inputBytes += len(s.Cells[a])
			if inputBytes > MaxWorkbookBytes {
				return nil, ErrContextLimit
			}
		}
		book.Sheets = append(book.Sheets, s)
	}
	if _, err := book.encode(); err != nil {
		return nil, err
	}
	return book, nil
}

var excelNumber = regexp.MustCompile(`^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$`)

func excelValue(f *excelize.File, sheet, a, v string) error {
	if strings.HasPrefix(v, "=") {
		if !portableFormula(v) {
			return ErrInvalid
		}
		return f.SetCellFormula(sheet, a, v[1:])
	}
	if v == "TRUE" || v == "FALSE" {
		return f.SetCellBool(sheet, a, v == "TRUE")
	}
	if excelNumber.MatchString(v) && len(strings.TrimLeft(v, "-")) <= 15 {
		n, e := strconv.ParseFloat(v, 64)
		if e == nil {
			return f.SetCellFloat(sheet, a, n, -1, 64)
		}
	}
	return f.SetCellStr(sheet, a, strings.TrimPrefix(v, "'"))
}

// Export only the committed workbook. Generate a fresh OOXML package without
// source artifacts, embedded objects, external references or cached results.
func (book *Workbook) ExportExcel() ([]byte, error) {
	if _, err := book.encode(); err != nil {
		return nil, err
	}
	f := excelize.NewFile()
	defer f.Close()
	type styleKey struct {
		flags   int
		pattern string
	}
	styles := map[styleKey]int{}
	for i, s := range book.Sheets {
		if i == 0 {
			if err := f.SetSheetName("Sheet1", s.Name); err != nil {
				return nil, ErrInvalid
			}
		} else if _, err := f.NewSheet(s.Name); err != nil {
			return nil, ErrInvalid
		}
	}
	for _, s := range book.Sheets {
		if y, x := s.frozenRows(), s.FreezeCols; y > 0 || x > 0 {
			pane := "bottomRight"
			if x == 0 {
				pane = "bottomLeft"
			} else if y == 0 {
				pane = "topRight"
			}
			if err := f.SetPanes(s.Name, &excelize.Panes{Freeze: true, YSplit: y, XSplit: x, TopLeftCell: CellAddress(y+1, x+1), ActivePane: pane}); err != nil {
				return nil, err
			}
		}
		for col, width := range s.Widths {
			if err := f.SetColWidth(s.Name, col, col, float64(width-5)/7); err != nil {
				return nil, err
			}
		}
		for a, v := range s.Cells {
			if err := excelValue(f, s.Name, a, v); err != nil {
				return nil, err
			}
		}
		for area := range s.Merges {
			first, last, _ := strings.Cut(area, ":")
			if err := f.MergeCell(s.Name, first, last); err != nil {
				return nil, err
			}
		}
		// A custom display code can also cover a blank cell with no static styling.
		targets := make(map[string]int, len(s.Formats)+len(s.Numbers))
		for a := range s.Numbers {
			targets[a] = 0
		}
		for a, flags := range s.Formats {
			targets[a] = flags
		}
		for a, flags := range targets {
			key := styleKey{flags, s.Numbers[a]}
			id, ok := styles[key]
			if !ok {
				st := &excelize.Style{Font: &excelize.Font{Bold: flags&1 != 0, Italic: flags&2 != 0}}
				if flags&32 != 0 {
					st.Font.Underline = "single"
				}
				st.Font.Strike = flags&64 != 0
				if flags&128 != 0 {
					for _, side := range []string{"left", "top", "right", "bottom"} {
						st.Border = append(st.Border, excelize.Border{Type: side, Style: 1, Color: "8792A2"})
					}
				}
				if a := workbookAlign[flags>>8&3]; a != "" {
					st.Alignment = &excelize.Alignment{Horizontal: a}
				}
				st.Font.Color = workbookInk[flags>>10&7]
				if fill := workbookFill[flags>>13&7]; fill != "" {
					st.Fill = excelize.Fill{Type: "pattern", Pattern: 1, Color: []string{fill}}
				} else if flags&4 != 0 {
					st.Fill = excelize.Fill{Type: "pattern", Pattern: 1, Color: []string{"DEDDFB"}}
				}
				if key.pattern != "" {
					st.CustomNumFmt = &key.pattern
				} else if flags&8 != 0 {
					st.NumFmt = 10
				} else if flags&16 != 0 {
					st.NumFmt = 2
				}
				var err error
				id, err = f.NewStyle(st)
				if err != nil {
					return nil, err
				}
				styles[key] = id
			}
			if err := f.SetCellStyle(s.Name, a, a, id); err != nil {
				return nil, err
			}
		}
	}
	buf, err := f.WriteToBuffer()
	if err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
